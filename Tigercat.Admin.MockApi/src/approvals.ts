import type {
  ApproverSource,
  WorkflowHistoryEntry,
  WorkflowInstance,
  WorkflowRuntimeAction,
  WorkflowTask,
  WorkflowTimelineActor,
  WorkflowTimelineStep,
} from '@expcat/tigercat-core';
import {
  findWorkflowStepByKey,
  getWorkflowReturnCandidates,
  isWorkflowAddsignAfterAllowed,
  isWorkflowTimelineStepStatus,
  resolveWorkflowStepActors,
  workflowButtonCommentRequired,
  reduceWorkflowAction,
  resolveWorkflowStepKind,
  resolveWorkflowSignMode,
  resolveWorkflowStepStatus,
} from '@expcat/tigercat-core';
import {
  contactActorFromId,
  findContactUser,
  isApproverSourceLike,
  resolveApprovers,
} from './contacts';
import { ordinalIgnoreCaseKey, trimDotNet } from './import-users';

export type ApprovalLane = 'todo' | 'done' | 'cc' | 'started';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'canceled';
export type ApprovalAction =
  | 'approve'
  | 'reject'
  | 'transfer'
  | 'addsign'
  | 'return'
  | 'cancel'
  | 'withdraw'
  | 'comment'
  | 'request_changes';

export type ApprovalActor = {
  id?: string;
  name?: string;
  status?: string | null;
};

type StepStatus = 'pending' | 'active' | 'approved' | 'rejected' | 'canceled';

export type ApprovalTask = {
  id: string;
  nodeKey: string;
  assignee: ApprovalActor;
  status: string;
  action?: string;
  comment?: string;
  actedAt?: string;
  origin?: string;
};

export type ApprovalHistoryEntry = {
  at: string;
  actorId: string;
  action: string;
  comment?: string;
  nodeKey?: string;
  taskId?: string | null;
};

export type ApprovalStep = {
  key: string;
  title?: string;
  status?: string;
  actor?: ApprovalActor;
  actors?: ApprovalActor[];
  action?: string;
  comment?: string;
  time?: string;
  order?: number;
  children?: ApprovalStep[];
  kind?: string;
  signMode?: string;
  rollbackPoint?: boolean;
  temporary?: boolean;
  returnTarget?: boolean;
  origin?: {
    type?: string;
    position?: string;
    fromNodeKey?: string;
    fromTaskId?: string;
  };
  approverPolicy?: ApproverSource | ApproverSource[];
  pendingAfterAddsign?: {
    assignees: ApprovalActor[];
    signMode?: string;
    comment?: string;
    fromTaskId?: string;
    tempNodeKey?: string;
  };
  tasks?: ApprovalTask[];
  fieldPermissions?: Record<string, string>;
  buttonPolicy?: {
    buttons?: Array<{
      action: string;
      enabled?: boolean;
      label?: string;
      commentRequired?: boolean;
      placement?: string;
    }>;
    addsign?: { positions?: string[] };
    returnResume?: string;
  };
};

export type ApprovalFormField = {
  label: string;
  value: string;
};

export type ApprovalInstance = {
  id: string;
  title: string;
  category: string;
  ticketId?: string | null;
  starter: string;
  assignee: string;
  cc: string[];
  status: ApprovalStatus;
  currentStepKey?: string;
  reason: string;
  amount?: string | null;
  actedBy: string[];
  createdAt: string;
  updatedAt: string;
  steps: ApprovalStep[];
  tasks?: ApprovalTask[];
  history?: ApprovalHistoryEntry[];
  resumeToNodeKey?: string;
  // 最近一次 direct 退回的目标节点，只在适配层使用，不进响应。
  returnTargetKey?: string;
  formValues?: Record<string, unknown>;
};

export type ApprovalListItem = {
  id: string;
  title: string;
  category: string;
  ticketId?: string | null;
  starter: string;
  assignee: string;
  cc: string[];
  status: ApprovalStatus;
  currentStepKey?: string;
  currentStepTitle?: string;
  createdAt: string;
  updatedAt: string;
};

export type ApprovalReturnTarget = {
  key: string;
  title?: string;
  kind?: string;
  actorName?: string;
  status?: string;
};

export type ApprovalDetail = ReturnType<typeof toDetail>;

export type ApprovalMutation =
  | { ok: true; status: number; detail: ApprovalDetail; ticketId?: string | null; ticketStatus?: string | null }
  | { ok: false; status: number; message: string };

export type ApprovalActionBody = {
  action?: string;
  comment?: string;
  transferTo?: string;
  taskId?: string;
  nodeKey?: string;
  position?: string;
  signMode?: string;
  targetNodeKey?: string;
  resume?: string;
  tempNodeKey?: string;
  assignee?: ApprovalActor;
  assignees?: ApprovalActor[];
  addsignTo?: string[];
  formValues?: Record<string, unknown>;
};

const LANES: ApprovalLane[] = ['todo', 'done', 'cc', 'started'];
const ACTIONS: ApprovalAction[] = [
  'approve',
  'reject',
  'transfer',
  'addsign',
  'return',
  'cancel',
  'withdraw',
  'comment',
  'request_changes',
];

const sameUser = (left?: string | null, right?: string | null) => {
  const a = trimDotNet(left ?? '');
  const b = trimDotNet(right ?? '');
  return Boolean(a && b && ordinalIgnoreCaseKey(a) === ordinalIgnoreCaseKey(b));
};

const clamp = (value: string | undefined, max: number, fallback: string) => {
  const next = (value ?? '').trim() || fallback;
  return next.length <= max ? next : next.slice(0, max);
};

const actor = (name: string): ApprovalActor => {
  const next = contactActorFromId(name);
  return { id: String(next.id ?? name), name: next.name ?? name };
};

const asTimelineActor = (item: ApprovalActor): WorkflowTimelineActor => ({
  id: item.id,
  name: item.name,
  status: item.status as StepStatus | undefined,
});

const cloneStep = (step: ApprovalStep): ApprovalStep => ({
  ...step,
  actor: step.actor ? { ...step.actor } : undefined,
  actors: step.actors?.map((item) => ({ ...item })),
  children: step.children?.map(cloneStep),
  tasks: step.tasks?.map((item) => ({ ...item, assignee: { ...item.assignee } })),
  fieldPermissions: step.fieldPermissions ? { ...step.fieldPermissions } : step.fieldPermissions,
  buttonPolicy: step.buttonPolicy
    ? {
        ...step.buttonPolicy,
        buttons: step.buttonPolicy.buttons?.map((button) => ({ ...button })),
        addsign: step.buttonPolicy.addsign ? { ...step.buttonPolicy.addsign } : step.buttonPolicy.addsign,
      }
    : step.buttonPolicy,
  approverPolicy: Array.isArray(step.approverPolicy)
    ? step.approverPolicy.map((source) => ({ ...source }))
    : step.approverPolicy
      ? { ...step.approverPolicy }
      : step.approverPolicy,
  origin: step.origin ? { ...step.origin } : step.origin,
  pendingAfterAddsign: step.pendingAfterAddsign
    ? {
        ...step.pendingAfterAddsign,
        assignees: step.pendingAfterAddsign.assignees.map((item) => ({ ...item, status: item.status ?? null })),
      }
    : step.pendingAfterAddsign,
});

const cloneTask = (task: ApprovalTask): ApprovalTask => ({
  ...task,
  assignee: { ...task.assignee },
});

const cloneInstance = (item: ApprovalInstance): ApprovalInstance => ({
  ...item,
  cc: [...item.cc],
  actedBy: [...item.actedBy],
  steps: item.steps.map(cloneStep),
  tasks: item.tasks?.map(cloneTask),
  history: item.history?.map((entry) => ({ ...entry })),
  formValues: item.formValues ? { ...item.formValues } : item.formValues,
});

const currentStep = (item: ApprovalInstance) =>
  findStepDeep(item.steps, step => step.key === item.currentStepKey) ??
  findStepDeep(item.steps, step => step.status === 'active');

const defaultActionNode = (item: ApprovalInstance, cursor = currentStep(item)) =>
  cursor ?? findStepDeep(item.steps, step => resolveWorkflowStepStatus(step as WorkflowTimelineStep) === 'pending');

const formFields = (item: ApprovalInstance): ApprovalFormField[] => {
  const fields: ApprovalFormField[] = [
    { label: '标题', value: item.title },
    { label: '类型', value: item.category },
    { label: '发起人', value: item.starter },
    { label: '当前处理人', value: item.assignee },
    { label: '说明', value: item.reason },
  ];
  if (item.amount) fields.push({ label: '金额 / 天数', value: item.amount });
  if (item.ticketId) fields.push({ label: '关联工单', value: item.ticketId });
  if (item.cc.length) fields.push({ label: '抄送', value: item.cc.join('、') });
  return fields;
};

function returnTargets(item: ApprovalInstance): ApprovalReturnTarget[] {
  const instance = toWorkflowInstance(item);
  const current = defaultActionNode(item)?.key;
  if (!current || !trimDotNet(current)) return [];
  instance.cursor = { nodeKey: current };
  return getWorkflowReturnCandidates(instance).map(node => {
    const kind = resolveWorkflowStepKind(node);
    const status = resolveWorkflowStepStatus(node);
    const names = resolveWorkflowStepActors(node).map(actor => actor.name).filter(name => name && trimDotNet(name));
    return { key: node.key, title: node.title, kind, status, actorName: names.join('、') || undefined };
  });
}

export function toListItem(item: ApprovalInstance): ApprovalListItem {
  return {
    id: item.id,
    title: item.title,
    category: item.category,
    ticketId: item.ticketId,
    starter: item.starter,
    assignee: item.assignee,
    cc: [...item.cc],
    status: item.status,
    currentStepKey: item.currentStepKey,
    currentStepTitle: currentStep(item)?.title,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

// 详情的 GET、创建和动作回包共用这个出口。默认值只补在 DTO 上，表单字典和存储状态保留原值。
const detailActorDefaults = { id: null, name: null, status: null };
const detailTaskDefaults = { action: null, comment: null, actedAt: null, origin: null };
const detailStepDefaults = {
  title: null, status: null, actor: null, actors: null, action: null, comment: null, time: null,
  order: null, children: null, kind: null, signMode: null, rollbackPoint: false, returnTarget: false,
  temporary: false, origin: null, approverPolicy: null, buttonPolicy: null, fieldPermissions: null,
  advanced: null, tasks: null, pendingAfterAddsign: null,
};
const detailDefaults: Record<string, Record<string, unknown>> = {
  steps: detailStepDefaults, children: detailStepDefaults,
  actor: detailActorDefaults, actors: detailActorDefaults, assignee: detailActorDefaults, assignees: detailActorDefaults,
  tasks: detailTaskDefaults,
  origin: { type: 'addsign', position: null, fromNodeKey: null, fromTaskId: null },
  pendingAfterAddsign: { assignees: [], signMode: null, comment: null, fromTaskId: null, tempNodeKey: null },
  approverPolicy: { actors: null, multiple: null, signMode: null, key: null, level: null, upTo: null },
  buttonPolicy: { buttons: null, addsign: null, returnResume: null },
  buttons: { enabled: true, label: null, commentRequired: null, placement: null },
  addsign: { positions: null },
  advanced: { emptyApprover: null, autoDecide: null, timeout: null, returnResume: null },
  timeout: { action: null, durationLabel: null },
  history: { comment: null, nodeKey: null, taskId: null },
  returnTargets: { title: null, kind: null, actorName: null, status: null },
};

type DetailDto<T> = T extends undefined ? null : T extends object ? { [K in keyof T]: DetailDto<T[K]> } : T;

function detailField<T>(field: string, value: T): DetailDto<T>;
function detailField(field: string, value: unknown): unknown {
  if (Array.isArray(value)) return value.map(entry => detailField(field, entry));
  const defaults = detailDefaults[field];
  if (!value || typeof value !== 'object') return value;
  if (!defaults) return { ...value };
  const dto = { ...defaults };
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== undefined) dto[key] = detailField(key, entry);
  }
  return dto;
}

export function toDetail(item: ApprovalInstance) {
  const listItem = toListItem(item);
  return {
    ...listItem,
    ticketId: item.ticketId ?? null,
    currentStepKey: item.currentStepKey ?? null,
    currentStepTitle: listItem.currentStepTitle ?? null,
    reason: item.reason,
    amount: item.amount ?? null,
    formFields: formFields(item),
    steps: item.steps.map(step => detailField('steps', step)),
    actedBy: [...item.actedBy],
    tasks: item.tasks?.map(task => detailField('tasks', task)) ?? null,
    history: item.history?.map(entry => detailField('history', entry)) ?? null,
    resumeToNodeKey: item.resumeToNodeKey ?? null,
    returnTargets: returnTargets(item).map(target => detailField('returnTargets', target)),
    formValues: buildFormValues(item),
  };
}

const fullButtonPolicy = (): NonNullable<ApprovalStep['buttonPolicy']> => ({
  buttons: [
    { action: 'approve', enabled: true, placement: 'bar' },
    { action: 'reject', enabled: true, placement: 'bar', commentRequired: true },
    { action: 'transfer', enabled: true, placement: 'more' },
    { action: 'addsign', enabled: true, placement: 'more' },
    { action: 'return', enabled: true, placement: 'more', commentRequired: true },
    { action: 'cancel', enabled: true, placement: 'bar' },
    { action: 'comment', enabled: true, placement: 'bar' },
    { action: 'request_changes', enabled: true, placement: 'more', commentRequired: true },
  ],
  addsign: { positions: ['before', 'after'] },
  returnResume: 'resequence',
});

const fieldPerms = (amountEditable: boolean, initiate = false): Record<string, string> => {
  const rest = initiate ? 'editable' : 'readonly';
  return {
    title: rest,
    category: rest,
    reason: rest,
    amount: amountEditable ? 'editable' : rest,
    ticketId: rest,
    starter: 'readonly',
  };
};

const buildFormValues = (item: ApprovalInstance): Record<string, unknown> => ({
  ...(item.formValues ?? {}),
  ...(Array.isArray(item.formValues?.starterPick) && { starterPick: item.formValues.starterPick.join(',') }),
  title: item.title,
  category: item.category,
  starter: item.starter,
  reason: item.reason,
  amount: item.amount ?? item.formValues?.amount ?? '',
  ticketId: item.ticketId ?? item.formValues?.ticketId ?? '',
});

const isFieldEditable = (name: string, step: ApprovalStep | null | undefined, onCursor: boolean) => {
  const mapped = step?.fieldPermissions?.[name];
  if (mapped === 'editable') return true;
  if (mapped === 'readonly' || mapped === 'hidden') return false;
  return onCursor && step?.kind === 'start';
};

function applySubmittedFormValues(
  item: ApprovalInstance,
  submitted: Record<string, unknown> | undefined,
  step: ApprovalStep | null | undefined,
  onCursor: boolean,
) {
  if (!submitted) return;
  item.formValues = { ...(item.formValues ?? {}) };
  for (const [key, value] of Object.entries(submitted)) {
    if (!isFieldEditable(key, step, onCursor)) continue;
    const next = value == null ? '' : String(value);
    item.formValues[key] = next;
    if (key === 'amount') item.amount = next.trim() ? clamp(next, 32, next) : null;
    if (key === 'reason') item.reason = clamp(next, 2000, item.reason);
    if (key === 'title' && next.trim()) item.title = next.slice(0, 120);
    if (key === 'category' && next.trim()) item.category = clamp(next, 40, next);
  }
}

const startStep = (name: string, time: string, order: number): ApprovalStep => ({
  key: 'start',
  title: '提交申请',
  status: 'approved',
  kind: 'start',
  action: 'approve',
  actor: actor(name),
  comment: '请协助处理。',
  time,
  order,
  buttonPolicy: fullButtonPolicy(),
  fieldPermissions: fieldPerms(true, true),
});

const managerActors = (status: string): ApprovalActor[] => [
  { id: 'wang', name: '王经理', status: 'approved' },
  { id: 'li', name: '李总监', status: status === 'approved' ? 'approved' : 'pending' },
];

const managerStep = (
  status: string,
  name: string | null,
  time: string | undefined,
  order: number,
  comment?: string,
): ApprovalStep => ({
  key: 'manager',
  title: '经理审批',
  status,
  kind: 'approve',
  signMode: 'countersign',
  action: status === 'approved' ? 'approve' : undefined,
  actor: actor(name ?? 'admin'),
  actors: managerActors(status),
  approverPolicy: [{ type: 'role', key: 'manager' }],
  buttonPolicy: fullButtonPolicy(),
  fieldPermissions: fieldPerms(false),
  comment,
  time,
  order,
  children: [
    {
      key: 'cc-ops',
      title: '抄送运维',
      status: status === 'approved' ? 'approved' : status,
      kind: 'cc',
      actor: actor('demo'),
      time,
    },
  ],
});

const archiveStep = (status: string, time: string | undefined, order: number, comment?: string): ApprovalStep => ({
  key: 'archive',
  title: '归档',
  status,
  kind: 'approve',
  action: status === 'approved' ? 'approve' : undefined,
  actor: actor('系统'),
  comment,
  time,
  order,
  buttonPolicy: fullButtonPolicy(),
  fieldPermissions: fieldPerms(false),
});

const pendingTicketSteps = (starter: string, assignee: string, time: string): ApprovalStep[] => [
  startStep(starter, time, 1),
  {
    key: 'lead',
    title: '组长审批',
    status: 'active',
    kind: 'approve',
    signMode: 'sequential',
    actor: actor(assignee),
    approverPolicy: [{ type: 'fixed', actors: [{ id: assignee, name: findContactUser(assignee)?.name ?? assignee }] }],
    buttonPolicy: fullButtonPolicy(),
    fieldPermissions: fieldPerms(false),
    order: 2,
  },
  managerStep('pending', null, undefined, 3),
  archiveStep('pending', undefined, 4),
];

const seedTasksForNode = (node: ApprovalStep, origin: WorkflowTask['origin'] = 'definition'): ApprovalTask[] => {
  const actors = node.actors && node.actors.length > 0 ? node.actors : node.actor ? [node.actor] : [];
  const signMode = node.signMode ?? 'sequential';
  return actors.map((item, index) => ({
    id: `${node.key}:${item.id ?? index}`,
    nodeKey: node.key,
    assignee: { ...item },
    status: signMode === 'sequential' && index === 0 ? 'active' : 'pending',
    origin,
  }));
};

const countersignPendingSteps = (starter: string, actors: ApprovalActor[], time: string): ApprovalStep[] => [
  startStep(starter, time, 1),
  {
    key: 'countersign',
    title: '会签审批',
    status: 'active',
    kind: 'approve',
    signMode: 'countersign',
    actor: actors[0],
    actors,
    approverPolicy: [{ type: 'fixed', actors: actors.map((item) => ({ id: String(item.id), name: item.name })) }],
    buttonPolicy: fullButtonPolicy(),
    fieldPermissions: fieldPerms(false),
    order: 2,
  },
];

export function seedApprovals(): ApprovalInstance[] {
  const countersignActors: ApprovalActor[] = [
    { id: 'admin', name: '管理员', status: 'approved' },
    { id: 'demo', name: '演示用户', status: 'pending' },
    { id: 'wang', name: '王经理', status: 'pending' },
  ];
  const countersignSteps = countersignPendingSteps('admin', countersignActors, '2026-09-10 09:00');
  const countersignNode = countersignSteps.find((step) => step.key === 'countersign')!;
  const countersignTasks = seedTasksForNode(countersignNode);
  countersignTasks[0] = {
    ...countersignTasks[0]!,
    status: 'approved',
    action: 'approve',
    actedAt: '2026-09-10 09:00',
    comment: '先签一票',
  };

  return [
    {
      id: 'AP-1001',
      title: '工单升级：导出报表偶发 500',
      category: '工单',
      ticketId: 'TK-2048',
      starter: 'admin',
      assignee: 'admin',
      cc: ['demo'],
      status: 'pending',
      currentStepKey: 'lead',
      reason: '数据分析页导出近 90 天报表约 1/5 概率 500，申请升级处理。',
      actedBy: [],
      createdAt: '2026-06-28 10:24',
      updatedAt: '2026-06-29 09:02',
      steps: pendingTicketSteps('admin', 'admin', '2026-06-28 10:24'),
    },
    {
      id: 'AP-1002',
      title: '工单结案：登录后跳回登录页',
      category: '工单',
      ticketId: 'TK-2041',
      starter: 'admin',
      assignee: 'admin',
      cc: ['demo'],
      status: 'approved',
      currentStepKey: 'archive',
      reason: 'token 续期已修复，申请归档。',
      actedBy: ['admin'],
      createdAt: '2026-06-25 08:12',
      updatedAt: '2026-06-26 17:50',
      steps: [
        startStep('admin', '2026-06-25 08:12', 1),
        {
          key: 'lead',
          title: '组长审批',
          status: 'approved',
          kind: 'approve',
          signMode: 'sequential',
          action: 'approve',
          actor: actor('admin'),
          buttonPolicy: fullButtonPolicy(),
          fieldPermissions: fieldPerms(false),
          comment: '已核实续期问题。',
          time: '2026-06-26 17:40',
          order: 2,
        },
        managerStep('approved', 'admin', '2026-06-26 17:50', 3, '同意归档。'),
        archiveStep('approved', '2026-06-26 17:50', 4, '工单已归档。'),
      ],
    },
    {
      id: 'AP-1003',
      title: '请假：周五下午调休',
      category: '请假',
      starter: 'demo',
      assignee: 'demo',
      cc: ['admin'],
      status: 'pending',
      currentStepKey: 'lead',
      reason: '周五下午处理个人事务，调休 0.5 天。',
      amount: '0.5 天',
      actedBy: [],
      createdAt: '2026-06-27 11:00',
      updatedAt: '2026-06-27 11:00',
      steps: [
        startStep('demo', '2026-06-27 11:00', 1),
        {
          key: 'lead',
          title: '直属审批',
          status: 'active',
          kind: 'approve',
          signMode: 'sequential',
          actor: actor('demo'),
          buttonPolicy: fullButtonPolicy(),
          fieldPermissions: fieldPerms(false),
          order: 2,
        },
        {
          key: 'hr',
          title: '人事备案',
          status: 'pending',
          kind: 'cc',
          actor: actor('admin'),
          order: 3,
          children: [
            { key: 'cc-hr', title: '抄送人事', status: 'pending', kind: 'cc', actor: actor('admin') },
          ],
        },
      ],
    },
    {
      id: 'AP-1004',
      title: '报销：线上会议软件年费',
      category: '报销',
      starter: 'admin',
      assignee: 'demo',
      cc: ['demo'],
      status: 'pending',
      currentStepKey: 'lead',
      reason: '协作会议软件续费，请财务审核。',
      amount: '1280',
      actedBy: [],
      createdAt: '2026-06-27 16:40',
      updatedAt: '2026-06-28 09:15',
      steps: [
        startStep('admin', '2026-06-27 16:40', 1),
        {
          key: 'lead',
          title: '直属审批',
          status: 'active',
          kind: 'approve',
          signMode: 'sequential',
          actor: actor('demo'),
          buttonPolicy: fullButtonPolicy(),
          fieldPermissions: fieldPerms(false),
          order: 2,
        },
        {
          key: 'finance',
          title: '财务审核',
          status: 'pending',
          kind: 'approve',
          signMode: 'orsign',
          actor: actor('admin'),
          buttonPolicy: fullButtonPolicy(),
          fieldPermissions: fieldPerms(true),
          order: 3,
          children: [
            { key: 'cc-finance', title: '抄送财务', status: 'pending', kind: 'cc', actor: actor('demo') },
          ],
        },
        { key: 'condition', title: '金额大于 1000 需加签', status: 'pending', kind: 'condition', order: 4 },
      ],
    },
    {
      id: 'AP-1005',
      title: '工单升级：按部门筛选用户',
      category: '工单',
      ticketId: 'TK-2050',
      starter: 'admin',
      assignee: 'admin',
      cc: ['admin'],
      status: 'rejected',
      currentStepKey: 'lead',
      reason: '用户列表增加部门筛选，申请排期。',
      actedBy: ['admin'],
      createdAt: '2026-06-27 16:40',
      updatedAt: '2026-06-28 09:15',
      steps: [
        startStep('admin', '2026-06-27 16:40', 1),
        {
          key: 'lead',
          title: '组长审批',
          status: 'rejected',
          kind: 'approve',
          signMode: 'sequential',
          action: 'reject',
          actor: actor('admin'),
          buttonPolicy: fullButtonPolicy(),
          fieldPermissions: fieldPerms(false),
          comment: '本迭代不做，先记需求池。',
          time: '2026-06-28 09:15',
          rollbackPoint: true,
          order: 2,
        },
        managerStep('pending', null, undefined, 3),
        archiveStep('pending', undefined, 4),
      ],
    },
    {
      id: 'AP-1006',
      title: '会签演示：采购权限开通 1/3',
      category: '采购',
      starter: 'admin',
      assignee: 'demo',
      cc: ['fang'],
      status: 'pending',
      currentStepKey: 'countersign',
      reason: '按人会签演示：管理员已同意，待 demo / 王经理。',
      amount: '8600',
      actedBy: ['admin'],
      createdAt: '2026-09-10 09:00',
      updatedAt: '2026-09-10 09:00',
      steps: countersignSteps,
      tasks: countersignTasks,
      history: [
        {
          at: '2026-09-10 09:00',
          actorId: 'admin',
          action: 'approve',
          comment: '先签一票',
          nodeKey: 'countersign',
          taskId: countersignTasks[0]?.id,
        },
      ],
      formValues: { amount: '8600', reason: '按人会签演示：管理员已同意，待 demo / 王经理。' },
    },
    seedFinancePurchaseDemo(),
  ];
}

function seedFinancePurchaseDemo(): ApprovalInstance {
  const submit = '2026-09-10 10:00';
  const managerDone = '2026-09-10 10:20';
  const financeActors: ApprovalActor[] = [
    { id: 'chen', name: '陈财务', status: 'pending' },
    { id: 'zhao', name: '赵主管', status: 'pending' },
  ];
  const finance: ApprovalStep = {
    key: 'finance',
    title: '财务会签',
    status: 'active',
    kind: 'approve',
    signMode: 'countersign',
    actor: financeActors[0],
    actors: financeActors,
    approverPolicy: [{ type: 'group', key: 'finance' }],
    buttonPolicy: fullButtonPolicy(),
    fieldPermissions: { ...fieldPerms(true), ticketId: 'hidden' },
    order: 3,
  };
  const tasks = seedTasksForNode(finance).map((task) => ({ ...task, status: 'active' }));
  return {
    id: 'AP-1007',
    title: '采购：显示器与扩展坞',
    category: '采购',
    starter: 'admin',
    assignee: 'chen',
    cc: ['fang'],
    status: 'pending',
    currentStepKey: 'finance',
    reason: '金额字段仅财务节点可编。经理已过，待陈财务 / 赵主管会签。',
    amount: '4800',
    actedBy: ['admin', 'wang'],
    createdAt: submit,
    updatedAt: managerDone,
    steps: [
      startStep('admin', submit, 1),
      {
        key: 'manager',
        title: '经理或签',
        status: 'approved',
        kind: 'approve',
        signMode: 'orsign',
        action: 'approve',
        actor: actor('wang'),
        actors: [actor('wang'), actor('li')],
        approverPolicy: [{ type: 'role', key: 'manager' }],
        buttonPolicy: fullButtonPolicy(),
        fieldPermissions: fieldPerms(false),
        comment: '规格可以，交给财务。',
        time: managerDone,
        order: 2,
      },
      finance,
      {
        key: 'cc-hr',
        title: '抄送人事',
        status: 'pending',
        kind: 'cc',
        actor: actor('fang'),
        order: 4,
      },
      archiveStep('pending', undefined, 5),
    ],
    tasks,
    history: [
      { at: submit, actorId: 'admin', action: 'approve', comment: '提交申请', nodeKey: 'start' },
      { at: managerDone, actorId: 'wang', action: 'approve', comment: '规格可以，交给财务。', nodeKey: 'manager' },
    ],
    formValues: {
      amount: '4800',
      reason: '金额字段仅财务节点可编。经理已过，待陈财务 / 赵主管会签。',
    },
  };
}

const inTodo = (item: ApprovalInstance, username: string) => {
  if (item.status !== 'pending') return false;
  if (item.tasks) {
    return item.tasks.some(
      (task) =>
        (task.status === 'pending' || task.status === 'active') &&
        (sameUser(task.assignee.id, username) || sameUser(task.assignee.name, username)),
    );
  }
  return sameUser(item.assignee, username);
};

export function listApprovals(
  items: ApprovalInstance[],
  username: string,
  lane: string | null,
  keyword: string | null,
): { error?: string; items: ApprovalListItem[] } {
  const normalized = (lane ?? 'todo').trim().toLowerCase();
  if (!LANES.includes(normalized as ApprovalLane)) {
    return { error: '无效的审批列表类型', items: [] };
  }

  let next = items.filter((item) => {
    if (normalized === 'todo') return inTodo(item, username);
    if (normalized === 'done') return item.actedBy.some((actorName) => sameUser(actorName, username));
    if (normalized === 'cc') return item.cc.some((actorName) => sameUser(actorName, username));
    return sameUser(item.starter, username);
  });

  const kw = keyword?.trim().toLowerCase();
  if (kw) {
    next = next.filter((item) =>
      `${item.title} ${item.id} ${item.starter} ${item.assignee} ${item.ticketId ?? ''}`.toLowerCase().includes(kw),
    );
  }

  next = [...next].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id));
  return { items: next.map(toListItem) };
}

export function getApproval(items: ApprovalInstance[], id: string): ApprovalDetail | null {
  const item = items.find((entry) => entry.id.toLowerCase() === id.toLowerCase());
  return item ? toDetail(item) : null;
}

const remember = (item: ApprovalInstance, username: string) => {
  if (!item.actedBy.some((actorName) => sameUser(actorName, username))) {
    item.actedBy = [...item.actedBy, username];
  }
};

const TICKET_STATUS_RANK: Record<string, number> = {
  open: 0,
  accepted: 1,
  progress: 2,
  resolved: 3,
  closed: 3,
};

export function shouldAdvanceTicketStatus(current: string, next: string): boolean {
  if (current === next) return false;
  return (TICKET_STATUS_RANK[next] ?? -1) > (TICKET_STATUS_RANK[current] ?? -1);
}

const ticketStatusFor = (item: ApprovalInstance, action: ApprovalAction): string | null => {
  if (!item.ticketId) return null;
  if (
    action === 'transfer' ||
    action === 'comment' ||
    action === 'addsign' ||
    action === 'return' ||
    action === 'cancel' ||
    action === 'withdraw' ||
    action === 'request_changes'
  ) {
    return null;
  }
  if (item.status === 'approved') return 'resolved';
  if (item.status === 'rejected') return 'closed';
  if (item.status === 'pending') {
    return item.currentStepKey === 'lead' || item.currentStepKey === 'start' ? 'accepted' : 'progress';
  }
  return null;
};

function toWorkflowInstance(item: ApprovalInstance): WorkflowInstance {
  const inst: WorkflowInstance = {
    id: item.id,
    status: item.status === 'pending' ? 'active' : item.status,
    steps: item.steps as WorkflowTimelineStep[],
    cursor: item.currentStepKey ? { nodeKey: item.currentStepKey } : undefined,
    history: item.history as WorkflowHistoryEntry[] | undefined,
    formValues: item.formValues,
    starter: { id: item.starter, name: item.starter },
    resumeToNodeKey: item.resumeToNodeKey,
  };
  if (item.tasks) inst.tasks = item.tasks as WorkflowTask[];
  return inst;
}

function actorIdOf(value?: ApprovalActor | WorkflowTimelineActor | null): string | undefined {
  if (!value) return undefined;
  if (value.id != null && trimDotNet(String(value.id))) return String(value.id);
  if (value.name && trimDotNet(value.name)) return value.name;
  return undefined;
}

const actorStatusPriority = { rejected: 4, approved: 3, canceled: 2, active: 1, pending: 1, blocked: 0 };

// 先按节点和持票人汇总原始票，再把结果写入名单中该人的每一项。
function syncActorStatuses(
  step: ApprovalStep,
  tasks: (ApprovalTask | WorkflowTask)[],
  approvedTaskId?: string,
  replaceActors?: () => void,
) {
  const nodeTasks = tasks.filter(entry => entry.nodeKey === step.key);
  if (!nodeTasks.length) return;
  const statusOf = (entry: ApprovalTask | WorkflowTask) => {
    if (entry.id === approvedTaskId) return 'approved';
    return entry.status === 'blocked' || isWorkflowTimelineStepStatus(entry.status) ? entry.status : 'pending';
  };
  const byActor = new Map<string, StepStatus | 'blocked'>();
  for (const entry of nodeTasks) {
    const id = actorIdOf(entry.assignee);
    if (!id) continue;
    const status = statusOf(entry);
    const key = ordinalIgnoreCaseKey(id);
    const previous = byActor.get(key);
    if (!previous || actorStatusPriority[status] > actorStatusPriority[previous]) {
      byActor.set(key, status);
    }
  }
  const statusFor = (actor: ApprovalActor) => {
    const status = byActor.get(ordinalIgnoreCaseKey(actorIdOf(actor) ?? ''));
    return status === 'active' || status === 'blocked' ? 'pending' : status;
  };
  replaceActors?.();
  for (const actor of step.actors ?? []) {
    const status = statusFor(actor);
    if (status) actor.status = status;
  }
  if (step.actor) {
    const status = statusFor(step.actor);
    if (status) step.actor.status = status;
    else if (step.status !== 'rejected') {
      const first = statusOf(nodeTasks[0]);
      step.actor.status = first === 'blocked' ? 'pending' : first;
    }
  }
}

function deriveAssignee(item: ApprovalInstance): string {
  if (item.tasks) {
    for (const task of item.tasks) {
      const id = isOpen(task) && actorIdOf(task.assignee);
      if (id) return id;
    }
  }
  const current = currentStep(item);
  return actorIdOf(current?.actor) ?? current?.actors?.map((actor) => actorIdOf(actor)).find(Boolean) ?? item.assignee;
}

function applyReduced(item: ApprovalInstance, next: WorkflowInstance) {
  item.steps = next.steps as ApprovalStep[];
  item.tasks = next.tasks as ApprovalTask[] | undefined;
  item.history = next.history as ApprovalHistoryEntry[] | undefined;
  item.currentStepKey = next.cursor?.nodeKey;
  item.resumeToNodeKey = next.resumeToNodeKey;
  item.status = next.status === 'active' || next.status === 'pending' ? 'pending' : ((next.status as ApprovalStatus) ?? item.status);
}

const withoutStep = (steps: ApprovalStep[], key: string): ApprovalStep[] =>
  steps
    .filter((step) => step.key !== key)
    .map((step) => (step.children ? { ...step, children: withoutStep(step.children, key) } : step));

// 库在后加签时只统计 pending、active 的任务，不看被前加签暂停的任务。原节点还有普通待办时，库把
// 游标写回原节点；只剩被暂停的任务时，库提前把原节点置为 approved 并开启后加签。这里统一改回等待：
// 后加签记入 pendingAfterAddsign，原节点保持 active，等暂停的任务完成后由库的 completeNode 开启；
// 前加签节点还在进行中时，游标留在前加签节点。
function holdAddsignAfter(
  item: ApprovalInstance,
  before: WorkflowInstance,
  nodeKey: string,
  tempNodeKey: string | undefined,
  comment: string | undefined,
) {
  const node = findWorkflowStepByKey(item.steps as WorkflowTimelineStep[], nodeKey);
  if (!node) return;
  const paused = (item.tasks ?? []).some((task) => task.nodeKey === nodeKey && task.status === 'blocked');
  if (!paused) return;

  if (resolveWorkflowStepStatus(node) === 'approved') {
    // 库已提前结束原节点并生成了临时节点：撤掉临时节点，改回等待。
    const temp = findWorkflowStepByKey(item.steps as WorkflowTimelineStep[], item.currentStepKey);
    if (!temp?.temporary || temp.origin?.position !== 'after' || temp.origin.fromNodeKey !== nodeKey) return;
    const previous = findWorkflowStepByKey(before.steps, nodeKey);
    node.status = 'active';
    node.action = previous?.action;
    node.comment = previous?.comment;
    node.pendingAfterAddsign = {
      // 只记加签对象。临时节点演员的 status 是展示用的，库自己的等待分支不带。
      assignees: (temp.actors ?? []).map(({ status, ...actor }) => actor),
      signMode: temp.signMode,
      comment,
      fromTaskId: temp.origin.fromTaskId,
      tempNodeKey,
    };
    item.steps = withoutStep(item.steps, temp.key);
    item.tasks = item.tasks?.filter((task) => task.nodeKey !== temp.key);
  }

  const cursorKey = before.cursor?.nodeKey;
  const cursor = findWorkflowStepByKey(item.steps as WorkflowTimelineStep[], cursorKey);
  item.currentStepKey = cursor && resolveWorkflowStepStatus(cursor) === 'active' ? cursorKey : nodeKey;
}

const isAddsign = (step: Pick<ApprovalStep, 'temporary' | 'origin'>) =>
  step.temporary === true && step.origin?.type === 'addsign';

const isBeforeAddsign = (step: Pick<ApprovalStep, 'temporary' | 'origin'>) =>
  isAddsign(step) && step.origin?.position === 'before';

// 加签节点挂在 fromNodeKey 上，或挂在 fromNodeKey 派生的、follow 认可的加签节点上。沿 origin 逐层向上找，
// 不限层数；或签节点本身是前加签时以它为起点，不会越过它。
function isAddsignDerivedFrom(
  item: ApprovalInstance,
  step: Pick<ApprovalStep, 'temporary' | 'origin'>,
  fromNodeKey: string,
  follow: (step: Pick<ApprovalStep, 'temporary' | 'origin'>) => boolean,
): boolean {
  let current: Pick<ApprovalStep, 'temporary' | 'origin'> | undefined = step;
  while (current && follow(current)) {
    if (current.origin?.fromNodeKey === fromNodeKey) return true;
    current = findWorkflowStepByKey(item.steps as WorkflowTimelineStep[], current.origin?.fromNodeKey);
  }
  return false;
}

// 深度优先（先父后子）找到第一个满足条件的节点。
function findStepDeep(steps: ApprovalStep[], match: (step: ApprovalStep) => boolean): ApprovalStep | undefined {
  for (const step of steps) {
    if (match(step)) return step;
    const nested = step.children ? findStepDeep(step.children, match) : undefined;
    if (nested) return nested;
  }
  return undefined;
}

// 深度优先（先父后子）铺平步骤，顺序与 .NET 的 Flatten 一致。
function flattenSteps<T extends { children?: T[] }>(steps: T[]): T[] {
  return steps.flatMap((step) => [step, ...(step.children ? flattenSteps(step.children) : [])]);
}

// 把常规推进的输入整理成 .NET 的深度优先顺序，让库继续负责开启任务、自动决定和加签。
// 条件与 end 是透明分组。归约后按原树还原层级，新增的加签插在来源节点旁边。
function reduceApproval(before: WorkflowInstance, runtime: WorkflowRuntimeAction, node: WorkflowTimelineStep) {
  const operator = String(runtime.actorId);
  const actors = resolveWorkflowStepActors(node);
  // 所有权已按 SameActor 校验。这里仅检查原始 ID 能否通过 Core 的精确比较。
  const adaptActors = !before.tasks && runtime.action !== 'cancel' && !actors.some(entry => entry.id === operator);
  const input = { ...before };
  if (runtime.action === 'cancel') input.starter = { ...input.starter, id: operator };
  const nameOnlyTask = ['approve', 'reject', 'transfer', 'addsign'].includes(runtime.action)
    ? before.tasks?.find(entry => entry.id === runtime.taskId && !trimDotNet(String(entry.assignee.id ?? '')))
    : undefined;
  if (input.tasks && nameOnlyTask) {
    // .NET 已按姓名选中这张票。归约时补上 ID；转交保留新处理人，其他动作恢复原处理人。
    input.tasks = input.tasks.map(entry => entry === nameOnlyTask
      ? { ...entry, assignee: { ...entry.assignee, id: operator } }
      : entry);
  }
  const advances = runtime.action === 'approve' || runtime.action === 'return' || runtime.action === 'request_changes';
  // 自动完成的前加签也会读取来源票。Core 归约时统一把纯空白当作缺失，随后还原原值。
  const blankOrigins = advances ? flattenSteps(before.steps).filter(step =>
    isBeforeAddsign(step) && step.origin?.fromTaskId && !trimDotNet(step.origin.fromTaskId)) : [];
  // .NET 的按钮 enabled 只控制展示。参数、意见和所有权已经校验，通过归约后还原定义。
  const buttons = node.buttonPolicy?.buttons;
  const adaptButton = buttons?.length && !buttons.some(button => button.action === runtime.action && button.enabled !== false);
  if (adaptActors || adaptButton || blankOrigins.length) {
    input.steps = (before.steps as ApprovalStep[]).map(cloneStep) as WorkflowTimelineStep[];
    const gate = findWorkflowStepByKey(input.steps, node.key)!;
    if (adaptActors) gate.actors = [{ id: operator }, ...actors.slice(1)];
    if (adaptButton) gate.buttonPolicy = { ...node.buttonPolicy, buttons: [{ action: runtime.action, enabled: true, commentRequired: false }] };
    for (const step of blankOrigins) {
      findWorkflowStepByKey(input.steps, step.key)!.origin = { ...step.origin!, fromTaskId: undefined };
    }
  }

  const skip = (step: WorkflowTimelineStep) => step.key !== node.key && (step.kind === 'condition' || step.kind === 'end');
  const linear = advances && input.steps.some(step => step.children?.length || skip(step));
  if (linear) {
    // Core 沿同级找后继，退回时却按深度优先重置区间。把跳过的节点挂在前一节点下，
    // 既让后继选择略过它们，又保留原键、类型和重置顺序（end 要重置，condition 不重置）。
    const sequence: WorkflowTimelineStep[] = [];
    for (const step of flattenSteps(input.steps)) {
      const entry = { ...step, children: undefined };
      const previous = sequence[sequence.length - 1];
      if (previous && skip(entry)) (previous.children ??= []).push(entry);
      else sequence.push(entry);
    }
    input.steps = sequence;
  }
  const next = reduceWorkflowAction(input, runtime);
  if (next === input) return before;
  if (nameOnlyTask && runtime.action !== 'transfer') {
    const updated = next.tasks?.find(entry => entry.id === nameOnlyTask.id);
    if (updated) updated.assignee = nameOnlyTask.assignee;
  }
  if (linear) {
    const byKey = new Map(flattenSteps(next.steps).map(step => [step.key, step]));
    const originalKeys = new Set(input.steps.map(step => step.key));
    const added = next.steps.find(step => !originalKeys.has(step.key));
    const restore = (steps: WorkflowTimelineStep[]): WorkflowTimelineStep[] => steps.flatMap(step => {
      const updated = byKey.get(step.key)!;
      const restored = { ...updated, children: step.children && restore(step.children) };
      // 自动推进也可能开启先前暂存的后加签。
      return added?.origin?.fromNodeKey === step.key ? [restored, added] : [restored];
    });
    next.steps = restore(before.steps);
  }
  if (adaptActors || adaptButton || blankOrigins.length) {
    const updated = findWorkflowStepByKey(next.steps, node.key)!;
    if (adaptActors) updated.actors = node.actors;
    if (adaptButton) updated.buttonPolicy = node.buttonPolicy;
    for (const step of blankOrigins) findWorkflowStepByKey(next.steps, step.key)!.origin = step.origin;
  }
  return next;
}

// 退回点作废后，退回目标还在等处理时，默认游标停在它当前等待的位置上，直到它走完。
// 期间对其他节点的操作照常生效，只是不接管游标。退回点还有效时（direct 退回生效期间）不做调整。
function parkOnReturnTarget(item: ApprovalInstance, preferredKey: string | undefined) {
  if (!item.returnTargetKey || item.resumeToNodeKey || item.status !== 'pending') return;
  const parkKey = waitingSpotKey(item, item.returnTargetKey, preferredKey);
  if (!parkKey) {
    // 退回目标已经走完，或者上面没有待处理的待办。
    item.returnTargetKey = undefined;
    return;
  }
  item.currentStepKey = parkKey;
}

const isOpen = (task: Pick<ApprovalTask, 'status'>) => task.status === 'pending' || task.status === 'active';

// 与库的待办校验一致（库没有导出）：待办未完成，依次节点上还要轮到本人、没有人被前加签暂停。
// 停在这种节点上的人不带 nodeKey 就能处理待办。
function hasActionableTask(item: ApprovalInstance, step: Pick<ApprovalStep, 'key' | 'signMode'>, taskId?: string): boolean {
  const tasks = (item.tasks ?? []).filter((task) => task.nodeKey === step.key);
  return tasks.some((task) => {
    if ((taskId !== undefined && task.id !== taskId) || !isOpen(task)) return false;
    if (resolveWorkflowSignMode(step as WorkflowTimelineStep) !== 'sequential') return true;
    if (task.status === 'active') return true;
    const waiting = tasks.filter((entry) => isOpen(entry) || entry.status === 'blocked');
    if (waiting.some((entry) => entry.status === 'blocked')) return false;
    const open = waiting.filter(isOpen);
    const active = open.find((entry) => entry.status === 'active') ?? open[0];
    return active?.id === task.id;
  });
}

// 退回目标当前等待的位置，停在这里的人不带 nodeKey 就能处理待办。退回目标自己有能处理的待办时就是它本身，
// 否则是挂在它上面的加签节点（含多层，前加签和后加签都算）里正在进行的这样的节点：
// 首选键所在的节点是其中之一时保持不动，否则取扁平顺序上第一个。找不到时返回 undefined。
function waitingSpotKey(
  item: ApprovalInstance,
  targetKey: string | undefined,
  preferredKey: string | undefined,
): string | undefined {
  const target = targetKey ? findWorkflowStepByKey(item.steps as WorkflowTimelineStep[], targetKey) : undefined;
  if (!target || (resolveWorkflowStepStatus(target) !== 'active' && resolveWorkflowStepStatus(target) !== 'pending')) {
    return undefined;
  }
  const isWaitingSpot = (step: Pick<ApprovalStep, 'key' | 'status' | 'temporary' | 'origin' | 'signMode'>) =>
    step.status === 'active' &&
    hasActionableTask(item, step) &&
    (step.key === target.key || isAddsignDerivedFrom(item, step, target.key, isAddsign));
  if (isWaitingSpot(target)) return target.key;
  const preferred = preferredKey ? findWorkflowStepByKey(item.steps as WorkflowTimelineStep[], preferredKey) : undefined;
  if (preferred && isWaitingSpot(preferred)) return preferred.key;
  return findStepDeep(item.steps, isWaitingSpot)?.key;
}

// 库只取消直接挂在原节点上的前加签，挂在前加签节点上的多层前加签也要取消。
// 被取消的节点上有 direct 退回点时，退回点一并作废。库的 completeNode 可能已消费它并重新进入该节点，
// 这里撤掉重进：节点和待办保持取消，游标按与 .NET 相同的规则落下。退回目标还在等处理时停在它当前的等待位置，
// 返回 true；否则去掉退回点重新归约，按没有退回点时的顺序推进。
function cancelStaleBeforeAddsigns(
  item: ApprovalInstance,
  before: WorkflowInstance,
  gate: WorkflowTimelineStep,
  runtime: WorkflowRuntimeAction,
): boolean {
  const fromNodeKey = gate.key;
  const cancelDerived = () => {
    const visit = (steps: ApprovalStep[]) => {
      for (const step of steps) {
        if (isAddsignDerivedFrom(item, step, fromNodeKey, isBeforeAddsign) &&
            (step.status === 'active' || step.status === 'pending' || step.status === 'canceled')) {
          step.status = 'canceled';
          for (const task of item.tasks ?? []) {
            if (task.nodeKey === step.key && (task.status === 'pending' || task.status === 'active' || task.status === 'blocked')) {
              task.status = 'canceled';
            }
          }
          if (item.tasks) syncActorStatuses(step, item.tasks);
        }
        if (step.children) visit(step.children);
      }
    };
    visit(item.steps);
  };
  cancelDerived();

  // 库的 completeNode 在补正之前已消费退回点并重新进入该节点；直接挂在原节点上的那一层则已由库取消。
  // 按结果判断：退回点指向的节点是本次取消的派生前加签时，撤掉重进。
  const resumeKey = before.resumeToNodeKey;
  const resumeNode = resumeKey ? findWorkflowStepByKey(item.steps as WorkflowTimelineStep[], resumeKey) : undefined;
  if (!resumeNode || resumeNode.status !== 'canceled' || !isAddsignDerivedFrom(item, resumeNode, fromNodeKey, isBeforeAddsign)) {
    return false;
  }

  // 退回目标还在等处理：停在它当前等待的位置，别的活动节点不接管游标，也不往后推进。
  const parkKey = waitingSpotKey(item, item.returnTargetKey, before.cursor?.nodeKey);
  if (!parkKey) {
    // 退回目标已经走完或本次一并取消：退回点保持关闭。库写入的游标是它重进的失效退回点，不能用，
    // 去掉退回点重新归约一次，按没有退回点时的顺序推进。.NET 的 CompleteNode 在这里照常开启后继，剩下的
    // 嵌套抄送也走完：这里不收尾，库遇不到下一个节点时只把游标留在本次通过的节点上、实例仍是 pending，
    // 由调用处检查剩余待办并落终态。
    item.returnTargetKey = undefined;
    applyReduced(item, reduceApproval({ ...before, resumeToNodeKey: undefined }, runtime, gate));
    cancelDerived();
    return false;
  }

  // 库重进时按 return 重建了该节点的待办，并改写了节点演员的状态。换回动作前的记录，未完成的待办置为 canceled，
  // 已通过的保持原值。其余节点的待办取库处理后的结果，先后顺序不变。
  const previous = findWorkflowStepByKey(before.steps, resumeKey);
  if (previous?.actors) resumeNode.actors = previous.actors.map((actor) => ({ ...actor }));
  if (previous?.actor) resumeNode.actor = { ...previous.actor };
  const previousTasks = before.tasks as ApprovalTask[] | undefined;
  if (previousTasks) {
    const currentById = new Map((item.tasks ?? []).map((task) => [task.id, task]));
    item.tasks = previousTasks.map((task) => {
      if (task.nodeKey !== resumeKey) return currentById.get(task.id) ?? task;
      return task.status === 'pending' || task.status === 'active' || task.status === 'blocked'
        ? { ...task, status: 'canceled' }
        : task;
    });
    syncActorStatuses(resumeNode as ApprovalStep, item.tasks);
  }
  item.resumeToNodeKey = undefined;
  item.currentStepKey = parkKey;
  return true;
}

function resolveActionAssignees(body: ApprovalActionBody): WorkflowTimelineActor[] {
  if (body.assignees && body.assignees.length > 0) {
    return body.assignees.map((item) => asTimelineActor(contactActorFromId(String(item.id ?? item.name ?? '')) as ApprovalActor));
  }
  return (body.addsignTo ?? []).map(id => trimDotNet(id ?? '')).filter(Boolean).map(id => asTimelineActor(actor(id)));
}

export function createApproval(
  items: ApprovalInstance[],
  nextNumber: number,
  username: string,
  body: {
    title?: string;
    category?: string;
    reason?: string;
    amount?: string;
    ticketId?: string;
    assignee?: string;
    cc?: string[];
    useTasks?: boolean;
    template?: string;
    starterPick?: string[];
  },
  now: string,
): { error?: string; nextNumber: number; detail?: ApprovalDetail } {
  const title = (body.title ?? '').trim();
  if (!title) return { error: '审批标题不能为空', nextNumber };
  const starter = username.trim() || 'unknown';
  const assignee = clamp(body.assignee, 40, 'admin');
  const template = (body.template ?? 'ticket').trim().toLowerCase();
  const useTasks = body.useTasks === true || template === 'countersign';
  const starterPick = (body.starterPick ?? []).map(item => trimDotNet(item ?? '')).filter(Boolean);
  const formValues: Record<string, unknown> = {};
  if (starterPick.length) formValues.starterPick = starterPick.join(',');
  if (body.amount?.trim()) formValues.amount = body.amount.trim();

  let steps = pendingTicketSteps(starter, assignee, now);
  let tasks: ApprovalTask[] | undefined;
  let currentStepKey = 'lead';
  let resolvedAssignee = assignee;

  if (template === 'countersign') {
    const names = starterPick.length >= 2 ? starterPick : ['admin', 'demo', 'wang'];
    const actors = names.map((name) => actor(name));
    steps = countersignPendingSteps(starter, actors, now);
    const node = steps.find((step) => step.key === 'countersign')!;
    tasks = useTasks ? seedTasksForNode(node) : undefined;
    currentStepKey = 'countersign';
    resolvedAssignee = String(actors[0]?.id ?? assignee);
  } else if (useTasks) {
    const lead = steps.find((step) => step.key === 'lead')!;
    tasks = seedTasksForNode(lead);
  }

  const instance: ApprovalInstance = {
    id: `AP-${nextNumber}`,
    title: title.slice(0, 120),
    category: clamp(body.category, 40, '工单'),
    ticketId: body.ticketId?.trim() || null,
    starter,
    assignee: resolvedAssignee,
    cc: [...new Set((body.cc ?? []).map((item) => clamp(item, 40, item)).filter(Boolean))],
    status: 'pending',
    currentStepKey,
    reason: clamp(body.reason, 2000, '（无说明）'),
    amount: body.amount?.trim() ? clamp(body.amount, 32, '') : null,
    actedBy: [],
    createdAt: now,
    updatedAt: now,
    steps,
    tasks,
    history: [{ at: now, actorId: starter, action: 'approve', comment: '提交申请', nodeKey: 'start' }],
    formValues: Object.keys(formValues).length ? formValues : undefined,
  };
  items.unshift(instance);
  return { nextNumber: nextNumber + 1, detail: toDetail(instance) };
}

export function applyApprovalAction(
  items: ApprovalInstance[],
  id: string,
  username: string,
  body: ApprovalActionBody,
  now: string,
): ApprovalMutation {
  const raw = trimDotNet(body?.action ?? '').toLowerCase() as ApprovalAction;
  const action = raw === 'withdraw' ? 'cancel' : raw;
  if (!ACTIONS.includes(raw)) {
    return { ok: false, status: 400, message: '无效的审批动作' };
  }
  // Trim complete whitespace runs at the edges, including .NET's NEXT LINE, before truncating.
  const comment = body.comment?.replace(/^[\s\u0085]+|(?<![\s\u0085])[\s\u0085]+$/gu, '').slice(0, 500);
  if (action === 'comment' && !comment) return { ok: false, status: 400, message: '评论内容不能为空' };

  const item = items.find((entry) => entry.id.toLowerCase() === id.toLowerCase());
  if (!item) return { ok: false, status: 404, message: '审批实例不存在' };
  const actorName = trimDotNet(username) || 'unknown';
  const transferTo = trimDotNet(body.transferTo ?? '');
  const assignee = body.assignee
    ? contactActorFromId(String(body.assignee.id ?? body.assignee.name ?? ''))
    : transferTo
      ? contactActorFromId(clamp(transferTo, 40, transferTo))
      : undefined;
  if (action === 'transfer' && !assignee) return { ok: false, status: 400, message: '转交对象不能为空' };

  const assignees = resolveActionAssignees(body);
  if (action === 'addsign' && assignees.length === 0) {
    return { ok: false, status: 400, message: '加签对象不能为空' };
  }
  if (action === 'return' && !trimDotNet(body.targetNodeKey ?? '')) {
    return { ok: false, status: 400, message: '请选择退回节点' };
  }

  if (!item.steps.length) return { ok: false, status: 400, message: '当前没有可处理的审批步骤' };
  if (item.status === 'approved' || item.status === 'rejected' || item.status === 'canceled') {
    if (action !== 'comment') return { ok: false, status: 400, message: '当前审批已结束，不能再操作' };
  }

  const steps = flattenSteps(item.steps) as WorkflowTimelineStep[];
  const cursor = currentStep(item);
  const explicit = steps.find(step => step.key === body.nodeKey);
  const gate = trimDotNet(body.nodeKey ?? '')
    ? explicit
    : defaultActionNode(item, cursor) as WorkflowTimelineStep | undefined;
  const needsOwner = action !== 'cancel' && action !== 'comment';
  if (!gate && needsOwner) return { ok: false, status: 400, message: '当前没有可处理的审批步骤' };
  if (gate && needsOwner && resolveWorkflowStepStatus(gate) !== 'active') {
    return { ok: false, status: 400, message: '节点不在进行中，无法操作' };
  }
  const failure = {
    transfer: '转交对象不能为空', addsign: '当前节点无法加签', return: '没有可退回的节点',
    request_changes: '没有可退回的节点', cancel: '只有发起人可以撤回',
    approve: '当前用户没有可处理的审批任务', reject: '当前用户没有可处理的审批任务',
  };
  if (gate && action !== 'comment' && !comment && workflowButtonCommentRequired(gate, action)) {
    return { ok: false, status: 400, message: action === 'addsign' ? '请填写加签意见' : failure[action] };
  }
  const owns = (actor: { id?: string | number; name?: string }) =>
    sameUser(String(actor.id ?? ''), actorName) || sameUser(actor.name, actorName);
  const owned = item.tasks?.filter(task => task.nodeKey === gate?.key && owns(task.assignee)) ?? [];
  const task = trimDotNet(body.taskId ?? '')
    ? owned.find(entry => entry.id === body.taskId)
    : owned.find(entry => sameUser(entry.assignee.id, actorName) && (isOpen(entry) || entry.status === 'blocked')) ??
      (gate && resolveWorkflowSignMode(gate) === 'sequential' ? owned.find(entry => entry.status === 'active') : undefined) ??
      owned.find(isOpen);
  if (gate && needsOwner) {
    const assigned = item.tasks ? task && isOpen(task) : gate.actor ? owns(gate.actor) : resolveWorkflowStepActors(gate).some(owns);
    if (!assigned) return { ok: false, status: 400, message: '当前用户无待办任务' };
    if (task && !hasActionableTask(item, gate, task.id)) {
      return { ok: false, status: 400, message: action === 'addsign' ? '尚未轮到当前用户加签' : failure[action] };
    }
  }

  // 无任务表时 Core 按 ID 精确替换名单。沿用首个匹配项的原始拼写，让库更新正确的位置。
  const transferActor = action === 'transfer' && !item.tasks
    ? gate?.actors?.find(entry => sameUser(String(entry.id ?? ''), actorName))
    : undefined;
  const runtime: WorkflowRuntimeAction = {
    action,
    actorId: needsOwner && task ? actorIdOf(task.assignee) ?? actorName : transferActor?.id ?? actorName,
    taskId: task?.id,
    nodeKey: gate?.key,
    comment,
    at: now,
    assignee,
    assignees: assignees.length ? assignees : undefined,
    position: body.position === 'after' ? 'after' : body.position === 'before' ? 'before' : undefined,
    signMode: body.signMode === 'countersign' || body.signMode === 'orsign' || body.signMode === 'sequential'
      ? body.signMode
      : undefined,
    targetNodeKey: body.targetNodeKey,
    resume: body.resume === 'direct' || body.resume === 'resequence' ? body.resume : undefined,
    tempNodeKey: body.tempNodeKey,
  };

  // 与 .NET 相同：显式带 nodeKey 时按实际操作的节点校验表单字段，否则沿用默认游标所在的节点。
  const formStep = (explicit ?? cursor) as ApprovalStep | undefined;
  const onCursor = formStep?.key === cursor?.key;
  if (action === 'cancel' && trimDotNet(item.starter) && !sameUser(item.starter, actorName)) {
    return { ok: false, status: 400, message: failure.cancel };
  }
  if (action === 'comment' || !gate) {
    if (action === 'cancel') {
      for (const entry of item.tasks ?? []) {
        if (isOpen(entry) || entry.status === 'blocked') entry.status = 'canceled';
      }
      item.status = 'canceled';
      remember(item, actorName);
    }
    (item.history ??= []).push({ at: now, actorId: actorName, action, comment, nodeKey: gate?.key, taskId: task?.id });
    applySubmittedFormValues(item, body.formValues, formStep, onCursor);
    const opinionStep = steps.find(step => step.status === 'active') ?? cursor;
    if (action === 'comment' && opinionStep) {
      opinionStep.comment = trimDotNet(opinionStep.comment ?? '') ? `${opinionStep.comment}\n${comment}` : comment;
      opinionStep.time = now;
    }
    item.currentStepKey = cursor?.key ?? item.currentStepKey;
    item.assignee = deriveAssignee(item);
    item.updatedAt = now;
    return { ok: true, status: 200, detail: toDetail(item), ticketId: item.ticketId, ticketStatus: ticketStatusFor(item, action) };
  }
  const before = toWorkflowInstance(item);
  if (action === 'addsign') {
    const operator = actorIdOf(task?.assignee) ?? actorName;
    runtime.assignees = assignees.filter(entry => !sameUser(actorIdOf(entry), operator));
    if (!runtime.assignees.length) return { ok: false, status: 400, message: '请选择本人以外的加签对象' };
    if (runtime.position === 'after' && resolveWorkflowSignMode(gate) === 'orsign' &&
        !isWorkflowAddsignAfterAllowed(gate, before.tasks, task?.id)) {
      return { ok: false, status: 400, message: '多人或签节点不支持后加签' };
    }
  }
  const next = reduceApproval(before, runtime, gate);
  if (next === before) return { ok: false, status: 400, message: failure[action] };

  applyReduced(item, next);
  if (action === 'addsign' && body.position === 'after') {
    holdAddsignAfter(item, before, gate.key, body.tempNodeKey, comment);
  }
  const returnTargetKept = action === 'approve' && resolveWorkflowSignMode(gate) === 'orsign' &&
    cancelStaleBeforeAddsigns(item, before, gate, runtime);
  // direct 退回时记下退回目标（退回后游标所在的节点）。退回点被库消费时清空；被作废时，
  // 退回目标还在等处理就留着，由 parkOnReturnTarget 在它走完后清空。
  const isReturn = action === 'return' || action === 'request_changes';
  let resetOrder: Map<string, number> | undefined;
  let resumeKey = before.resumeToNodeKey;
  if (isReturn) {
    const targetKey = action === 'request_changes'
      ? steps.find(step => step.kind === 'start')?.key ?? item.steps[0].key
      : body.targetNodeKey;
    item.returnTargetKey = item.resumeToNodeKey ? targetKey : undefined;
    // ResetNodeForReturn 按展开顺序把重建的任务组移到末尾。库随后开启目标时会多移动一次。
    const flat = flattenSteps(item.steps);
    const first = flat.findIndex(step => step.key === targetKey);
    const direct = action === 'request_changes' || (runtime.resume ?? gate.buttonPolicy?.returnResume ?? gate.advanced?.returnResume) === 'direct';
    const last = direct ? first : flat.findIndex(step => step.key === gate.key);
    const reset = flat.slice(first, last + 1).filter(step => step.kind !== 'condition');
    resumeKey = direct ? gate.key : undefined;
    // 原地重开的票保留原序，重建组排在其后，自动推进新建的票最后追加。
    const previous = new Map(before.tasks?.map((task, index) => [task.id, index]));
    resetOrder = new Map(reset.map((step, index) => [step.key, previous.size + index]));
    for (const step of reset) step.returnTarget = true;
    const enteredKey = item.currentStepKey;
    const reopened = before.tasks?.some(entry => entry.nodeKey === enteredKey && (isOpen(entry) || entry.status === 'blocked'));
    const appended = previous.size + reset.length;
    const rank = (task: ApprovalTask) => resetOrder?.get(task.nodeKey) ??
      (task.nodeKey === enteredKey && !reopened ? appended : previous.get(task.id) ?? appended);
    item.tasks?.sort((a, b) => rank(a) - rank(b));
  } else if (!returnTargetKept && before.resumeToNodeKey && !item.resumeToNodeKey) {
    item.returnTargetKey = undefined;
  }
  const operated = findStepDeep(item.steps, step => step.key === gate.key);
  const current = findStepDeep(item.steps, step => step.key === item.currentStepKey);
  // EnterNode 重新开启已有待办时 .NET 原地改状态。只有新建或整组重建的任务才追加。
  if (action === 'approve' && before.tasks?.some(entry =>
    entry.nodeKey === current?.key && (entry.status === 'active' || entry.status === 'pending' || entry.status === 'blocked')
  )) {
    const order = new Map(before.tasks.map((entry, index) => [entry.id, index]));
    item.tasks?.sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
  }
  if ((isReturn || (action === 'approve' && operated?.status === 'approved')) && current?.status === 'approved' && item.status === 'pending') {
    const waiting = findStepDeep(item.steps, step => step.status === 'active' && hasActionableTask(item, step));
    if (waiting) item.currentStepKey = waiting.key;
    else item.status = 'approved';
  }
  if (!item.tasks && operated && (action === 'approve' || action === 'reject')) {
    operated.actor = { ...actor(actorName), status: gate.actor?.status };
  }
  if (action === 'transfer' && operated && assignee) {
    if (task && item.tasks) {
      // 按换人后的票先汇总，再从原名单替换交出任务的人。Core 只按 ID 全等替换。
      const original = gate as ApprovalStep;
      const replace = (actor: ApprovalActor) => sameUser(actor.id, task.assignee.id)
        ? { id: actorIdOf(assignee), name: assignee.name }
        : { ...actor };
      syncActorStatuses(operated, item.tasks, undefined, () => {
        operated.actor = original.actor && replace(original.actor);
        operated.actors = original.actors?.map(replace);
      });
    }
    operated.action = 'transfer';
    operated.comment = comment || `转交给 ${assignee.name ?? assignee.id}`;
    operated.time = now;
  }
  if (current && isAddsign(current) && !current.title) current.title = current.origin?.position === 'before' ? '前加签' : '后加签';
  if (action === 'approve' && operated && before.tasks && task) {
    // 或签在取消兄弟票后同步，依次节点仍取激活下一票之前的状态。
    if (resolveWorkflowSignMode(gate) === 'orsign') syncActorStatuses(operated, item.tasks!);
    else syncActorStatuses(operated, before.tasks, task.id);
  } else if ((action === 'addsign' || action === 'reject') && operated && item.tasks) {
    syncActorStatuses(operated, item.tasks);
  }
  // 退回或完成后实际开启的节点也会同步。会签尚未完成时，原活动游标只保留位置。
  const advanced = action === 'approve' && operated?.status === 'approved' && current !== operated && !returnTargetKept;
  if ((isReturn || advanced) && current?.status === 'active' && item.tasks) {
    // 前加签回到等待中的来源节点时，只有指定了来源票才会解锁并同步人员。
    const source = steps.find(step => step.key === current.key);
    const sourceWasWaiting = source && (resetOrder?.has(source.key) || ['active', 'pending'].includes(resolveWorkflowStepStatus(source)));
    // 退回重置过的前加签可能再次自动通过，动作前后都显示 approved。
    const restoredWithoutTaskId = sourceWasWaiting && resumeKey !== current.key && steps.some(step =>
      isBeforeAddsign(step) && step.origin?.fromNodeKey === current.key && !trimDotNet(step.origin.fromTaskId ?? '') &&
      (step.status !== 'approved' || resetOrder?.has(step.key)) &&
      findStepDeep(item.steps, entry => entry.key === step.key)?.status === 'approved');
    if (!restoredWithoutTaskId) syncActorStatuses(current, item.tasks);
  }
  const history = item.history?.[item.history.length - 1];
  if (history) {
    history.actorId = actorName;
    history.taskId = task?.id;
  }
  parkOnReturnTarget(item, before.cursor?.nodeKey);
  // 补正会增删步骤和待办，处理人要在补正之后派生。
  item.assignee = deriveAssignee(item);
  applySubmittedFormValues(item, body.formValues, formStep, onCursor);
  remember(item, actorName);
  item.updatedAt = now;

  return {
    ok: true,
    status: 200,
    detail: toDetail(item),
    ticketId: item.ticketId,
    ticketStatus: ticketStatusFor(item, action),
  };
}

export function resolveHostApprovers(
  source: unknown,
  starter?: string,
  formValues?: Record<string, unknown>,
  starterPick?: string[],
) {
  const values = { ...(formValues ?? {}) };
  if (starterPick) values.starterPick = starterPick;
  const list = Array.isArray(source) ? source : [source];
  const typed = list.filter(isApproverSourceLike) as ApproverSource[];
  return resolveApprovers(typed, {
    starter: contactActorFromId(starter),
    formValues: values,
  });
}

export function restoreApprovals(raw: unknown, fallback: ApprovalInstance[]): ApprovalInstance[] {
  if (!Array.isArray(raw)) return fallback.map(cloneInstance);
  return raw.map((item) => cloneInstance(item as ApprovalInstance));
}
