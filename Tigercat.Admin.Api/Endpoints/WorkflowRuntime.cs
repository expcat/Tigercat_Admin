namespace Tigercat.Admin.Api.Endpoints;

internal sealed class WorkflowRuntimeAction
{
    public required string Action { get; init; }
    public string? ActorId { get; init; }
    public string? TaskId { get; init; }
    public string? NodeKey { get; init; }
    public string? Comment { get; init; }
    public string? At { get; init; }
    public ApprovalActorResponse? Assignee { get; init; }
    public ApprovalActorResponse[]? Assignees { get; init; }
    public string? Position { get; init; }
    public string? SignMode { get; init; }
    public string? TargetNodeKey { get; init; }
    public string? Resume { get; init; }
    public string? TempNodeKey { get; init; }
}

internal static class WorkflowRuntime
{
    private static readonly HashSet<string> TerminalInstance = new(StringComparer.OrdinalIgnoreCase)
    {
        "approved", "rejected", "canceled",
    };

    private static readonly HashSet<string> OpenTask = new(StringComparer.OrdinalIgnoreCase)
    {
        "pending", "active",
    };

    public static bool UsesTasks(ApprovalInstance item) => item.Tasks is not null;

    public static bool TryApply(ApprovalInstance item, WorkflowRuntimeAction action, out string? error)
    {
        error = null;
        if (item.Steps.Length == 0)
        {
            error = "当前没有可处理的审批步骤";
            return false;
        }

        var name = NormalizeAction(action.Action);
        if (name is null)
        {
            error = "无效的审批动作";
            return false;
        }

        if (TerminalInstance.Contains(item.Status ?? "") && name != "comment")
        {
            error = "当前审批已结束，不能再操作";
            return false;
        }

        var node = CurrentNode(item, action.NodeKey);
        if (node is null && name is not "cancel" and not "comment")
        {
            error = "当前没有可处理的审批步骤";
            return false;
        }

        if (node is not null && name is not "cancel" and not "comment" && ResolveStatus(node) != "active")
        {
            error = "节点不在进行中，无法操作";
            return false;
        }

        var button = node?.ButtonPolicy?.Buttons?.FirstOrDefault(button => button.Action == name);
        var commentRequired = button?.CommentRequired ?? (name is "reject" or "return" or "request_changes");
        if (node is not null && commentRequired && string.IsNullOrWhiteSpace(action.Comment))
        {
            error = name == "addsign" ? "请填写加签意见" : ErrorFor(name);
            return false;
        }

        var usesTasks = UsesTasks(item);
        var task = node is not null && usesTasks ? CurrentTask(item, node, action) : null;

        if (name is not "cancel" and not "comment" && node is not null)
        {
            var assigned = usesTasks
                ? task is not null && IsOpen(task) &&
                  (SameActor(task.Assignee.Id, action.ActorId) || SameActor(task.Assignee.Name, action.ActorId))
                : node.Actor is not null
                    ? SameActor(node.Actor.Id, action.ActorId) || SameActor(node.Actor.Name, action.ActorId)
                    : ResolveActors(node).Any(actor =>
                        SameActor(actor.Id, action.ActorId) || SameActor(actor.Name, action.ActorId));
            if (!assigned)
            {
                error = "当前用户无待办任务";
                return false;
            }

            // 依次节点里有人被前加签暂停，或还没轮到本人时，同节点的任何动作都不能执行。
            if (task is not null && !IsTaskActionable(node, task, item.Tasks))
            {
                error = name == "addsign" ? "尚未轮到当前用户加签" : ErrorFor(name);
                return false;
            }
        }

        // 动作前的游标，退回点作废后给 ParkOnReturnTarget 挑选停留位置用。
        var cursorBefore = item.CurrentStepKey;
        var ok = name switch
        {
            "approve" => node is not null && (usesTasks
                ? task is not null && ApplyApproveTask(item, node, task, action)
                : ApplyApproveNode(item, node, action)),
            "reject" => node is not null && ApplyReject(item, node, usesTasks ? task : null, action),
            "transfer" => node is not null && ApplyTransfer(item, node, usesTasks ? task : null, action),
            "addsign" => node is not null && ApplyAddsign(item, node, task, action, out error),
            "return" => node is not null && ApplyReturn(item, action, node),
            "request_changes" => ApplyRequestChanges(item, action, node),
            "cancel" => ApplyCancel(item, node, action),
            "comment" => true,
            _ => false,
        };

        if (!ok)
        {
            error ??= ErrorFor(name);
            return false;
        }

        PushHistory(item, action, node?.Key, task?.Id);
        if (name != "comment" && !TerminalInstance.Contains(item.Status ?? ""))
        {
            ParkOnReturnTarget(item, cursorBefore);
        }

        SyncInstanceCursor(item);
        return true;
    }

    public static ApprovalReturnTargetResponse[] ReturnTargets(ApprovalInstance item)
    {
        var currentKey = CurrentNode(item)?.Key;
        if (string.IsNullOrWhiteSpace(currentKey))
        {
            return [];
        }

        var flat = Flatten(item.Steps);
        var currentIndex = flat.FindIndex(step => step.Key == currentKey);
        return [.. flat.Where((_, index) => EligibleReturnNode(flat, index, currentIndex)).Select(step =>
        {
            var actors = ResolveActors(step);
            var names = actors
                .Select(actor => actor.Name)
                .Where(name => !string.IsNullOrWhiteSpace(name))
                .ToArray();
            return new ApprovalReturnTargetResponse
            {
                Key = step.Key,
                Title = step.Title,
                Kind = ResolveKind(step),
                ActorName = names.Length == 0 ? null : string.Join("、", names),
                Status = ResolveStatus(step),
            };
        })];
    }

    public static ApprovalTaskResponse[] SeedTasksForNode(ApprovalStepResponse node, string origin = "definition")
    {
        var actors = ResolveActors(node);
        var signMode = ResolveSignMode(node);
        return
        [
            .. actors.Select((actor, index) => new ApprovalTaskResponse
            {
                Id = $"{node.Key}:{ActorId(actor) ?? index.ToString()}",
                NodeKey = node.Key,
                Assignee = CloneActor(actor)!,
                Status = signMode == "sequential" && index == 0 ? "active" : "pending",
                Origin = origin,
            }),
        ];
    }

    private static string? NormalizeAction(string? action)
    {
        var name = action?.Trim().ToLowerInvariant();
        if (name is "withdraw")
        {
            return "cancel";
        }

        return name is "approve" or "reject" or "transfer" or "addsign" or "return"
            or "cancel" or "comment" or "request_changes"
            ? name
            : null;
    }

    private static string ErrorFor(string action) => action switch
    {
        "transfer" => "转交对象不能为空",
        "addsign" => "当前节点无法加签",
        "return" or "request_changes" => "没有可退回的节点",
        "cancel" => "只有发起人可以撤回",
        "approve" => "当前用户没有可处理的审批任务",
        "reject" => "当前用户没有可处理的审批任务",
        _ => "当前动作无法执行",
    };

    private static ApprovalStepResponse? CurrentNode(ApprovalInstance item, string? nodeKey = null)
    {
        if (!string.IsNullOrWhiteSpace(nodeKey))
        {
            return FindStep(item.Steps, nodeKey);
        }

        return FindStep(item.Steps, item.CurrentStepKey) ?? FindActive(item.Steps) ??
            Flatten(item.Steps).FirstOrDefault(step => ResolveStatus(step) is "pending" or "active");
    }

    private static ApprovalTaskResponse? CurrentTask(
        ApprovalInstance item,
        ApprovalStepResponse node,
        WorkflowRuntimeAction action)
    {
        var tasks = NodeTasks(item, node.Key)
            .Where(task => SameActor(task.Assignee.Id, action.ActorId) || SameActor(task.Assignee.Name, action.ActorId))
            .ToArray();
        if (!string.IsNullOrWhiteSpace(action.TaskId))
        {
            return tasks.FirstOrDefault(task => task.Id == action.TaskId);
        }

        if (!string.IsNullOrWhiteSpace(action.ActorId))
        {
            var match = tasks.FirstOrDefault(task =>
                SameActor(task.Assignee.Id, action.ActorId) &&
                (IsOpen(task) || string.Equals(task.Status, "blocked", StringComparison.OrdinalIgnoreCase)));
            if (match is not null)
            {
                return match;
            }
        }

        if (ResolveSignMode(node) == "sequential")
        {
            return tasks.FirstOrDefault(task => task.Status == "active") ?? tasks.FirstOrDefault(IsOpen);
        }

        return tasks.FirstOrDefault(IsOpen);
    }

    private static bool IsTaskActionable(ApprovalStepResponse node, ApprovalTaskResponse task, IEnumerable<ApprovalTaskResponse>? all)
    {
        if (!IsOpen(task))
        {
            return false;
        }

        if (ResolveSignMode(node) != "sequential")
        {
            return true;
        }

        if (task.Status == "active")
        {
            return true;
        }

        // 依次节点里有人被前加签暂停时，后面的任务要等暂停解除。
        var waiting = (all ?? []).Where(item => item.NodeKey == node.Key && IsOutstanding(item)).ToArray();
        if (waiting.Any(IsBlocked))
        {
            return false;
        }

        var open = waiting.Where(IsOpen).ToArray();
        var active = open.FirstOrDefault(item => item.Status == "active") ?? open.FirstOrDefault();
        return active?.Id == task.Id;
    }

    private static void PushHistory(ApprovalInstance item, WorkflowRuntimeAction action, string? nodeKey, string? taskId)
    {
        item.History =
        [
            .. item.History ?? [],
            new ApprovalHistoryEntryResponse
            {
                At = action.At ?? "",
                ActorId = action.ActorId ?? "",
                Action = NormalizeAction(action.Action) ?? action.Action,
                Comment = action.Comment,
                NodeKey = nodeKey,
                TaskId = taskId,
            },
        ];
    }

    private static void CancelOpenTasks(ApprovalInstance item)
    {
        if (item.Tasks is null)
        {
            return;
        }

        foreach (var task in item.Tasks)
        {
            if (IsOpen(task) || string.Equals(task.Status, "blocked", StringComparison.OrdinalIgnoreCase))
            {
                task.Status = "canceled";
            }
        }
    }

    private static void SyncActorStatuses(ApprovalInstance item, string nodeKey, Action<ApprovalStepResponse>? replaceActors = null)
    {
        var tasks = NodeTasks(item, nodeKey);
        if (tasks.Length == 0)
        {
            return;
        }

        var byId = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var task in tasks)
        {
            var id = ActorId(task.Assignee);
            if (id is null)
            {
                continue;
            }

            if (!byId.TryGetValue(id, out var previous) || ActorStatusPriority(task.Status) > ActorStatusPriority(previous))
            {
                byId[id] = task.Status;
            }
        }

        PatchStep(item, nodeKey, step =>
        {
            replaceActors?.Invoke(step);
            if (step.Actors is { Length: > 0 })
            {
                foreach (var actor in step.Actors)
                {
                    var id = ActorId(actor);
                    if (id is not null && byId.TryGetValue(id, out var status))
                    {
                        actor.Status = ActorDisplayStatus(status);
                    }
                }
            }

            if (step.Actor is not null)
            {
                var id = ActorId(step.Actor);
                if (id is not null && byId.TryGetValue(id, out var mapped))
                {
                    step.Actor.Status = ActorDisplayStatus(mapped);
                }
                else if (step.Status != "rejected")
                {
                    // 驳回只更新持票人，避免把首票的驳回记到无票的单数处理人名下。
                    step.Actor.Status = ToStepStatus(tasks[0].Status);
                }
            }
        });
    }

    private static int ActorStatusPriority(string status) => status switch
    {
        "rejected" => 4,
        "approved" => 3,
        "canceled" => 2,
        "active" or "pending" => 1,
        _ => 0,
    };

    private static string ActorDisplayStatus(string status)
        => status is "approved" or "rejected" or "canceled" ? status : "pending";

    private static string ToStepStatus(string? status)
        => status is "approved" or "rejected" or "canceled" or "active" or "pending" ? status : "pending";

    private static void MarkNode(ApprovalInstance item, string nodeKey, string status, Action<ApprovalStepResponse>? extra = null)
    {
        PatchStep(item, nodeKey, step =>
        {
            step.Status = status;
            extra?.Invoke(step);
        });
    }

    private static string? NextActionableKey(ApprovalInstance item, string fromKey)
    {
        var flat = Flatten(item.Steps);
        var index = flat.FindIndex(step => step.Key == fromKey);
        if (index < 0)
        {
            return null;
        }

        for (var i = index + 1; i < flat.Count; i++)
        {
            var step = flat[i];
            var kind = ResolveKind(step);
            var status = ResolveStatus(step);
            if (kind == "condition")
            {
                continue;
            }

            if (kind == "cc")
            {
                return step.Key;
            }

            if (kind is "start" or "approve" && status is "pending" or "active")
            {
                return step.Key;
            }
        }

        return null;
    }

    private static void EnterNode(ApprovalInstance item, string nodeKey, WorkflowRuntimeAction action, int depth)
    {
        if (depth > 32)
        {
            return;
        }

        var node = FindStep(item.Steps, nodeKey);
        if (node is null)
        {
            return;
        }

        var kind = ResolveKind(node);
        item.CurrentStepKey = nodeKey;
        item.Status = "pending";

        if (kind == "cc")
        {
            MarkNode(item, nodeKey, "approved");
            CompleteNode(item, nodeKey, action, depth + 1);
            return;
        }

        if (kind == "condition")
        {
            var child = node.Children?.FirstOrDefault(itemChild =>
            {
                var childKind = ResolveKind(itemChild);
                var childStatus = ResolveStatus(itemChild);
                return childKind is "approve" or "start" or "cc" && childStatus is "pending" or "active";
            });
            if (child is not null)
            {
                EnterNode(item, child.Key, action, depth + 1);
                return;
            }

            CompleteNode(item, nodeKey, action, depth + 1);
            return;
        }

        var autoDecide = node.Advanced?.AutoDecide;
        if (autoDecide == "auto_pass")
        {
            MarkNode(item, nodeKey, "approved", step => step.Action = "approve");
            CompleteNode(item, nodeKey, action, depth + 1);
            return;
        }

        if (autoDecide == "auto_reject")
        {
            MarkNode(item, nodeKey, "rejected", step =>
            {
                step.Action = "reject";
                step.RollbackPoint = true;
            });
            item.Status = "rejected";
            CancelOpenTasks(item);
            return;
        }

        MarkNode(item, nodeKey, "active");
        if (!UsesTasks(item))
        {
            return;
        }

        var tasks = NodeTasks(item, nodeKey);
        if (tasks.Length == 0)
        {
            var seeded = SeedTasksForNode(node);
            if (seeded.Length == 0)
            {
                if (node.Advanced?.EmptyApprover == "skip_pass")
                {
                    MarkNode(item, nodeKey, "approved");
                    CompleteNode(item, nodeKey, action, depth + 1);
                }

                return;
            }

            ReplaceNodeTasks(item, nodeKey, seeded);
        }
        else
        {
            var signMode = ResolveSignMode(node);
            for (var i = 0; i < tasks.Length; i++)
            {
                var task = tasks[i];
                if (task.Status is "approved" or "rejected" or "canceled")
                {
                    continue;
                }

                task.Status = signMode == "sequential" && i == 0 ? "active" : "pending";
            }

            if (!tasks.Any(task => IsOpen(task) || task.Status == "blocked"))
            {
                var seeded = SeedTasksForNode(node, "return");
                if (seeded.Length > 0)
                {
                    ReplaceNodeTasks(item, nodeKey, seeded);
                }
                else
                {
                    MarkNode(item, nodeKey, "approved");
                    CompleteNode(item, nodeKey, action, depth + 1);
                    return;
                }
            }
        }

        SyncActorStatuses(item, nodeKey);
    }

    private static void CompleteNode(
        ApprovalInstance item,
        string nodeKey,
        WorkflowRuntimeAction action,
        int depth,
        string? parkedKey = null)
    {
        if (depth > 32)
        {
            return;
        }

        var node = FindStep(item.Steps, nodeKey);
        if (node is null)
        {
            return;
        }

        var pendingAfterAddsign = node.PendingAfterAddsign;
        MarkNode(item, nodeKey, "approved", step => step.PendingAfterAddsign = null);

        if (pendingAfterAddsign is { Assignees.Length: > 0 } pending)
        {
            InsertAddsignNode(
                item,
                nodeKey,
                "after",
                pending.Assignees,
                pending.SignMode ?? ResolveSignMode(node),
                new WorkflowRuntimeAction
                {
                    Action = action.Action,
                    ActorId = action.ActorId,
                    At = action.At,
                    Comment = action.Comment,
                    TempNodeKey = pending.TempNodeKey ?? action.TempNodeKey,
                },
                pending.FromTaskId);
            return;
        }

        if (node.Temporary && node.Origin?.Type == "addsign" && node.Origin.Position == "before" &&
            BeforeAddsignOriginWaiting(item, node.Origin.FromNodeKey, node.Origin.FromTaskId))
        {
            RestoreBeforeAddsign(item, node.Origin.FromNodeKey, node.Origin.FromTaskId);
            return;
        }

        if (!string.IsNullOrWhiteSpace(item.ResumeToNodeKey) && item.ResumeToNodeKey != nodeKey)
        {
            var resumeKey = item.ResumeToNodeKey;
            item.ResumeToNodeKey = null;
            item.ReturnTargetKey = null;
            EnterNode(item, resumeKey, action, depth + 1);
            return;
        }

        // 或签清理作废了 direct 退回点时，退回目标还在等处理，流程停在它上面，不往下推进。
        // 游标的最终位置由 TryApply 末尾的 ParkOnReturnTarget 按动作后的状态落定。
        if (parkedKey is not null)
        {
            item.CurrentStepKey = parkedKey;
            return;
        }

        var nextKey = NextActionableKey(item, nodeKey);
        if (nextKey is null)
        {
            // 后面没有可开启的节点，但还有能处理的待办（例如作废退回点后留下的退回待办）时先不结束：
            // 实例保持 pending，游标放到一个能处理的节点上，等它们处理完再结束。
            // 退回目标还在等处理时，TryApply 末尾的 ParkOnReturnTarget 会把游标改放到它的等待位置。
            var waiting = Flatten(item.Steps).FirstOrDefault(step => HasActionableTask(item, step));
            if (waiting is not null)
            {
                item.CurrentStepKey = waiting.Key;
                return;
            }

            item.Status = "approved";
            item.CurrentStepKey = nodeKey;
            return;
        }

        EnterNode(item, nextKey, action, depth + 1);
    }

    // 原任务仍在暂停，或原节点还没走完时，前加签通过后才回到原节点。
    private static bool BeforeAddsignOriginWaiting(ApprovalInstance item, string? fromNodeKey, string? fromTaskId)
    {
        var origin = FindStep(item.Steps, fromNodeKey);
        if (origin is null)
        {
            return false;
        }

        if (item.ResumeToNodeKey == fromNodeKey)
        {
            return false;
        }

        if (!string.IsNullOrWhiteSpace(fromTaskId))
        {
            return (item.Tasks ?? []).Any(task => task.Id == fromTaskId && IsBlocked(task));
        }

        var status = ResolveStatus(origin);
        return status is "active" or "pending";
    }

    private static void RestoreBeforeAddsign(ApprovalInstance item, string? fromNodeKey, string? fromTaskId)
    {
        if (string.IsNullOrWhiteSpace(fromNodeKey))
        {
            return;
        }

        var origin = FindStep(item.Steps, fromNodeKey);
        MarkNode(item, fromNodeKey, "active");
        item.CurrentStepKey = fromNodeKey;
        item.Status = "pending";
        if (!UsesTasks(item) || string.IsNullOrWhiteSpace(fromTaskId))
        {
            return;
        }

        var signMode = ResolveSignMode(origin);
        PatchTask(item, fromTaskId, task => task.Status = signMode == "sequential" ? "active" : "pending");
        SyncActorStatuses(item, fromNodeKey);
    }

    private static bool InsertAddsignNode(
        ApprovalInstance item,
        string relativeKey,
        string position,
        ApprovalActorResponse[] assignees,
        string? signMode,
        WorkflowRuntimeAction action,
        string? fromTaskId)
    {
        var preferred = string.IsNullOrWhiteSpace(action.TempNodeKey)
            ? $"addsign-{position}-{relativeKey}-{StampFrom(action)}"
            : action.TempNodeKey;
        var key = UniqueKey(item.Steps, preferred);
        var temp = new ApprovalStepResponse
        {
            Key = key,
            Kind = "approve",
            Status = "active",
            SignMode = signMode,
            Title = position == "before" ? "前加签" : "后加签",
            Actors = [.. assignees.Select(actor => new ApprovalActorResponse { Id = actor.Id, Name = actor.Name, Status = "pending" })],
            Temporary = true,
            Origin = new ApprovalAddsignOriginDto
            {
                Type = "addsign",
                Position = position,
                FromNodeKey = relativeKey,
                FromTaskId = fromTaskId,
            },
        };

        var inserted = InsertRelative(item.Steps, relativeKey, temp, position);
        if (inserted is null)
        {
            return false;
        }

        item.Steps = inserted;

        item.CurrentStepKey = key;
        item.Status = "pending";
        if (UsesTasks(item))
        {
            item.Tasks = [.. item.Tasks ?? [], .. SeedTasksForNode(temp, "addsign")];
        }

        return true;
    }

    private static ApprovalActorResponse[] FilterAddsignAssignees(ApprovalActorResponse[]? assignees, string? operatorId)
    {
        if (assignees is null || assignees.Length == 0)
        {
            return [];
        }

        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var next = new List<ApprovalActorResponse>();
        foreach (var actor in assignees)
        {
            var id = ActorId(actor);
            if (id is null || SameActor(id, operatorId) || !seen.Add(id))
            {
                continue;
            }

            next.Add(new ApprovalActorResponse { Id = actor.Id, Name = actor.Name, Status = actor.Status });
        }

        return [.. next];
    }

    public static bool IsAddsignAfterAllowed(ApprovalStepResponse node, IEnumerable<ApprovalTaskResponse>? tasks, string? operatorTaskId)
    {
        var mode = ResolveSignMode(node);
        var nodeTasks = (tasks ?? node.Tasks ?? []).Where(task => task.NodeKey == node.Key).ToArray();
        if (mode == "orsign")
        {
            var countable = nodeTasks.Where(task => task.Status != "canceled").ToArray();
            if (countable.Length >= 2)
            {
                return false;
            }

            var actors = ResolveActors(node);
            if (tasks is null && actors.Length >= 2)
            {
                return false;
            }

            return true;
        }

        if (mode == "countersign")
        {
            if (nodeTasks.Length == 0)
            {
                return true;
            }

            var open = nodeTasks.Where(IsOpen).ToArray();
            if (open.Length != 1)
            {
                return false;
            }

            return operatorTaskId is null || open[0].Id == operatorTaskId;
        }

        return true;
    }

    private static bool EligibleReturnNode(List<ApprovalStepResponse> steps, int index, int currentIndex)
    {
        if (index < 0 || index >= currentIndex)
        {
            return false;
        }

        var step = steps[index];
        var approved = ResolveStatus(step) == "approved";
        return ResolveKind(step) switch
        {
            "start" => !step.Temporary || approved,
            "approve" => approved,
            _ => false,
        };
    }

    private static void ResetNodeForReturn(ApprovalInstance item, string nodeKey, string origin)
    {
        var node = FindStep(item.Steps, nodeKey);
        if (node is null)
        {
            return;
        }

        PatchStep(item, nodeKey, step =>
        {
            step.Status = "pending";
            step.Action = null;
            step.Comment = null;
            step.RollbackPoint = false;
            step.ReturnTarget = true;
        });

        if (!UsesTasks(item))
        {
            return;
        }

        var existing = NodeTasks(item, nodeKey);
        var actors = existing.Length > 0 ? existing.Select(task => task.Assignee).ToArray() : ResolveActors(node);
        var reset = actors.Select((actor, index) => new ApprovalTaskResponse
        {
            Id = index < existing.Length ? existing[index].Id : $"{nodeKey}:{ActorId(actor) ?? index.ToString()}",
            NodeKey = nodeKey,
            Assignee = CloneActor(actor)!,
            Status = "pending",
            Origin = origin,
        }).ToArray();
        ReplaceNodeTasks(item, nodeKey, reset);
    }

    private static bool ApplyReturn(ApprovalInstance item, WorkflowRuntimeAction action, ApprovalStepResponse current)
    {
        var targetKey = action.TargetNodeKey;
        if (string.IsNullOrWhiteSpace(targetKey) || targetKey == current.Key)
        {
            return false;
        }

        var resume = action.Resume
            ?? current.ButtonPolicy?.ReturnResume
            ?? current.Advanced?.ReturnResume
            ?? "resequence";
        var flat = Flatten(item.Steps);
        var targetIndex = flat.FindIndex(step => step.Key == targetKey);
        var currentIndex = flat.FindIndex(step => step.Key == current.Key);
        if (!EligibleReturnNode(flat, targetIndex, currentIndex))
        {
            return false;
        }

        if (resume == "direct")
        {
            item.ResumeToNodeKey = current.Key;
            item.ReturnTargetKey = targetKey;
            ResetNodeForReturn(item, targetKey, "return");
            MarkNode(item, current.Key, "pending");
        }
        else
        {
            item.ResumeToNodeKey = null;
            item.ReturnTargetKey = null;
            for (var i = targetIndex; i <= currentIndex; i++)
            {
                var step = flat[i];
                if (ResolveKind(step) == "condition")
                {
                    continue;
                }

                ResetNodeForReturn(item, step.Key, "return");
            }
        }

        EnterNode(item, targetKey, action, 0);
        return true;
    }

    private static bool ApplyRequestChanges(ApprovalInstance item, WorkflowRuntimeAction action, ApprovalStepResponse? node)
    {
        if (node is null)
        {
            return false;
        }

        var start = Flatten(item.Steps).FirstOrDefault(step => ResolveKind(step) == "start") ?? item.Steps[0];
        return ApplyReturn(
            item,
            new WorkflowRuntimeAction
            {
                Action = "return",
                ActorId = action.ActorId,
                TaskId = action.TaskId,
                Comment = action.Comment,
                At = action.At,
                TargetNodeKey = start.Key,
                Resume = "direct",
            },
            node);
    }

    private static bool ApplyApproveTask(
        ApprovalInstance item,
        ApprovalStepResponse node,
        ApprovalTaskResponse task,
        WorkflowRuntimeAction action)
    {
        PatchTask(item, task.Id, current =>
        {
            current.Status = "approved";
            current.Action = "approve";
            current.Comment = action.Comment;
            current.ActedAt = action.At;
        });
        var signMode = ResolveSignMode(node);
        if (signMode == "orsign")
        {
            var parkedKey = CancelStaleBeforeAddsigns(item, node.Key);
            foreach (var sibling in NodeTasks(item, node.Key).Where(IsOutstanding))
            {
                sibling.Status = "canceled";
            }

            SyncActorStatuses(item, node.Key);
            CompleteNode(item, node.Key, action, 0, parkedKey);
            return true;
        }

        SyncActorStatuses(item, node.Key);
        if (signMode == "sequential")
        {
            var next = NodeTasks(item, node.Key).FirstOrDefault(current => current.Status == "pending");
            if (next is not null)
            {
                next.Status = "active";
                MarkNode(item, node.Key, "active");
                item.CurrentStepKey = node.Key;
                return true;
            }

            CompleteNode(item, node.Key, action, 0);
            return true;
        }

        if (!NodeTasks(item, node.Key).Any(IsOutstanding))
        {
            CompleteNode(item, node.Key, action, 0);
        }
        else
        {
            MarkNode(item, node.Key, "active");
            RestoreCursorTo(item, node.Key);
        }

        return true;
    }

    // 把游标放回该节点。游标所在的节点还在进行中（通常是前加签节点）时不移动，
    // 前加签人不传 nodeKey 也能找到自己的任务。
    private static void RestoreCursorTo(ApprovalInstance item, string nodeKey)
    {
        var cursor = FindStep(item.Steps, item.CurrentStepKey);
        if (cursor is null || ResolveStatus(cursor) != "active")
        {
            item.CurrentStepKey = nodeKey;
        }
    }

    // 或签节点通过后，它派生的前加签全部失效：连同挂在前加签节点上的多层前加签一起取消。
    // 被取消的节点上有 direct 退回的退回点时，退回点一并作废：退回目标还在等处理时返回它当前的等待位置，
    // 否则返回 null，由 CompleteNode 照常推进。没有作废时也返回 null。返回的键只用来判断是否推进，
    // 游标最终落在哪里由 TryApply 末尾的 ParkOnReturnTarget 按动作后的状态决定。
    private static string? CancelStaleBeforeAddsigns(ApprovalInstance item, string fromNodeKey)
    {
        string? resumeCanceled = null;
        foreach (var step in Flatten(item.Steps))
        {
            if (!IsDerivedBeforeAddsign(item, step, fromNodeKey) || ResolveStatus(step) is not ("active" or "pending"))
            {
                continue;
            }

            if (item.ResumeToNodeKey == step.Key)
            {
                resumeCanceled = step.Key;
            }

            MarkNode(item, step.Key, "canceled");
            foreach (var task in item.Tasks ?? [])
            {
                if (task.NodeKey == step.Key && IsOutstanding(task))
                {
                    task.Status = "canceled";
                }
            }

            SyncActorStatuses(item, step.Key);
        }

        if (resumeCanceled is null)
        {
            return null;
        }

        item.ResumeToNodeKey = null;

        var parkKey = WaitingSpotKey(item, item.ReturnTargetKey, item.CurrentStepKey);
        if (parkKey is not null)
        {
            // 退回目标还在等处理：停在它当前等待的位置，别的活动节点不接管游标，也不往后推进。
            // 退回目标的记录留到它走完，期间每次动作后 ParkOnReturnTarget 都把游标放回这个位置。
            return parkKey;
        }

        // 退回目标已经走完或本次一并取消：退回点保持关闭，退回目标的记录也清掉。
        // 返回 null，CompleteNode 按没有退回点时的顺序推进，不会停在已取消的节点上。
        item.ReturnTargetKey = null;
        return null;
    }

    // 退回点作废后，退回目标还在等处理时，默认游标停在它当前等待的位置上，直到它走完。
    // 期间对其他节点的操作照常生效，只是不接管游标。退回点还有效时（direct 退回生效期间）不做调整。
    private static void ParkOnReturnTarget(ApprovalInstance item, string? cursorBefore)
    {
        if (string.IsNullOrWhiteSpace(item.ReturnTargetKey) || !string.IsNullOrWhiteSpace(item.ResumeToNodeKey))
        {
            return;
        }

        var parkKey = WaitingSpotKey(item, item.ReturnTargetKey, cursorBefore);
        if (parkKey is null)
        {
            // 退回目标已经走完，或者上面没有待处理的待办。
            item.ReturnTargetKey = null;
            return;
        }

        item.CurrentStepKey = parkKey;
    }

    // 退回目标当前等待的位置，停在这里的人不带 nodeKey 就能处理待办。退回目标自己有能处理的待办时就是它本身，
    // 否则是挂在它上面的加签节点（含多层，前加签和后加签都算）里正在进行的这样的节点：
    // 首选键所在的节点是其中之一时保持不动，否则取扁平顺序上第一个。找不到时返回 null。
    private static string? WaitingSpotKey(ApprovalInstance item, string? targetKey, string? preferredKey)
    {
        var target = FindStep(item.Steps, targetKey);
        if (target is null || ResolveStatus(target) is not ("active" or "pending"))
        {
            return null;
        }

        if (IsWaitingSpot(item, target, target.Key))
        {
            return target.Key;
        }

        var preferred = FindStep(item.Steps, preferredKey);
        if (preferred is not null && IsWaitingSpot(item, preferred, target.Key))
        {
            return preferred.Key;
        }

        return Flatten(item.Steps).FirstOrDefault(step => IsWaitingSpot(item, step, target.Key))?.Key;
    }

    // 节点在进行中，并且带有现在能处理的待办（未完成，依次节点上还要轮到本人、没有人被前加签暂停）。
    private static bool HasActionableTask(ApprovalInstance item, ApprovalStepResponse step)
        => ResolveStatus(step) == "active"
           && (item.Tasks ?? []).Any(task => task.NodeKey == step.Key && IsTaskActionable(step, task, item.Tasks));

    // 节点在进行中，带有能处理的待办，并且是退回目标本身，或者挂在退回目标上的加签节点。
    private static bool IsWaitingSpot(ApprovalInstance item, ApprovalStepResponse step, string targetKey)
        => HasActionableTask(item, step)
           && (step.Key == targetKey || IsDerivedAddsign(item, step, targetKey, IsAddsign));

    private static bool IsBeforeAddsign(ApprovalStepResponse step)
        => step.Temporary && step.Origin?.Type == "addsign" && step.Origin.Position == "before";

    private static bool IsAddsign(ApprovalStepResponse step)
        => step.Temporary && step.Origin?.Type == "addsign";

    // 前加签节点挂在 ancestorKey 上，或挂在 ancestorKey 派生的前加签节点上。沿 origin 逐层向上找，
    // 不限层数；或签节点本身是前加签时以它为起点，不会越过它。
    private static bool IsDerivedBeforeAddsign(ApprovalInstance item, ApprovalStepResponse step, string ancestorKey)
        => IsDerivedAddsign(item, step, ancestorKey, IsBeforeAddsign);

    // 加签节点挂在 ancestorKey 上，或挂在 ancestorKey 派生的、follow 认可的加签节点上。
    private static bool IsDerivedAddsign(
        ApprovalInstance item,
        ApprovalStepResponse step,
        string ancestorKey,
        Func<ApprovalStepResponse, bool> follow)
    {
        ApprovalStepResponse? current = step;
        while (current is not null && follow(current))
        {
            if (current.Origin!.FromNodeKey == ancestorKey)
            {
                return true;
            }

            current = FindStep(item.Steps, current.Origin.FromNodeKey);
        }

        return false;
    }

    private static bool ApplyApproveNode(ApprovalInstance item, ApprovalStepResponse node, WorkflowRuntimeAction action)
    {
        MarkNode(item, node.Key, "approved", step =>
        {
            step.Action = "approve";
            step.Comment = action.Comment;
            step.Time = action.At;
            if (!string.IsNullOrWhiteSpace(action.ActorId))
            {
                step.Actor ??= new ApprovalActorResponse();
                step.Actor.Id = action.ActorId;
                step.Actor.Name = MockDirectory.ActorFromId(action.ActorId).Name ?? action.ActorId;
            }
        });
        CompleteNode(item, node.Key, action, 0);
        return true;
    }

    private static bool ApplyReject(
        ApprovalInstance item,
        ApprovalStepResponse node,
        ApprovalTaskResponse? task,
        WorkflowRuntimeAction action)
    {
        if (task is not null)
        {
            PatchTask(item, task.Id, current =>
            {
                current.Status = "rejected";
                current.Action = "reject";
                current.Comment = action.Comment;
                current.ActedAt = action.At;
            });
        }

        MarkNode(item, node.Key, "rejected", step =>
        {
            step.Action = "reject";
            step.Comment = string.IsNullOrWhiteSpace(action.Comment) ? "驳回" : action.Comment;
            step.Time = action.At;
            step.RollbackPoint = true;
            // 按人任务驳回时 step.Actor 可能就是 actors[0]，改写会把审批名单换成驳回人。
            if (task is null && !string.IsNullOrWhiteSpace(action.ActorId))
            {
                step.Actor ??= new ApprovalActorResponse();
                step.Actor.Id = action.ActorId;
                step.Actor.Name = MockDirectory.ActorFromId(action.ActorId).Name ?? action.ActorId;
            }
        });
        CancelOpenTasks(item);
        if (task is not null)
        {
            SyncActorStatuses(item, node.Key);
        }
        item.Status = "rejected";
        item.CurrentStepKey = node.Key;
        return true;
    }

    private static bool ApplyTransfer(
        ApprovalInstance item,
        ApprovalStepResponse node,
        ApprovalTaskResponse? task,
        WorkflowRuntimeAction action)
    {
        var assignee = action.Assignee;
        if (assignee is null || ActorId(assignee) is null)
        {
            return false;
        }

        if (task is not null)
        {
            if (SameActor(task.Assignee.Id, assignee.Id))
            {
                return false;
            }

            var previousId = task.Assignee.Id;
            PatchTask(item, task.Id, current =>
            {
                current.Assignee = CloneActor(assignee)!;
                current.Origin = "transfer";
                current.Comment = action.Comment;
                current.ActedAt = action.At;
            });
            SyncActorStatuses(item, node.Key, step =>
            {
                if (step.Actor is not null && SameActor(step.Actor.Id, previousId))
                {
                    step.Actor = CloneActor(assignee);
                }

                if (step.Actors is { Length: > 0 })
                {
                    step.Actors =
                    [
                        .. step.Actors.Select(actor =>
                            SameActor(actor.Id, previousId)
                                ? CloneActor(assignee)!
                                : actor),
                    ];
                }

                step.Action = "transfer";
                step.Comment = string.IsNullOrWhiteSpace(action.Comment) ? $"转交给 {assignee.Name ?? assignee.Id}" : action.Comment;
                step.Time = action.At;
            });
            RestoreCursorTo(item, node.Key);
            return true;
        }

        PatchStep(item, node.Key, step =>
        {
            step.Actor = CloneActor(assignee);
            if (step.Actors is { Length: > 0 })
            {
                var replaced = false;
                step.Actors =
                [
                    .. step.Actors.Select(actor =>
                    {
                        if (!replaced && (action.ActorId is null || SameActor(actor.Id, action.ActorId)))
                        {
                            replaced = true;
                            return new ApprovalActorResponse { Id = assignee.Id, Name = assignee.Name, Status = actor.Status };
                        }

                        return actor;
                    }),
                ];
            }

            step.Action = "transfer";
            step.Comment = string.IsNullOrWhiteSpace(action.Comment) ? $"转交给 {assignee.Name ?? assignee.Id}" : action.Comment;
            step.Time = action.At;
        });
        item.CurrentStepKey = node.Key;
        return true;
    }

    private static bool ApplyAddsign(
        ApprovalInstance item,
        ApprovalStepResponse node,
        ApprovalTaskResponse? task,
        WorkflowRuntimeAction action,
        out string? error)
    {
        error = null;
        var operatorId = ActorId(task?.Assignee) ?? action.ActorId;
        var assignees = FilterAddsignAssignees(action.Assignees, operatorId);
        if (assignees.Length == 0)
        {
            error = "请选择本人以外的加签对象";
            return false;
        }

        var position = action.Position == "after" ? "after" : "before";
        var signMode = action.SignMode ?? (assignees.Length >= 2 ? ResolveSignMode(node) : "sequential");

        if (position == "after")
        {
            if (ResolveSignMode(node) == "orsign" && !IsAddsignAfterAllowed(node, item.Tasks, task?.Id))
            {
                error = "多人或签节点不支持后加签";
                return false;
            }

            if (task is not null)
            {
                PatchTask(item, task.Id, current =>
                {
                    current.Status = "approved";
                    current.Action = "addsign";
                    current.Comment = action.Comment;
                    current.ActedAt = action.At;
                });
                SyncActorStatuses(item, node.Key);
                // 被前加签暂停的任务还没完成，原会签节点不能结束，等它完成后由 CompleteNode 开启后加签。
                var outstanding = NodeTasks(item, node.Key).Where(IsOutstanding).ToArray();
                if (outstanding.Length > 0)
                {
                    PatchStep(item, node.Key, step =>
                    {
                        step.PendingAfterAddsign = new ApprovalPendingAfterAddsignDto
                        {
                            Assignees = assignees,
                            SignMode = signMode,
                            Comment = action.Comment,
                            FromTaskId = task.Id,
                            TempNodeKey = action.TempNodeKey,
                        };
                    });
                    MarkNode(item, node.Key, "active");
                    RestoreCursorTo(item, node.Key);
                    return true;
                }

                MarkNode(item, node.Key, "approved", step =>
                {
                    step.Action = "addsign";
                    step.Comment = action.Comment;
                });
                return InsertAddsignNode(item, node.Key, "after", assignees, signMode, action, task.Id);
            }

            MarkNode(item, node.Key, "approved", step =>
            {
                step.Action = "addsign";
                step.Comment = action.Comment;
                step.Time = action.At;
            });
            return InsertAddsignNode(item, node.Key, "after", assignees, signMode, action, null);
        }

        if (task is not null)
        {
            PatchTask(item, task.Id, current =>
            {
                current.Status = "blocked";
                current.Action = "addsign";
                current.Comment = action.Comment;
                current.ActedAt = action.At;
            });
            SyncActorStatuses(item, node.Key);
            MarkNode(item, node.Key, "active");
            return InsertAddsignNode(item, node.Key, "before", assignees, signMode, action, task.Id);
        }

        MarkNode(item, node.Key, "pending");
        return InsertAddsignNode(item, node.Key, "before", assignees, signMode, action, null);
    }

    private static bool ApplyCancel(ApprovalInstance item, ApprovalStepResponse? node, WorkflowRuntimeAction action)
    {
        if (!string.IsNullOrWhiteSpace(item.Starter) &&
            !string.IsNullOrWhiteSpace(action.ActorId) &&
            !SameActor(item.Starter, action.ActorId))
        {
            return false;
        }

        CancelOpenTasks(item);
        if (node is not null)
        {
            MarkNode(item, node.Key, "canceled", step =>
            {
                step.Action = "cancel";
                step.Comment = action.Comment;
                step.Time = action.At;
            });
        }

        item.Status = "canceled";
        return true;
    }

    private static void SyncInstanceCursor(ApprovalInstance item)
    {
        var current = string.IsNullOrWhiteSpace(item.CurrentStepKey)
            ? FindActive(item.Steps)
            : FindStep(item.Steps, item.CurrentStepKey) ?? FindActive(item.Steps);
        if (current is not null)
        {
            item.CurrentStepKey = current.Key;
        }

        item.Assignee = DeriveAssignee(item, current);
    }

    internal static string DeriveAssignee(ApprovalInstance item, ApprovalStepResponse? current)
    {
        if (UsesTasks(item))
        {
            var open = (item.Tasks ?? [])
                .Where(IsOpen)
                .Select(task => ActorId(task.Assignee))
                .FirstOrDefault(id => !string.IsNullOrWhiteSpace(id));
            if (!string.IsNullOrWhiteSpace(open))
            {
                return open;
            }
        }

        return ActorId(current?.Actor)
            ?? ResolveActors(current).Select(ActorId).FirstOrDefault()
            ?? item.Assignee;
    }

    private static ApprovalTaskResponse[] NodeTasks(ApprovalInstance item, string nodeKey)
        => [.. (item.Tasks ?? []).Where(task => task.NodeKey == nodeKey)];

    private static void ReplaceNodeTasks(ApprovalInstance item, string nodeKey, ApprovalTaskResponse[] next)
    {
        item.Tasks = [.. (item.Tasks ?? []).Where(task => task.NodeKey != nodeKey), .. next];
    }

    private static void PatchTask(ApprovalInstance item, string taskId, Action<ApprovalTaskResponse> update)
    {
        var task = (item.Tasks ?? []).FirstOrDefault(current => current.Id == taskId);
        if (task is not null)
        {
            update(task);
        }
    }

    private static void PatchStep(ApprovalInstance item, string key, Action<ApprovalStepResponse> update)
    {
        var step = FindStep(item.Steps, key);
        if (step is not null)
        {
            update(step);
        }
    }

    private static ApprovalStepResponse[]? InsertRelative(
        ApprovalStepResponse[] steps,
        string targetKey,
        ApprovalStepResponse node,
        string position)
    {
        var index = Array.FindIndex(steps, step => step.Key == targetKey);
        if (index >= 0)
        {
            var list = steps.ToList();
            list.Insert(position == "before" ? index : index + 1, node);
            return [.. list];
        }

        var found = false;
        var mapped = steps.Select(step =>
        {
            if (!found && step.Children is { Length: > 0 })
            {
                var children = InsertRelative(step.Children, targetKey, node, position);
                if (children is not null)
                {
                    found = true;
                    step.Children = children;
                }
            }

            return step;
        }).ToArray();
        return found ? mapped : null;
    }

    private static string UniqueKey(IEnumerable<ApprovalStepResponse> steps, string preferred)
    {
        var used = new HashSet<string>(Flatten(steps).Select(step => step.Key), StringComparer.Ordinal);
        if (used.Add(preferred))
        {
            return preferred;
        }

        var n = 2;
        while (used.Contains($"{preferred}-{n}"))
        {
            n++;
        }

        return $"{preferred}-{n}";
    }

    private static string StampFrom(WorkflowRuntimeAction action)
    {
        if (!string.IsNullOrWhiteSpace(action.At))
        {
            return new string(action.At.Where(ch => char.IsLetterOrDigit(ch) || ch is '-' or '_').ToArray());
        }

        return action.ActorId ?? "tmp";
    }

    internal static ApprovalStepResponse? FindStep(IEnumerable<ApprovalStepResponse> steps, string? key)
    {
        if (string.IsNullOrWhiteSpace(key))
        {
            return null;
        }

        foreach (var step in Flatten(steps))
        {
            if (step.Key == key)
            {
                return step;
            }
        }

        return null;
    }

    internal static ApprovalStepResponse? FindActive(IEnumerable<ApprovalStepResponse> steps)
        => Flatten(steps).FirstOrDefault(step => step.Status == "active");

    internal static List<ApprovalStepResponse> Flatten(IEnumerable<ApprovalStepResponse> steps)
    {
        var result = new List<ApprovalStepResponse>();
        void Visit(IEnumerable<ApprovalStepResponse> list)
        {
            foreach (var step in list)
            {
                result.Add(step);
                if (step.Children is { Length: > 0 })
                {
                    Visit(step.Children);
                }
            }
        }

        Visit(steps);
        return result;
    }

    internal static string ResolveKind(ApprovalStepResponse? step)
        => step?.Kind is "start" or "approve" or "cc" or "condition" or "end" ? step.Kind : "approve";

    internal static string ResolveSignMode(ApprovalStepResponse? step)
        => step?.SignMode is "sequential" or "countersign" or "orsign" ? step.SignMode : "sequential";

    internal static string ResolveStatus(ApprovalStepResponse? step)
        => step?.Status is "pending" or "active" or "approved" or "rejected" or "canceled" ? step.Status : "pending";

    internal static ApprovalActorResponse[] ResolveActors(ApprovalStepResponse? step)
    {
        if (step?.Actors is { Length: > 0 })
        {
            return step.Actors;
        }

        return step?.Actor is null ? [] : [step.Actor];
    }

    internal static bool HasOpenTaskFor(ApprovalInstance item, string username)
        => (item.Tasks ?? []).Any(task =>
            IsOpen(task) &&
            (SameActor(task.Assignee.Id, username) || SameActor(task.Assignee.Name, username)));

    internal static bool IsOpen(ApprovalTaskResponse task) => OpenTask.Contains(task.Status ?? "");

    // 未结束的任务：待办、进行中，或被前加签暂停。
    private static bool IsOutstanding(ApprovalTaskResponse task) => IsOpen(task) || IsBlocked(task);

    private static bool IsBlocked(ApprovalTaskResponse task)
        => string.Equals(task.Status, "blocked", StringComparison.OrdinalIgnoreCase);

    internal static string? ActorId(ApprovalActorResponse? actor)
        => string.IsNullOrWhiteSpace(actor?.Id) ? (string.IsNullOrWhiteSpace(actor?.Name) ? null : actor.Name) : actor.Id;

    internal static bool SameActor(string? left, string? right)
        => !string.IsNullOrWhiteSpace(left) &&
           !string.IsNullOrWhiteSpace(right) &&
           string.Equals(left.Trim(), right.Trim(), StringComparison.OrdinalIgnoreCase);

    internal static ApprovalActorResponse? CloneActor(ApprovalActorResponse? actor)
        => actor is null ? null : new ApprovalActorResponse { Id = actor.Id, Name = actor.Name, Status = actor.Status };
}
