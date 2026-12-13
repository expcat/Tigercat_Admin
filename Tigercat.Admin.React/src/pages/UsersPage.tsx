import {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  type MouseEvent as ReactMouseEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Avatar } from '@expcat/tigercat-react/Avatar';
import { Button } from '@expcat/tigercat-react/Button';
import { Checkbox } from '@expcat/tigercat-react/Checkbox';
import { DataTableWithToolbar } from '@expcat/tigercat-react/DataTableWithToolbar';
import {
  Dropdown,
  DropdownMenu,
  DropdownItem,
} from '@expcat/tigercat-react/Dropdown';
import { Form } from '@expcat/tigercat-react/Form';
import { FormItem } from '@expcat/tigercat-react/FormItem';
import { Input } from '@expcat/tigercat-react/Input';
import { Message } from '@expcat/tigercat-react/Message';
import { Modal } from '@expcat/tigercat-react/Modal';
import { Popconfirm } from '@expcat/tigercat-react/Popconfirm';
import { Select } from '@expcat/tigercat-react/Select';
import { Tag } from '@expcat/tigercat-react/Tag';
import { Text } from '@expcat/tigercat-react/Text';
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuMenu,
  ContextMenuSub,
} from '@expcat/tigercat-react/ContextMenu';
import { CropUpload } from '../utils/lazyTigercat';
import type {
  TableColumn,
  TableCardLayoutItem,
  SortState,
  TableToolbarFilterValue,
  TableToolbarAction,
} from '@expcat/tigercat-core';
import { PageHeader } from '../components/PageHeader';
import { PermissionGuard } from '../components/PermissionGuard';
import {
  UsersIcon,
  UserPlusIcon,
  DownloadIcon,
} from '../components/Icons';
import {
  apiRequest,
  normalizeInput,
  getAuthHeaders,
  exportData,
  loadWorkbenchState,
  saveWorkbenchState,
  removeWorkbenchSelection,
  subscribeWorkbenchSelection,
  clearWorkbenchSelection,
  loadUserViews,
  saveUserViews,
  userViewSnapshot,
  safeParse,
  SESSION_KEY,
  type Session,
  type WorkbenchState,
  type UserViewsState,
} from '../utils';
import { uploadMediaBlob } from '../utils/media';
import type { ExportFormat } from '../utils/export';
import { usePermission } from '../utils/permission';
import type {
  RoleInfo,
  UserItem,
  PagedResult,
  MessageResult,
} from '../utils/types';

type UserFormData = {
  username: string;
  password: string;
  displayName: string;
  status: number;
  avatarMediaId: number | null;
  avatarUrl: string | null;
  roleIds: number[];
};

const USER_CARD_LAYOUT: TableCardLayoutItem[] = [
  { key: 'displayName', colSpan: 12, labelPosition: 'left' },
  { key: 'status', colSpan: 12, labelPosition: 'left' },
  { key: 'roles', colSpan: 12, labelPosition: 'left' },
  { key: 'createdAt', colSpan: 12, labelPosition: 'left' },
  { key: 'actions', colSpan: 12, hideLabel: true },
];

// 低于 md：与卡片模式 cardBreakpoint、Shell 左侧菜单隐藏断点一致。
const NARROW_VIEWPORT_QUERY = '(max-width: 767px)';

const INITIAL_FORM: UserFormData = {
  username: '',
  password: '',
  displayName: '',
  status: 0,
  avatarMediaId: null,
  avatarUrl: null,
  roleIds: [],
};

const EXPORT_FIELD_OPTIONS = [
  { key: 'id', label: 'ID' },
  { key: 'username', label: '用户名' },
  { key: 'displayName', label: '显示名' },
  { key: 'status', label: '状态' },
  { key: 'createdAt', label: '创建时间' },
  { key: 'updatedAt', label: '更新时间' },
  { key: 'roles', label: '角色' },
] as const;

const FORMAT_OPTIONS = [
  { label: 'CSV', value: 'csv' },
  { label: 'JSON', value: 'json' },
  { label: 'XLSX', value: 'xlsx' },
];

const STATUS_FILTER_OPTIONS = [
  { label: '正常', value: 0 },
  { label: '禁用', value: 1 },
];

function UsersPage() {
  const { has: hasPerm } = usePermission();
  const account = useMemo(() => safeParse<Session>(localStorage.getItem(SESSION_KEY))?.username ?? '', []);
  const [userViews, setUserViews] = useState(() => loadUserViews(account));
  const [viewName, setViewName] = useState(userViews.activeViewName ?? '');
  const [viewControlsOpen, setViewControlsOpen] = useState(true);
  // 低于 md 时批量动作只在勾选后出现，断点与卡片模式、Shell 菜单一致。
  const [narrowViewport, setNarrowViewport] = useState(
    () => window.matchMedia(NARROW_VIEWPORT_QUERY).matches,
  );
  const savedWorkbench = useMemo(() => {
    const state = loadWorkbenchState('users', {
        queryState: { page: 1, pageSize: 10, status: null },
        selectedRowKeys: [],
        hiddenColumnKeys: [],
        exportState: {
          format: 'csv',
          fields: EXPORT_FIELD_OPTIONS.map((f) => f.key),
        },
    }, account);
    const active = userViews.views.find(view => view.name === userViews.activeViewName);
    return active
      ? { ...state, queryState: { ...active.queryState, page: 1 }, hiddenColumnKeys: active.hiddenColumnKeys }
      : state;
    // Restore a named snapshot only when the page mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);
  const persistWorkbench = useCallback((state: Partial<WorkbenchState>) => {
    saveWorkbenchState('users', state, account);
  }, [account]);
  const savedQuery = savedWorkbench.queryState;

  // ---- State ----
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const requestRef = useRef<AbortController | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [keyword, setKeyword] = useState(savedQuery.keyword ?? '');
  const [currentPage, setCurrentPage] = useState(savedQuery.page ?? 1);
  const [pageSize, setPageSize] = useState(savedQuery.pageSize ?? 10);
  const [total, setTotal] = useState(0);
  const [selectedRowKeys, setSelectedRowKeys] = useState<number[]>([]);

  useEffect(() => subscribeWorkbenchSelection('users', setSelectedRowKeys, account), [account]);

  // Sort state (controlled)
  const [sortState, setSortState] = useState<SortState>({
    key: savedQuery.sortBy ?? null,
    direction: savedQuery.sortOrder ?? null,
  });

  // Status filter
  const [statusFilter, setStatusFilter] = useState<number | null>(
    savedQuery.status === 0 || savedQuery.status === 1 ? savedQuery.status : null,
  );

  // Column visibility
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(
    () => new Set(savedWorkbench.hiddenColumnKeys),
  );
  const hiddenColumnKeys = useMemo(() => Array.from(hiddenColumns), [hiddenColumns]);

  // Modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [modalTitle, setModalTitle] = useState('新增用户');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingAvatarId, setEditingAvatarId] = useState<number | null>(null);
  const avatarUploadVersion = useRef(0);
  const [formData, setFormData] = useState<UserFormData>({ ...INITIAL_FORM });
  const [formErrors, setFormErrors] = useState({ username: '', password: '' });
  const usernameInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);

  const [batchDeleteConfirmVisible, setBatchDeleteConfirmVisible] =
    useState(false);
  const [batchStatusConfirm, setBatchStatusConfirm] = useState<{
    open: boolean;
    status: 0 | 1;
  }>({ open: false, status: 1 });
  const [batchStatusIds, setBatchStatusIds] = useState<number[]>([]);

  // All roles for select
  const [allRoles, setAllRoles] = useState<RoleInfo[]>([]);

  // Export state
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>(
    savedWorkbench.exportState?.format ?? 'csv',
  );
  const [exportFields, setExportFields] = useState<string[]>(() =>
    savedWorkbench.exportState?.fields?.length
      ? savedWorkbench.exportState.fields
      : EXPORT_FIELD_OPTIONS.map((f) => f.key),
  );
  const [exporting, setExporting] = useState(false);

  // Ref to track current query state (avoids stale closures)
  const queryRef = useRef({
    page: currentPage,
    pageSize,
    keyword,
    sortState,
    statusFilter,
  });

  // ---- Permission checks ----
  const canEdit = hasPerm('user:edit');
  const canDelete = hasPerm('user:delete');
  const [contextUser, setContextUser] = useState<UserItem | null>(null);
  const [contextDeleteOpen, setContextDeleteOpen] = useState(false);

  const userRowClassName = (record: UserItem | Record<string, unknown>) =>
    `js-user-row-${(record as UserItem).id}`;

  const focusUserAction = (userId?: number) => {
    requestAnimationFrame(() => {
      const row = userId
        ? document.querySelector<HTMLElement>(`.js-user-row-${userId}`)
        : null;
      const target = row?.querySelector<HTMLElement>(
        '.p2-table-card-actions button:not(:disabled)',
      ) ?? document.querySelector<HTMLElement>(
        '[class*="js-user-row-"] .p2-table-card-actions button:not(:disabled)',
      ) ?? document.querySelector<HTMLElement>('.js-users-create');
      target?.focus();
    });
  };

  const persistQuery = useCallback((next: Partial<typeof queryRef.current>) => {
    queryRef.current = { ...queryRef.current, ...next };
    persistWorkbench({
      queryState: {
        page: queryRef.current.page,
        pageSize: queryRef.current.pageSize,
        keyword: queryRef.current.keyword,
        sortBy: queryRef.current.sortState.key ?? null,
        sortOrder: queryRef.current.sortState.direction ?? null,
        status: queryRef.current.statusFilter,
      },
    });
  }, [persistWorkbench]);

  // ---- API calls ----
  const loadUsers = useCallback(async (): Promise<void> => {
    clearTimeout(searchTimer.current);
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setLoading(true);
    setLoadError('');
    try {
      const {
        page,
        pageSize: ps,
        keyword: kw,
        sortState: ss,
        statusFilter: sf,
      } = queryRef.current;
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(ps),
      });
      if (kw.trim()) {
        params.set('keyword', kw.trim());
      }
      if (ss.key && ss.direction) {
        params.set('sortBy', ss.key);
        params.set('sortOrder', ss.direction);
      }
      if (sf !== null) {
        params.set('status', String(sf));
      }
      const res = await apiRequest<PagedResult<UserItem>>(
        `/api/users?${params}`,
        {
          headers: getAuthHeaders(),
          signal: request.signal,
        },
      );
      if (request.signal.aborted) return;
      const lastPage = Math.max(1, Math.ceil(res.data.total / ps));
      if (page > lastPage) {
        persistQuery({ page: lastPage });
        setCurrentPage(lastPage);
        void loadUsers();
        return;
      }
      setUsers(res.data.items);
      setTotal(res.data.total);
    } catch (e: any) {
      if (request.signal.aborted) return;
      setUsers([]);
      setTotal(0);
      setLoadError(e.message || '加载用户列表失败');
      Message.error({
        content: e.message || '加载用户列表失败',
        duration: 3000,
      });
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [persistQuery]);

  const loadRoles = useCallback(async () => {
    if (!hasPerm('role:view')) return;
    try {
      const first = await apiRequest<PagedResult<RoleInfo>>(
        '/api/roles?page=1&pageSize=100',
        { headers: getAuthHeaders() },
      );
      const items = [...first.data.items];
      const lastPage = Math.ceil(first.data.total / 100);
      for (let page = 2; page <= lastPage; page += 1) {
        const res = await apiRequest<PagedResult<RoleInfo>>(
          `/api/roles?page=${page}&pageSize=100`,
          { headers: getAuthHeaders() },
        );
        items.push(...res.data.items);
      }
      setAllRoles(items.map((role) => ({ id: role.id, name: role.name })));
    } catch {
      setAllRoles([]);
    }
  }, []);

  useEffect(() => {
    const viewControlsQuery = window.matchMedia(NARROW_VIEWPORT_QUERY);
    const syncViewControls = () => {
      setViewControlsOpen(!viewControlsQuery.matches);
      setNarrowViewport(viewControlsQuery.matches);
    };
    syncViewControls();
    viewControlsQuery.addEventListener('change', syncViewControls);
    persistWorkbench({
      queryState: savedWorkbench.queryState,
      hiddenColumnKeys: savedWorkbench.hiddenColumnKeys,
      exportState: savedWorkbench.exportState,
      ...(userViews.activeViewName ? { selectedRowKeys: [] } : {}),
    });
    loadUsers();
    loadRoles();
    return () => {
      viewControlsQuery.removeEventListener('change', syncViewControls);
      clearTimeout(searchTimer.current);
      requestRef.current?.abort();
      avatarUploadVersion.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closeModal = () => {
    avatarUploadVersion.current += 1;
    setAvatarUploading(false);
    setModalVisible(false);
  };

  // ---- Form submit (create / update) ----
  const handleSubmit = async () => {
    if (!modalVisible) return;
    const submittedId = editingId;

    const errors = {
      username: !editingId && !formData.username.trim() ? '请输入用户名' : '',
      password: !editingId
        ? !formData.password ? '请输入密码'
          : formData.password.length < 6 ? '密码长度不能少于 6 位' : ''
        : '',
    };
    setFormErrors(errors);
    if (errors.username || errors.password) {
      requestAnimationFrame(() => {
        (errors.username ? usernameInputRef : passwordInputRef).current?.focus();
      });
      return;
    }

    try {
      if (editingId) {
        const body: Record<string, any> = {
          displayName: formData.displayName,
          status: formData.status,
          roleIds: formData.roleIds,
        };
        if (formData.avatarMediaId !== editingAvatarId) {
          body.avatarMediaId = formData.avatarMediaId ?? 0;
        }
        if (formData.password) {
          body.password = formData.password;
        }
        await apiRequest(`/api/users/${editingId}`, {
          method: 'PUT',
          headers: getAuthHeaders(),
          json: body,
        });
        Message.success({ content: '用户更新成功', duration: 3000 });
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          headers: getAuthHeaders(),
          json: {
            username: formData.username.trim(),
            password: formData.password,
            displayName: formData.displayName || null,
            roleIds: formData.roleIds,
          },
        });
        Message.success({ content: '用户创建成功', duration: 3000 });
      }
      closeModal();
      await loadUsers();
      if (submittedId) focusUserAction(submittedId);
    } catch (e: any) {
      Message.error({ content: e.message || '操作失败', duration: 3000 });
    }
  };

  // ---- Delete ----
  const handleDelete = async (user: UserItem) => {
    const userId = user.id;
    try {
      await apiRequest(`/api/users/${userId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      Message.success({ content: '删除成功', duration: 3000 });
      removeWorkbenchSelection('users', userId, account);
      await loadUsers();
      focusUserAction(userId);
    } catch (e: any) {
      Message.error({ content: e.message || '删除失败', duration: 3000 });
    }
  };

  // ---- Batch delete ----
  const handleBatchDelete = (keys = selectedRowKeys) => {
    if (keys.length === 0) {
      Message.error({ content: '请选择要删除的用户', duration: 3000 });
      return;
    }
    const next = keys.map(Number).filter((id) => Number.isFinite(id));
    persistWorkbench({ selectedRowKeys: next });
    setBatchDeleteConfirmVisible(true);
  };

  const confirmBatchDelete = async () => {
    try {
      const res = await apiRequest<MessageResult>('/api/users/batch-delete', {
        method: 'POST',
        headers: getAuthHeaders(),
        json: { ids: selectedRowKeys },
      });
      Message.success({
        content: res.data.message || '批量删除成功',
        duration: 3000,
      });
      setBatchDeleteConfirmVisible(false);
      clearWorkbenchSelection('users', account);
      await loadUsers();
      focusUserAction();
    } catch (e: any) {
      Message.error({ content: e.message || '批量删除失败', duration: 3000 });
    }
  };

  const handleBatchStatus = (status: 0 | 1, keys = selectedRowKeys) => {
    if (keys.length === 0) {
      Message.error({ content: '请选择要更新状态的用户', duration: 3000 });
      return;
    }

    const next = keys.map(Number).filter((id) => Number.isFinite(id));
    setBatchStatusIds(next);
    setBatchStatusConfirm({ open: true, status });
  };

  const confirmBatchStatus = async () => {
    try {
      const res = await apiRequest<MessageResult>('/api/users/batch-status', {
        method: 'POST',
        headers: getAuthHeaders(),
        json: {
          ids: batchStatusIds,
          status: batchStatusConfirm.status,
        },
      });
      Message.success({
        content: res.data.message || '批量状态更新成功',
        duration: 3000,
      });
      setBatchStatusConfirm((prev) => ({ ...prev, open: false }));
      clearWorkbenchSelection('users', account);
      await loadUsers();
      focusUserAction(batchStatusIds.length === 1 ? batchStatusIds[0] : undefined);
    } catch (e: any) {
      Message.error({
        content: e.message || '批量状态更新失败',
        duration: 3000,
      });
    }
  };

  // ---- Export ----
  const openExportModal = () => setExportModalVisible(true);

  const toggleExportField = (key: string) => {
    setExportFields((prev) => {
      const next = prev.includes(key)
        ? prev.filter((f) => f !== key)
        : [...prev, key];
      persistWorkbench({
        exportState: { format: exportFormat, fields: next },
      });
      return next;
    });
  };

  const handleExportFormatChange = (format: ExportFormat) => {
    setExportFormat(format);
    persistWorkbench({
      exportState: { format, fields: exportFields },
    });
  };

  const handleExport = async () => {
    if (exportFields.length === 0) {
      Message.error({ content: '请至少选择一个导出字段', duration: 3000 });
      return;
    }
    if (total === 0) {
      Message.error({ content: '当前筛选没有可导出的结果', duration: 3000 });
      return;
    }
    setExporting(true);
    try {
      const { keyword: kw, sortState: ss, statusFilter: sf } = queryRef.current;
      await exportData({
        entity: 'users',
        format: exportFormat,
        fields: exportFields,
        query: {
          keyword: kw,
          sortBy: ss.key ?? undefined,
          sortOrder: ss.direction ?? undefined,
          status: sf,
        },
        headers: getAuthHeaders(),
      });
      Message.success({ content: '导出成功', duration: 3000 });
      setExportModalVisible(false);
    } catch (e: any) {
      Message.error({ content: e.message || '导出失败', duration: 3000 });
    } finally {
      setExporting(false);
    }
  };

  // ---- Modal helpers ----
  const resolveUserFromEvent = (
    event: ReactMouseEvent | ReactKeyboardEvent,
  ): UserItem | null => {
    const marked = (event.target as HTMLElement | null)?.closest(
      '[class*="js-user-row-"]',
    );
    if (marked) {
      const match = Array.from(marked.classList).find((cls) =>
        cls.startsWith('js-user-row-'),
      );
      const id = Number(match?.slice('js-user-row-'.length));
      if (Number.isFinite(id)) {
        return users.find((user) => user.id === id) ?? null;
      }
    }
    const row = (event.target as HTMLElement | null)?.closest(
      '[data-tiger-table-row-index]',
    );
    if (row instanceof HTMLElement) {
      const index = Number(row.dataset.tigerTableRowIndex);
      if (Number.isFinite(index) && users[index]) {
        return users[index];
      }
    }
    return null;
  };

  const onUsersContextMenu = (event: ReactMouseEvent) => {
    const user = resolveUserFromEvent(event);
    setContextUser(user);
    if (!user) {
      event.stopPropagation();
    }
  };

  const onUsersKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key !== 'F10' || !event.shiftKey) return;
    const user = resolveUserFromEvent(event);
    setContextUser(user);
    if (!user) event.stopPropagation();
  };

  const editContextUser = () => {
    if (!contextUser || !canEdit) return;
    openEditModal(contextUser);
  };

  const enableContextUser = () => {
    if (!contextUser || !canEdit) return;
    handleBatchStatus(0, [contextUser.id]);
  };

  const disableContextUser = () => {
    if (!contextUser || !canEdit) return;
    handleBatchStatus(1, [contextUser.id]);
  };

  const deleteContextUser = () => {
    if (!contextUser || !canDelete) return;
    setContextDeleteOpen(true);
  };

  const confirmContextDelete = () => {
    const user = contextUser;
    setContextDeleteOpen(false);
    if (!user || !canDelete) return;
    void handleDelete(user);
  };

  const openCreateModal = () => {
    avatarUploadVersion.current += 1;
    setAvatarUploading(false);
    setFormErrors({ username: '', password: '' });
    setEditingId(null);
    setEditingAvatarId(null);
    setModalTitle('新增用户');
    setFormData({ ...INITIAL_FORM });
    setModalVisible(true);
  };

  const openEditModal = (user: UserItem) => {
    avatarUploadVersion.current += 1;
    setAvatarUploading(false);
    setFormErrors({ username: '', password: '' });
    setEditingId(user.id);
    setEditingAvatarId(user.avatarMediaId);
    setModalTitle('编辑用户');
    setFormData({
      username: user.username,
      password: '',
      displayName: user.displayName || '',
      status: user.status,
      avatarMediaId: user.avatarMediaId,
      avatarUrl: user.avatarUrl,
      roleIds: user.roles.map((r) => r.id),
    });
    setModalVisible(true);
  };

  const handleAvatarCropComplete = async (result: { blob: Blob }) => {
    const userId = editingId;
    if (!userId) return;
    const uploadVersion = ++avatarUploadVersion.current;
    try {
      setAvatarUploading(true);
      const media = await uploadMediaBlob(
        result.blob,
        `avatar-${userId}.png`,
        'avatar',
      );
      if (avatarUploadVersion.current !== uploadVersion) return;
      setFormData((prev) => ({
        ...prev,
        avatarMediaId: media.id,
        avatarUrl: media.url,
      }));
      Message.success({ content: '头像已上传，请保存用户资料', duration: 3000 });
    } catch (e: any) {
      if (avatarUploadVersion.current !== uploadVersion) return;
      Message.error({ content: e.message || '头像上传失败', duration: 3000 });
    } finally {
      if (avatarUploadVersion.current === uploadVersion) setAvatarUploading(false);
    }
  };

  // ---- Search with debounce ----
  const handleSearch = (val: string) => {
    const normalized = normalizeInput(val);
    persistQuery({ keyword: normalized, page: 1 });
    setKeyword(normalized);
    setCurrentPage(1);
    clearTimeout(searchTimer.current);
    requestRef.current?.abort();
    setLoading(true);
    searchTimer.current = setTimeout(() => { void loadUsers(); }, 300);
  };

  const currentView = userViewSnapshot({
    keyword, pageSize, status: statusFilter,
    sortBy: sortState.key, sortOrder: sortState.direction,
  }, hiddenColumnKeys);
  const activeView = userViews.views.find(view => view.name === userViews.activeViewName);
  const viewModified = activeView && JSON.stringify(currentView) !==
    JSON.stringify(userViewSnapshot(activeView.queryState, activeView.hiddenColumnKeys));

  const persistViews = (next: UserViewsState) => {
    try {
      saveUserViews(account, next);
      setUserViews(next);
      return true;
    } catch {
      Message.error({ content: '保存用户视图失败，请检查浏览器存储后重试', duration: 3000 });
      return false;
    }
  };

  const switchUserView = (value: unknown) => {
    const name = typeof value === 'string' && value ? value : null;
    const view = userViews.views.find(item => item.name === name);
    if (!persistViews({ ...userViews, activeViewName: view?.name ?? null })) return;
    setViewName(view?.name ?? '');
    clearWorkbenchSelection('users', account);
    if (view) {
      const query = view.queryState;
      const nextSort: SortState = { key: query.sortBy, direction: query.sortOrder };
      setKeyword(query.keyword);
      setPageSize(query.pageSize);
      setStatusFilter(query.status);
      setSortState(nextSort);
      setCurrentPage(1);
      setHiddenColumns(new Set(view.hiddenColumnKeys));
      persistWorkbench({ hiddenColumnKeys: view.hiddenColumnKeys });
      persistQuery({ keyword: query.keyword, pageSize: query.pageSize, statusFilter: query.status, sortState: nextSort, page: 1 });
    }
    void loadUsers();
  };

  const saveUserView = () => {
    const name = viewName.trim();
    if (!name) return;
    const view = { name, ...currentView };
    const views = [...userViews.views.filter(item => item.name !== name), view];
    if (persistViews({ views, activeViewName: name })) {
      setViewName(name);
      Message.success({ content: '用户视图已保存', duration: 3000 });
    }
  };

  const deleteUserView = () => {
    if (persistViews({ views: userViews.views.filter(view => view.name !== userViews.activeViewName), activeViewName: null })) {
      setViewName('');
    }
  };

  // ---- Bulk actions ----
  // 集中分发工具栏批量动作（v1.5.0 onBulkAction），按 action.key 路由到具体处理器
  const handleBulkAction = (action: TableToolbarAction, keys: (string | number)[]) => {
    const ids = keys.map(Number).filter((id) => Number.isFinite(id));
    switch (action.key) {
      case 'batch-enable':
        handleBatchStatus(0, ids);
        break;
      case 'batch-disable':
        handleBatchStatus(1, ids);
        break;
      case 'batch-delete':
        handleBatchDelete(ids);
        break;
    }
  };

  // ---- Column visibility ----
  const handleHiddenColumnsChange = useCallback((nextHiddenKeys: string[]) => {
    setHiddenColumns(new Set(nextHiddenKeys));
    persistWorkbench({
      hiddenColumnKeys: nextHiddenKeys,
    });
  }, [persistWorkbench]);

  // ---- Table columns ----
  const columns = useMemo<TableColumn<UserItem>[]>(() => {
    const cols: TableColumn<UserItem>[] = [
      {
        key: 'id',
        title: 'ID',
        width: 70,
        align: 'center',
        sortable: true,
        hideInCard: true,
      },
      {
        key: 'username',
        title: '用户名',
        width: 190,
        sortable: true,
        cardTitle: true,
        render: (record) => (
          <div className="flex items-center gap-2">
            <Avatar src={record.avatarUrl ?? undefined} bgColor="primary" textColor="primaryForeground">
              {record.username.charAt(0).toUpperCase()}
            </Avatar>
            <span>{record.username}</span>
          </div>
        ),
      },
      { key: 'displayName', title: '显示名', width: 150, sortable: true },
      {
        key: 'status',
        title: '状态',
        width: 100,
        align: 'center',
        render: (record) => (
          <Tag variant={record.status === 0 ? 'success' : 'danger'} size="sm">
            {record.status === 0 ? '正常' : '禁用'}
          </Tag>
        ),
      },
      {
        key: 'roles',
        title: '角色',
        width: 200,
        render: (record) => {
          const roles = record.roles;
          if (!roles || roles.length === 0)
            return <span className="p2-text-secondary text-sm">无角色</span>;
          return (
            <div className="flex flex-wrap gap-1">
              {roles.map((r) => (
                <Tag key={r.id} variant="primary" size="sm">
                  {r.name}
                </Tag>
              ))}
            </div>
          );
        },
      },
      {
        key: 'createdAt',
        title: '创建时间',
        width: 180,
        sortable: true,
        render: (record) => (
          <span className="p2-text-secondary text-sm">
            {new Date(record.createdAt).toLocaleString('zh-CN')}
          </span>
        ),
      },
    ];

    if (canEdit || canDelete) {
      cols.push({
        key: 'actions',
        title: '操作',
        width: 180,
        align: 'center',
        fixed: 'end',
        render: (record) => (
          <div className="p2-table-card-actions flex items-center justify-center gap-2">
            {canEdit && (
              <Dropdown
                trigger="click"
                placement="bottom-end"
                renderTrigger={() => (
                  <Button size="sm" variant="ghost">
                    操作
                  </Button>
                )}>
                <DropdownMenu className="w-28 max-w-[calc(100vw-2rem)]">
                  <DropdownItem onClick={() => openEditModal(record)}>
                    编辑用户
                  </DropdownItem>
                </DropdownMenu>
              </Dropdown>
            )}
            {canDelete && (
              <Popconfirm
                title="确认删除用户"
                description={`将删除用户 ${record.username}，此操作不可撤销。`}
                okText="删除"
                cancelText="取消"
                okType="danger"
                placement="left"
                asChild
                onConfirm={() => handleDelete(record)}>
                <Button size="sm" variant="ghost" danger>
                  删除
                </Button>
              </Popconfirm>
            )}
          </div>
        ),
      });
    }

    return cols;
  }, [canEdit, canDelete]);

  // ---- Pagination ----
  const paginationConfig = useMemo(
    () => ({
      current: currentPage,
      remote: true,
      pageSize,
      total,
      showSizeChanger: true,
      showTotal: true,
      pageSizeOptions: [10, 20, 50],
      totalText: (value: number, range: [number, number]) =>
        `显示第 ${range[0]} 到 ${range[1]} 条，共 ${value} 条`,
      prevText: '上一页',
      nextText: '下一页',
      pageIndicatorText: (current: number, totalPages: number) =>
        `第 ${current} 页，共 ${totalPages} 页`,
      pageSizeText: (size: number) => `${size} 条/页`,
    }),
    [currentPage, pageSize, total],
  );

  const handlePageChange = (page: { current: number; pageSize: number }) => {
    if (page.pageSize !== queryRef.current.pageSize) {
      return;
    }

    persistQuery({ page: page.current });
    setCurrentPage(page.current);
    loadUsers();
  };

  const handlePageSizeChange = (page: { current: number; pageSize: number }) => {
    persistQuery({ pageSize: page.pageSize, page: 1 });
    setPageSize(page.pageSize);
    setCurrentPage(1);
    loadUsers();
  };

  // ---- Sort ----
  const handleSortChange = useCallback(
    (next: SortState) => {
      setSortState(next);
      persistQuery({ sortState: next, page: 1 });
      setCurrentPage(1);
      loadUsers();
    },
    [loadUsers, persistQuery],
  );

  // ---- Status filter ----
  const handleStatusFilter = useCallback(
    (value: TableToolbarFilterValue) => {
      const nextStatus = value === null || value === '' ? null : Number(value);
      setStatusFilter(nextStatus);
      persistQuery({ statusFilter: nextStatus, page: 1 });
      setCurrentPage(1);
      loadUsers();
    },
    [loadUsers, persistQuery],
  );

  const handleToolbarFiltersChange = useCallback(
    (filters: Record<string, TableToolbarFilterValue>) => {
      handleStatusFilter(filters.status ?? null);
    },
    [handleStatusFilter],
  );

  // ---- Selection ----
  const handleSelectionChange = (keys: (string | number)[]) => {
    const next = keys.map(Number).filter((id) => Number.isFinite(id));
    persistWorkbench({ selectedRowKeys: next });
  };

  // ---- Role select options ----
  const roleOptions = useMemo(
    () => allRoles.map((r) => ({ label: r.name, value: r.id })),
    [allRoles],
  );

  // 桌面始终显示批量按钮，零选择时由组件禁用；窄屏零选择时不渲染批量区。
  const showBulkActions = !narrowViewport || selectedRowKeys.length > 0;

  const tableToolbar = useMemo(
    () => ({
      searchMode: 'remote' as const,
      searchValue: keyword,
      searchPlaceholder: '搜索用户名或显示名...',
      onSearchChange: handleSearch,
      onSearch: handleSearch,
      onFiltersChange: handleToolbarFiltersChange,
      onBulkAction: handleBulkAction,
      filters: [
        {
          key: 'status',
          label: '状态',
          placeholder: '筛选状态',
          options: STATUS_FILTER_OPTIONS,
          value: statusFilter,
        },
      ],
      bulkActions:
        showBulkActions && (canEdit || canDelete)
          ? [
              ...(canEdit
                ? [
                    {
                      key: 'batch-enable',
                      label: '批量启用',
                      variant: 'outline' as const,
                    },
                    {
                      key: 'batch-disable',
                      label: '批量禁用',
                      variant: 'outline' as const,
                    },
                  ]
                : []),
              ...(canDelete
                ? [
                    {
                      key: 'batch-delete',
                      label: '批量删除',
                      variant: 'outline' as const,
                    },
                  ]
                : []),
            ]
          : undefined,
      selectedKeys: selectedRowKeys,
      selectedCount: selectedRowKeys.length,
      showColumnSettings: true,
    }),
    [
      canDelete,
      canEdit,
      handleBulkAction,
      handleSearch,
      handleToolbarFiltersChange,
      keyword,
      selectedRowKeys,
      showBulkActions,
      statusFilter,
    ],
  );

  const serverPaginationHint = useMemo(() => {
    if (total > pageSize) {
      return `服务端分页：本页 ${pageSize} / 共 ${total} 条；每页最多 100 条，请翻页或筛选查看更多。`;
    }

    return '服务端分页：仅加载本页，每页最多 100 条。';
  }, [pageSize, total]);

  // ---- Form field helpers ----
  const setField = <K extends keyof UserFormData>(
    field: K,
    value: UserFormData[K],
  ) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (field === 'username' || field === 'password') {
      setFormErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="用户管理"
        subtitle="管理平台用户账号、角色与权限"
        icon={<UsersIcon size={24} />}
        tags={[
          { label: '核心模块', variant: 'primary' },
          { label: '运行中', variant: 'success' },
        ]}
        extra={
          <>
            <PermissionGuard code="user:view">
              <Button variant="outline" onClick={openExportModal}>
                <span className="flex items-center gap-1">
                  <DownloadIcon size={16} />
                  导出
                </span>
              </Button>
            </PermissionGuard>
            <PermissionGuard code="user:create">
              <Button className="js-users-create" onClick={openCreateModal}>
                <span className="flex items-center gap-1">
                  <UserPlusIcon size={16} />
                  新增用户
                </span>
              </Button>
            </PermissionGuard>
          </>
        }
      />

      <details
        className="p2-muted-panel"
        open={viewControlsOpen}
        onToggle={(event) => setViewControlsOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium md:hidden">视图管理</summary>
        <div className="space-y-2 border-t border-[var(--tiger-border)]/30 p-4 md:border-t-0">
          <p className="p2-text-secondary text-sm">{serverPaginationHint}</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <Select aria-label="用户筛选视图" placeholder="选择已保存视图" className="w-full sm:w-52"
              value={userViews.activeViewName ?? undefined} clearable
              options={userViews.views.map(view => ({ label: view.name, value: view.name }))}
              onChange={switchUserView} />
            <Input aria-label="视图名称" placeholder="视图名称" maxLength={40} className="w-full sm:w-52"
              value={viewName} onChange={value => setViewName(normalizeInput(value))} />
            <Button variant="outline" disabled={!account || !viewName.trim()} onClick={saveUserView}>保存视图</Button>
            <Button variant="ghost" disabled={!userViews.activeViewName} onClick={deleteUserView}>删除视图</Button>
          </div>
          <p className="p2-text-secondary text-sm" role="status">
            {activeView ? `当前视图：${activeView.name}${viewModified ? '（已修改，尚未保存）' : ''}。` : ''}
            视图仅保存在当前浏览器的当前账号下，包含筛选、排序、每页条数和可见列；切换或重新载入视图不会恢复勾选项。
          </p>
        </div>
      </details>
      {loadError && <div role="alert" className="p2-muted-panel flex items-center justify-between gap-3 p-4">
        <span>{loadError}</span><Button variant="outline" onClick={() => { void loadUsers(); }}>重试加载用户</Button>
      </div>}

      <ContextMenu asChild>
        <div onContextMenuCapture={onUsersContextMenu} onKeyDownCapture={onUsersKeyDown}>
          <DataTableWithToolbar
            columns={columns as unknown as TableColumn<Record<string, unknown>>[]}
            dataSource={users as unknown as Record<string, unknown>[]}
            loading={loading}
            pagination={paginationConfig}
            hiddenColumnKeys={hiddenColumnKeys}
            rowSelection={{
              selectedRowKeys,
            }}
            sort={sortState}
            columnLockable
            rowKey="id"
            rowClassName={userRowClassName}
            cardClassName={userRowClassName}
            hoverable
            striped
            responsiveMode="card"
            cardBreakpoint="md"
            cardSelectionPosition="title-inline"
            cardLayout={USER_CARD_LAYOUT}
            emptyText="暂无用户数据"
            className="p2-table-toolbar-stack"
            toolbar={tableToolbar}
            onPageChange={handlePageChange}
            onPageSizeChange={handlePageSizeChange}
            onSelectionChange={handleSelectionChange}
            onSortChange={handleSortChange}
            onHiddenColumnKeysChange={handleHiddenColumnsChange}
          />
        </div>
        <ContextMenuMenu>
          <ContextMenuItem
            disabled={!contextUser || !canEdit}
            onClick={editContextUser}>
            编辑
          </ContextMenuItem>
          <ContextMenuSub title="启停">
            <ContextMenuItem
              disabled={!contextUser || !canEdit || contextUser.status === 0}
              onClick={enableContextUser}>
              启用
            </ContextMenuItem>
            <ContextMenuItem
              disabled={!contextUser || !canEdit || contextUser.status === 1}
              onClick={disableContextUser}>
              禁用
            </ContextMenuItem>
          </ContextMenuSub>
          {canDelete && (
            <ContextMenuItem
              disabled={!contextUser}
              divided
              onClick={deleteContextUser}>
              删除
            </ContextMenuItem>
          )}
        </ContextMenuMenu>
      </ContextMenu>

      {/* Create / Edit Modal */}
      <Modal
        open={modalVisible}
        title={modalTitle}
        showDefaultFooter
        okText="确定"
        cancelText="取消"
        onOk={handleSubmit}
        onCancel={closeModal}>
        <div className="p2-modal-scroll">
        <Form value={formData} labelWidth={88}>
          <FormItem label="用户名" name="username" error={formErrors.username}>
            <Input
              ref={usernameInputRef}
              value={formData.username}
              placeholder="请输入用户名"
              disabled={!!editingId}
              onChange={(val) => setField('username', normalizeInput(val))}
            />
          </FormItem>
          <FormItem label="密码" name="password" error={formErrors.password}>
            <Input
              ref={passwordInputRef}
              value={formData.password}
              type="password"
              placeholder={editingId ? '留空则不修改密码' : '请输入密码'}
              onChange={(val) => setField('password', normalizeInput(val))}
            />
          </FormItem>
          <FormItem label="显示名称" name="displayName">
            <Input
              value={formData.displayName}
              placeholder="请输入显示名称（选填）"
              onChange={(val) => setField('displayName', normalizeInput(val))}
            />
          </FormItem>
          {editingId && (
            <FormItem label="状态" name="status">
              <Select
                value={formData.status}
                options={[
                  { label: '正常', value: 0 },
                  { label: '禁用', value: 1 },
                ]}
                placeholder="请选择状态"
                onChange={(val) => setField('status', (val as number) ?? 0)}
              />
            </FormItem>
          )}
          {editingId && (
            <FormItem label="头像" name="avatarMediaId">
              <div className="flex flex-wrap items-center gap-3">
                <Avatar src={formData.avatarUrl ?? undefined} className="h-14 w-14">
                  {formData.username.charAt(0).toUpperCase()}
                </Avatar>
                <CropUpload
                  accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml,.png,.jpg,.jpeg,.gif,.webp,.svg"
                  maxSize={2 * 1024 * 1024}
                  modalTitle="裁剪头像"
                  onCropComplete={handleAvatarCropComplete}>
                  <Button variant="outline" disabled={avatarUploading}>
                    {avatarUploading ? '上传中…' : '选择头像并裁剪'}
                  </Button>
                </CropUpload>
                {formData.avatarMediaId && (
                  <Button
                    variant="ghost"
                    danger
                    disabled={avatarUploading}
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        avatarMediaId: null,
                        avatarUrl: null,
                      }))
                    }>
                    移除头像
                  </Button>
                )}
                <Text size="sm" color="secondary">支持 PNG、JPEG、GIF、WebP、SVG，不超过 2 MB</Text>
              </div>
            </FormItem>
          )}
          <FormItem label="角色" name="roleIds">
            <Select
              value={formData.roleIds}
              options={roleOptions}
              placeholder="请选择角色（可多选）"
              aria-label="请选择角色（可多选）"
              multiple
              onChange={(val) => setField('roleIds', (val as number[]) ?? [])}
            />
          </FormItem>
        </Form>
        </div>
      </Modal>

      {/* Export Modal */}
      <Modal
        open={exportModalVisible}
        title="导出用户数据"
        showDefaultFooter
        okText={exporting ? '导出中…' : '导出'}
        cancelText="取消"
        onOk={handleExport}
        onCancel={() => setExportModalVisible(false)}>
        <div className="p2-modal-scroll">
        <Form labelWidth={88}>
          <FormItem label="导出格式">
            <Select
              value={exportFormat}
              options={FORMAT_OPTIONS}
              onChange={(val) => handleExportFormatChange(val as ExportFormat)}
            />
          </FormItem>
          <FormItem label="导出字段">
            <div className="flex flex-wrap gap-3">
              {EXPORT_FIELD_OPTIONS.map((field) => (
                <label
                  key={field.key}
                  className="p2-checkbox-row text-sm">
                  <Checkbox
                    checked={exportFields.includes(field.key)}
                    onChange={() => toggleExportField(field.key)}
                  />
                  <span className="p2-checkbox-label">{field.label}</span>
                </label>
              ))}
            </div>
          </FormItem>
        </Form>
        </div>
      </Modal>

      <Modal
        open={contextDeleteOpen}
        title="确认删除用户"
        showDefaultFooter
        okText="删除"
        cancelText="取消"
        onOk={confirmContextDelete}
        onCancel={() => setContextDeleteOpen(false)}>
        <p className="p2-text-secondary">
          将删除用户 {contextUser?.username}，此操作不可撤销。
        </p>
      </Modal>

      {/* Batch Delete Confirm */}
      <Modal
        open={batchDeleteConfirmVisible}
        title="确认批量删除"
        showDefaultFooter
        okText="确认删除"
        cancelText="取消"
        onOk={confirmBatchDelete}
        onCancel={() => setBatchDeleteConfirmVisible(false)}
        aria-label={`确认批量删除 ${selectedRowKeys.length} 个用户`}>
        <p className="p2-text-secondary">
          确定要删除选中的
          <span className="p2-text-primary font-semibold">
            {' '}
            {selectedRowKeys.length}{' '}
          </span>
          个用户吗？此操作不可撤销。
        </p>
      </Modal>

      <Modal
        open={batchStatusConfirm.open}
        title={batchStatusConfirm.status === 0 ? '确认批量启用' : '确认批量禁用'}
        showDefaultFooter
        okText={batchStatusConfirm.status === 0 ? '确认启用' : '确认禁用'}
        cancelText="取消"
        onOk={confirmBatchStatus}
        onCancel={() => setBatchStatusConfirm((prev) => ({ ...prev, open: false }))}
        aria-label={`确认批量${batchStatusConfirm.status === 0 ? '启用' : '禁用'} ${batchStatusIds.length} 个用户`}>
        <p className="p2-text-secondary">
          将选中的
          <span className="p2-text-primary font-semibold">
            {' '}
            {batchStatusIds.length}{' '}
          </span>
          个用户设为{batchStatusConfirm.status === 0 ? '正常' : '禁用'}状态。
        </p>
      </Modal>
    </div>
  );
}

export default UsersPage;
