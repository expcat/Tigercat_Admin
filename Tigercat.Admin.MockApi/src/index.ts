import { prepareUserImport, publicImportRow, publicImportJob, hashImportPassword, matchesImportPassword, isImportPasswordHash, validateImportPassword, validateImportUser, validateImportUsername, normalizeUsername, trimDotNet, parseDotNetBool, type ImportJobItem } from './import-users';
import type { ImageAnnotation } from '@expcat/tigercat-core';
import {
  cloneMenuSchemaPayload,
  createMenuNode,
  deleteMenuNode,
  updateMenuNode,
  type MockMenuNodeWrite,
  type MockMenuSchemaPayload,
} from './menu-schema';
import {
  applyApprovalAction,
  createApproval,
  getApproval,
  listApprovals,
  resolveHostApprovers,
  restoreApprovals,
  seedApprovals,
  shouldAdvanceTicketStatus,
  type ApprovalActionBody,
  type ApprovalInstance,
} from './approvals';
import { findContactUser, listMockContacts } from './contacts';
import {
  DEMO_CATALOG_VERSION,
  demoHandwrittenNoticeTimes,
  demoUtcTimestamp,
  formatDemoActivityLabel,
  formatDemoLocalDate,
  generateDemoAuditLogs,
  generateDemoCalendarEvents,
  generateDemoMedia,
  generateDemoNotifications,
  generateDemoProjects,
  generateDemoTasks,
  generateDemoTickets,
  generateDemoUsers,
} from './demo-catalog';

type ApiResponse<T = unknown> = {
  code: number;
  message: string;
  success: boolean;
  data: T;
};

type PermissionInfo = {
  id: number;
  code: string;
  description: string | null;
};

type RoleInfo = {
  id: number;
  name: string;
};

type DemoUser = {
  id: number;
  username: string;
  displayName: string | null;
  status: number;
  avatarMediaId: number | null;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string | null;
  roleIds: number[];
};

type UserItem = Omit<DemoUser, 'roleIds'> & {
  roles: RoleInfo[];
};

type DemoRole = {
  id: number;
  name: string;
  description: string | null;
  createdAt: string;
  permissionIds: number[];
};

type RoleItem = {
  id: number;
  name: string;
  description: string | null;
  createdAt: string;
  permissions: PermissionInfo[];
  users: Array<{ id: number; username: string; displayName: string | null }>;
};

type SettingItem = {
  id: number;
  key: string;
  value: string;
  defaultValue: string;
  description: string | null;
  createdAt: string;
  updatedAt: string | null;
};

type MediaItem = {
  id: number;
  publicId: string;
  originalFileName: string;
  storageProvider: string;
  contentType: string;
  extension: string | null;
  sizeBytes: number;
  sha256Hash: string | null;
  width: number | null;
  height: number | null;
  url: string;
  uploadedBy: string | null;
  createdAt: string;
  referenceCount: number;
  annotations?: ImageAnnotation[];
};

type MediaReference = {
  id: number;
  referenceType: string;
  referenceKey: string;
  displayName: string | null;
};

type NotificationItem = {
  id: string;
  groupKey: 'ops' | 'security' | 'release';
  title: string;
  description: string;
  time: string;
  read: boolean;
  toastType: 'success' | 'warning' | 'error' | 'info';
  meta: Record<string, string>;
  linkUrl?: string | null;
  createdAt: string;
  readAt: string | null;
  updatedAt: string | null;
};

type TaskItem = {
  id: string;
  title: string;
  description?: string | null;
  assignee: string;
  priority: 'low' | 'medium' | 'high';
  status: 'backlog' | 'todo' | 'doing' | 'review' | 'done';
  dueAt: string;
  estimateHours: number;
  blocked?: boolean;
  blockedReason?: string | null;
  completionNote?: string | null;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string | null;
  completedAt?: string | null;
};

type AuditLogItem = {
  id: string;
  stream: string;
  category: 'auth' | 'user' | 'task' | 'system';
  eventType: string;
  occurredAtUtc: string;
  traceId: string | null;
  title: string;
  description: string;
  actor: string | null;
  data: Record<string, string | null>;
};

type TicketStatus = 'open' | 'accepted' | 'progress' | 'resolved' | 'closed';
type TicketPriority = 'high' | 'medium' | 'low';
type ChatDirection = 'self' | 'other';
type CommentTargetType = 'ticket' | 'project';

type TicketMessageItem = {
  id: string;
  content: string;
  direction: ChatDirection;
  time: string;
};

type TicketItem = {
  id: string;
  title: string;
  requester: string;
  category: string;
  priority: TicketPriority;
  status: TicketStatus;
  createdAt: string;
  updatedAt: string;
  satisfaction: number;
  description: string;
  messages: TicketMessageItem[];
};

type ChatMessageItem = {
  id: string;
  content: string;
  direction: ChatDirection;
  time: string;
};

type CommentItem = {
  id: string;
  content: string;
  user: { name: string };
  time: string;
  targetType: CommentTargetType;
  targetId: string;
};

type ProjectStatus = 'planning' | 'active' | 'paused' | 'done';
type CalendarEventType = 'meeting' | 'review' | 'release' | 'reminder';

type ProjectMemberItem = {
  id: string;
  name: string;
  role: string;
  color: string;
};

type ProjectActivityItem = {
  key: string;
  label: string;
  content: string;
  color: string;
};

type ProjectItem = {
  id: string;
  name: string;
  summary: string;
  owner: string;
  department: string;
  status: ProjectStatus;
  progress: number;
  milestone: number;
  budget: number;
  startAt: string;
  endAt: string;
  members: ProjectMemberItem[];
  activities: ProjectActivityItem[];
};

type CalendarEventItem = {
  id: string;
  date: string;
  start: string;
  end: string;
  title: string;
  type: CalendarEventType;
  location: string;
};

type ArticleEditorType = 'rich' | 'markdown' | 'code';
type JobStatus = 'running' | 'paused' | 'failed';
type ArticleItem = {
  id: string;
  title: string;
  editorType: ArticleEditorType;
  body: string;
  tags: string[];
  category: string;
  column: string[];
  published: boolean;
  attachmentIds?: number[];
};

type JobItem = {
  id: string;
  name: string;
  cron: string;
  concurrency: number;
  timeout: string;
  batchSize: string;
  enabled: boolean;
  status: JobStatus;
  lastRun: string;
  nextRun: string;
  progress: number;
  phase: number;
  start: string;
  end: string;
  color: string;
};

type DemoState = {
  catalogVersion: string;
  users: DemoUser[];
  roles: DemoRole[];
  settings: SettingItem[];
  media: MediaItem[];
  notifications: NotificationItem[];
  tasks: TaskItem[];
  tickets: TicketItem[];
  approvals: ApprovalInstance[];
  chatMessages: ChatMessageItem[];
  comments: CommentItem[];
  projects: ProjectItem[];
  calendarEvents: CalendarEventItem[];
  articles: ArticleItem[];
  jobs: JobItem[];
  importJobs: ImportJobItem[];
  auditLogs: AuditLogItem[];
  menuSchema: MockMenuSchemaPayload;
  nextUserId: number;
  nextRoleId: number;
  nextMediaId: number;
  nextTaskId: number;
  nextTicketNumber: number;
  nextApprovalNumber: number;
  nextJobNumber: number;
  nextImportJobNumber: number;
  nextMessageSeq: number;
  passwords: Record<string, string>;
  twoFactorByUser: Record<string, boolean>;
  pendingTwoFactor: Record<string, string>;
  pendingForgot: Record<string, string>;
};

type InstallOptions = {
  enabled?: boolean;
  storageKey?: string;
};

const DEFAULT_STORAGE_KEY = 'tigercat.admin.demo.mock-state';
const DEMO_SCENARIO_STORAGE_KEY = 'tigercat-admin:demo-scenario';
const DEMO_EMPTY_LIST_PATHS = new Set([
  '/api/users',
  '/api/audit-logs',
  '/api/notifications',
  '/api/tickets',
  '/api/projects',
]);
const DEMO_TOKEN = 'demo-static-token';
const CREATED_AT = '2026-06-03T02:00:00.000Z';
const DEMO_OTP_CODE = '123456'; // Static demo only; never used by the production .NET host.

const permissions: PermissionInfo[] = [
  ['dashboard:view', '查看仪表盘'],
  ['user:view', '查看用户列表'],
  ['user:create', '创建用户'],
  ['user:edit', '编辑用户'],
  ['user:delete', '删除用户'],
  ['role:view', '查看角色列表'],
  ['role:create', '创建角色'],
  ['role:edit', '编辑角色'],
  ['role:delete', '删除角色'],
  ['setting:view', '查看系统设置'],
  ['setting:edit', '编辑系统设置'],
  ['media:view', '查看媒体资源'],
  ['media:upload', '上传媒体资源'],
  ['media:delete', '删除媒体资源'],
  ['audit:view', '查看审计日志'],
  ['audit:export', '导出审计日志'],
  ['notification:view', '查看通知中心'],
  ['notification:edit', '更新通知状态'],
  ['task:view', '查看任务面板'],
  ['task:create', '创建运维任务'],
  ['task:edit', '编辑运维任务'],
  ['notification:create', '创建通知'],
  ['menu:view', '查看菜单管理'],
  ['menu:create', '创建菜单节点'],
  ['menu:edit', '编辑菜单节点'],
  ['menu:delete', '删除菜单节点'],
  ['job:view', '查看定时任务'],
  ['job:edit', '编辑定时任务'],
  ['job:execute', '执行定时任务'],
].map(([code, description], index) => ({
  id: index + 1,
  code,
  description,
}));

const allPermissionIds = permissions.map((item) => item.id);

/**
 * Permissions granted to the read-only `demo` account: it can browse
 * view-only pages but lacks user/role/media management, so hitting /users,
 * /roles or /files redirects to /403 (stage 6 exception-page demo).
 */
const DEMO_ACCOUNT_PERMISSIONS = [
  'dashboard:view',
  'setting:view',
  'audit:view',
  'notification:view',
  'task:view',
];

function initialState(): DemoState {
  const clock = new Date();
  const notices = demoHandwrittenNoticeTimes(clock);
  return {
    catalogVersion: DEMO_CATALOG_VERSION,
    users: [
      {
        id: 1,
        username: 'admin',
        displayName: '管理员',
        status: 0,
        avatarMediaId: null,
        avatarUrl: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: null,
        roleIds: [1],
      },
      {
        id: 2,
        username: 'editor',
        displayName: '内容编辑',
        status: 0,
        avatarMediaId: null,
        avatarUrl: null,
        createdAt: '2026-02-12T08:20:00.000Z',
        updatedAt: null,
        roleIds: [2],
      },
      {
        id: 3,
        username: 'viewer',
        displayName: '只读访客',
        status: 0,
        avatarMediaId: null,
        avatarUrl: null,
        createdAt: '2026-03-08T11:10:00.000Z',
        updatedAt: null,
        roleIds: [3],
      },
      ...generateDemoUsers(clock),
    ],
    roles: [
      {
        id: 1,
        name: 'Admin',
        description: '超级管理员，拥有所有权限',
        createdAt: '2026-01-01T00:00:00.000Z',
        permissionIds: allPermissionIds,
      },
      {
        id: 2,
        name: 'Editor',
        description: '编辑员，可查看和编辑',
        createdAt: '2026-01-02T00:00:00.000Z',
        permissionIds: permissions
          .filter((item) => !['user:delete', 'role:delete', 'menu:delete', 'audit:export', 'job:execute'].includes(item.code))
          .map((item) => item.id),
      },
      {
        id: 3,
        name: 'Viewer',
        description: '只读用户，仅可查看',
        createdAt: '2026-01-03T00:00:00.000Z',
        permissionIds: permissions
          .filter((item) => item.code.endsWith(':view') || item.code === 'dashboard:view' || item.code === 'task:view')
          .map((item) => item.id),
      },
    ],
    settings: [
      setting(1, 'site.name', 'Tigercat Admin', '站点名称'),
      setting(2, 'site.logo', '', '站点 Logo URL'),
      setting(3, 'auth.sessionTimeout', '1440', '会话超时时间（分钟）'),
      setting(4, 'auth.maxAttempts', '5', '最大登录失败次数'),
      setting(5, 'auth.loginLockoutMinutes', '5', '登录失败锁定时长（分钟）'),
      setting(6, 'auth.passwordMinLength', '6', '密码最小长度'),
      setting(7, 'auth.requireComplexPassword', 'false', '是否要求密码同时包含字母和数字'),
      setting(8, 'theme.mode', 'system', '默认主题模式（light / dark / system）'),
      setting(9, 'theme.primaryColor', '#2563eb', '默认主色调'),
      setting(10, 'theme.compactMode', 'false', '紧凑模式（侧边栏默认折叠）'),
      setting(11, 'ops.auditRetentionDays', '90', '审计日志保留天数'),
      setting(12, 'security.permissionSeedVersion', '2026.11.08.1', '权限种子数据版本'),
      setting(13, 'security.permissionSeedChecksum', 'demo-static-checksum', '权限种子数据摘要'),
    ],
    media: [
      media(1, 'demo-logo', 'tigercat-logo.png', 'image/png', 42872, 'logo', 1),
      media(2, 'demo-report', 'release-checklist.pdf', 'application/pdf', 184220, 'file', 0),
      media(3, 'demo-avatar', 'admin-avatar.png', 'image/png', 24190, 'avatar', 0),
      ...generateDemoMedia().map((item) => media(item.id, item.publicId, item.name, 'image/png', item.sizeBytes, 'png', 0)),
    ],
    notifications: [
      {
        id: 'release-window',
        groupKey: 'ops',
        title: '发布窗口确认',
        description: '今晚 20:00 的发布窗口已创建，请确认导出任务与健康检查状态。',
        time: notices.release,
        read: false,
        toastType: 'warning',
        meta: { source: 'deployment', severity: 'medium' },
        linkUrl: '/tasks',
        createdAt: notices.release,
        readAt: null,
        updatedAt: null,
      },
      {
        id: 'security-session-review',
        groupKey: 'security',
        title: '会话策略复核',
        description: '检测到会话超时时间仍为默认值，建议在生产前完成安全策略确认。',
        time: notices.security,
        read: false,
        toastType: 'info',
        meta: { source: 'security', severity: 'low' },
        linkUrl: '/settings',
        createdAt: notices.security,
        readAt: null,
        updatedAt: null,
      },
      {
        id: 'release-audit-ready',
        groupKey: 'release',
        title: '审计日志已接入',
        description: '后台审计日志支持分页、筛选、详情和导出，可进入审计页继续核对。',
        time: notices.audit,
        read: true,
        toastType: 'success',
        meta: { source: 'audit', severity: 'low' },
        linkUrl: '/audit-logs',
        createdAt: notices.audit,
        readAt: notices.auditRead,
        updatedAt: notices.auditRead,
      },
      ...generateDemoNotifications(clock),
    ],
    tasks: [
      task('task-asset-review', '补齐媒体资源持久化方案', '为 Logo 与头像预留真实存储方案，明确对象存储与权限校验边界。', '王一哲', 'high', 'backlog', demoUtcTimestamp(clock, 2, 10, 0), 6, false),
      task('task-e2e-plan', '梳理用户与设置核心流程 E2E 用例', '覆盖登录、用户 CRUD、设置保存与权限保护的最小回归集合。', '平台测试', 'medium', 'backlog', demoUtcTimestamp(clock, 4, 4, 0), 4, false),
      task('task-postgres-docs', '整理 PostgreSQL 生产配置文档', '补齐连接串、迁移、备份策略与 Aspire 环境变量示例。', '后端组', 'high', 'todo', demoUtcTimestamp(clock, 6, 10, 0), 5, false),
      task('task-cache-observe', '定位导出缓存命中率下降原因', '需要结合 Redis 指标与导出模板变更记录继续排查。', '平台运维', 'high', 'doing', demoUtcTimestamp(clock, -1, 9, 30), 4, true, '等待 Redis 指标与导出模板变更记录交叉确认。'),
      task('task-notification-review', '通知中心交互复核', '确认分组筛选、已读切换与浮层反馈在双端一致。', '产品验收', 'medium', 'review', demoUtcTimestamp(clock, 3, 7, 0), 2, false),
      task('task-audit-page', '审计日志页联调完成', '后端聚合 Redis Streams，双端页面已完成 ActivityFeed 与 Timeline 验证。', '管理后台', 'medium', 'done', demoUtcTimestamp(clock, -3, 6, 0), 3, false),
      ...generateDemoTasks(clock),
    ],
    tickets: [...seedTickets(), ...generateDemoTickets(clock)],
    approvals: seedApprovals(),
    chatMessages: [
      {
        id: 'chat-welcome',
        content: '你好，我是在线客服小虎，有任何关于后台的问题都可以问我～',
        direction: 'other',
        time: '2026-06-29T09:00:00.000Z',
      },
    ],
    comments: [
      {
        id: 'n-2048-1',
        targetType: 'ticket',
        targetId: 'TK-2048',
        content: '初步定位为导出队列在高峰期超时，已 @张运维 调整 worker 并发。',
        user: { name: '李工' },
        time: '2026-06-28 14:30',
      },
      {
        id: 'n-2041-1',
        targetType: 'ticket',
        targetId: 'TK-2041',
        content: '根因：刷新接口未带上最新 token，已修复并补充回归用例。',
        user: { name: '王小虎' },
        time: '2026-06-26 17:40',
      },
      {
        id: 'c-p-1001-1',
        targetType: 'project',
        targetId: '1001',
        content: '仪表盘空状态文案建议改成「暂无运营数据」。',
        user: { name: '赵敏' },
        time: '2026-08-21 11:20',
      },
      {
        id: 'c-p-1001-2',
        targetType: 'project',
        targetId: '1001',
        content: '权限码过滤菜单已经对上，demo 账号可用来演示 403。',
        user: { name: '李工' },
        time: '2026-08-22 09:40',
      },
      {
        id: 'c-p-1009-1',
        targetType: 'project',
        targetId: '1009',
        content: '运营周报自动化已完成目标对齐，下一步确认指标口径与订阅范围。',
        user: { name: '赵敏' },
        time: `${formatDemoLocalDate(clock, -1)} 16:00`,
      },
    ],
    projects: seedProjects(clock),
    calendarEvents: [...seedCalendarEvents(clock), ...generateDemoCalendarEvents(clock)],
    articles: seedArticles(),
    jobs: seedJobs(),
    importJobs: [],
    menuSchema: cloneMenuSchemaPayload(),
    auditLogs: [
      ...generateDemoAuditLogs(clock),
      audit('auth-login', 'auth', 'auth.user.login', '用户登录', 'admin 登录了系统。', 'admin'),
      audit('user-update', 'user', 'admin.user.updated', '更新用户', 'admin 更新了用户 editor 的资料或角色配置。', 'admin'),
      audit('task-moved', 'task', 'admin.task.moved', '任务流转', '平台运维将任务移动到执行中。', 'admin'),
      audit('system-demo', 'system', 'demo.static.enabled', '演示模式启用', '当前页面由前端静态 Mock API 提供数据。', 'system'),
    ],
    nextUserId: 49,
    nextRoleId: 4,
    nextMediaId: 12,
    nextTaskId: 13,
    nextTicketNumber: 3016,
    nextApprovalNumber: 1100,
    nextJobNumber: 1005,
    nextImportJobNumber: 1001,
    nextMessageSeq: 1,
    passwords: {
      admin: 'admin123',
      ...(import.meta.env.VITE_TIGERCAT_DEMO === 'true' ? { editor: 'editor123', viewer: 'viewer123' } : {}),
      demo: 'demo',
    },
    twoFactorByUser: {
      admin: false,
      demo: true,
    },
    pendingTwoFactor: {},
    pendingForgot: {},
  };
}

function setting(id: number, key: string, value: string, description: string): SettingItem {
  return { id, key, value, defaultValue: value, description, createdAt: CREATED_AT, updatedAt: null };
}

function media(
  id: number,
  publicId: string,
  name: string,
  contentType: string,
  sizeBytes: number,
  extension: string,
  referenceCount: number,
): MediaItem {
  return {
    id,
    publicId,
    originalFileName: name,
    storageProvider: 'Local',
    contentType,
    extension,
    sizeBytes,
    sha256Hash: `demo-${publicId}-${sizeBytes}`,
    width: contentType.startsWith('image/') ? 512 : null,
    height: contentType.startsWith('image/') ? 512 : null,
    url: toStaticMediaUrl(publicId, name, contentType),
    uploadedBy: 'admin',
    createdAt: CREATED_AT,
    referenceCount,
  };
}

// 与 .NET 的 MediaFileRules 默认白名单一致。
const MEDIA_CONTENT_TYPE_EXTENSIONS: Record<string, string[]> = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
  'image/svg+xml': ['.svg'],
  'application/pdf': ['.pdf'],
  'text/plain': ['.txt'],
  'text/csv': ['.csv'],
  'application/json': ['.json'],
  'application/vnd.ms-excel': ['.xls'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
};

// 与 .NET 的 Path.GetExtension + NormalizeExtension 一致：取文件名最后一个点之后的部分（点在首字符时也算），
// 去首尾空白并转小写；没有点或点在末尾时没有扩展名，超过 20 个字符或含字母、数字、点以外的字符时同样视为无扩展名。
function mediaExtensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0 || dot === fileName.length - 1) return '';
  const extension = trimDotNet(fileName.slice(dot)).toLowerCase();
  return extension.length <= 20 && /^[a-z0-9.]+$/.test(extension) ? extension : '';
}

// Match the API's root-tag reader: ignore child elements and declarations in the prolog.
function readSvgDimensions(text: string): { width: number; height: number } | null {
  const prolog = /^(?:[\p{White_Space}\uFEFF]|<!--(?:[^-]|-(?!->))*-->|<\?(?:[^?]|\?+[^?>])*\?+>|<!DOCTYPE(?:[^>"'\[]|"[^"]*"|'[^']*'|\[(?:<!--(?:[^-]|-(?!->))*-->|<\?(?:[^?]|\?+[^?>])*\?+>|"[^"]*"|'[^']*'|<![A-Za-z]|[^<'"\]])*\])*>)*/u.exec(text)![0];
  const root = /^<(?:[^\p{White_Space}:>/]+:)?svg(?:\p{White_Space}(?:[^>"']|"[^"]*"|'[^']*')*)?\/?>/u.exec(text.slice(prolog.length));
  if (!root) return null;

  const attributes = new Map<string, string>();
  for (const match of root[0].matchAll(/\p{White_Space}([^\p{White_Space}=/>"']+)\p{White_Space}*=\p{White_Space}*(?:"([^"]*)"|'([^']*)')/gu)) {
    const name = match[1].toLowerCase();
    if (!['width', 'height', 'viewbox'].includes(name) || attributes.get(name)) continue;
    const value = (match[2] ?? match[3]).replace(/\r\n|[\t\r\n]|&#(?:[xX]([\da-fA-F]+)|(\d+));/g,
      (literal: string, hex?: string, decimal?: string) => {
        if (!literal.startsWith('&')) return ' ';
        const point = hex ? parseInt(hex, 16) : Number(decimal);
        const valid = point === 9 || point === 10 || point === 13 || (point >= 0x20 && point <= 0xd7ff)
          || (point >= 0xe000 && point <= 0xfffd) || (point >= 0x10000 && point <= 0x10ffff);
        return valid ? String.fromCodePoint(point) : literal;
      });
    attributes.set(name, value);
  }

  const pixelSize = (raw: string, allowUnit: boolean): number | null => {
    const text = trimDotNet(raw);
    const number = allowUnit ? text.replace(/px$/i, '') : text;
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$|^[+-]?(?:nan|infinity)$/i.test(number)) {
      if (allowUnit) return null;
      throw new Error('图片内容无效');
    }
    const value = Number(number);
    const floor = Math.floor(value);
    const rounded = value - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(value);
    if (!Number.isFinite(value) || value > 2147483647 || rounded < 1) throw new Error('图片内容无效');
    return rounded;
  };

  const width = pixelSize(attributes.get('width') ?? '', true);
  const height = pixelSize(attributes.get('height') ?? '', true);
  const parts = (attributes.get('viewbox') ?? '').split(/[ \t\r\n,]+/).map(trimDotNet).filter(Boolean);
  const boxWidth = parts.length === 4 ? pixelSize(parts[2], false) : null;
  const boxHeight = parts.length === 4 ? pixelSize(parts[3], false) : null;
  if (width !== null && height !== null) return { width, height };
  return boxWidth !== null && boxHeight !== null ? { width: boxWidth, height: boxHeight } : null;
}

function mediaReferencesFor(state: DemoState, item: MediaItem): MediaReference[] {
  const references: MediaReference[] = [];
  if (state.settings.some((setting) => setting.key === 'site.logo' && setting.value === item.url)) {
    references.push({ id: item.id * 1000, referenceType: 'site.logo', referenceKey: 'site.logo', displayName: '站点 Logo' });
  }
  for (const user of state.users.filter((user) => user.avatarMediaId === item.id)) {
    references.push({ id: item.id * 1000 + user.id, referenceType: 'user.avatar', referenceKey: String(user.id), displayName: `用户头像：${user.username}` });
  }
  for (const [index, article] of state.articles.entries()) {
    if (article.attachmentIds?.includes(item.id)) references.push({
      id: item.id * 1000 + 500 + index, referenceType: 'content.attachment',
      referenceKey: `${article.id}:${item.id}`, displayName: `文章附件：${article.id}`,
    });
  }
  return references;
}

function mediaResponse(state: DemoState, item: MediaItem) {
  return { ...item, referenceCount: mediaReferencesFor(state, item).length };
}

function articleResponse(state: DemoState, article: ArticleItem) {
  return { ...article, attachments: state.media.filter((item) => article.attachmentIds?.includes(item.id))
    .sort((a, b) => a.id - b.id).map((item) => mediaResponse(state, item)) };
}

function clearMediaReferences(state: DemoState, item: MediaItem) {
  for (const setting of state.settings.filter((setting) => setting.key === 'site.logo' && setting.value === item.url)) setting.value = '';
  for (const user of state.users.filter((user) => user.avatarMediaId === item.id)) {
    user.avatarMediaId = null;
    user.avatarUrl = null;
  }
  for (const article of state.articles) article.attachmentIds = article.attachmentIds?.filter((id) => id !== item.id);
}

function isValidAnnotation(value: unknown): value is ImageAnnotation {
  if (!value || typeof value !== 'object') return false;
  const shape = value as Record<string, unknown>;
  if (typeof shape.id !== 'string' || !shape.id.trim()) return false;
  for (const field of ['label', 'color']) if (field in shape && typeof shape[field] !== 'string') return false;
  if ('data' in shape && (!shape.data || typeof shape.data !== 'object' || Array.isArray(shape.data))) return false;
  const finite = (item: unknown) => typeof item === 'number' && Number.isFinite(item);
  if (shape.type === 'rectangle' || shape.type === 'ellipse') {
    return finite(shape.x) && finite(shape.y) && finite(shape.width) && Number(shape.width) >= 0 && finite(shape.height) && Number(shape.height) >= 0;
  }
  if (shape.type !== 'polygon' && shape.type !== 'freehand') return false;
  return Array.isArray(shape.points) && shape.points.length >= (shape.type === 'polygon' ? 3 : 2) &&
    shape.points.every((point: unknown) => !!point && typeof point === 'object' &&
      finite((point as Record<string, unknown>).x) && finite((point as Record<string, unknown>).y));
}

function toStaticMediaUrl(publicId: string, name: string, contentType: string): string {
  if (contentType.startsWith('image/')) {
    const label = encodeURIComponent(name.slice(0, 24));
    return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" viewBox="0 0 240 120"><rect width="240" height="120" rx="12" fill="%23eff6ff"/><circle cx="58" cy="60" r="28" fill="%233b82f6"/><text x="96" y="56" font-family="Arial" font-size="16" font-weight="700" fill="%231e3a8a">Tigercat</text><text x="96" y="78" font-family="Arial" font-size="12" fill="%2364758b">${label}</text></svg>`;
  }
  return `data:text/plain;charset=utf-8,${encodeURIComponent(`Static demo media: ${publicId}`)}`;
}

function task(
  id: string,
  title: string,
  description: string,
  assignee: string,
  priority: TaskItem['priority'],
  status: TaskItem['status'],
  dueAt: string,
  estimateHours: number,
  blocked: boolean,
  blockedReason: string | null = null,
): TaskItem {
  return {
    id,
    title,
    description,
    assignee,
    priority,
    status,
    dueAt,
    estimateHours,
    blocked,
    blockedReason,
    completionNote: status === 'done' ? '演示任务已完成。' : null,
    createdBy: 'system',
    createdAt: CREATED_AT,
    updatedAt: null,
    completedAt: status === 'done' ? CREATED_AT : null,
  };
}

function seedTickets(): TicketItem[] {
  return [
    {
      id: 'TK-2048',
      title: '导出报表时偶发 500 错误',
      requester: '赵敏',
      category: '缺陷',
      priority: 'high',
      status: 'progress',
      createdAt: '2026-06-28 10:24',
      updatedAt: '2026-06-29 09:02',
      satisfaction: 0,
      description: '在数据分析页导出近 90 天报表时，约 1/5 概率返回 500，刷新后可恢复。',
      messages: [
        { id: 'm-2048-1', content: '你好，导出报表偶尔会失败，麻烦看下。', direction: 'other', time: '2026-06-28 10:24' },
        { id: 'm-2048-2', content: '已收到，正在排查导出服务的超时配置。', direction: 'self', time: '2026-06-28 11:10' },
      ],
    },
    {
      id: 'TK-2050',
      title: '希望支持按部门筛选用户',
      requester: '孙莉',
      category: '需求',
      priority: 'medium',
      status: 'accepted',
      createdAt: '2026-06-27 16:40',
      updatedAt: '2026-06-28 09:15',
      satisfaction: 0,
      description: '用户管理列表希望增加“部门”筛选项，便于按团队管理成员。',
      messages: [
        { id: 'm-2050-1', content: '能否在用户列表加一个部门筛选？', direction: 'other', time: '2026-06-27 16:40' },
      ],
    },
    {
      id: 'TK-2041',
      title: '登录后偶尔跳回登录页',
      requester: '周杰',
      category: '缺陷',
      priority: 'high',
      status: 'resolved',
      createdAt: '2026-06-25 08:12',
      updatedAt: '2026-06-26 17:50',
      satisfaction: 4,
      description: '部分用户登录成功后数秒内被登出，疑似 token 续期问题。',
      messages: [
        { id: 'm-2041-1', content: '登录后过一会就被踢出来了。', direction: 'other', time: '2026-06-25 08:12' },
        { id: 'm-2041-2', content: '已修复 token 续期逻辑，请再试试。', direction: 'self', time: '2026-06-26 17:50' },
        { id: 'm-2041-3', content: '可以了，谢谢！', direction: 'other', time: '2026-06-26 18:05' },
      ],
    },
  ];
}

function seedProjects(clock: Date): ProjectItem[] {
  const wang: ProjectMemberItem = { id: 'm-wang', name: '王小虎', role: '前端', color: '#3b82f6' };
  const li: ProjectMemberItem = { id: 'm-li', name: '李工', role: '后端', color: '#22c55e' };
  const zhang: ProjectMemberItem = { id: 'm-zhang', name: '张运维', role: '运维', color: '#f59e0b' };
  const chen: ProjectMemberItem = { id: 'm-chen', name: '陈测试', role: '测试', color: '#a855f7' };
  const zhao: ProjectMemberItem = { id: 'm-zhao', name: '赵敏', role: '产品', color: '#ef4444' };
  const sun: ProjectMemberItem = { id: 'm-sun', name: '孙莉', role: '设计', color: '#14b8a6' };
  return [
    {
      id: '1001',
      name: '智能运营台',
      summary: '统一仪表盘、快捷跳转与运营指标的卡片工作台。',
      owner: '王小虎',
      department: '平台研发部',
      status: 'active',
      progress: 68,
      milestone: 2,
      budget: 86,
      startAt: formatDemoLocalDate(clock, -180),
      endAt: formatDemoLocalDate(clock, 80),
      members: [wang, li, zhao, sun],
      activities: [
        { key: 'a1', label: formatDemoActivityLabel(clock, 0, '09:20'), content: '王小虎 更新了里程碑「联调验收」', color: '#3b82f6' },
        { key: 'a2', label: formatDemoActivityLabel(clock, -1, '18:04'), content: '李工 合并权限接口联调分支', color: '#22c55e' },
        { key: 'a3', label: formatDemoActivityLabel(clock, -24, '11:12'), content: '赵敏 补充运营指标口径说明', color: '#64748b' },
      ],
    },
    {
      id: '1002',
      name: '权限治理升级',
      summary: '梳理角色权限树、入口守卫与只读演示账号策略。',
      owner: '李工',
      department: '安全治理组',
      status: 'planning',
      progress: 18,
      milestone: 0,
      budget: 42,
      startAt: formatDemoLocalDate(clock, -40),
      endAt: formatDemoLocalDate(clock, 70),
      members: [li, chen, zhang],
      activities: [
        { key: 'a1', label: formatDemoActivityLabel(clock, -4, '16:30'), content: '李工 提交权限矩阵初稿', color: '#3b82f6' },
        { key: 'a2', label: formatDemoActivityLabel(clock, -6, '10:05'), content: '陈测试 列出回归用例范围', color: '#a855f7' },
      ],
    },
    {
      id: '1003',
      name: '媒体资源中台',
      summary: '图库、裁剪、标注与文件管理共用同一套媒体契约。',
      owner: '孙莉',
      department: '内容中台',
      status: 'active',
      progress: 54,
      milestone: 1,
      budget: 63,
      startAt: formatDemoLocalDate(clock, -150),
      endAt: formatDemoLocalDate(clock, 50),
      members: [sun, wang, zhang, chen],
      activities: [
        { key: 'a1', label: formatDemoActivityLabel(clock, -2, '15:44'), content: '孙莉 完成 16:9 裁剪交互', color: '#14b8a6' },
        { key: 'a2', label: formatDemoActivityLabel(clock, -3, '09:18'), content: '张运维 调整本地媒体存储配额', color: '#f59e0b' },
      ],
    },
    {
      id: '1004',
      name: '工单协作 2.0',
      summary: '主从分栏、生命周期步骤与内部备注讨论的协作模板。',
      owner: '赵敏',
      department: '客户成功',
      status: 'paused',
      progress: 41,
      milestone: 1,
      budget: 55,
      startAt: formatDemoLocalDate(clock, -200),
      endAt: formatDemoLocalDate(clock, -5),
      members: [zhao, wang, li],
      activities: [
        { key: 'a1', label: formatDemoActivityLabel(clock, -8, '19:00'), content: '赵敏 暂停迭代，等待客服排期', color: '#f59e0b' },
        { key: 'a2', label: formatDemoActivityLabel(clock, -12, '11:26'), content: '王小虎 完成 CommentThread 接入', color: '#3b82f6' },
      ],
    },
    {
      id: '1005',
      name: '报表打印服务',
      summary: 'A4 打印布局、水印与渠道明细的导出演示。',
      owner: '陈测试',
      department: '数据分析',
      status: 'done',
      progress: 100,
      milestone: 3,
      budget: 28,
      startAt: formatDemoLocalDate(clock, -220),
      endAt: formatDemoLocalDate(clock, -45),
      members: [chen, li, zhao],
      activities: [
        { key: 'a1', label: formatDemoActivityLabel(clock, -45, '17:40'), content: '陈测试 关闭里程碑「发布上线」', color: '#22c55e' },
        { key: 'a2', label: formatDemoActivityLabel(clock, -47, '10:16'), content: '李工 补齐打印分页分隔', color: '#3b82f6' },
      ],
    },
    {
      id: '1006',
      name: '监控可观测性',
      summary: '资源水位、QPS/延迟滚动窗口与节点事件流。',
      owner: '张运维',
      department: '基础设施',
      status: 'active',
      progress: 72,
      milestone: 2,
      budget: 91,
      startAt: formatDemoLocalDate(clock, -100),
      endAt: formatDemoLocalDate(clock, 40),
      members: [zhang, li, chen, wang],
      activities: [
        { key: 'a1', label: formatDemoActivityLabel(clock, 0, '08:11'), content: '张运维 调整默认刷新间隔为 3 秒', color: '#f59e0b' },
        { key: 'a2', label: formatDemoActivityLabel(clock, -1, '21:33'), content: '李工 封顶事件流环形缓冲', color: '#22c55e' },
      ],
    },
    {
      id: '1007',
      name: '导入向导优化',
      summary: '字段映射、冲突策略与导入进度结果页的体验打磨。',
      owner: '李工',
      department: '平台研发部',
      status: 'planning',
      progress: 8,
      milestone: 0,
      budget: 36,
      startAt: formatDemoLocalDate(clock, -20),
      endAt: formatDemoLocalDate(clock, 35),
      members: [li, sun, chen],
      activities: [
        { key: 'a1', label: formatDemoActivityLabel(clock, -3, '14:22'), content: '李工 收集现有向导痛点', color: '#3b82f6' },
      ],
    },
    {
      id: '1008',
      name: '帮助中心改版',
      summary: '锚点目录、FAQ 手风琴与无限加载文章列表。',
      owner: '王小虎',
      department: '体验设计',
      status: 'done',
      progress: 100,
      milestone: 3,
      budget: 19,
      startAt: formatDemoLocalDate(clock, -240),
      endAt: formatDemoLocalDate(clock, -90),
      members: [wang, sun, zhao],
      activities: [
        { key: 'a1', label: formatDemoActivityLabel(clock, -90, '16:00'), content: '王小虎 发布帮助中心改版', color: '#22c55e' },
        { key: 'a2', label: formatDemoActivityLabel(clock, -92, '09:42'), content: '孙莉 完成目录吸顶视觉', color: '#14b8a6' },
      ],
    },
    ...generateDemoProjects(clock, [wang, li, zhang, chen, zhao, sun]),
  ];
}

function seedCalendarEvents(clock: Date): CalendarEventItem[] {
  return [
    { id: 'e1', date: formatDemoLocalDate(clock), start: '10:00', end: '11:00', title: '迭代站会', type: 'meeting', location: '线上 · 腾讯会议' },
    { id: 'e2', date: formatDemoLocalDate(clock), start: '14:30', end: '15:30', title: '组件库设计评审', type: 'review', location: '会议室 A' },
    { id: 'e3', date: formatDemoLocalDate(clock, 1), start: '16:00', end: '17:00', title: 'v1.6 发布窗口', type: 'release', location: '生产环境' },
    { id: 'e4', date: formatDemoLocalDate(clock, 3), start: '09:30', end: '10:00', title: '季度 OKR 对齐', type: 'meeting', location: '会议室 B' },
    { id: 'e5', date: formatDemoLocalDate(clock, 5), start: '15:00', end: '15:30', title: '安全合规提醒', type: 'reminder', location: '—' },
  ];
}

function seedArticles(): ArticleItem[] {
  return [
    {
      id: 'a1',
      title: '组件库 v1.6 发布说明',
      editorType: 'rich',
      body: '<h2>组件库 v1.6 发布说明</h2><p>本次更新带来内容编辑工作台，支持富文本 / Markdown / 代码三种模式互切。</p>',
      tags: ['发布', '组件库'],
      category: 'frontend',
      column: ['docs', 'guide'],
      published: false,
    },
  ];
}

function seedJobs(): JobItem[] {
  return [
    {
      id: 'JOB-1001',
      name: '每日对账批处理',
      cron: '0 2 * * *',
      concurrency: 4,
      timeout: '120',
      batchSize: '2000',
      enabled: true,
      status: 'running',
      lastRun: '2026-07-01 02:00',
      nextRun: '2026-07-02 02:00',
      progress: 64,
      phase: 1,
      start: '2026-06-30',
      end: '2026-07-02',
      color: '#22c55e',
    },
    {
      id: 'JOB-1002',
      name: '订单数据归档',
      cron: '0 3 * * 0',
      concurrency: 2,
      timeout: '300',
      batchSize: '5000',
      enabled: true,
      status: 'running',
      lastRun: '2026-06-28 03:00',
      nextRun: '2026-07-05 03:00',
      progress: 28,
      phase: 1,
      start: '2026-06-29',
      end: '2026-07-01',
      color: '#3b82f6',
    },
    {
      id: 'JOB-1003',
      name: '缓存预热',
      cron: '*/30 * * * *',
      concurrency: 8,
      timeout: '60',
      batchSize: '500',
      enabled: false,
      status: 'paused',
      lastRun: '2026-06-30 23:30',
      nextRun: '—',
      progress: 100,
      phase: 3,
      start: '2026-06-28',
      end: '2026-06-30',
      color: '#94a3b8',
    },
    {
      id: 'JOB-1004',
      name: '报表快照生成',
      cron: '0 6 * * *',
      concurrency: 1,
      timeout: '180',
      batchSize: '1000',
      enabled: true,
      status: 'failed',
      lastRun: '2026-07-01 06:00',
      nextRun: '2026-07-02 06:00',
      progress: 42,
      phase: 2,
      start: '2026-07-01',
      end: '2026-07-03',
      color: '#ef4444',
    },
  ];
}

const ARTICLE_EDITOR_TYPES: ArticleEditorType[] = ['rich', 'markdown', 'code'];
const JOB_STATUSES: JobStatus[] = ['running', 'paused', 'failed'];
function normalizeStringList(value: unknown, itemMaxLength: number, maxCount: number): string[] | null {
  if (!Array.isArray(value)) return [];
  const items = value
    .map((item) => String(item ?? '').trim())
    .filter((item) => item.length > 0);
  if (items.length > maxCount || items.some((item) => item.length > itemMaxLength)) return null;
  return items;
}

// 与 .NET 的 ApplyStatusMachine 一致：停用即暂停；重新启用时回到运行中并忽略请求里的状态；
// 已失败的保持失败；其余情况写入请求里的状态，再补上空的下次执行时间。
function applyJobStatusMachine(job: JobItem, wasEnabled: boolean, requestedStatus: JobStatus | null) {
  if (!job.enabled) {
    job.status = 'paused';
    job.nextRun = '—';
    return;
  }
  if (!wasEnabled) {
    job.status = 'running';
    if (!job.nextRun || job.nextRun === '—') job.nextRun = '待调度';
    return;
  }
  if (job.status === 'failed') return;
  if (requestedStatus) job.status = requestedStatus;
  if (!job.nextRun || job.nextRun === '—') job.nextRun = '待调度';
}

// 与 .NET 的 ValidateJobInput 一致，返回错误文案。
function validateJobInput(name: string, cron: string, concurrency: number | null, timeout: string, batchSize: string, allowEmptyName = false): string | null {
  if (!allowEmptyName && !trimDotNet(name)) return '任务名称不能为空';
  if (name.length > 120) return '任务名称长度不能超过 120';
  if (cron.length > 64) return '调度表达式长度不能超过 64';
  if (concurrency !== null && (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 20)) return '并发数需在 1-20 之间';
  if (timeout.length > 16) return '超时时间长度不能超过 16';
  if (batchSize.length > 16) return '批量条数长度不能超过 16';
  return null;
}

function processImportJobs(storageKey: string) {
  const state = readState(storageKey);
  let changed = false;
  for (const job of state.importJobs) {
    if (job.status !== 'pending' && job.status !== 'running') continue;
    const row = job.rows?.find(row => row.status === 'pending');
    if (!row) {
      job.status = 'failed';
      job.result = { imported: 0, skipped: 0, failed: 0, message: '任务没有可处理的 CSV 行，请重新选择文件导入' };
    } else {
      job.status = 'running';
      if (!row.passwordHash) row.status = row.message === '用户名已存在，跳过' ? 'skipped' : 'failed';
      else if (state.users.some(user => user.username === row.username)) { row.status = 'skipped'; row.message = '用户名已存在，跳过'; }
      else if (row.roles.some(id => !state.roles.some(role => role.id === id))) { row.status = 'failed'; row.message = '角色已变更，请重新校验角色 ID'; }
      else {
        const user: DemoUser = { id: state.nextUserId++, username: row.username, displayName: row.displayName,
          status: 0, avatarMediaId: null, avatarUrl: null, createdAt: new Date().toISOString(), updatedAt: null, roleIds: row.roles };
        state.users.push(user); state.passwords[user.username] = row.passwordHash;
        row.userId = user.id; row.status = 'success'; row.message = '已创建用户';
      }
      row.passwordHash = null;
      job.processed++;
      job.progress = Math.floor(job.processed * 100 / job.total);
      if (job.processed === job.total) job.status = 'completed';
      const imported = job.rows.filter(r => r.status === 'success').length, skipped = job.rows.filter(r => r.status === 'skipped').length, failed = job.rows.filter(r => r.status === 'failed').length;
      job.result = { imported, skipped, failed, message: `已处理 ${job.processed}/${job.total} 行，成功 ${imported}，跳过 ${skipped}，失败 ${failed}。` };
    }
    changed = true;
  }
  if (changed) writeState(storageKey, state);
  return state.importJobs.some(job => job.status === 'pending' || job.status === 'running');
}

function nowTicketLabel() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function actorName(state: DemoState, request: Request | null, init: RequestInit) {
  const username = sessionUsername(request, init);
  const user = state.users.find((item) => item.username === username);
  return user?.displayName?.trim() || username || 'unknown';
}

function nextMockId(state: DemoState, prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${state.nextMessageSeq++}`;
}

type MonitorNodeStatus = 'healthy' | 'warning' | 'critical';
type MonitorNodeState = {
  id: string;
  name: string;
  zone: string;
  cpu: number;
  memory: number;
};
type MonitorEventItem = {
  id: string;
  title: string;
  description: string;
  time: string;
  status: { label: string; variant: string };
};

const MONITOR_EVENT_TEMPLATES: Array<{ title: string; description: string; label: string; variant: string }> = [
  { title: 'API 网关流量升高', description: '入口 QPS 超过近窗均值', label: '告警', variant: 'warning' },
  { title: '工作节点恢复', description: '心跳已恢复，流量重新接入', label: '恢复', variant: 'success' },
  { title: '缓存命中率回升', description: '热点 key 预热完成', label: '正常', variant: 'success' },
  { title: 'CPU 水位抖动', description: '瞬时计算任务推高水位', label: '抖动', variant: 'info' },
  { title: '磁盘清理完成', description: '临时文件回收，可用空间回升', label: '运维', variant: 'primary' },
  { title: '延迟回落到基线', description: 'P95 延迟已回到滚动窗口中位', label: '正常', variant: 'success' },
  { title: '节点探活超时', description: '单次探活未响应，已自动重试', label: '异常', variant: 'danger' },
  { title: '自动扩容触发', description: '副本数 +1，等待就绪', label: '扩容', variant: 'info' },
];

const MONITOR_FEED_CAP = 20;

function clampMonitor(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function walkMonitor(current: number, min: number, max: number, step: number) {
  return clampMonitor(current + (Math.random() * 2 - 1) * step, min, max);
}

function monitorHealth(cpu: number, memory: number): MonitorNodeStatus {
  const load = Math.max(cpu, memory);
  if (load >= 85) return 'critical';
  if (load >= 70) return 'warning';
  return 'healthy';
}

function createMonitorEvent(tickCount: number, at: Date, template: (typeof MONITOR_EVENT_TEMPLATES)[number]): MonitorEventItem {
  return {
    id: `evt-${tickCount}-${at.getTime()}`,
    title: template.title,
    description: template.description,
    time: at.toISOString(),
    status: { label: template.label, variant: template.variant },
  };
}

const monitorWalker = {
  cpu: 54,
  memory: 61,
  disk: 67,
  qps: 1056,
  latency: 45,
  tickCount: 3,
  nodes: [
    { id: 'api-hz-1', name: 'api-hz-1', zone: '华东', cpu: 46, memory: 58 },
    { id: 'api-bj-1', name: 'api-bj-1', zone: '华北', cpu: 62, memory: 71 },
    { id: 'worker-hz-1', name: 'worker-hz-1', zone: '华东', cpu: 38, memory: 44 },
    { id: 'cache-hz-1', name: 'cache-hz-1', zone: '华东', cpu: 51, memory: 63 },
  ] as MonitorNodeState[],
  events: [
    createMonitorEvent(1, new Date(Date.now() - 9000), MONITOR_EVENT_TEMPLATES[0]),
    createMonitorEvent(2, new Date(Date.now() - 6000), MONITOR_EVENT_TEMPLATES[1]),
    createMonitorEvent(3, new Date(Date.now() - 3000), MONITOR_EVENT_TEMPLATES[2]),
  ] as MonitorEventItem[],
};

function nextMonitorSnapshot() {
  monitorWalker.tickCount += 1;
  monitorWalker.cpu = Math.round(walkMonitor(monitorWalker.cpu, 18, 96, 5));
  monitorWalker.memory = Math.round(walkMonitor(monitorWalker.memory, 28, 92, 4));
  monitorWalker.disk = Math.round(walkMonitor(monitorWalker.disk, 40, 88, 2));
  monitorWalker.qps = Math.round(walkMonitor(monitorWalker.qps, 720, 1480, 48));
  monitorWalker.latency = Math.round(walkMonitor(monitorWalker.latency, 18, 86, 3.5) * 10) / 10;
  monitorWalker.nodes = monitorWalker.nodes.map((node, index) => ({
    ...node,
    cpu: Math.round(walkMonitor(node.cpu, 16, 96, 6 + index)),
    memory: Math.round(walkMonitor(node.memory, 24, 94, 5)),
  }));
  const template = monitorWalker.tickCount < MONITOR_EVENT_TEMPLATES.length
    ? MONITOR_EVENT_TEMPLATES[monitorWalker.tickCount % MONITOR_EVENT_TEMPLATES.length]
    : MONITOR_EVENT_TEMPLATES[Math.floor(Math.random() * MONITOR_EVENT_TEMPLATES.length)];
  monitorWalker.events = [
    createMonitorEvent(monitorWalker.tickCount, new Date(), template),
    ...monitorWalker.events,
  ].slice(0, MONITOR_FEED_CAP);
  const serverTime = new Date().toISOString();
  return {
    cpu: monitorWalker.cpu,
    memory: monitorWalker.memory,
    disk: monitorWalker.disk,
    qps: monitorWalker.qps,
    latency: monitorWalker.latency,
    nodes: monitorWalker.nodes.map((node) => ({
      ...node,
      status: monitorHealth(node.cpu, node.memory),
    })),
    events: monitorWalker.events,
    serverTime,
    tickCount: monitorWalker.tickCount,
    lastTickAt: serverTime,
  };
}

function toCommentResponse(item: CommentItem) {
  return { id: item.id, content: item.content, user: item.user, time: item.time };
}

function audit(
  id: string,
  category: AuditLogItem['category'],
  eventType: string,
  title: string,
  description: string,
  actor: string | null,
): AuditLogItem {
  return {
    id,
    stream: category === 'auth' ? 'stream:auth' : 'stream:admin',
    category,
    eventType,
    occurredAtUtc: new Date(Date.now() - Math.floor(Math.random() * 1800000)).toISOString(),
    traceId: 'demo-trace',
    title,
    description,
    actor,
    data: { mode: 'static-demo', actor },
  };
}

function makeJson<T>(data: T, init?: ResponseInit): Response {
  const status = init?.status ?? 200;
  const payload: ApiResponse<T> = {
    code: status,
    message: status >= 400 ? 'Mock request failed' : 'Success',
    success: status < 400,
    data,
  };
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...(init?.headers ?? {}) },
  });
}

function makeError(message: string, status = 400, data: unknown = null): Response {
  return new Response(JSON.stringify({ code: status, message, success: false, data }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function makeBlob(content: string | ArrayBuffer, filename: string, contentType = 'text/csv; charset=utf-8'): Response {
  return new Response(new Blob([content], { type: contentType }), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}

const EXPORT_FORMATS = ['csv', 'json', 'xlsx'] as const;
const REPORT_TYPES = ['daily', 'weekly', 'monthly'] as const;
const REPORT_KPI: Record<(typeof REPORT_TYPES)[number], { visits: string; orders: string; conversionRate: string; revenue: string }> = {
  daily: { visits: '18420', orders: '642', conversionRate: '3.5%', revenue: '128600 元' },
  weekly: { visits: '126800', orders: '4380', conversionRate: '3.4%', revenue: '892400 元' },
  monthly: { visits: '542000', orders: '18960', conversionRate: '3.6%', revenue: '3846200 元' },
};
const REPORT_CHANNELS = [
  { channel: '自然搜索', channelVisits: '6820', channelOrders: '248', channelRate: '3.6%', channelAmount: '¥ 48,200' },
  { channel: '付费广告', channelVisits: '5140', channelOrders: '196', channelRate: '3.8%', channelAmount: '¥ 39,600' },
  { channel: '社交媒体', channelVisits: '3260', channelOrders: '108', channelRate: '3.3%', channelAmount: '¥ 21,400' },
  { channel: '直接访问', channelVisits: '3200', channelOrders: '90', channelRate: '2.8%', channelAmount: '¥ 19,400' },
];
const REPORT_FIELDS = ['section', 'visits', 'orders', 'conversionRate', 'revenue', 'channel', 'channelVisits', 'channelOrders', 'channelRate', 'channelAmount'];
const REPORT_KPI_FIELDS = ['visits', 'orders', 'conversionRate', 'revenue'];
const REPORT_CHANNEL_FIELDS = ['channel', 'channelVisits', 'channelOrders', 'channelRate', 'channelAmount'];
const OVERVIEW_FIELDS = ['section', 'key', 'label', 'value'];
const AUDIT_EXPORT_FIELDS = ['id', 'stream', 'category', 'eventType', 'occurredAtUtc', 'traceId', 'title', 'description', 'actor'];
const USER_EXPORT_FIELDS = ['id', 'username', 'displayName', 'status', 'createdAt', 'updatedAt', 'roles'];
const ROLE_EXPORT_FIELDS = ['id', 'name', 'description', 'createdAt', 'permissions', 'userCount'];

function parseExportFormat(url: URL): string | Response {
  const format = (url.searchParams.get('format') ?? 'csv').trim().toLowerCase();
  if (!EXPORT_FORMATS.includes(format as (typeof EXPORT_FORMATS)[number])) {
    return makeError(`不支持的格式，可选值：${EXPORT_FORMATS.join(', ')}`, 400);
  }
  return format;
}

function parseExportFields(raw: string | null, allFields: string[]): string[] {
  if (!raw?.trim()) return allFields;
  const requested = raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => allFields.some((field) => field.toLowerCase() === item.toLowerCase()))
    .map((item) => allFields.find((field) => field.toLowerCase() === item.toLowerCase()) ?? item);
  return requested.length > 0 ? requested : allFields;
}

function escapeCsv(value: unknown): string {
  const text = value == null ? '' : String(value);
  if (text.includes(',') || text.includes('"') || text.includes('\n') || text.includes('\r')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function xmlText(value: unknown): string {
  return String(value ?? '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xlsxColumn(index: number): string {
  let name = '';
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
  }
  return name;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// XLSX is a ZIP of XML parts. Stored entries keep the demo dependency-free.
function zipXlsxParts(parts: Array<[string, string]>): ArrayBuffer {
  const encoder = new TextEncoder();
  const fileChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;
  for (const [filename, text] of parts) {
    const name = encoder.encode(filename);
    const data = encoder.encode(text);
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);
    fileChunks.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    centralChunks.push(central);
    offset += local.length + data.length;
  }
  const centralSize = centralChunks.reduce((total, chunk) => total + chunk.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, parts.length, true);
  endView.setUint16(10, parts.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  const chunks = [...fileChunks, ...centralChunks, end];
  const output = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let position = 0;
  for (const chunk of chunks) {
    output.set(chunk, position);
    position += chunk.length;
  }
  return output.buffer;
}

function makeXlsx(rows: Array<Record<string, unknown>>, fields: string[]): ArrayBuffer {
  const values = [fields, ...rows.map((row) => fields.map((field) => row[field] ?? ''))];
  const sheetRows = values.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, columnIndex) =>
    `<c r="${xlsxColumn(columnIndex)}${rowIndex + 1}" t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`,
  ).join('')}</row>`).join('');
  return zipXlsxParts([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Export" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`],
  ]);
}

function makeExportFile(rows: Array<Record<string, unknown>>, fields: string[], format: string, entityName: string): Response {
  const filtered = rows.map((row) => {
    const next: Record<string, unknown> = {};
    for (const field of fields) next[field] = row[field] ?? '';
    return next;
  });

  if (format === 'json') {
    return makeBlob(JSON.stringify(filtered, null, 2), `${entityName}.json`, 'application/json; charset=utf-8');
  }

  if (format === 'xlsx') {
    return makeBlob(
      makeXlsx(filtered, fields),
      `${entityName}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }

  const csv = [
    fields.join(','),
    ...filtered.map((row) => fields.map((field) => escapeCsv(row[field])).join(',')),
  ].join('\n');

  return makeBlob(`\uFEFF${csv}`, `${entityName}.csv`, 'text/csv; charset=utf-8');
}

function statsTrend(users: DemoUser[], days: number) {
  const today = new Date().toISOString().slice(0, 10);
  const todayUtc = Date.parse(`${today}T00:00:00Z`);
  const counts = new Map<string, number>();
  for (const user of users) {
    const date = new Date(user.createdAt).toISOString().slice(0, 10);
    counts.set(date, (counts.get(date) ?? 0) + 1);
  }
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(todayUtc - (days - index - 1) * 86400000).toISOString().slice(0, 10);
    return { date, count: counts.get(date) ?? 0 };
  });
}

function filterAuditLogs(items: AuditLogItem[], url: URL): AuditLogItem[] {
  const keyword = url.searchParams.get('keyword')?.trim().toLowerCase();
  const category = url.searchParams.get('category')?.trim();
  const eventType = url.searchParams.get('eventType')?.trim();
  const actor = url.searchParams.get('actor')?.trim().toLowerCase();
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  let next = items.slice(0, 1000);
  if (keyword) {
    next = next.filter((item) => `${item.title} ${item.description} ${item.eventType}`.toLowerCase().includes(keyword));
  }
  if (category) {
    next = next.filter((item) => item.category.toLowerCase() === category.toLowerCase());
  }
  if (eventType) {
    next = next.filter((item) => item.eventType.toLowerCase() === eventType.toLowerCase());
  }
  if (actor) {
    next = next.filter((item) => (item.actor ?? '').toLowerCase().includes(actor));
  }
  if (from) {
    const value = new Date(from).getTime();
    if (!Number.isNaN(value)) next = next.filter((item) => new Date(item.occurredAtUtc).getTime() >= value);
  }
  if (to) {
    const value = new Date(to).getTime();
    if (!Number.isNaN(value)) next = next.filter((item) => new Date(item.occurredAtUtc).getTime() <= value);
  }
  return next.slice(0, 1000);
}

function readState(storageKey: string): DemoState {
  const seeded = initialState();
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DemoState>;
      if (parsed.catalogVersion !== seeded.catalogVersion) {
        writeState(storageKey, seeded);
        return seeded;
      }
      const state: DemoState = {
        ...seeded,
        ...parsed,
        tickets: parsed.tickets ?? seeded.tickets,
        approvals: restoreApprovals(parsed.approvals, seeded.approvals),
        chatMessages: parsed.chatMessages ?? seeded.chatMessages,
        comments: parsed.comments ?? seeded.comments,
        projects: parsed.projects ?? seeded.projects,
        calendarEvents: parsed.calendarEvents ?? seeded.calendarEvents,
        articles: parsed.articles ?? seeded.articles,
        jobs: parsed.jobs ?? seeded.jobs,
        importJobs: parsed.importJobs ?? seeded.importJobs,
        menuSchema: parsed.menuSchema ?? seeded.menuSchema,
        nextTicketNumber: parsed.nextTicketNumber ?? seeded.nextTicketNumber,
        nextApprovalNumber: parsed.nextApprovalNumber ?? seeded.nextApprovalNumber,
        nextJobNumber: parsed.nextJobNumber ?? seeded.nextJobNumber,
        nextImportJobNumber: parsed.nextImportJobNumber ?? seeded.nextImportJobNumber,
        nextMessageSeq: parsed.nextMessageSeq ?? seeded.nextMessageSeq,
        passwords: { ...seeded.passwords, ...(parsed.passwords ?? {}) },
        twoFactorByUser: { ...seeded.twoFactorByUser, ...(parsed.twoFactorByUser ?? {}) },
        pendingTwoFactor: parsed.pendingTwoFactor ?? {},
        pendingForgot: parsed.pendingForgot ?? {},
      };
      const seedVersion = seeded.settings.find((item) => item.key === 'security.permissionSeedVersion')!;
      const storedVersion = state.settings.find((item) => item.key === seedVersion.key);
      if (storedVersion?.value !== seedVersion.value) {
        const jobPermissionIds = new Set(permissions.filter((item) => item.code.startsWith('job:')).map((item) => item.id));
        for (const seedRole of seeded.roles) {
          const role = state.roles.find((item) => item.name === seedRole.name);
          if (role) role.permissionIds = [...new Set([...role.permissionIds, ...seedRole.permissionIds.filter((id) => jobPermissionIds.has(id))])];
        }
        const nodes = [...state.menuSchema.items, ...state.menuSchema.bottomItems];
        for (const node of nodes) {
          if (node.key === 'jobs' && !node.permission) node.permission = 'job:view';
          if (node.children) nodes.push(...node.children);
        }
        if (storedVersion) storedVersion.value = seedVersion.value;
        else state.settings.push({ ...seedVersion });
        writeState(storageKey, state);
      }
      return state;
    }
  } catch {
    // Fall through and re-seed.
  }
  writeState(storageKey, seeded);
  return seeded;
}

function userPermissionCodes(state: DemoState, username: string): string[] {
  if (username === 'demo') return [...DEMO_ACCOUNT_PERMISSIONS];
  if (username === 'admin') return permissions.map((item) => item.code);
  const user = state.users.find((item) => item.username === username);
  if (!user) return [];
  const codes = new Set<string>();
  for (const roleId of user.roleIds) {
    const role = state.roles.find((item) => item.id === roleId);
    if (!role) continue;
    for (const permissionId of role.permissionIds) {
      const permission = permissions.find((item) => item.id === permissionId);
      if (permission) codes.add(permission.code);
    }
  }
  return [...codes];
}

function requireMenuPermission(
  state: DemoState,
  request: Request | null,
  init: RequestInit,
  code: string,
): Response | null {
  const username = sessionUsername(request, init);
  if (!username) return makeError('未授权', 401);
  if (!userPermissionCodes(state, username).includes(code)) {
    return makeError('权限不足', 403);
  }
  return null;
}

function headerValue(request: Request | null, init: RequestInit, name: string): string {
  if (request?.headers.get(name)) return request.headers.get(name) ?? '';
  if (init.headers instanceof Headers) return init.headers.get(name) ?? '';
  if (Array.isArray(init.headers)) {
    const found = init.headers.find(([key]) => key.toLowerCase() === name.toLowerCase());
    return found?.[1] ?? '';
  }
  const record = init.headers as Record<string, string> | undefined;
  if (!record) return '';
  const match = Object.entries(record).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return match?.[1] ?? '';
}

function sessionUsername(request: Request | null, init: RequestInit): string {
  const authHeader =
    headerValue(request, init, 'Authorization') || headerValue(request, init, 'X-Token');
  const token = String(authHeader ?? '').replace(/^Bearer\s+/i, '');
  if (token.startsWith(`${DEMO_TOKEN}:`)) return token.slice(DEMO_TOKEN.length + 1);
  if (token === DEMO_TOKEN) return 'admin';
  return '';
}

function approvalActor(request: Request | null, init: RequestInit): string {
  const username = sessionUsername(request, init);
  if (!username) return '';
  const demo = headerValue(request, init, 'X-Demo-Actor').trim();
  if (demo) {
    const user = findContactUser(demo);
    if (user) return user.username;
  }
  return username;
}

function issueSession(username: string) {
  return {
    token: `${DEMO_TOKEN}:${username}`,
    username,
    expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString(),
  };
}

function resolveForgotUsername(channel: string, value: string): string {
  if (channel === 'email' || value.includes('@')) {
    const at = value.indexOf('@');
    if (at > 0) return normalizeUsername(value.slice(0, at));
  }
  return normalizeUsername(value);
}

function writeState(storageKey: string, state: DemoState) {
  window.sessionStorage.setItem(storageKey, JSON.stringify(state));
}

function tryWriteState(storageKey: string, state: DemoState, errorMessage: string): Response | null {
  try {
    writeState(storageKey, state);
    return null;
  } catch {
    return makeError(errorMessage, 500);
  }
}

function toUserItem(state: DemoState, user: DemoUser): UserItem {
  const roles = user.roleIds
    .map((id) => state.roles.find((role) => role.id === id))
    .filter((role): role is DemoRole => Boolean(role))
    .sort((a, b) => a.id - b.id)
    .map((role) => ({ id: role.id, name: role.name }));
  const { roleIds: _roleIds, ...rest } = user;
  return { ...rest, roles };
}

// 与 .NET 的 RolesEndpoints 一致，按名称忽略大小写识别 Admin。判断只保留这一处，最后管理员保护、批量禁用和删除、角色的更新与删除共用。
// 更新角色时 Admin 的名称保持不变，只差大小写的名称同样按重命名拒绝。
function isAdminRoleName(name: string): boolean {
  return name.toLowerCase() === 'admin';
}

// 该用户是否是唯一仍可用的 Admin：禁用或移除其 Admin 角色都会让系统失去管理员。
function isLastActiveAdmin(state: DemoState, user: DemoUser): boolean {
  const adminRole = state.roles.find((role) => isAdminRoleName(role.name));
  if (!adminRole || !user.roleIds.includes(adminRole.id)) return false;
  return !state.users.some(
    (other) => other.id !== user.id && other.status === 0 && other.roleIds.includes(adminRole.id),
  );
}

function toRoleItem(state: DemoState, role: DemoRole): RoleItem {
  return {
    id: role.id,
    name: role.name,
    description: role.description,
    createdAt: role.createdAt,
    permissions: role.permissionIds
      .map((id) => permissions.find((item) => item.id === id))
      .filter((item): item is PermissionInfo => Boolean(item))
      .sort((a, b) => a.id - b.id),
    users: state.users
      .filter((user) => user.roleIds.includes(role.id))
      .sort((a, b) => a.id - b.id)
      .map((user) => ({ id: user.id, username: user.username, displayName: user.displayName })),
  };
}

// 与 .NET 一致：权限 ID 去重后逐个核对，返回不存在的那些。
function missingPermissionIds(ids: number[]): number[] {
  return [...new Set(ids)].filter((id) => !permissions.some((item) => item.id === id));
}

function sortUsers(items: UserItem[], url: URL): UserItem[] {
  const sortBy = url.searchParams.get('sortBy')?.toLowerCase();
  const direction = url.searchParams.get('sortOrder')?.toLowerCase() === 'desc' ? -1 : 1;
  items.sort((a, b) => {
    if (sortBy === 'displayname' && Boolean(a.displayName) !== Boolean(b.displayName)) {
      return a.displayName ? -1 : 1;
    }
    const compare = sortBy === 'username' ? a.username.localeCompare(b.username) :
      sortBy === 'displayname' ? (a.displayName ?? '').localeCompare(b.displayName ?? '') :
        sortBy === 'status' ? a.status - b.status :
          sortBy === 'createdat' ? a.createdAt.localeCompare(b.createdAt) : a.id - b.id;
    return direction * (compare || a.id - b.id);
  });
  return items;
}

function sortRoles(items: RoleItem[], url: URL): RoleItem[] {
  const sortBy = url.searchParams.get('sortBy')?.toLowerCase();
  const direction = url.searchParams.get('sortOrder')?.toLowerCase() === 'desc' ? -1 : 1;
  items.sort((a, b) => {
    const compare = sortBy === 'name' ? a.name.localeCompare(b.name) :
      sortBy === 'createdat' ? a.createdAt.localeCompare(b.createdAt) : a.id - b.id;
    return direction * (compare || a.id - b.id);
  });
  return items;
}

// 与 .NET 各列表端点一致：page 最小为 1，pageSize 夹在 1 到 maxPageSize 之间。空白的 pageSize 回落到默认页大小；
// 非数字的值在 .NET 是框架级 400，这里也回落到默认值。
function page<T>(items: T[], url: URL, defaultPageSize = 10, maxPageSize = 100) {
  const current = Math.max(Number(url.searchParams.get('page') ?? '1') || 1, 1);
  const requestedSize = trimDotNet(url.searchParams.get('pageSize') ?? '');
  const rawSize = requestedSize ? Number(requestedSize) : defaultPageSize;
  const pageSize = Math.min(Math.max(Number.isInteger(rawSize) ? rawSize : defaultPageSize, 1), maxPageSize);
  const start = (current - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    total: items.length,
    page: current,
    pageSize,
  };
}

const AUDIT_RETENTION_SETTING_KEY = 'ops.auditRetentionDays';
const DEFAULT_AUDIT_RETENTION_DAYS = 90;
// 对齐 .NET 的保留天数校验。只接受 ASCII 数字、一个可选的正负号、
// 首尾的 U+0009 至 U+000D 和空格。原生 int.TryParse 接受的尾随 NUL 在此拒绝。
const RETENTION_DAYS_PATTERN = /^[ \t\n\v\f\r]*[+-]?[0-9]+[ \t\n\v\f\r]*$/;

// 与 System.Text.Json 默认编码器一致：非 ASCII、U+007F、控制字符、双引号、& ' + < > 和反引号写成 6 个字符的 \uXXXX，
// \b \t \n \f \r 和反斜杠用两个字符的短转义，其余 ASCII 原样输出。按 UTF-16 码元逐个计量。
const DOT_NET_JSON_ESCAPED = /[\u0000-\u001F\u0022\u0026\u0027\u002B\u003C\u003E\u0060\u007F-\uFFFF]/;
const JSON_SHORT_ESCAPES = new Set(['\b', '\t', '\n', '\f', '\r', '\\']);

function dotNetJsonStringLength(value: string): number {
  let length = 0;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    length += JSON_SHORT_ESCAPES.has(char) ? 2 : DOT_NET_JSON_ESCAPED.test(char) ? 6 : 1;
  }
  return length;
}

// 与 .NET 序列化通知元数据后的 JSON 长度一致，空对象是 `{}`。
function dotNetMetadataJsonLength(meta: Record<string, string>): number {
  const entries = Object.entries(meta);
  if (entries.length === 0) return 2;
  return 1 + entries.reduce(
    (total, [key, value]) => total + 6 + dotNetJsonStringLength(key) + dotNetJsonStringLength(value),
    0,
  );
}

// JSON.parse 会把 "1" 这类形如数组下标的键排到其他键之前，丢掉请求里的成员顺序；
// 请求体已通过 JSON.parse，这里按文本顺序读出 meta 对象直接成员的键名，解码后返回，重复的键每次出现都保留。
// meta 的值不是对象时返回空数组，同层其他对象的成员不读取。
function metaMemberNames(rawBody: string): string[] {
  const names: string[] = [];
  const whitespace = ' \t\n\r';
  let depth = 0;
  let metaDepth = 0;
  for (let index = 0; index < rawBody.length; index += 1) {
    const char = rawBody[index];
    if (char === '"') {
      let end = index + 1;
      while (end < rawBody.length && rawBody[end] !== '"') end += rawBody[end] === '\\' ? 2 : 1;
      let after = end + 1;
      while (whitespace.includes(rawBody[after])) after += 1;
      if (rawBody[after] === ':') {
        const name = JSON.parse(rawBody.slice(index, end + 1)) as string;
        if (depth === 1 && name === 'meta') {
          names.length = 0;
          let valueStart = after + 1;
          while (whitespace.includes(rawBody[valueStart])) valueStart += 1;
          metaDepth = rawBody[valueStart] === '{' ? depth + 1 : 0;
        } else if (depth === metaDepth) {
          names.push(name);
        }
      }
      index = after - 1;
    } else if (char === '{' || char === '[') {
      depth += 1;
    } else if (char === '}' || char === ']') {
      if (depth === metaDepth) metaDepth = 0;
      depth -= 1;
    }
  }
  return names;
}

// 与 .NET ChatEndpoints 一致：回复回显发送内容，整条回复不超过消息列上限 2000，
// 截断处落在代理对中间时向前退一个码元。
const CHAT_MESSAGE_MAX_LENGTH = 2000;
const CHAT_REPLY_PREFIX = '已收到你的消息：“';
const CHAT_REPLY_SUFFIX = '”。这是演示客服坞，稍后会有同事跟进（ChatWindow 组件示例）。';
const CHAT_REPLY_ECHO_MAX_LENGTH = CHAT_MESSAGE_MAX_LENGTH - CHAT_REPLY_PREFIX.length - CHAT_REPLY_SUFFIX.length;
const CHAT_HIGH_SURROGATE_MIN = 0xd800;
const CHAT_HIGH_SURROGATE_MAX = 0xdbff;

function buildChatReply(content: string): string {
  let echoLength = Math.min(content.length, CHAT_REPLY_ECHO_MAX_LENGTH);
  const lastCode = content.charCodeAt(echoLength - 1);
  if (echoLength < content.length && lastCode >= CHAT_HIGH_SURROGATE_MIN && lastCode <= CHAT_HIGH_SURROGATE_MAX) {
    echoLength -= 1;
  }
  return CHAT_REPLY_PREFIX + content.slice(0, echoLength) + CHAT_REPLY_SUFFIX;
}

function parseRetentionDays(value: string): number | null {
  if (!RETENTION_DAYS_PATTERN.test(value)) return null;
  const days = Number(value);
  return days >= 1 && days <= 3650 ? days : null;
}

// 与 .NET 的 AuthPolicySettings.ValidateSettingValue 一致：四个整数项按 int.TryParse 的格式和各自的范围校验，
// 密码复杂度开关只接受 true 或 false，其余 Key 不限。
const AUTH_SETTING_RANGES: Record<string, [number, number]> = {
  'auth.sessionTimeout': [5, 43200],
  'auth.maxAttempts': [1, 20],
  'auth.loginLockoutMinutes': [1, 1440],
  'auth.passwordMinLength': [6, 128],
};

function validateAuthSettingValue(key: string, value: string): string | null {
  const range = AUTH_SETTING_RANGES[key];
  if (range) {
    if (!RETENTION_DAYS_PATTERN.test(value)) return `${key} 必须为整数`;
    const parsed = Number(value);
    // int.TryParse 在超出 Int32 范围时同样失败。
    if (!Number.isInteger(parsed) || parsed > 2147483647 || parsed < -2147483648) return `${key} 必须为整数`;
    return parsed < range[0] || parsed > range[1] ? `${key} 需在 ${range[0]}-${range[1]} 之间` : null;
  }
  if (key === 'auth.requireComplexPassword' && parseDotNetBool(value) === null) return `${key} 只能为 true 或 false`;
  return null;
}

// 与 .NET TicketsEndpoints 的 NormalizeOptional、NormalizeChoice 一致：空白视为未提供并去掉首尾空白，
// 选项转小写，不在列表里时回落。
function normalizeOptional(value: string | null | undefined): string | null {
  const trimmed = value == null ? '' : trimDotNet(value);
  return trimmed || null;
}

function normalizeChoice<T extends string>(value: string | null | undefined, allowed: readonly T[], fallback: T): T {
  const normalized = normalizeOptional(value)?.toLowerCase();
  return normalized && (allowed as readonly string[]).includes(normalized) ? (normalized as T) : fallback;
}

const TASK_STATUSES: TaskItem['status'][] = ['backlog', 'todo', 'doing', 'review', 'done'];
const TASK_PRIORITIES: TaskItem['priority'][] = ['low', 'medium', 'high'];
type TaskInput = {
  title: string | null; description: string | null; assignee: string | null; priority: string | null; status: string | null;
  dueAt: string | null; estimateHours: number | null; blocked: boolean | null; blockedReason: string | null;
};

// 请求里类型不符的字段按未提供处理（.NET 是框架级 400）。
function readTaskInput(body: Record<string, unknown>): TaskInput {
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string) : null);
  return {
    title: text('title'),
    description: text('description'),
    assignee: text('assignee'),
    priority: text('priority'),
    status: text('status'),
    dueAt: text('dueAt'),
    estimateHours: typeof body.estimateHours === 'number' ? body.estimateHours : null,
    blocked: typeof body.blocked === 'boolean' ? body.blocked : null,
    blockedReason: text('blockedReason'),
  };
}

// 与 .NET 的 ValidateTaskInput 一致，传入合并后的值（请求值，缺省时为现有值）。
// 标题按去掉首尾空白后判断空白和长度，其余字段的长度按原始值计。
function validateTaskInput(
  title: string,
  description: string | null,
  assignee: string | null,
  priority: string | null,
  status: string | null,
  estimateHours: number | null,
  blockedReason: string | null,
): string | null {
  const trimmedTitle = trimDotNet(title);
  const priorityValue = normalizeOptional(priority)?.toLowerCase();
  const statusValue = normalizeOptional(status)?.toLowerCase();
  if (!trimmedTitle) return '任务标题不能为空';
  if (trimmedTitle.length > 120) return '任务标题长度不能超过 120';
  if (description !== null && description.length > 1000) return '任务说明长度不能超过 1000';
  if (assignee !== null && assignee.length > 80) return '负责人长度不能超过 80';
  if (priorityValue && !TASK_PRIORITIES.includes(priorityValue as TaskItem['priority'])) return '无效的任务优先级';
  if (statusValue && !TASK_STATUSES.includes(statusValue as TaskItem['status'])) return '无效的任务状态';
  if (estimateHours !== null && (estimateHours < 0 || estimateHours > 1000)) return '预估工时需在 0-1000 之间';
  if (blockedReason !== null && blockedReason.length > 500) return '阻塞原因长度不能超过 500';
  return null;
}

// 两个写入入口共用设置项 ops.auditRetentionDays，存量非法值按 90 处理。
function auditRetentionDays(state: DemoState): number {
  const stored = state.settings.find((item) => item.key === AUDIT_RETENTION_SETTING_KEY)?.value ?? '';
  return parseRetentionDays(stored) ?? DEFAULT_AUDIT_RETENTION_DAYS;
}

function parseBody(value: BodyInit | null | undefined): unknown {
  if (!value || typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    // 与非法 JSON 的空对象回退一致：JSON null、数组和标量没有端点声明的成员，按空对象交给各路由。
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// 对应 .NET 的全局规则：查询串含 U+0000 时返回 400。JSON 检查 JSON.parse 得到的值，与 .NET 检查模型绑定
// 结果一致。multipart 表单检查 FormData 的全部条目。Mock 没有端点的参数声明，未知成员含 NUL 时比 .NET 严，
// 差异见 docs/api.md。路径上的 %00 对应 Kestrel 的 400。
function requestContainsNul(url: URL, path: string, init: RequestInit): Response | null {
  if (/%00/i.test(path)
    || [...url.searchParams].some(([key, value]) => key.includes('\u0000') || value.includes('\u0000'))
    || (typeof init.body === 'string' && jsonContainsNul(init.body))) {
    return makeError('请求参数不能包含 NUL 字符', 400);
  }
  if (init.body instanceof FormData) {
    for (const [name, value] of init.body.entries()) {
      const text = typeof value === 'string' ? value : value.name + value.type;
      if (name.includes('\u0000') || text.includes('\u0000')) return makeError('请求参数不能包含 NUL 字符', 400);
    }
  }
  return null;
}

// 检查解析后的值：对象的键、字符串值和数组元素。同名成员出现多次时 JSON.parse 只保留最后一个，
// 被覆盖的前值不检查，.NET 的模型绑定同样只保留最后一个。非法 JSON 不在这里判断。
function jsonContainsNul(text: string): boolean {
  try {
    return valueContainsNul(JSON.parse(text));
  } catch {
    return false;
  }
}

function valueContainsNul(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('\u0000');
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).some(([key, item]) => key.includes('\u0000') || valueContainsNul(item));
  }
  return false;
}

async function handleRequest(input: RequestInfo | URL, init: RequestInit, storageKey: string, resumeImports: () => void): Promise<Response> {
  const request = input instanceof Request ? input : null;
  const method = (init.method ?? request?.method ?? 'GET').toUpperCase();
  const rawUrl = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
  const url = new URL(rawUrl, window.location.origin);
  const state = readState(storageKey);
  const body = parseBody(init.body ?? null) as Record<string, unknown>;
  const path = url.pathname;

  const nulError = requestContainsNul(url, path, init);
  if (nulError) return nulError;

  if (path === '/api/health' && method === 'GET') {
    const healthy = (target: string) => ({ status: 'healthy', target, message: null });
    return makeJson({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      details: {
        database: healthy('in-memory'),
        redis: healthy('in-memory'),
        eventChannel: healthy('in-memory'),
        mediaStorage: healthy('sessionStorage'),
        configuration: healthy('static-demo'),
        security: healthy('static-demo'),
      },
    });
  }

  if (path === '/api/info' && method === 'GET') {
    return makeJson({ name: 'Tigercat Admin', version: 'static-demo', description: 'Frontend static mock API' });
  }

  if (path === '/api/home' && method === 'GET') return makeJson('Hello world');

  if (path === '/api/monitor/snapshot' && method === 'GET') {
    return makeJson(nextMonitorSnapshot());
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const username = normalizeUsername(String(body.username ?? ''));
    const password = String(body.password ?? '');
    const user = state.users.find((item) => item.username === username);
    const expected = state.passwords[username];
    const passwordMatches = expected
      ? isImportPasswordHash(expected) ? await matchesImportPassword(expected, password) : expected === password
      : false;
    if ((username !== 'demo' && (!user || user.status !== 0)) || !passwordMatches) {
      return makeError('用户名或密码错误', 401);
    }
    const latest = readState(storageKey);
    const currentUser = latest.users.find((item) => item.username === username);
    if ((username !== 'demo' && (!currentUser || currentUser.status !== 0)) || latest.passwords[username] !== expected) {
      return makeError('用户名或密码错误', 401);
    }
    if (latest.twoFactorByUser[username]) {
      const challengeId = `challenge-${username}-${Date.now()}`;
      latest.pendingTwoFactor[username] = challengeId;
      writeState(storageKey, latest);
      return makeJson({ requiresTwoFactor: true, username, challengeId });
    }
    return makeJson(issueSession(username));
  }

  if (path === '/api/auth/two-factor/verify' && method === 'POST') {
    const username = normalizeUsername(String(body.username ?? ''));
    const code = String(body.code ?? '').trim();
    const challengeId = body.challengeId ? String(body.challengeId) : '';
    const pending = state.pendingTwoFactor[username];
    if (!pending || (challengeId && challengeId !== pending) || code !== DEMO_OTP_CODE || !state.twoFactorByUser[username]) {
      return makeError('验证码错误', 401);
    }
    delete state.pendingTwoFactor[username];
    writeState(storageKey, state);
    return makeJson(issueSession(username));
  }

  if (path === '/api/auth/two-factor' && method === 'GET') {
    const username = sessionUsername(request, init);
    if (!username) return makeError('未授权', 401);
    return makeJson({ enabled: Boolean(state.twoFactorByUser[username]) });
  }

  if (path === '/api/auth/two-factor' && method === 'PUT') {
    const username = sessionUsername(request, init);
    if (!username) return makeError('未授权', 401);
    const enabled = Boolean(body.enabled);
    state.twoFactorByUser[username] = enabled;
    writeState(storageKey, state);
    return makeJson({ enabled });
  }

  if (path === '/api/auth/forgot-password/code' && method === 'POST') {
    const target = trimDotNet(String(body.target ?? ''));
    if (!target) return makeError('请输入邮箱或手机号', 400);
    const channel = String(body.channel ?? '').toLowerCase() === 'email' || target.includes('@') ? 'email' : 'phone';
    state.pendingForgot[`${channel}:${normalizeUsername(target)}`] = DEMO_OTP_CODE;
    writeState(storageKey, state);
    return makeJson({ sentTo: target });
  }

  if (path === '/api/auth/forgot-password' && method === 'POST') {
    const target = trimDotNet(String(body.target ?? ''));
    const code = String(body.code ?? '');
    const password = String(body.password ?? '');
    const channel = String(body.channel ?? '').toLowerCase() === 'email' || target.includes('@') ? 'email' : 'phone';
    const key = `${channel}:${normalizeUsername(target)}`;
    const pending = state.pendingForgot[key];
    if (!target) return makeError('请输入邮箱或手机号', 400);
    if (!pending || code !== DEMO_OTP_CODE) return makeError('验证码错误', 400);
    // 与 .NET 一样按当前的密码策略（最小长度、空白、复杂度）校验。
    const passwordError = validateImportPassword(password, state);
    if (passwordError) return makeError(passwordError, 400);
    const username = resolveForgotUsername(channel, target);
    if (state.passwords[username] !== undefined) {
      state.passwords[username] = password;
      const user = state.users.find((item) => item.username === username);
      if (user) user.updatedAt = new Date().toISOString();
    }
    delete state.pendingForgot[key];
    writeState(storageKey, state);
    return makeJson({ message: '密码重置成功' });
  }

  if (path === '/api/auth/register' && method === 'POST') {
    const username = normalizeUsername(String(body.username ?? ''));
    const password = String(body.password ?? '');
    if (!username || !trimDotNet(password)) return makeError('用户名或密码不能为空', 400);
    const usernameError = validateImportUsername(username);
    if (usernameError) return makeError(usernameError, 400);
    const passwordError = validateImportPassword(password, state);
    if (passwordError) return makeError(passwordError, 400);
    if (state.users.some((user) => user.username === username)) return makeError('用户已存在', 409);
    const passwordHash = await hashImportPassword(password);
    const latest = readState(storageKey);
    if (latest.users.some((user) => user.username === username)) return makeError('用户已存在', 409);
    latest.users.push({
      id: latest.nextUserId++,
      username,
      displayName: null,
      status: 0,
      avatarMediaId: null,
      avatarUrl: null,
      createdAt: new Date().toISOString(),
      updatedAt: null,
      roleIds: [],
    });
    latest.passwords[username] = passwordHash;
    return tryWriteState(storageKey, latest, '用户注册失败') ?? makeJson({ username }, { status: 201 });
  }

  if (path === '/api/auth/change-password' && method === 'POST') {
    const username = sessionUsername(request, init);
    if (!username) return makeError('未授权', 401);
    const expected = state.passwords[username];
    const oldPassword = String(body.oldPassword ?? '');
    if (!expected || !(isImportPasswordHash(expected) ? await matchesImportPassword(expected, oldPassword) : expected === oldPassword)) {
      return makeError('旧密码错误', 401);
    }
    const newPassword = String(body.newPassword ?? '');
    const passwordError = validateImportPassword(newPassword, state);
    if (passwordError) return makeError(passwordError, 400);
    const passwordHash = await hashImportPassword(newPassword);
    const latest = readState(storageKey);
    if (latest.passwords[username] !== expected) return makeError('旧密码错误', 401);
    latest.passwords[username] = passwordHash;
    const user = latest.users.find((item) => item.username === username);
    if (user) user.updatedAt = new Date().toISOString();
    writeState(storageKey, latest);
    return makeJson({ message: '密码修改成功' });
  }
  if (path === '/api/auth/logout' && method === 'POST') return makeJson({ message: '退出成功' });

  if (path === '/api/menus/schema' && method === 'GET') {
    const username = sessionUsername(request, init);
    if (!username) return makeError('未授权', 401);
    return makeJson(cloneMenuSchemaPayload(state.menuSchema));
  }

  if (path === '/api/menus/nodes' && method === 'POST') {
    const denied = requireMenuPermission(state, request, init, 'menu:create');
    if (denied) return denied;
    const result = createMenuNode(state.menuSchema, body as MockMenuNodeWrite);
    if (!result.ok) return makeError(result.message, result.status);
    writeState(storageKey, state);
    return makeJson(result.node, { status: 201 });
  }

  const menuNodeMatch = path.match(/^\/api\/menus\/nodes\/([^/]+)$/);
  if (menuNodeMatch) {
    const key = decodeURIComponent(menuNodeMatch[1]);
    if (method === 'PUT') {
      const denied = requireMenuPermission(state, request, init, 'menu:edit');
      if (denied) return denied;
      const result = updateMenuNode(state.menuSchema, key, body as MockMenuNodeWrite);
      if (!result.ok) return makeError(result.message, result.status);
      writeState(storageKey, state);
      return makeJson(result.node);
    }
    if (method === 'DELETE') {
      const denied = requireMenuPermission(state, request, init, 'menu:delete');
      if (denied) return denied;
      const result = deleteMenuNode(state.menuSchema, key);
      if (!result.ok) return makeError(result.message, result.status);
      writeState(storageKey, state);
      return makeJson({ message: result.message });
    }
  }

  if (path === '/api/auth/permissions' && method === 'GET') {
    const username = sessionUsername(request, init);
    if (!username) return makeError('未授权', 401);
    const codes = userPermissionCodes(state, username);
    const accountPermissions = permissions.filter((item) => codes.includes(item.code));
    return makeJson({ username, permissions: accountPermissions });
  }

  if (path === '/api/stats/overview' && method === 'GET') {
    return makeJson({
      totalUsers: state.users.length,
      activeUsers: state.users.filter((item) => item.status === 0).length,
      disabledUsers: state.users.filter((item) => item.status !== 0).length,
      totalRoles: state.roles.length,
      totalPermissions: permissions.length,
    });
  }

  if (path === '/api/stats/trend' && method === 'GET') {
    const days = Math.min(Math.max(Math.trunc(Number(url.searchParams.get('days') ?? '7') || 7), 1), 90);
    return makeJson({ points: statsTrend(state.users, days) });
  }

  if (path === '/api/users' && method === 'GET') {
    const denied = requireMenuPermission(state, request, init, 'user:view');
    if (denied) return denied;
    const keyword = url.searchParams.get('keyword')?.trim().toLowerCase();
    const status = url.searchParams.get('status');
    let items = state.users.map((user) => toUserItem(state, user));
    if (keyword) {
      items = items.filter((user) =>
        `${user.username} ${user.displayName ?? ''}`.toLowerCase().includes(keyword),
      );
    }
    if (status !== null) items = items.filter((user) => user.status === Number(status));
    return makeJson(page(sortUsers(items, url), url));
  }

  if (path === '/api/users' && method === 'POST') {
    const username = normalizeUsername(String(body.username ?? ''));
    const password = String(body.password ?? '');
    const displayName = body.displayName == null ? null : String(body.displayName);
    // 校验的就是下面要保存的小写化用户名，保存值才始终满足用户名契约；CSV 导入相同。
    const validationError = validateImportUser(username, password, displayName, state);
    if (validationError) return makeError(validationError, 400);
    if (state.users.some((user) => user.username === username)) return makeError('用户已存在', 409);
    const roleIds = Array.isArray(body.roleIds) ? [...new Set(body.roleIds as number[])] : [];
    const missingRoleIds = roleIds.filter((id) => typeof id !== 'number' || !Number.isInteger(id) || !state.roles.some((role) => role.id === id));
    if (missingRoleIds.length) {
      return makeError(`以下角色 ID 不存在: ${missingRoleIds.join(', ')}`, 400);
    }
    const passwordHash = await hashImportPassword(password);
    const latest = readState(storageKey);
    if (latest.users.some((user) => user.username === username)) return makeError('用户已存在', 409);
    const missingLatestRoleIds = roleIds.filter((id) => !latest.roles.some((role) => role.id === id));
    if (missingLatestRoleIds.length) {
      return makeError(`以下角色 ID 不存在: ${missingLatestRoleIds.join(', ')}`, 400);
    }
    const user: DemoUser = {
      id: latest.nextUserId++,
      username,
      displayName,
      status: 0,
      avatarMediaId: null,
      avatarUrl: null,
      createdAt: new Date().toISOString(),
      updatedAt: null,
      roleIds,
    };
    latest.users.push(user);
    latest.passwords[username] = passwordHash;
    writeState(storageKey, latest);
    return makeJson(toUserItem(latest, user), { status: 201 });
  }

  const userIdMatch = path.match(/^\/api\/users\/(\d+)$/);
  if (userIdMatch) {
    const user = state.users.find((item) => item.id === Number(userIdMatch[1]));
    if (!user) return makeError('用户不存在', 404);
    if (method === 'GET') return makeJson(toUserItem(state, user));
    if (method === 'PUT') {
      // 与 .NET 一致：displayName 传 null 等于未提供；status 只接受 0 和 1；roleIds 全部存在才写入；
      // 带密码时按当前密码策略校验后重置，密码由管理员在编辑表单里填写。
      const displayName = body.displayName == null ? null : String(body.displayName);
      if (displayName !== null && displayName.length > 100) return makeError('显示名称长度不能超过 100', 400);
      const status = body.status == null ? null : body.status;
      if (status !== null && status !== 0 && status !== 1) return makeError('无效的用户状态', 400);
      if (status === 1) {
        if (user.username.toLowerCase() === sessionUsername(request, init).toLowerCase()) {
          return makeError('不能禁用当前登录用户', 400);
        }
        if (isLastActiveAdmin(state, user)) return makeError('不能禁用最后一个可用管理员用户', 400);
      }
      const password = typeof body.password === 'string' && trimDotNet(body.password) ? body.password : '';
      const passwordError = password ? validateImportPassword(password, state) : null;
      if (passwordError) return makeError(passwordError, 400);
      let avatarMediaId = user.avatarMediaId;
      if (typeof body.avatarMediaId === 'number') {
        const media = state.media.find((item) => item.id === body.avatarMediaId);
        if (body.avatarMediaId > 0 && !media) return makeError('头像媒体资源不存在', 400);
        if (media && !media.contentType.startsWith('image/')) return makeError('头像只能使用图片媒体资源', 400);
        avatarMediaId = body.avatarMediaId > 0 ? body.avatarMediaId : null;
      }
      const roleIds = Array.isArray(body.roleIds) ? [...new Set(body.roleIds as number[])] : null;
      const passwordHash = password ? await hashImportPassword(password) : null;
      // Re-read after async password hashing so another request cannot overwrite newer users.
      // 只写请求明确更新的字段，省略的 displayName 保留异步期间其他请求保存的值。
      const latest = readState(storageKey);
      const latestUser = latest.users.find((item) => item.id === user.id);
      if (!latestUser) return makeError('用户不存在', 404);
      // 角色和最后管理员的校验放在异步哈希之后、按最新状态做，期间的角色删除和管理员变化才拦得住；
      // 禁用校验因此在这里再查一次。与 .NET UpdateUser 一致，Admin 角色移除校验读本次更新后的状态。
      if (status === 1 && isLastActiveAdmin(latest, latestUser)) return makeError('不能禁用最后一个可用管理员用户', 400);
      if (roleIds) {
        const missingRoleIds = roleIds.filter((id) => typeof id !== 'number' || !Number.isInteger(id) || !latest.roles.some((role) => role.id === id));
        if (missingRoleIds.length) return makeError(`以下角色 ID 不存在: ${missingRoleIds.join(', ')}`, 400);
        const adminRoleId = latest.roles.find((role) => isAdminRoleName(role.name))?.id;
        if (adminRoleId !== undefined && !roleIds.includes(adminRoleId) && (status ?? latestUser.status) === 0 && isLastActiveAdmin(latest, latestUser)) {
          return makeError('不能移除最后一个可用管理员用户的 Admin 角色', 400);
        }
      }
      if (displayName !== null) latestUser.displayName = displayName;
      if (status !== null) latestUser.status = status;
      if (roleIds) latestUser.roleIds = roleIds;
      if (avatarMediaId !== user.avatarMediaId) {
        latestUser.avatarMediaId = avatarMediaId;
        latestUser.avatarUrl = latest.media.find((item) => item.id === avatarMediaId)?.url ?? null;
      }
      if (passwordHash) latest.passwords[latestUser.username] = passwordHash;
      latestUser.updatedAt = new Date().toISOString();
      writeState(storageKey, latest);
      return makeJson(toUserItem(latest, latestUser));
    }
    if (method === 'DELETE') {
      if (user.username === 'admin') return makeError('不能删除自己');
      state.users = state.users.filter((item) => item.id !== user.id);
      writeState(storageKey, state);
      return makeJson({ message: '删除成功' });
    }
  }

  if (path === '/api/users/batch-status' && method === 'POST') {
    const denied = requireMenuPermission(state, request, init, 'user:edit');
    if (denied) return denied;
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids as number[])] : [];
    if (!ids.length) return makeError('请选择要更新状态的用户', 400);
    const status = body.status;
    if (status !== 0 && status !== 1) return makeError('无效的用户状态', 400);
    const users = state.users.filter((user) => ids.includes(user.id));
    const missingIds = ids.filter((id) => !users.some((user) => user.id === id));
    if (missingIds.length) return makeError(`以下用户 ID 不存在: ${missingIds.join(', ')}`, 404);
    if (status === 1) {
      const username = sessionUsername(request, init);
      if (users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
        return makeError('不能禁用当前登录用户', 400);
      }
      const adminRoleId = state.roles.find((role) => isAdminRoleName(role.name))?.id;
      if (adminRoleId !== undefined && users.some((user) => user.roleIds.includes(adminRoleId)) &&
        !state.users.some((user) => !ids.includes(user.id) && user.status === 0 && user.roleIds.includes(adminRoleId))) {
        return makeError('不能禁用最后一个可用管理员用户', 400);
      }
    }
    const updatedAt = new Date().toISOString();
    for (const user of users) {
      user.status = status;
      user.updatedAt = updatedAt;
    }
    writeState(storageKey, state);
    return makeJson({ message: `成功更新 ${users.length} 个用户状态` });
  }

  if (path === '/api/users/batch-delete' && method === 'POST') {
    const denied = requireMenuPermission(state, request, init, 'user:delete');
    if (denied) return denied;
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))] : [];
    if (!ids.length) return makeError('请选择要删除的用户', 400);
    const users = state.users.filter((user) => ids.includes(user.id));
    if (!users.length) return makeError('未找到任何要删除的用户', 404);
    const username = sessionUsername(request, init);
    if (users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
      return makeError('不能删除当前登录用户', 400);
    }
    const adminRoleId = state.roles.find((role) => isAdminRoleName(role.name))?.id;
    if (adminRoleId !== undefined && users.some((user) => user.roleIds.includes(adminRoleId)) &&
      !state.users.some((user) => !ids.includes(user.id) && user.roleIds.includes(adminRoleId))) {
      return makeError('不能删除最后一个管理员用户', 400);
    }
    state.users = state.users.filter((user) => !ids.includes(user.id));
    for (const user of users) {
      delete state.passwords[user.username];
      delete state.twoFactorByUser[user.username];
    }
    writeState(storageKey, state);
    return makeJson({ message: `成功删除 ${users.length} 个用户` });
  }

  if ((path === '/api/roles' || path === '/api/roles/permissions') && method === 'GET') {
    const denied = requireMenuPermission(state, request, init, 'role:view');
    if (denied) return denied;
  }

  if (path === '/api/roles/permissions' && method === 'GET') return makeJson(permissions);

  if (path === '/api/roles' && method === 'GET') {
    const keyword = url.searchParams.get('keyword')?.trim().toLowerCase();
    let items = state.roles.map((role) => toRoleItem(state, role));
    if (keyword) {
      items = items.filter((role) => `${role.name} ${role.description ?? ''}`.toLowerCase().includes(keyword));
    }
    return makeJson(page(sortRoles(items, url), url));
  }

  if (path === '/api/roles' && method === 'POST') {
    const name = String(body.name ?? '').trim();
    // 与 .NET 一致：名称 2-50 字符且不能用保留名 Admin，描述最长 200，权限 ID 全部存在才创建。
    if (!name) return makeError('角色名称不能为空', 400);
    if (name.length < 2 || name.length > 50) return makeError('角色名称长度需在 2-50 之间', 400);
    if (isAdminRoleName(name)) return makeError('角色名称为系统保留，不能使用 Admin', 400);
    const description = body.description == null ? null : String(body.description);
    if (description !== null && description.length > 200) return makeError('描述长度不能超过 200', 400);
    const permissionIds = Array.isArray(body.permissionIds) ? [...new Set(body.permissionIds as number[])] : [];
    const missing = missingPermissionIds(permissionIds);
    if (missing.length) return makeError(`以下权限 ID 不存在: ${missing.join(', ')}`, 400);
    if (state.roles.some((role) => role.name.toLowerCase() === name.toLowerCase())) {
      return makeError('角色名称已存在', 409);
    }
    const role: DemoRole = {
      id: state.nextRoleId++,
      name,
      description,
      createdAt: new Date().toISOString(),
      permissionIds,
    };
    state.roles.push(role);
    writeState(storageKey, state);
    return makeJson(toRoleItem(state, role), { status: 201 });
  }

  const rolePermissionMatch = path.match(/^\/api\/roles\/(\d+)\/permissions$/);
  if (rolePermissionMatch && method === 'PUT') {
    const role = state.roles.find((item) => item.id === Number(rolePermissionMatch[1]));
    if (!role) return makeError('角色不存在', 404);
    if (isAdminRoleName(role.name)) return makeError('不能修改管理员角色的权限', 400);
    if (!Array.isArray(body.permissionIds)) return makeError('请提供权限 ID 列表', 400);
    const permissionIds = [...new Set(body.permissionIds as number[])];
    const missing = missingPermissionIds(permissionIds);
    if (missing.length) return makeError(`以下权限 ID 不存在: ${missing.join(', ')}`, 400);
    role.permissionIds = permissionIds;
    writeState(storageKey, state);
    return makeJson(toRoleItem(state, role));
  }

  const roleIdMatch = path.match(/^\/api\/roles\/(\d+)$/);
  if (roleIdMatch) {
    const role = state.roles.find((item) => item.id === Number(roleIdMatch[1]));
    if (!role) return makeError('角色不存在', 404);
    if (method === 'GET') return makeJson(toRoleItem(state, role));
    if (method === 'PUT') {
      // 与 .NET 一致：Admin 不能改名（只差大小写也算改名，按 .NET 的 string.Trim 去首尾空白后精确比较）、不能带 permissionIds；
      // 其余校验全部通过后写入，重名返回 409。
      const isAdminRole = isAdminRoleName(role.name);
      if (isAdminRole && body.name != null && trimDotNet(String(body.name)) !== 'Admin') {
        return makeError('不能重命名管理员角色', 400);
      }
      if (isAdminRole && body.permissionIds != null) return makeError('不能修改管理员角色的权限', 400);
      const name = body.name == null ? role.name : trimDotNet(String(body.name));
      if (body.name != null && (name.length < 2 || name.length > 50)) return makeError('角色名称长度需在 2-50 之间', 400);
      if (isAdminRoleName(name) && !isAdminRole) return makeError('不能使用保留的角色名称', 400);
      const requestedDescription = body.description == null ? null : String(body.description);
      if (requestedDescription !== null && requestedDescription.length > 200) return makeError('描述长度不能超过 200', 400);
      const description = requestedDescription ?? role.description;
      const permissionIds = body.permissionIds == null || !Array.isArray(body.permissionIds)
        ? role.permissionIds
        : [...new Set(body.permissionIds as number[])];
      const missing = missingPermissionIds(permissionIds);
      if (missing.length) return makeError(`以下权限 ID 不存在: ${missing.join(', ')}`, 400);
      if (state.roles.some((item) => item.id !== role.id && item.name.toLowerCase() === name.toLowerCase())) {
        return makeError('角色名称已存在', 409);
      }
      role.name = name;
      role.description = description;
      role.permissionIds = permissionIds;
      writeState(storageKey, state);
      return makeJson(toRoleItem(state, role));
    }
    if (method === 'DELETE') {
      if (isAdminRoleName(role.name)) return makeError('不能删除管理员角色');
      state.roles = state.roles.filter((item) => item.id !== role.id);
      state.users.forEach((user) => {
        user.roleIds = user.roleIds.filter((id) => id !== role.id);
      });
      writeState(storageKey, state);
      return makeJson({ message: '删除成功' });
    }
  }

  if (path === '/api/settings' && method === 'GET') {
    const denied = requireMenuPermission(state, request, init, 'setting:view');
    if (denied) return denied;
    // 与 .NET 和文档一致：按 Key 升序返回，设置页按这个顺序排列分组。
    return makeJson([...state.settings].sort((a, b) => a.key.localeCompare(b.key)));
  }

  if (path === '/api/settings' && method === 'PUT') {
    // 与 .NET 一致：数组不能为空；逐项校验后按去掉首尾空白的 Key 去重（后值覆盖）；
    // 有不存在的 Key 时整体 404、不写入；响应只含更新项，按 Key 升序。
    // Key 按 docs/api/settings.md 的规则精确匹配（区分大小写），与 .NET 一致。
    if (!Array.isArray(body.settings) || !body.settings.length) return makeError('设置项不能为空', 400);
    const updates = body.settings as Array<{ key: string; value: string }>;
    for (const update of updates) {
      if (update == null || typeof update.key !== 'string' || !trimDotNet(update.key)) return makeError('设置项 Key 不能为空', 400);
      if (update.value == null) return makeError(`设置项 '${update.key}' 的 Value 不能为 null`, 400);
      if (typeof update.value !== 'string') return makeError(`设置项 '${update.key}' 的 Value 必须为字符串`, 400);
      if (update.value.length > 2000) return makeError(`设置项 '${update.key}' 的 Value 长度不能超过 2000`, 400);
      const key = trimDotNet(update.key);
      const valueError = validateAuthSettingValue(key, update.value)
        ?? (key === AUDIT_RETENTION_SETTING_KEY && parseRetentionDays(update.value) === null ? '审计日志保留天数需在 1-3650 之间' : null);
      if (valueError) return makeError(valueError, 400);
    }
    const normalized = new Map<string, string>();
    for (const update of updates) {
      normalized.set(trimDotNet(update.key), update.value);
    }
    const missingKeys = [...normalized.keys()].filter((key) => !state.settings.some((setting) => setting.key === key));
    if (missingKeys.length) return makeError(`以下设置项不存在: ${missingKeys.join(', ')}`, 404);
    const changedKeys: string[] = [];
    const updated: SettingItem[] = [];
    const updatedAt = new Date().toISOString();
    for (const [key, value] of normalized) {
      const item = state.settings.find((setting) => setting.key === key)!;
      // 与 .NET 一致：种子里取值为布尔的两个 Key 按 bool.TryParse 的规则解析后，以小写的 true / false 入库。
      const flag = key === 'auth.requireComplexPassword' || key === 'theme.compactMode' ? parseDotNetBool(value) : null;
      item.value = flag === null ? value : String(flag);
      item.updatedAt = updatedAt;
      changedKeys.push(item.key);
      updated.push(item);
    }
    updated.sort((a, b) => a.key.localeCompare(b.key));
    if (changedKeys.length > 0) {
      const notificationId = `notif-setting-${Date.now()}-${state.nextMessageSeq++}`;
      const notificationTime = new Date().toISOString();
      state.notifications.unshift({
        id: notificationId,
        groupKey: changedKeys.some((key) => key.startsWith('auth.')) ? 'security' : 'ops',
        title: '系统设置已更新',
        description: `admin 更新了 ${changedKeys.join(', ')}。`,
        time: notificationTime,
        createdAt: notificationTime,
        read: false,
        readAt: null,
        updatedAt: null,
        toastType: changedKeys.some((key) => key.startsWith('auth.')) ? 'warning' : 'info',
        meta: { source: 'settings', severity: 'low', eventType: 'admin.setting.updated' },
        linkUrl: `/settings?key=${encodeURIComponent(changedKeys[0])}`,
      });
      const event = audit(
        `audit-setting-${Date.now()}`,
        'system',
        'admin.setting.updated',
        '系统设置已更新',
        `admin 更新了 ${changedKeys.join(', ')}。`,
        'admin',
      );
      event.data.changedKeys = JSON.stringify(changedKeys);
      state.auditLogs.unshift(event);
    }
    writeState(storageKey, state);
    return makeJson(updated);
  }

  const settingMatch = path.match(/^\/api\/settings\/(.+)$/);
  if (settingMatch && method === 'GET') {
    const item = state.settings.find((setting) => setting.key === decodeURIComponent(settingMatch[1]));
    return item ? makeJson(item) : makeError('设置项不存在', 404);
  }

  if (path === '/api/notifications' && method === 'GET') {
    const denied = requireMenuPermission(state, request, init, 'notification:view');
    if (denied) return denied;
    let items = [...state.notifications];
    const groupKey = url.searchParams.get('groupKey');
    const unread = url.searchParams.get('unread');
    if (groupKey) items = items.filter((item) => item.groupKey === groupKey);
    if (unread === 'true') items = items.filter((item) => !item.read);
    if (unread === 'false') items = items.filter((item) => item.read);
    items.sort((a, b) => Number(a.read) - Number(b.read) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return makeJson(page(items, url, 50));
  }

  if (path === '/api/notifications' && method === 'POST') {
    const title = trimDotNet(String(body.title ?? ''));
    if (!title) return makeError('标题不能为空', 400);
    if (title.length > 120) return makeError('标题长度不能超过 120', 400);
    const groupKey = trimDotNet(String(body.groupKey ?? '')).toLowerCase();
    if (!['ops', 'security', 'release'].includes(groupKey)) {
      return makeError('无效的通知分组', 400);
    }
    const toastType = trimDotNet(String(body.toastType ?? '')).toLowerCase();
    if (!['info', 'success', 'warning', 'error'].includes(toastType)) {
      return makeError('无效的通知类型', 400);
    }
    const rawLink = body.linkUrl == null ? '' : trimDotNet(String(body.linkUrl));
    // 与 .NET 一致：写入口校验的就是最终保存的值，规则与前端 isSafeInternalLink 相同，保存的值不能含任何空白。
    // 浏览器解析 URL 前会先去掉制表符和换行，两条斜杠之间夹着它们的路径会变成协议相对地址，所以不能按去掉后的值放行。
    // 空白集合 [\s\u0085] 与 .NET 的 char.IsWhiteSpace 加 U+FEFF 是同一集合。
    if (rawLink && !(rawLink.startsWith('/') && !rawLink.startsWith('//') && !rawLink.includes('\\') && !/[\s\u0085]/.test(rawLink))) {
      return makeError('通知链接必须是站内路径', 400);
    }
    if (rawLink.length > 500) return makeError('通知链接长度不能超过 500', 400);
    const description = trimDotNet(String(body.description ?? ''));
    if (description.length > 1000) return makeError('描述长度不能超过 1000', 400);
    const now = new Date().toISOString();
    const rawMeta = body.meta && typeof body.meta === 'object' && !Array.isArray(body.meta)
      ? body.meta as Record<string, unknown>
      : {};
    // 与 .NET 一致，分两步合并：解码后完全相同的键只保留首次出现的位置，值取末次的，JSON.parse 的结果已是末次值；
    // 再按这个顺序去空白，后出现的值覆盖先出现的。
    const meta = Object.fromEntries(
      [...new Set(metaMemberNames(typeof init.body === 'string' ? init.body : ''))]
        .filter((key) => trimDotNet(key) && rawMeta[key] != null)
        .map((key) => [trimDotNet(key), String(rawMeta[key])]),
    );
    if (dotNetMetadataJsonLength(meta) > 2000) return makeError('元数据长度不能超过 2000', 400);
    const item: NotificationItem = {
      id: `notif-${Date.now().toString(36)}-${state.nextMessageSeq++}`,
      groupKey: groupKey as NotificationItem['groupKey'],
      title,
      description,
      time: now,
      createdAt: now,
      read: false,
      readAt: null,
      updatedAt: null,
      toastType: toastType as NotificationItem['toastType'],
      meta,
      linkUrl: rawLink || null,
    };
    state.notifications.unshift(item);
    writeState(storageKey, state);
    return makeJson(item);
  }

  const notificationMatch = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (notificationMatch && method === 'PUT') {
    const item = state.notifications.find((notification) => notification.id === notificationMatch[1]);
    if (!item) return makeError('通知不存在', 404);
    item.read = Boolean(body.read);
    const now = new Date().toISOString();
    item.readAt = item.read ? now : null;
    item.updatedAt = now;
    writeState(storageKey, state);
    return makeJson(item);
  }

  if (path === '/api/notifications/mark-read' && method === 'POST') {
    // 与 .NET 一致：分组键去掉首尾空白并转小写后精确匹配，空白键等同于不传；返回标记的条数。
    const rawGroupKey = trimDotNet(String(body.groupKey ?? ''));
    const groupKey = rawGroupKey ? rawGroupKey.toLowerCase() : null;
    const now = new Date().toISOString();
    let markedCount = 0;
    state.notifications.forEach((item) => {
      if ((!groupKey || item.groupKey === groupKey) && !item.read) {
        item.read = true;
        item.readAt = now;
        item.updatedAt = now;
        markedCount += 1;
      }
    });
    writeState(storageKey, state);
    return makeJson({ message: `已标记 ${markedCount} 条通知为已读` });
  }

  if (path === '/api/tasks' || path.startsWith('/api/tasks/')) {
    const denied = requireMenuPermission(state, request, init,
      method === 'GET' ? 'task:view' : path === '/api/tasks' && method === 'POST' ? 'task:create' : 'task:edit');
    if (denied) return denied;
  }

  if (path === '/api/tasks' && method === 'GET') {
    const keyword = url.searchParams.get('keyword')?.trim().toLowerCase();
    const status = url.searchParams.get('status')?.trim().toLowerCase();
    if (status && !TASK_STATUSES.includes(status as TaskItem['status'])) {
      return makeError('无效的任务状态', 400);
    }
    const assignee = url.searchParams.get('assignee')?.trim().toLowerCase();
    const assigneeExact = url.searchParams.get('assigneeExact')?.trim().toLowerCase();
    const unfinished = url.searchParams.get('unfinished');
    const blocked = url.searchParams.get('blocked');
    const dueFrom = url.searchParams.get('dueFrom');
    const dueTo = url.searchParams.get('dueTo');
    let items = [...state.tasks].reverse();
    if (keyword) items = items.filter((item) => `${item.title} ${item.description ?? ''} ${item.assignee}`.toLowerCase().includes(keyword));
    if (status) items = items.filter((item) => item.status === status);
    if (assignee) items = items.filter((item) => item.assignee.toLowerCase().includes(assignee));
    if (assigneeExact) items = items.filter((item) => item.assignee.toLowerCase() === assigneeExact);
    if (unfinished === 'true') items = items.filter((item) => item.status !== 'done');
    if (blocked === 'true') items = items.filter((item) => Boolean(item.blocked));
    if (blocked === 'false') items = items.filter((item) => !item.blocked);
    if (dueFrom) items = items.filter((item) => new Date(item.dueAt).getTime() >= new Date(dueFrom).getTime());
    if (dueTo) items = items.filter((item) => new Date(item.dueAt).getTime() <= new Date(dueTo).getTime());
    items.sort((a, b) => a.status.localeCompare(b.status) || new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
    return makeJson(page(items, url, 100, 200));
  }

  if (path === '/api/tasks' && method === 'POST') {
    const input = readTaskInput(body);
    const validationError = validateTaskInput(
      input.title ?? '', input.description, input.assignee, input.priority, input.status, input.estimateHours, input.blockedReason,
    );
    if (validationError) return makeError(validationError, 400);
    // 与 .NET 一致：缺省状态为 todo，截止时间为两天后；未阻塞的任务不保留阻塞原因。
    const now = new Date().toISOString();
    const status = normalizeChoice(input.status, TASK_STATUSES, 'todo');
    const id = `task-demo-${state.nextTaskId++}`;
    const item: TaskItem = {
      id,
      title: trimDotNet(input.title ?? ''),
      description: normalizeOptional(input.description),
      assignee: normalizeOptional(input.assignee) ?? '待分配',
      priority: normalizeChoice(input.priority, TASK_PRIORITIES, 'medium'),
      status,
      dueAt: input.dueAt ?? new Date(Date.now() + 2 * 86400000).toISOString(),
      estimateHours: input.estimateHours ?? 2,
      blocked: input.blocked ?? false,
      blockedReason: input.blocked ? normalizeOptional(input.blockedReason) : null,
      completionNote: null,
      createdBy: sessionUsername(request, init) || 'admin',
      createdAt: now,
      updatedAt: null,
      completedAt: status === 'done' ? now : null,
    };
    state.tasks.push(item);
    writeState(storageKey, state);
    return makeJson(item, { status: 201 });
  }

  const taskMatch = path.match(/^\/api\/tasks\/([^/]+)$/);
  if (taskMatch && method === 'GET') {
    const item = state.tasks.find((taskItem) => taskItem.id === decodeURIComponent(taskMatch[1]));
    return item ? makeJson(item) : makeError('任务不存在', 404);
  }

  if (taskMatch && method === 'PUT') {
    const item = state.tasks.find((taskItem) => taskItem.id === decodeURIComponent(taskMatch[1]));
    if (!item) return makeError('任务不存在', 404);
    const input = readTaskInput(body);
    const validationError = validateTaskInput(
      input.title ?? item.title,
      input.description ?? item.description ?? null,
      input.assignee ?? item.assignee,
      input.priority ?? item.priority,
      input.status ?? item.status,
      input.estimateHours ?? item.estimateHours,
      input.blockedReason ?? item.blockedReason ?? null,
    );
    if (validationError) return makeError(validationError, 400);
    // 与 .NET 一致：按字段逐个写入，null 表示不改；未阻塞的任务不保留阻塞原因。
    const now = new Date().toISOString();
    if (input.title !== null) item.title = trimDotNet(input.title);
    if (input.description !== null) item.description = normalizeOptional(input.description);
    if (input.assignee !== null) item.assignee = normalizeOptional(input.assignee) ?? '待分配';
    if (input.priority !== null) item.priority = normalizeChoice(input.priority, TASK_PRIORITIES, 'medium');
    if (input.status !== null) {
      item.status = normalizeChoice(input.status, TASK_STATUSES, item.status);
      item.completedAt = item.status === 'done' ? item.completedAt ?? now : null;
    }
    if (input.dueAt !== null) item.dueAt = input.dueAt;
    if (input.estimateHours !== null) item.estimateHours = input.estimateHours;
    if (input.blocked !== null) item.blocked = input.blocked;
    if (input.blockedReason !== null) item.blockedReason = normalizeOptional(input.blockedReason);
    if (!item.blocked) item.blockedReason = null;
    item.updatedAt = now;
    writeState(storageKey, state);
    return makeJson(item);
  }

  const taskStatusMatch = path.match(/^\/api\/tasks\/([^/]+)\/status$/);
  if (taskStatusMatch && method === 'PUT') {
    const status = typeof body.status === 'string' ? normalizeOptional(body.status)?.toLowerCase() : null;
    if (!status || !TASK_STATUSES.includes(status as TaskItem['status'])) return makeError('无效的任务状态', 400);
    const item = state.tasks.find((taskItem) => taskItem.id === decodeURIComponent(taskStatusMatch[1]));
    if (!item) return makeError('任务不存在', 404);
    if (item.blocked && status === 'done') return makeError('阻塞任务不能直接移动到已完成');
    // 与 .NET 的 ApplyStatus 一致：已是 done 时保留原完成时间，离开 done 时清空。
    item.status = status as TaskItem['status'];
    item.updatedAt = new Date().toISOString();
    item.completedAt = status === 'done' ? item.completedAt ?? item.updatedAt : null;
    writeState(storageKey, state);
    return makeJson(item);
  }

  const taskCompleteMatch = path.match(/^\/api\/tasks\/([^/]+)\/complete$/);
  if (taskCompleteMatch && method === 'POST') {
    const item = state.tasks.find((taskItem) => taskItem.id === decodeURIComponent(taskCompleteMatch[1]));
    if (!item) return makeError('任务不存在', 404);
    if (!body.confirm) return makeError('完成任务前需要确认', 400);
    if (item.blocked) return makeError('阻塞任务不能直接完成', 400);
    const completionNote = typeof body.completionNote === 'string' ? normalizeOptional(body.completionNote) : null;
    if (completionNote && completionNote.length > 500) return makeError('完成说明长度不能超过 500', 400);
    item.status = 'done';
    item.completionNote = completionNote;
    item.updatedAt = new Date().toISOString();
    // 与状态端点、.NET 的 ApplyStatus 同一规则：重复提交时保留原完成时间。
    item.completedAt = item.completedAt ?? item.updatedAt;
    state.notifications.unshift({
      id: `notif-task-${Date.now()}`,
      groupKey: 'ops',
      title: '运维任务已完成',
      description: `admin 完成了任务 ${item.title}。`,
      time: item.updatedAt,
      createdAt: item.updatedAt,
      read: false,
      readAt: null,
      updatedAt: null,
      toastType: 'success',
      meta: { source: 'task', severity: 'low', eventType: 'admin.task.completed' },
      linkUrl: `/tasks?taskId=${encodeURIComponent(item.id)}`,
    });
    writeState(storageKey, state);
    return makeJson(item);
  }

  if (path === '/api/audit-logs' && method === 'GET') {
    const denied = requireMenuPermission(state, request, init, 'audit:view');
    if (denied) return denied;
    const items = filterAuditLogs(state.auditLogs, url);
    return makeJson(page(items, url, 30));
  }

  if (path === '/api/audit-logs/retention-policy' && method === 'GET') {
    // 与 .NET 一致：设置项的更新时间，未更新过时取创建时间。
    const setting = state.settings.find((item) => item.key === AUDIT_RETENTION_SETTING_KEY);
    return makeJson({ retentionDays: auditRetentionDays(state), updatedAtUtc: setting?.updatedAt ?? setting?.createdAt ?? new Date().toISOString() });
  }

  if (path === '/api/audit-logs/retention-policy' && method === 'PUT') {
    // 与 .NET 一致：只接受 JSON 整数，范围错误用端点的文案。
    const days = typeof body.retentionDays === 'number' ? body.retentionDays : Number.NaN;
    if (!Number.isInteger(days) || days < 1 || days > 3650) return makeError('审计日志保留天数需在 1-3650 之间', 400);
    const setting = state.settings.find((item) => item.key === AUDIT_RETENTION_SETTING_KEY);
    if (!setting) return makeError('设置项不存在', 404);
    setting.value = String(days);
    setting.updatedAt = new Date().toISOString();
    writeState(storageKey, state);
    return makeJson({ retentionDays: days, updatedAtUtc: new Date().toISOString() });
  }

  if (path === '/api/audit-logs/retention/cleanup' && method === 'POST') {
    const retentionDays = auditRetentionDays(state);
    const cutoff = new Date(Date.now() - retentionDays * 86400000);
    const expired = state.auditLogs.filter((item) => new Date(item.occurredAtUtc).getTime() < cutoff.getTime());
    const dryRun = body.dryRun !== false;
    if (!dryRun) {
      const notificationTime = new Date().toISOString();
      state.auditLogs = state.auditLogs.filter((item) => new Date(item.occurredAtUtc).getTime() >= cutoff.getTime());
      state.notifications.unshift({
        id: `notif-audit-cleanup-${Date.now()}`,
        groupKey: 'ops',
        title: '审计日志清理完成',
        description: `admin 清理了 ${expired.length} 条过期审计日志。`,
        time: notificationTime,
        createdAt: notificationTime,
        read: false,
        readAt: null,
        updatedAt: null,
        toastType: 'success',
        meta: { source: 'audit', severity: 'low', eventType: 'admin.audit.retention.cleaned' },
        linkUrl: '/audit-logs',
      });
      writeState(storageKey, state);
    }
    return makeJson({
      dryRun,
      retentionDays,
      cutoffUtc: cutoff.toISOString(),
      matchedCount: expired.length,
      deletedCount: dryRun ? 0 : expired.length,
    });
  }

  if (path === '/api/audit-logs/export' && method === 'GET') {
    const format = parseExportFormat(url);
    if (format instanceof Response) return format;
    const fields = parseExportFields(url.searchParams.get('fields'), AUDIT_EXPORT_FIELDS);
    const items = filterAuditLogs(state.auditLogs, url);
    const rows = items.map((item) => ({
      id: item.id,
      stream: item.stream,
      category: item.category,
      eventType: item.eventType,
      occurredAtUtc: item.occurredAtUtc,
      traceId: item.traceId,
      title: item.title,
      description: item.description,
      actor: item.actor,
    }));
    return makeExportFile(rows, fields, format, 'audit-logs');
  }

  if (/^\/api\/audit-logs\/[^/]+$/.test(path) && method === 'GET') {
    const id = decodeURIComponent(path.split('/').pop()!);
    const item = state.auditLogs.slice(0, 1000).find((log) => log.id === id);
    return item ? makeJson(item) : makeError('审计日志不存在', 404);
  }

  if (path === '/api/export/reports' && method === 'GET') {
    const reportType = (url.searchParams.get('type') ?? '').trim().toLowerCase();
    if (!REPORT_TYPES.includes(reportType as (typeof REPORT_TYPES)[number])) {
      return makeError(`不支持的报表类型，可选值：${REPORT_TYPES.join(', ')}`, 400);
    }
    const format = parseExportFormat(url);
    if (format instanceof Response) return format;
    const fields = parseExportFields(url.searchParams.get('fields'), REPORT_FIELDS);
    const includeKpi = fields.some((field) => REPORT_KPI_FIELDS.includes(field));
    const includeChannel = fields.some((field) => REPORT_CHANNEL_FIELDS.includes(field));
    const rows: Array<Record<string, unknown>> = [];
    if (includeKpi || !includeChannel) {
      const kpi = REPORT_KPI[reportType as (typeof REPORT_TYPES)[number]];
      rows.push({
        section: 'kpi',
        visits: kpi.visits,
        orders: kpi.orders,
        conversionRate: kpi.conversionRate,
        revenue: kpi.revenue,
        channel: '',
        channelVisits: '',
        channelOrders: '',
        channelRate: '',
        channelAmount: '',
      });
    }
    if (includeChannel || !includeKpi) {
      for (const channel of REPORT_CHANNELS) {
        rows.push({
          section: 'channel',
          visits: '',
          orders: '',
          conversionRate: '',
          revenue: '',
          ...channel,
        });
      }
    }
    return makeExportFile(rows, fields, format, 'reports');
  }

  if (path === '/api/export/overview' && method === 'GET') {
    const format = parseExportFormat(url);
    if (format instanceof Response) return format;
    const days = Math.min(Math.max(Math.trunc(Number(url.searchParams.get('days') ?? '7') || 7), 1), 90);
    const rows: Array<Record<string, unknown>> = [
      { section: 'overview', key: 'totalUsers', label: '总用户数', value: String(state.users.length) },
      { section: 'overview', key: 'activeUsers', label: '活跃用户', value: String(state.users.filter((item) => item.status === 0).length) },
      { section: 'overview', key: 'disabledUsers', label: '禁用用户', value: String(state.users.filter((item) => item.status !== 0).length) },
      { section: 'overview', key: 'totalRoles', label: '总角色数', value: String(state.roles.length) },
      { section: 'overview', key: 'totalPermissions', label: '总权限数', value: String(permissions.length) },
    ];
    for (const { date, count } of statsTrend(state.users, days)) {
      rows.push({ section: 'trend', key: date, label: date, value: String(count) });
    }
    return makeExportFile(rows, OVERVIEW_FIELDS, format, 'overview');
  }

  if (path.startsWith('/api/export/') && method === 'GET') {
    const entity = path.split('/').pop() ?? 'data';
    const format = parseExportFormat(url);
    if (format instanceof Response) return format;
    if (entity === 'users') {
      const keyword = url.searchParams.get('keyword')?.trim().toLowerCase();
      const status = url.searchParams.get('status');
      if (status !== null && status !== '0' && status !== '1') return makeError('无效的用户状态', 400);
      let items = state.users.map((user) => toUserItem(state, user));
      if (keyword) items = items.filter((user) => `${user.username} ${user.displayName ?? ''}`.toLowerCase().includes(keyword));
      if (status !== null) items = items.filter((user) => user.status === Number(status));
      const fields = parseExportFields(url.searchParams.get('fields'), USER_EXPORT_FIELDS);
      const rows = sortUsers(items, url).slice(0, 10000).map((user) => ({
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        status: user.status === 0 ? 'Active' : 'Disabled',
        createdAt: user.createdAt.replace('T', ' ').slice(0, 19),
        updatedAt: user.updatedAt?.replace('T', ' ').slice(0, 19),
        roles: user.roles.map((role) => role.name).join('; '),
      }));
      return makeExportFile(rows, fields, format, 'users');
    }
    if (entity === 'roles') {
      const keyword = url.searchParams.get('keyword')?.trim().toLowerCase();
      let items = state.roles.map((role) => toRoleItem(state, role));
      if (keyword) items = items.filter((role) => `${role.name} ${role.description ?? ''}`.toLowerCase().includes(keyword));
      const fields = parseExportFields(url.searchParams.get('fields'), ROLE_EXPORT_FIELDS);
      const rows = sortRoles(items, url).slice(0, 10000).map((role) => ({
        id: role.id,
        name: role.name,
        description: role.description,
        createdAt: role.createdAt.replace('T', ' ').slice(0, 19),
        permissions: role.permissions.map((permission) => permission.code).join('; '),
        userCount: role.users.length,
      }));
      return makeExportFile(rows, fields, format, 'roles');
    }
    return makeBlob(`entity,id,name\n${entity},1,static-demo\n`, `${entity}.${format}`);
  }

  if (path === '/api/media' || path.startsWith('/api/media/')) {
    if (!/^\/api\/media\/[^/]+\/content$/.test(path)) {
      const code = method === 'GET' ? 'media:view' : method === 'DELETE' || path.endsWith('batch-delete') || path.endsWith('cleanup') ? 'media:delete' : 'media:upload';
      const denied = requireMenuPermission(state, request, init, code);
      if (denied) return denied;
    }
  }

  if (path === '/api/media' && method === 'GET') {
    const keyword = url.searchParams.get('keyword')?.trim().toLowerCase();
    const contentType = url.searchParams.get('contentType')?.toLowerCase();
    let items = state.media.map((item) => mediaResponse(state, item));
    if (keyword) items = items.filter((item) => item.originalFileName.toLowerCase().includes(keyword));
    if (contentType) items = items.filter((item) => item.contentType.startsWith(contentType));
    const sortBy = url.searchParams.get('sortBy');
    const direction = url.searchParams.get('sortOrder')?.toLowerCase() === 'desc' ? -1 : 1;
    items.sort((a, b) => {
      const compare = sortBy === 'size' ? a.sizeBytes - b.sizeBytes :
        sortBy === 'name' ? a.originalFileName.localeCompare(b.originalFileName) :
        sortBy === 'type' ? a.contentType.localeCompare(b.contentType) : a.createdAt.localeCompare(b.createdAt);
      return direction * (compare || a.id - b.id);
    });
    return makeJson(page(items, url, 20));
  }

  if (path === '/api/media' && method === 'POST') {
    const form = init.body instanceof FormData ? init.body : await request?.formData();
    const file = form?.get('file');
    if (!(file instanceof File)) return makeError('请选择要上传的文件', 400);
    if (!file.size) return makeError('不能上传空文件', 400);
    if (file.size > 10 * 1024 * 1024) return makeError('文件大小不能超过 10485760 字节', 400);
    // 与 .NET 一致：依次校验 MIME 白名单、用途、扩展名白名单、扩展名与 MIME 的对应关系、文件名长度。
    // 静态演示使用 .NET 默认配对表，部署时扩展的白名单仅由真实 API 读取。
    // MIME 带参数时与 .NET 一样按分号前的基础类型查白名单，保存的也是基础类型。
    const contentType = trimDotNet(file.type.split(';')[0]).toLowerCase() || 'application/octet-stream';
    // 只认白名单自身的键：constructor 这类继承属性不是白名单里的类型，同样按不支持的文件类型拒绝。
    if (!Object.prototype.hasOwnProperty.call(MEDIA_CONTENT_TYPE_EXTENSIONS, contentType)) return makeError('不支持的文件类型', 400);
    const usage = form?.get('usage');
    const usageValue = usage == null ? '' : String(usage).toLowerCase();
    if ((usageValue === 'logo' || usageValue === 'avatar') && !contentType.startsWith('image/')) return makeError('Logo 和头像只能上传图片', 400);
    // Browsers escape quotes, CR and LF in multipart file names. The API counts that
    // representation, so apply the same escaping before removing the path and counting.
    const wireFileName = file.name.replace(/["\r\n]/g, (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
    const fileName = wireFileName.slice(Math.max(wireFileName.lastIndexOf('/'), wireFileName.lastIndexOf('\\')) + 1);
    const extension = mediaExtensionOf(fileName);
    if (!Object.values(MEDIA_CONTENT_TYPE_EXTENSIONS).some((extensions) => extensions.includes(extension))) {
      return makeError('不支持的文件扩展名', 400);
    }
    if (!MEDIA_CONTENT_TYPE_EXTENSIONS[contentType].includes(extension)) return makeError('文件扩展名与 MIME 类型不匹配', 400);
    if (fileName.length > 255) return makeError('文件名长度不能超过 255', 400);
    const bytes = await file.arrayBuffer();
    const sha256Hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('文件读取失败'));
      reader.readAsDataURL(file);
    });
    let width: number | null = null;
    let height: number | null = null;
    if (contentType !== 'image/svg+xml' && contentType.startsWith('image/')) {
      try {
        const image = await createImageBitmap(file);
        width = image.width;
        height = image.height;
        image.close();
      } catch { /* 与 .NET 一致：读不出尺寸时仍接受上传，宽高留空。 */ }
    }
    init.signal?.throwIfAborted();
    if (contentType === 'image/svg+xml') {
      try {
        const dimensions = readSvgDimensions(new TextDecoder().decode(bytes));
        width = dimensions?.width ?? null;
        height = dimensions?.height ?? null;
      } catch {
        return makeError('图片内容无效', 400);
      }
    }
    // File decoding can overlap another upload. Persist against the latest state.
    Object.assign(state, readState(storageKey));
    const duplicate = state.media.find((item) => item.sha256Hash === sha256Hash && item.sizeBytes === file.size);
    if (duplicate) return makeError('文件已存在，可复用已有媒体资源', 409, { existing: mediaResponse(state, duplicate) });
    const id = state.nextMediaId++;
    // 与 .NET 一致，保存去路径后的原名，非空时不去首尾空白；空白名在扩展名校验之后不会走到这里。
    const item = media(id, `demo-upload-${id}`, fileName, contentType, file.size, extension.slice(1), 0);
    Object.assign(item, { url: dataUrl, width, height, sha256Hash, createdAt: new Date().toISOString(), uploadedBy: sessionUsername(request, init), annotations: [] });
    state.media.unshift(item);
    writeState(storageKey, state);
    return makeJson(item, { status: 201 });
  }

  const mediaDetailMatch = path.match(/^\/api\/media\/(\d+)$/);
  if (mediaDetailMatch && method === 'GET') {
    const item = state.media.find((mediaItem) => mediaItem.id === Number(mediaDetailMatch[1]));
    if (!item) return makeError('媒体资源不存在', 404);
    return makeJson({ ...mediaResponse(state, item), references: mediaReferencesFor(state, item), annotations: item.annotations ?? [] });
  }

  const annotationMatch = path.match(/^\/api\/media\/(\d+)\/annotations$/);
  if (annotationMatch && method === 'PUT') {
    const item = state.media.find((mediaItem) => mediaItem.id === Number(annotationMatch[1]));
    if (!item) return makeError('媒体资源不存在', 404);
    if (!item.contentType.startsWith('image/') || !Array.isArray(body.annotations) || body.annotations.length > 100 || !body.annotations.every(isValidAnnotation)) {
      return makeError('图片标注无效，最多 100 个区域', 400);
    }
    if (JSON.stringify(body.annotations).length > 64000) return makeError('标注数据不能超过 64000 字符', 400);
    item.annotations = body.annotations;
    writeState(storageKey, state);
    return makeJson({ ...mediaResponse(state, item), references: mediaReferencesFor(state, item), annotations: item.annotations });
  }

  const mediaContentMatch = path.match(/^\/api\/media\/([^/]+)\/content$/);
  if (mediaContentMatch && method === 'GET') {
    const item = state.media.find((mediaItem) => mediaItem.publicId === mediaContentMatch[1]);
    if (!item) return new Response(null, { status: 404 });
    return fetch(item.url);
  }

  if (path === '/api/media/batch-delete' && method === 'POST') {
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))] : [];
    const force = body.force === true;
    if (!ids.length) return makeError('请选择要删除的媒体资源', 400);
    const selected = state.media.filter((item) => ids.includes(item.id));
    if (selected.length !== ids.length) return makeError('以下媒体资源 ID 不存在', 404);
    const references = selected.flatMap((item) => mediaReferencesFor(state, item));
    if (references.length && !force) return makeError('选中的媒体资源正在被引用，不能批量删除', 409, references);
    if (force) selected.forEach((item) => clearMediaReferences(state, item));
    state.media = state.media.filter((item) => !ids.includes(item.id));
    writeState(storageKey, state);
    return makeJson({ message: `成功删除 ${selected.length} 个媒体资源` });
  }

  if (path === '/api/media/orphans/cleanup' && method === 'POST') {
    const dryRun = body.dryRun !== false;
    // Mock 文件内容与媒体记录一起保存，没有可单独清理的文件。
    return makeJson({ dryRun, matchedCount: 0, deletedCount: 0, items: [] });
  }

  if (mediaDetailMatch && method === 'DELETE') {
    const item = state.media.find((mediaItem) => mediaItem.id === Number(mediaDetailMatch[1]));
    if (!item) return makeError('媒体资源不存在', 404);
    const force = url.searchParams.get('force') === 'true';
    const references = mediaReferencesFor(state, item);
    if (references.length && !force) return makeError('媒体资源正在被引用，不能删除', 409, references);
    if (force) clearMediaReferences(state, item);
    state.media = state.media.filter((mediaItem) => mediaItem.id !== item.id);
    writeState(storageKey, state);
    return makeJson({ message: '删除成功' });
  }

  const TICKET_STATUSES: TicketStatus[] = ['open', 'accepted', 'progress', 'resolved', 'closed'];
  const TICKET_PRIORITIES: TicketPriority[] = ['high', 'medium', 'low'];
  const COMMENT_TARGETS: CommentTargetType[] = ['ticket', 'project'];
  // 字段规则与 .NET 的 ValidateTicketInput 一致，长度按原始值计；只校验请求带上的字段（null 表示未提供）。
  // 旧会话里保存的工单可能带有超过后来限长的字段，只改状态时不应被拦截。
  const validateTicketInput = (title: string | null, category: string | null, priority: string | null, description: string | null): string | null => {
    const priorityValue = normalizeOptional(priority)?.toLowerCase();
    if (title != null && !trimDotNet(title)) return '工单标题不能为空';
    if (title != null && title.length > 120) return '工单标题长度不能超过 120';
    if (category !== null && category.length > 40) return '工单分类长度不能超过 40';
    if (priorityValue && !TICKET_PRIORITIES.includes(priorityValue as TicketPriority)) return '无效的工单优先级';
    if (description !== null && description.length > 2000) return '工单描述长度不能超过 2000';
    return null;
  };

  if (path === '/api/approvals' && method === 'GET') {
    const username = approvalActor(request, init);
    if (!username) return makeError('未授权', 401);
    const listed = listApprovals(
      state.approvals,
      username,
      url.searchParams.get('lane'),
      url.searchParams.get('keyword'),
    );
    if (listed.error) return makeError(listed.error, 400);
    return makeJson(page(listed.items, url, 50, 200));
  }

  if (path === '/api/approvals/contacts' && method === 'GET') {
    const username = approvalActor(request, init);
    if (!username) return makeError('未授权', 401);
    return makeJson(listMockContacts());
  }

  if (path === '/api/approvals/resolve' && method === 'POST') {
    const username = approvalActor(request, init);
    if (!username) return makeError('未授权', 401);
    const payload = (body ?? {}) as {
      source?: unknown;
      sources?: unknown;
      starter?: string;
      formValues?: Record<string, unknown>;
      starterPick?: string[];
    };
    const source = payload.sources ?? payload.source;
    return makeJson({
      actors: resolveHostApprovers(source, payload.starter ?? username, payload.formValues, payload.starterPick),
    });
  }

  if (path === '/api/approvals' && method === 'POST') {
    const username = approvalActor(request, init);
    if (!username) return makeError('未授权', 401);
    const created = createApproval(
      state.approvals,
      state.nextApprovalNumber,
      username,
      body as {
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
      nowTicketLabel(),
    );
    if (created.error || !created.detail) return makeError(created.error ?? '创建失败', 400);
    state.nextApprovalNumber = created.nextNumber;
    writeState(storageKey, state);
    return makeJson(created.detail, { status: 201 });
  }

  const approvalActionMatch = path.match(/^\/api\/approvals\/([^/]+)\/actions$/);
  if (approvalActionMatch && method === 'POST') {
    const username = approvalActor(request, init);
    if (!username) return makeError('未授权', 401);
    const result = applyApprovalAction(
      state.approvals,
      decodeURIComponent(approvalActionMatch[1]),
      username,
      body as ApprovalActionBody,
      nowTicketLabel(),
    );
    if (!result.ok) return makeError(result.message, result.status);
    if (result.ticketId && result.ticketStatus) {
      const ticket = state.tickets.find((item) => item.id === result.ticketId);
      if (ticket && shouldAdvanceTicketStatus(ticket.status, result.ticketStatus)) {
        ticket.status = result.ticketStatus as TicketStatus;
        ticket.updatedAt = nowTicketLabel();
      }
    }
    return tryWriteState(storageKey, state, '审批动作保存失败') ?? makeJson(result.detail);
  }

  const approvalMatch = path.match(/^\/api\/approvals\/([^/]+)$/);
  if (approvalMatch && method === 'GET') {
    const username = approvalActor(request, init);
    if (!username) return makeError('未授权', 401);
    const detail = getApproval(state.approvals, decodeURIComponent(approvalMatch[1]));
    return detail ? makeJson(detail) : makeError('审批实例不存在', 404);
  }

  if (path === '/api/tickets' && method === 'GET') {
    if (!sessionUsername(request, init)) return makeError('未授权', 401);
    const keyword = url.searchParams.get('keyword')?.trim().toLowerCase();
    const status = url.searchParams.get('status')?.trim().toLowerCase();
    if (status && !TICKET_STATUSES.includes(status as TicketStatus)) {
      return makeError('无效的工单状态', 400);
    }
    let items = [...state.tickets];
    if (status) items = items.filter((item) => item.status === status);
    if (keyword) {
      items = items.filter((item) => `${item.title} ${item.requester} ${item.id}`.toLowerCase().includes(keyword));
    }
    items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id));
    return makeJson(page(items, url, 50, 200));
  }

  if (path === '/api/tickets' && method === 'POST') {
    const title = body.title == null ? '' : String(body.title);
    const category = body.category == null ? null : String(body.category);
    const priority = body.priority == null ? null : String(body.priority);
    const description = body.description == null ? null : String(body.description);
    const validationError = validateTicketInput(title, category, priority, description);
    if (validationError) return makeError(validationError, 400);
    const stamp = nowTicketLabel();
    const item: TicketItem = {
      id: `TK-${state.nextTicketNumber++}`,
      title: trimDotNet(title),
      requester: actorName(state, request, init),
      category: normalizeOptional(category) ?? '缺陷',
      priority: normalizeChoice(priority, TICKET_PRIORITIES, 'medium'),
      status: 'open',
      createdAt: stamp,
      updatedAt: stamp,
      satisfaction: 0,
      description: normalizeOptional(description) ?? '（无描述）',
      messages: [],
    };
    state.tickets.unshift(item);
    return tryWriteState(storageKey, state, '工单保存失败') ?? makeJson(item);
  }

  const ticketMessageMatch = path.match(/^\/api\/tickets\/([^/]+)\/messages$/);
  if (ticketMessageMatch && method === 'POST') {
    // 与 .NET 一致：先校验内容，再找工单。
    const content = typeof body.content === 'string' ? normalizeOptional(body.content) : null;
    if (!content) return makeError('消息内容不能为空', 400);
    if (content.length > 2000) return makeError('消息内容长度不能超过 2000', 400);
    const item = state.tickets.find((ticket) => ticket.id === decodeURIComponent(ticketMessageMatch[1]));
    if (!item) return makeError('工单不存在', 404);
    const stamp = nowTicketLabel();
    item.messages = [
      ...item.messages,
      { id: nextMockId(state, 'm'), content, direction: 'self', time: stamp },
      { id: nextMockId(state, 'm'), content: '收到，我们会尽快跟进本工单（演示自动回复）。', direction: 'other', time: stamp },
    ];
    item.updatedAt = stamp;
    writeState(storageKey, state);
    return makeJson(item);
  }

  const ticketMatch = path.match(/^\/api\/tickets\/([^/]+)$/);
  if (ticketMatch && method === 'GET') {
    const item = state.tickets.find((ticket) => ticket.id === decodeURIComponent(ticketMatch[1]));
    return item ? makeJson(item) : makeError('工单不存在', 404);
  }

  if (ticketMatch && method === 'PUT') {
    const item = state.tickets.find((ticket) => ticket.id === decodeURIComponent(ticketMatch[1]));
    if (!item) return makeError('工单不存在', 404);
    // 只校验并写入请求带上的字段，未带上的保留现有值。
    const title = body.title == null ? null : String(body.title);
    const category = body.category == null ? null : String(body.category);
    const priority = body.priority == null ? null : String(body.priority);
    const description = body.description == null ? null : String(body.description);
    const validationError = validateTicketInput(title, category, priority, description);
    if (validationError) return makeError(validationError, 400);
    const status = body.status == null ? null : trimDotNet(String(body.status)).toLowerCase();
    if (status !== null && !TICKET_STATUSES.includes(status as TicketStatus)) return makeError('无效的工单状态', 400);
    if (body.satisfaction != null && (typeof body.satisfaction !== 'number' || body.satisfaction < 0 || body.satisfaction > 5)) {
      return makeError('满意度需在 0-5 之间', 400);
    }
    if (title !== null) item.title = trimDotNet(title);
    // 空白分类按 docs/api/tickets.md 的默认值处理，与 .NET 一致。
    if (category !== null) item.category = normalizeOptional(category) ?? '缺陷';
    if (priority !== null) item.priority = normalizeChoice(priority, TICKET_PRIORITIES, item.priority);
    if (status !== null) item.status = status as TicketStatus;
    if (description !== null) item.description = normalizeOptional(description) ?? '（无描述）';
    if (typeof body.satisfaction === 'number') item.satisfaction = body.satisfaction;
    item.updatedAt = nowTicketLabel();
    writeState(storageKey, state);
    return makeJson(item);
  }

  if (path === '/api/chat/messages' && method === 'GET') {
    if (!sessionUsername(request, init)) return makeError('未授权', 401);
    return makeJson(state.chatMessages);
  }

  if (path === '/api/chat/messages' && method === 'POST') {
    const content = trimDotNet(String(body.content ?? ''));
    if (!content) return makeError('消息内容不能为空', 400);
    if (content.length > CHAT_MESSAGE_MAX_LENGTH) {
      return makeError(`消息内容长度不能超过 ${CHAT_MESSAGE_MAX_LENGTH}`, 400);
    }
    const now = new Date().toISOString();
    state.chatMessages = [
      ...state.chatMessages,
      { id: nextMockId(state, 'chat'), content, direction: 'self', time: now },
      {
        id: nextMockId(state, 'chat'),
        content: buildChatReply(content),
        direction: 'other',
        time: now,
      },
    ];
    writeState(storageKey, state);
    return makeJson(state.chatMessages);
  }

  if (path === '/api/comments' && method === 'GET') {
    if (!sessionUsername(request, init)) return makeError('未授权', 401);
    const targetType = normalizeOptional(url.searchParams.get('targetType'))?.toLowerCase();
    // 与 POST 和 .NET 的 GET 一样用 NormalizeOptional，写入和读取按同一规则去空白，按同一 ID 写入后能读回。
    const targetId = normalizeOptional(url.searchParams.get('targetId'));
    if (!targetType || !COMMENT_TARGETS.includes(targetType as CommentTargetType)) {
      return makeError('无效的评论目标类型', 400);
    }
    if (!targetId) return makeError('目标 ID 不能为空', 400);
    const items = state.comments
      .filter((item) => item.targetType === targetType && item.targetId === targetId)
      .map(toCommentResponse);
    return makeJson(items);
  }

  if (path === '/api/comments' && method === 'POST') {
    const targetType = normalizeOptional(String(body.targetType ?? ''))?.toLowerCase();
    // 与 .NET 的 NormalizeOptional 一致：目标 ID 和正文按 .NET 的空白集合去首尾空白后再判空、计长。
    const targetId = normalizeOptional(String(body.targetId ?? ''));
    const content = normalizeOptional(String(body.body ?? ''));
    if (!COMMENT_TARGETS.includes(targetType as CommentTargetType)) {
      return makeError('无效的评论目标类型', 400);
    }
    if (!targetId) return makeError('目标 ID 不能为空', 400);
    if (targetId.length > 64) return makeError('目标 ID 长度不能超过 64', 400);
    if (!content) return makeError('评论内容不能为空', 400);
    if (content.length > 2000) return makeError('评论内容长度不能超过 2000', 400);
    const item: CommentItem = {
      id: nextMockId(state, 'c'),
      targetType: targetType as CommentTargetType,
      targetId,
      content,
      user: { name: actorName(state, request, init) },
      time: nowTicketLabel(),
    };
    state.comments.push(item);
    writeState(storageKey, state);
    return makeJson(toCommentResponse(item));
  }

  const PROJECT_STATUSES: ProjectStatus[] = ['planning', 'active', 'paused', 'done'];
  const CALENDAR_TYPES: CalendarEventType[] = ['meeting', 'review', 'release', 'reminder'];
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  const isCalendarDate = (value: string) => {
    const date = new Date(`${value}T00:00:00Z`);
    return datePattern.test(value) && Number(value.slice(0, 4)) > 0
      && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };

  if (path === '/api/projects' || path.startsWith('/api/projects/') || path === '/api/calendar/events') {
    if (!sessionUsername(request, init)) return makeError('未授权', 401);
  }

  if (path === '/api/projects' && method === 'GET') {
    const keyword = url.searchParams.get('keyword')?.trim().toLowerCase();
    const status = url.searchParams.get('status')?.trim().toLowerCase();
    if (status && !PROJECT_STATUSES.includes(status as ProjectStatus)) {
      return makeError('无效的项目状态', 400);
    }
    let items = [...state.projects];
    if (status) items = items.filter((item) => item.status === status);
    if (keyword) {
      items = items.filter((item) => `${item.name} ${item.owner} ${item.id}`.toLowerCase().includes(keyword));
    }
    items.sort((a, b) => a.id.localeCompare(b.id));
    return makeJson(page(items, url, 6, 200));
  }

  const projectMatch = path.match(/^\/api\/projects\/([^/]+)$/);
  if (projectMatch && method === 'GET') {
    const item = state.projects.find((project) => project.id === decodeURIComponent(projectMatch[1]));
    return item ? makeJson(item) : makeError('项目不存在', 404);
  }

  if (path === '/api/calendar/events' && method === 'GET') {
    const from = url.searchParams.get('from')?.trim();
    const to = url.searchParams.get('to')?.trim();
    if (from && !isCalendarDate(from)) return makeError('开始日期格式无效，需为 YYYY-MM-DD', 400);
    if (to && !isCalendarDate(to)) return makeError('结束日期格式无效，需为 YYYY-MM-DD', 400);
    if (from && to && from > to) return makeError('开始日期不能晚于结束日期', 400);
    let items = [...state.calendarEvents];
    if (from) items = items.filter((item) => item.date >= from);
    if (to) items = items.filter((item) => item.date <= to);
    items.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
    return makeJson(items);
  }

  if (path === '/api/calendar/events' && method === 'POST') {
    const title = String(body.title ?? '').trim();
    if (!title) return makeError('日程标题不能为空', 400);
    if (title.length > 120) return makeError('日程标题长度不能超过 120', 400);
    const date = String(body.date ?? '').trim();
    if (!isCalendarDate(date)) return makeError('日期格式无效，需为 YYYY-MM-DD', 400);
    const start = String(body.start ?? '').trim();
    if (!timePattern.test(start)) return makeError('开始时间格式无效，需为 HH:mm', 400);
    const end = String(body.end ?? '').trim();
    if (!timePattern.test(end)) return makeError('结束时间格式无效，需为 HH:mm', 400);
    if (end <= start) return makeError('结束时间必须晚于开始时间（同一天）', 400);
    const type = String(body.type ?? '').trim().toLowerCase();
    if (!CALENDAR_TYPES.includes(type as CalendarEventType)) return makeError('无效的日程类型', 400);
    const location = String(body.location ?? '').trim() || '—';
    if (location.length > 200) return makeError('地点长度不能超过 200', 400);
    const item: CalendarEventItem = {
      id: nextMockId(state, 'e'),
      date,
      start,
      end,
      title,
      type: type as CalendarEventType,
      location,
    };
    state.calendarEvents.push(item);
    writeState(storageKey, state);
    return makeJson(item);
  }

  if (path.startsWith('/api/content/articles') && !sessionUsername(request, init)) return makeError('未授权', 401);

  if (path === '/api/content/articles' && method === 'GET') {
    const items = [...state.articles].sort((a, b) => a.id.localeCompare(b.id)).map((item) => articleResponse(state, item));
    return makeJson(items);
  }

  const articleMatch = path.match(/^\/api\/content\/articles\/([^/]+)$/);
  if (articleMatch && method === 'GET') {
    const item = state.articles.find((article) => article.id === decodeURIComponent(articleMatch[1]));
    return item ? makeJson(articleResponse(state, item)) : makeError('文章不存在', 404);
  }

  if (articleMatch && method === 'PUT') {
    const item = state.articles.find((article) => article.id === decodeURIComponent(articleMatch[1]));
    if (!item) return makeError('文章不存在', 404);
    const published = typeof body.published === 'boolean' ? body.published : item.published;
    // 与 .NET 一致：按固定顺序校验，各字段用自己的错误文案，全部通过后写入。
    const title = body.title == null ? item.title : trimDotNet(String(body.title));
    if (published && !title) return makeError('内容标题不能为空', 400);
    if (title.length > 120) return makeError('内容标题长度不能超过 120', 400);
    const editorType = body.editorType == null
      ? item.editorType
      : trimDotNet(String(body.editorType)).toLowerCase();
    if (!ARTICLE_EDITOR_TYPES.includes(editorType as ArticleEditorType)) {
      return makeError('无效的编辑器类型', 400);
    }
    const articleBody = body.body == null ? item.body : String(body.body);
    if (articleBody.length > 20000) return makeError('正文长度不能超过 20000', 400);
    const category = body.category == null ? item.category : trimDotNet(String(body.category));
    if (category.length > 40) return makeError('分类长度不能超过 40', 400);
    const tags = body.tags == null ? item.tags : normalizeStringList(body.tags, 40, 12);
    if (!tags) return makeError('标签最多 12 个，且单项长度不能超过 40', 400);
    const column = body.column == null ? item.column : normalizeStringList(body.column, 40, 8);
    if (!column) return makeError('栏目路径无效', 400);
    if (body.attachmentIds != null) {
      if (!Array.isArray(body.attachmentIds) || body.attachmentIds.some((id) => typeof id !== 'number' || !Number.isInteger(id))) return makeError('附件 ID 必须为正整数', 400);
      const ids = [...new Set(body.attachmentIds as number[])];
      if (ids.length > 12 || ids.some((id) => id <= 0)) return makeError('附件最多 12 个，且 ID 必须为正整数', 400);
      if (ids.some((id) => !state.media.some((media) => media.id === id))) return makeError('附件不存在或已删除，请重新选择', 400);
      item.attachmentIds = ids;
    }
    item.title = title;
    item.editorType = editorType as ArticleEditorType;
    item.body = articleBody;
    item.tags = tags;
    item.category = category;
    item.column = column;
    item.published = published;
    writeState(storageKey, state);
    return makeJson(articleResponse(state, item));
  }

  if (path === '/api/jobs' && method === 'GET') {
    const denied = requireMenuPermission(state, request, init, 'job:view');
    if (denied) return denied;
    const items = [...state.jobs].sort((a, b) => a.id.localeCompare(b.id));
    return makeJson(items);
  }

  if (path === '/api/jobs' && method === 'POST') {
    const denied = requireMenuPermission(state, request, init, 'job:edit');
    if (denied) return denied;
    const concurrency = typeof body.concurrency === 'number' ? body.concurrency : null;
    const validationError = validateJobInput(String(body.name ?? ''), String(body.cron ?? ''), concurrency, String(body.timeout ?? ''), String(body.batchSize ?? ''));
    if (validationError) return makeError(validationError, 400);
    const enabled = body.enabled !== false;
    const item: JobItem = {
      id: `JOB-${state.nextJobNumber++}`,
      name: trimDotNet(String(body.name ?? '')),
      cron: normalizeOptional(typeof body.cron === 'string' ? body.cron : null) ?? '0 2 * * *',
      concurrency: concurrency ?? 2,
      timeout: normalizeOptional(typeof body.timeout === 'string' ? body.timeout : null) ?? '60',
      batchSize: normalizeOptional(typeof body.batchSize === 'string' ? body.batchSize : null) ?? '500',
      enabled,
      status: enabled ? 'running' : 'paused',
      lastRun: '—',
      nextRun: enabled ? '待调度' : '—',
      progress: 0,
      phase: 0,
      start: '2026-07-01',
      end: '2026-07-02',
      color: '#3b82f6',
    };
    state.jobs.push(item);
    writeState(storageKey, state);
    return makeJson(item);
  }

  const jobMatch = path.match(/^\/api\/jobs\/([^/]+)$/);
  if (jobMatch && method === 'PUT') {
    const denied = requireMenuPermission(state, request, init, 'job:edit');
    if (denied) return denied;
    const item = state.jobs.find((job) => job.id === decodeURIComponent(jobMatch[1]));
    if (!item) return makeError('任务不存在', 404);
    // 与 .NET 一致：先用请求值和现有值合并校验，全部通过后按字段写入。
    const name = body.name == null ? item.name : String(body.name);
    const cron = body.cron == null ? item.cron : String(body.cron);
    const concurrency = typeof body.concurrency === 'number' ? body.concurrency : item.concurrency;
    const timeout = body.timeout == null ? item.timeout : String(body.timeout);
    const batchSize = body.batchSize == null ? item.batchSize : String(body.batchSize);
    const validationError = validateJobInput(name, cron, concurrency, timeout, batchSize, body.name == null);
    if (validationError) return makeError(validationError, 400);
    const requestedStatus = typeof body.status === 'string' ? normalizeOptional(body.status)?.toLowerCase() : null;
    if (requestedStatus && !JOB_STATUSES.includes(requestedStatus as JobStatus)) return makeError('无效的任务状态', 400);
    if (body.name != null) item.name = trimDotNet(name);
    if (body.cron != null) item.cron = normalizeOptional(cron) ?? '0 2 * * *';
    if (typeof body.concurrency === 'number') item.concurrency = Math.min(20, Math.max(1, body.concurrency));
    if (body.timeout != null) item.timeout = normalizeOptional(timeout) ?? item.timeout;
    if (body.batchSize != null) item.batchSize = normalizeOptional(batchSize) ?? item.batchSize;
    const wasEnabled = item.enabled;
    if (typeof body.enabled === 'boolean') item.enabled = body.enabled;
    applyJobStatusMachine(item, wasEnabled, requestedStatus as JobStatus | null);
    writeState(storageKey, state);
    return makeJson(item);
  }

  if (path === '/api/import-jobs/preview' && method === 'POST' || path === '/api/import-jobs' && method === 'POST') {
    const denied = requireMenuPermission(state, request, init, 'user:create');
    if (denied) return denied;
    try {
      const creating = path === '/api/import-jobs';
      const prepared = await prepareUserImport(body, state, creating);
      if (!creating) return makeJson({ ...prepared, rows: prepared.rows.map(publicImportRow) });
      // Re-read after async password hashing so another request cannot overwrite newer users/jobs.
      const latest = readState(storageKey);
      const item: ImportJobItem = { id: `IMP-${latest.nextImportJobNumber++}`, source: String(body.source).trim(), resource: 'users',
        mode: 'append', conflict: 'skip', status: 'pending', progress: 0, total: prepared.total, processed: 0,
        result: { imported: 0, skipped: 0, failed: 0, message: '等待逐行处理' }, rows: prepared.rows.map(row => ({ ...row, status: 'pending' })) };
      latest.importJobs.push(item);
      writeState(storageKey, latest);
      resumeImports();
      return makeJson(publicImportJob(item));
    } catch (error) { return makeError(error instanceof Error ? error.message : 'CSV 解析失败', 400); }
  }
  const importMatch = path.match(/^\/api\/import-jobs\/([^/]+)$/);
  if (importMatch && method === 'GET') {
    const denied = requireMenuPermission(state, request, init, 'user:create');
    if (denied) return denied;
    const item = state.importJobs.find(job => job.id === decodeURIComponent(importMatch[1]));
    if (!item) return makeError('导入任务不存在', 404);
    return makeJson(publicImportJob(item));
  }

  return makeError(`演示模式尚未覆盖接口：${method} ${path}`, 404);
}

function shouldIntercept(input: RequestInfo | URL): boolean {
  const rawUrl = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
  const url = new URL(rawUrl, window.location.origin);
  return url.origin === window.location.origin && url.pathname.startsWith('/api/');
}

function isDemoScenarioProtectedPath(path: string): boolean {
  return path === '/api/home'
    || path.startsWith('/api/health')
    || ['/api/auth/', '/api/menus/', '/api/stats/', '/api/monitor/'].some(prefix => path.startsWith(prefix));
}

export function installTigercatMockApi(options: InstallOptions = {}) {
  if (!options.enabled || typeof window === 'undefined') return;
  const target = window as Window & { __tigercatMockApiInstalled?: boolean };
  if (target.__tigercatMockApiInstalled) return;
  target.__tigercatMockApiInstalled = true;

  const storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY;
  // Only active imports schedule work; refresh resumes durable pending rows.
  let importTimer: number | undefined;
  const resumeImports = () => {
    if (importTimer !== undefined) return;
    importTimer = window.setTimeout(() => {
      importTimer = undefined;
      if (processImportJobs(storageKey)) resumeImports();
    }, 250);
  };
  if (readState(storageKey).importJobs.some(job => job.status === 'pending' || job.status === 'running')) resumeImports();
  const nativeFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    if (!shouldIntercept(input)) return nativeFetch(input, init);
    const request = input instanceof Request ? input : null;
    const method = (init.method ?? request?.method ?? 'GET').toUpperCase();
    const rawUrl = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
    const path = new URL(rawUrl, window.location.origin).pathname;
    if (isDemoScenarioProtectedPath(path)) return handleRequest(input, init, storageKey, resumeImports);
    const scenario = window.sessionStorage.getItem(DEMO_SCENARIO_STORAGE_KEY) ?? 'off';
    if (scenario === 'fail-once') {
      window.sessionStorage.setItem(DEMO_SCENARIO_STORAGE_KEY, 'off');
      return makeError('演示场景：依赖暂不可用', 503);
    }
    if (scenario === 'slow') {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 800));
    }
    const response = await handleRequest(input, init, storageKey, resumeImports);
    if (scenario === 'empty-lists' && response.ok && method === 'GET' && DEMO_EMPTY_LIST_PATHS.has(path)) {
      const payload = await response.json() as ApiResponse<{ items: unknown[]; total: number }>;
      return makeJson({ ...payload.data, items: [], total: 0 });
    }
    return response;
  };

  window.setInterval(() => {
    const state = readState(storageKey);
    if (state.notifications.filter(item => !item.read).length >= 12) return;
    const sequence = state.notifications.filter(item => item.id.startsWith('notice-live-')).length + 1;
    const now = new Date().toISOString();
    state.notifications.unshift({
      id: `notice-live-${sequence}`,
      groupKey: (['ops', 'security', 'release'] as const)[(sequence - 1) % 3],
      title: `演示通知 ${sequence}`,
      description: `第 ${sequence} 条演示通知已生成，可在通知中心查看。`,
      time: now,
      read: false,
      toastType: 'info',
      meta: { source: 'demo-live', severity: 'low' },
      linkUrl: '/notifications',
      createdAt: now,
      readAt: null,
      updatedAt: null,
    });
    writeState(storageKey, state);
  }, 15_000);
}

export function isTigercatDemoEnabled(value: unknown): boolean {
  return String(value).toLowerCase() === 'true';
}
