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
  getCurrentWorkflowStep,
  listWorkflowReturnTargets,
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
  status?: string;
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
  taskId?: string;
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

export type ApprovalDetail = ApprovalListItem & {
  reason: string;
  amount?: string | null;
  formFields: ApprovalFormField[];
  steps: ApprovalStep[];
  actedBy: string[];
  tasks?: ApprovalTask[];
  history?: ApprovalHistoryEntry[];
  resumeToNodeKey?: string;
  returnTargets?: ApprovalReturnTarget[];
  formValues?: Record<string, unknown>;
};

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

const sameUser = (left?: string | null, right?: string | null) =>
  Boolean(left && right && left.trim().toLowerCase() === right.trim().toLowerCase());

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
        assignees: step.pendingAfterAddsign.assignees.map((item) => ({ ...item })),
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

const currentTitle = (item: ApprovalInstance) =>
  item.steps.find((step) => step.key === item.currentStepKey)?.title ??
  item.steps.find((step) => step.status === 'active')?.title;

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

const returnTargets = (item: ApprovalInstance): ApprovalReturnTarget[] =>
  listWorkflowReturnTargets(item.steps as WorkflowTimelineStep[], item.currentStepKey).map((target) => ({
    key: target.key,
    title: target.title,
    kind: target.kind,
    actorName: target.actorName,
    status: target.status,
  }));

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
    currentStepTitle: currentTitle(item),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export function toDetail(item: ApprovalInstance): ApprovalDetail {
  return {
    ...toListItem(item),
    reason: item.reason,
    amount: item.amount,
    formFields: formFields(item),
    steps: item.steps.map(cloneStep),
    actedBy: [...item.actedBy],
    tasks: item.tasks?.map(cloneTask),
    history: item.history?.map((entry) => ({ ...entry })),
    resumeToNodeKey: item.resumeToNodeKey,
    returnTargets: returnTargets(item),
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
  if (value.id != null && String(value.id).trim()) return String(value.id);
  if (value.name && value.name.trim()) return value.name.trim();
  return undefined;
}

function deriveAssignee(item: ApprovalInstance): string {
  if (item.tasks) {
    const open = item.tasks.find((task) => task.status === 'pending' || task.status === 'active');
    const id = actorIdOf(open?.assignee);
    if (id) return id;
  }
  // 与 .NET 的 SyncInstanceCursor 一致：按游标递归找步骤（游标可能停在嵌套的抄送上），找不到再取扁平顺序上
  // 第一个进行中的步骤。
  const current =
    findStepDeep(item.steps, (step) => step.key === item.currentStepKey) ??
    findStepDeep(item.steps, (step) => step.status === 'active');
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
function flattenSteps(steps: ApprovalStep[]): ApprovalStep[] {
  return steps.flatMap((step) => [step, ...(step.children ? flattenSteps(step.children) : [])]);
}

// .NET 只开启待处理或进行中的审批节点，抄送直接路过，条件和结束节点跳过。
function isOpenable(step: ApprovalStep) {
  const kind = resolveWorkflowStepKind(step as WorkflowTimelineStep);
  const status = resolveWorkflowStepStatus(step as WorkflowTimelineStep);
  return (kind === 'start' || kind === 'approve') && (status === 'pending' || status === 'active');
}

// 库只开启同层的下一个节点：路过节点下挂着的嵌套抄送时不处理，走完后没有可开启的同层节点时把游标留在刚走完的
// 节点上，实例停在那里。这里按 .NET 的 CompleteNode 收尾：从本次走完的节点在扁平顺序上往后找，抄送节点直接置为
// 已通过，条件和结束节点跳过，遇到待处理或进行中的审批节点就停下（嵌套的审批节点库没有开启，这里也开不了）。
// 走到头时，有能处理的待办就把游标放到其节点。无待办时实例结束，游标停在本次动作里走到的最后一个
// 节点上，与 .NET 的 CompleteNode 链一致：本次同意的节点、库在本次动作里自动通过或因无处理人跳过的发起和审批
// 节点（按节点类型加动作前后的状态变化判断，动作前就已通过的只是跳过）、路过的抄送（路过即完成，动作前已是
// approved 的也算：.NET 的 NextActionableKey 不看抄送的状态，EnterNode 会再置一次 approved）。条件节点和结束节点
// 不接管终态游标：.NET 的常规推进跳过它们，库把选中的条件、走到的结束节点置为 approved 是它自己的模型差异，
// 所以按节点类型判断，不看状态。不按位置倒查动作前就已通过的节点。
// 驳回、自动驳回、撤回直接沿用库的终态。库因走进结束节点而结束实例时仍扫描抄送，遇到可开启的节点时停止扫描。
// 扫描到末尾时按上面的规则落位游标，实例维持 approved（S16-F08）。或签作废退回点后的重新归约也由这里扫描和收尾。
function walkNestedCc(item: ApprovalInstance, fromKey: string | undefined, statusBefore: Map<string, StepStatus>) {
  const cursor = item.currentStepKey ? findWorkflowStepByKey(item.steps as WorkflowTimelineStep[], item.currentStepKey) : undefined;
  const endedByEnd = item.status === 'approved' && resolveWorkflowStepKind(cursor) === 'end';
  if (!fromKey || (item.status !== 'pending' && !endedByEnd)) return;
  const flat = flattenSteps(item.steps);
  const start = flat.findIndex((step) => step.key === fromKey);
  if (start < 0) return;
  const rest = flat.slice(start + 1);
  // 库走到没有分支的条件节点时把它置为进行中并停在它上面。.NET 不进入条件节点：后面没有可开启的节点时实例在此
  // 结束，条件节点保持原状态。后面还有待开启的审批节点时库没有开启它，这里也开不了，保持库的状态。
  const parkedCondition = rest.find(
    (step) =>
      step.key === item.currentStepKey &&
      resolveWorkflowStepKind(step as WorkflowTimelineStep) === 'condition' &&
      resolveWorkflowStepStatus(step as WorkflowTimelineStep) === 'active',
  );
  if (parkedCondition && !rest.some(isOpenable)) parkedCondition.status = 'pending';
  const stopped = !cursor || resolveWorkflowStepStatus(cursor) !== 'active';
  const completedNow = (step: ApprovalStep) => {
    const kind = resolveWorkflowStepKind(step as WorkflowTimelineStep);
    return (
      (kind === 'start' || kind === 'approve') &&
      statusBefore.get(step.key) !== 'approved' &&
      resolveWorkflowStepStatus(step as WorkflowTimelineStep) === 'approved'
    );
  };
  let lastCompletedKey: string | undefined;
  for (const step of rest) {
    const kind = resolveWorkflowStepKind(step as WorkflowTimelineStep);
    if (kind === 'cc') {
      step.status = 'approved';
      lastCompletedKey = step.key;
      if (stopped) item.currentStepKey = step.key;
      continue;
    }
    if (completedNow(step)) lastCompletedKey = step.key;
    if (isOpenable(step)) return;
  }
  if (!stopped) return;
  const waiting = findStepDeep(item.steps, (step) => step.status === 'active' && hasActionableTask(item, step));
  if (waiting) item.currentStepKey = waiting.key;
  else {
    item.status = 'approved';
    item.currentStepKey = lastCompletedKey ?? fromKey;
  }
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

// 与库的待办校验一致（库没有导出）：待办未完成，依次节点上还要轮到本人、没有人被前加签暂停。
// 停在这种节点上的人不带 nodeKey 就能处理待办。
function hasActionableTask(item: ApprovalInstance, step: Pick<ApprovalStep, 'key' | 'signMode'>): boolean {
  const tasks = (item.tasks ?? []).filter((task) => task.nodeKey === step.key);
  const isOpen = (task: ApprovalTask) => task.status === 'pending' || task.status === 'active';
  return tasks.some((task) => {
    if (!isOpen(task)) return false;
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
// 返回 'parked'；否则去掉退回点重新归约，按没有退回点时的顺序推进，收尾交给调用处的 walkNestedCc，返回 'reduced'。
// 退回点没被这次取消作废时返回 'none'。
function cancelStaleBeforeAddsigns(
  item: ApprovalInstance,
  before: WorkflowInstance,
  fromNodeKey: string,
  runtime: WorkflowRuntimeAction,
): 'parked' | 'reduced' | 'none' {
  const cancelDerived = () => {
    const visit = (steps: ApprovalStep[]) => {
      for (const step of steps) {
        if (isAddsignDerivedFrom(item, step, fromNodeKey, isBeforeAddsign) && (step.status === 'active' || step.status === 'pending')) {
          step.status = 'canceled';
          for (const task of item.tasks ?? []) {
            if (task.nodeKey === step.key && (task.status === 'pending' || task.status === 'active' || task.status === 'blocked')) {
              task.status = 'canceled';
            }
          }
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
    return 'none';
  }

  // 退回目标还在等处理：停在它当前等待的位置，别的活动节点不接管游标，也不往后推进。
  const parkKey = waitingSpotKey(item, item.returnTargetKey, before.cursor?.nodeKey);
  if (!parkKey) {
    // 退回目标已经走完或本次一并取消：退回点保持关闭。库写入的游标是它重进的失效退回点，不能用，
    // 去掉退回点重新归约一次，按没有退回点时的顺序推进。.NET 的 CompleteNode 在这里照常开启后继，剩下的
    // 嵌套抄送也走完：这里不收尾，库遇不到下一个节点时只把游标留在本次通过的节点上、实例仍是 pending，
    // 由调用处的 walkNestedCc 走完抄送并落终态游标。
    item.returnTargetKey = undefined;
    applyReduced(item, reduceWorkflowAction({ ...before, resumeToNodeKey: undefined }, runtime));
    cancelDerived();
    return 'reduced';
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
  }
  item.resumeToNodeKey = undefined;
  item.currentStepKey = parkKey;
  return 'parked';
}

function resolveActionAssignees(body: ApprovalActionBody): WorkflowTimelineActor[] {
  if (body.assignees && body.assignees.length > 0) {
    return body.assignees.map((item) => asTimelineActor(contactActorFromId(String(item.id ?? item.name ?? '')) as ApprovalActor));
  }
  return (body.addsignTo ?? []).map((id) => asTimelineActor(actor(id)));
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
  const starterPick = (body.starterPick ?? []).map((item) => item.trim()).filter(Boolean);
  const formValues: Record<string, unknown> = {};
  if (starterPick.length) formValues.starterPick = starterPick;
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
  const raw = (body.action ?? '').trim().toLowerCase();
  const action = (raw === 'withdraw' ? 'cancel' : raw) as ApprovalAction;
  if (!ACTIONS.includes(raw as ApprovalAction) && action !== 'cancel') {
    return { ok: false, status: 400, message: '无效的审批动作' };
  }
  const item = items.find((entry) => entry.id.toLowerCase() === id.toLowerCase());
  if (!item) return { ok: false, status: 404, message: '审批实例不存在' };
  if (item.status === 'approved' || item.status === 'rejected' || item.status === 'canceled') {
    if (action !== 'comment') return { ok: false, status: 400, message: '当前审批已结束，不能再操作' };
  }

  const actorName = username.trim() || 'unknown';
  // Trim complete whitespace runs at the edges, including .NET's NEXT LINE, before truncating.
  const comment = body.comment?.replace(/^[\s\u0085]+|(?<![\s\u0085])[\s\u0085]+$/gu, '').slice(0, 500);
  if (action === 'comment' && !comment) return { ok: false, status: 400, message: '评论内容不能为空' };

  const transferTo = (body.transferTo ?? '').trim();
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
  if (action === 'return' && !(body.targetNodeKey ?? '').trim()) {
    return { ok: false, status: 400, message: '请选择退回节点' };
  }

  // 与库的 currentNode 一致：先取请求里的节点，再取游标。
  const gateKey = body.nodeKey ?? item.currentStepKey;
  const gate = gateKey
    ? findWorkflowStepByKey(item.steps as WorkflowTimelineStep[], gateKey)
    : getCurrentWorkflowStep(item.steps as WorkflowTimelineStep[]);
  // 库遇到未进行中的节点只返回未变化，会套上各动作的专用提示，对不上原因。
  if (gate && action !== 'cancel' && action !== 'comment' && resolveWorkflowStepStatus(gate) !== 'active') {
    return { ok: false, status: 400, message: '节点不在进行中，无法操作' };
  }

  const runtime: WorkflowRuntimeAction = {
    action: action === 'withdraw' ? 'cancel' : action,
    actorId: actorName,
    taskId: body.taskId,
    nodeKey: body.nodeKey,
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
  const cursorStep =
    item.steps.find((step) => step.key === item.currentStepKey) ?? item.steps.find((step) => step.status === 'active');
  const formStep =
    (body.nodeKey ? findStepDeep(item.steps, (step) => step.key === body.nodeKey) : undefined) ?? cursorStep;
  // 权限表里没有出现的路径只在选中的节点就是默认游标所在的节点、且该节点是 start 时放行。
  const onCursor = formStep?.key === cursorStep?.key;
  if (action === 'comment') {
    // 与 .NET 的 CurrentNode 一致：history 记请求里的节点（未知键不记），没带时记游标所在的节点，
    // 再依次回落到进行中的节点、第一个待处理的节点。
    const requestedNodeKey = body.nodeKey ?? '';
    const historyNode = requestedNodeKey.trim()
      ? findStepDeep(item.steps, (step) => step.key === requestedNodeKey)
      : findStepDeep(item.steps, (step) => step.key === item.currentStepKey)
        ?? findStepDeep(item.steps, (step) => step.status === 'active')
        ?? findStepDeep(item.steps, (step) => step.status === 'pending');
    (item.history ??= []).push({ at: now, actorId: actorName, action, comment, nodeKey: historyNode?.key, taskId: body.taskId });
    applySubmittedFormValues(item, body.formValues, formStep, onCursor);
    const active =
      findStepDeep(item.steps, (step) => step.status === 'active') ??
      findStepDeep(item.steps, (step) => step.key === item.currentStepKey);
    if (active) {
      active.comment = active.comment ? `${active.comment}\n${comment}` : comment;
      active.time = now;
    }
    item.updatedAt = now;
    return { ok: true, status: 200, detail: toDetail(item), ticketId: item.ticketId, ticketStatus: ticketStatusFor(item, action) };
  }
  const before = toWorkflowInstance(item);
  // 动作前各节点的状态。库归约时复制整棵步骤树，before 不会被改写；这里在归约前按节点键记下动作前的状态，
  // walkNestedCc 用它认出哪些发起和审批节点是本次动作里完成的。
  const statusBefore = new Map<string, StepStatus>(
    flattenSteps(item.steps).map((step) => [step.key, resolveWorkflowStepStatus(step as WorkflowTimelineStep)]),
  );
  const next = reduceWorkflowAction(before, runtime);
  if (next === before) {
    const message =
      action === 'transfer'
        ? '转交对象不能为空'
        : action === 'addsign'
          ? '加签对象不能为空'
          : action === 'return' || action === 'request_changes'
            ? '没有可退回的节点'
            : action === 'cancel'
              ? '只有发起人可以撤回'
              : action === 'approve' || action === 'reject'
                ? '当前用户没有可处理的审批任务'
                : '当前动作无法执行';
    return { ok: false, status: 400, message };
  }

  applyReduced(item, next);
  if (action === 'addsign' && body.position === 'after' && gate) {
    holdAddsignAfter(item, before, gate.key, body.tempNodeKey, comment);
  }
  const staleCleanup =
    action === 'approve' && gate && resolveWorkflowSignMode(gate) === 'orsign'
      ? cancelStaleBeforeAddsigns(item, before, gate.key, runtime)
      : 'none';
  const returnTargetKept = staleCleanup === 'parked';
  // direct 退回时记下退回目标（退回后游标所在的节点）。退回点被库消费时清空；被作废时，
  // 退回目标还在等处理就留着，由 parkOnReturnTarget 在它走完后清空。
  const isReturn = action === 'return' || action === 'request_changes';
  if (isReturn) {
    item.returnTargetKey = item.resumeToNodeKey ? item.currentStepKey : undefined;
  } else if (!returnTargetKept && before.resumeToNodeKey && !item.resumeToNodeKey) {
    item.returnTargetKey = undefined;
  }
  parkOnReturnTarget(item, before.cursor?.nodeKey);
  // 本次走完的节点（同意）或库停下时游标所在的节点，往后走过嵌套抄送并按 .NET 的规则收尾。两种情况 .NET 在开启
  // 下一个节点前就返回，不往后走：或签清掉退回点后停在退回目标的等待位置；节点走完时先开启暂存的后加签。
  // .NET 的 CompleteNode 还有两个直接返回的分支：消费 direct 退回点时跳进退回点所指的节点，中间的抄送不路过；
  // 前加签通过、原节点还在等时回到原节点。库在这两处同样直接停下。退回点被或签清理作废后重新归约的那次不算跳转。
  const resumeJumped = staleCleanup !== 'reduced' && Boolean(before.resumeToNodeKey) && !item.resumeToNodeKey;
  const restoredOrigin = gate && isBeforeAddsign(gate) ? gate.origin?.fromNodeKey : undefined;
  const jumped = resumeJumped || Boolean(restoredOrigin && item.currentStepKey === restoredOrigin);
  if (!returnTargetKept && !jumped && !gate?.pendingAfterAddsign?.assignees?.length) {
    const completed = action === 'approve' && gate ? findWorkflowStepByKey(item.steps as WorkflowTimelineStep[], gate.key) : undefined;
    const cursor = item.currentStepKey ? findWorkflowStepByKey(item.steps as WorkflowTimelineStep[], item.currentStepKey) : undefined;
    const stopped = !cursor || resolveWorkflowStepStatus(cursor) !== 'active';
    walkNestedCc(
      item,
      completed && resolveWorkflowStepStatus(completed) === 'approved' ? completed.key : stopped ? item.currentStepKey : undefined,
      statusBefore,
    );
  }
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
  if (starterPick?.length) values.starterPick = starterPick;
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
