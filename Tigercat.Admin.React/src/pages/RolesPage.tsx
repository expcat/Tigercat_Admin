import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
import { Tree } from '@expcat/tigercat-react/Tree';
import type {
  TableColumn,
  TableCardLayoutItem,
  SortState,
} from '@expcat/tigercat-core';
import { PageHeader } from '../components/PageHeader';
import { PermissionGuard } from '../components/PermissionGuard';
import {
  ShieldIcon,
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
} from '../utils';
import type { ExportFormat } from '../utils/export';
import { usePermission } from '../utils/permission';
import type {
  PermissionInfo,
  RoleItem,
  PagedResult,
  MessageResult,
} from '../utils/types';
import { buildPermissionTreeData } from '../utils/permission-helpers';

type RoleFormData = {
  name: string;
  description: string;
  permissionIds: number[];
};

const ROLE_CARD_LAYOUT: TableCardLayoutItem[] = [
  { key: 'description', colSpan: 12, labelPosition: 'left' },
  { key: 'permissions', colSpan: 12, labelPosition: 'left' },
  { key: 'users', colSpan: 12, labelPosition: 'left' },
  { key: 'createdAt', colSpan: 12, labelPosition: 'left' },
  { key: 'actions', colSpan: 12, hideLabel: true },
];

const INITIAL_FORM: RoleFormData = {
  name: '',
  description: '',
  permissionIds: [],
};

function roleRowClassName(record: RoleItem | Record<string, unknown>) {
  return `js-role-row-${(record as RoleItem).id}`;
}

function focusRoleAction(roleId?: number) {
  requestAnimationFrame(() => {
    const row = roleId
      ? document.querySelector<HTMLElement>(`.js-role-row-${roleId}`)
      : null;
    const target = row?.querySelector<HTMLElement>(
      '.p2-table-card-actions button:not(:disabled)',
    ) ?? document.querySelector<HTMLElement>(
      '[class*="js-role-row-"] .p2-table-card-actions button:not(:disabled)',
    ) ?? document.querySelector<HTMLElement>('.js-roles-create');
    target?.focus();
  });
}

// 服务端拒绝 Admin 角色的更新请求带 permissionIds；表单里的权限没有改动时省略该字段，只提交名称和描述。
function shouldOmitPermissionIds(role: RoleItem | undefined, selectedIds: number[]) {
  if (!role || role.name.toLowerCase() !== 'admin') return false;
  const storedIds = new Set(role.permissions.map((p) => p.id));
  return storedIds.size === selectedIds.length && selectedIds.every((id) => storedIds.has(id));
}

const EXPORT_FIELD_OPTIONS = [
  { key: 'id', label: 'ID' },
  { key: 'name', label: '角色名称' },
  { key: 'description', label: '描述' },
  { key: 'createdAt', label: '创建时间' },
  { key: 'permissions', label: '权限' },
  { key: 'userCount', label: '用户数' },
] as const;

const FORMAT_OPTIONS = [
  { label: 'CSV', value: 'csv' },
  { label: 'JSON', value: 'json' },
  { label: 'XLSX', value: 'xlsx' },
];

function RolesPage() {
  const { has: hasPerm } = usePermission();
  const savedWorkbench = useMemo(
    () =>
      loadWorkbenchState('roles', {
        queryState: { page: 1, pageSize: 10 },
        selectedRowKeys: [],
        hiddenColumnKeys: [],
        exportState: {
          format: 'csv',
          fields: EXPORT_FIELD_OPTIONS.map((f) => f.key),
        },
      }),
    [],
  );
  const savedQuery = savedWorkbench.queryState;

  // ---- State ----
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const requestRef = useRef<AbortController | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [keyword, setKeyword] = useState(savedQuery.keyword ?? '');
  const [currentPage, setCurrentPage] = useState(savedQuery.page ?? 1);
  const [pageSize, setPageSize] = useState(savedQuery.pageSize ?? 10);
  const [total, setTotal] = useState(0);
  const [selectedRowKeys, setSelectedRowKeys] = useState<number[]>(
    savedWorkbench.selectedRowKeys.map(Number).filter((id) => Number.isFinite(id)),
  );
  // 删除回包可能晚于页面卸载，React 不保证那时执行状态更新函数；用 ref 持有最新勾选，回包后直接读它。
  const selectedRowKeysRef = useRef(selectedRowKeys);

  // Sort state (controlled)
  const [sortState, setSortState] = useState<SortState>({
    key: savedQuery.sortBy ?? null,
    direction: savedQuery.sortOrder ?? null,
  });

  // Column visibility
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(
    () => new Set(savedWorkbench.hiddenColumnKeys),
  );
  const hiddenColumnKeys = useMemo(() => Array.from(hiddenColumns), [hiddenColumns]);

  // Modal state — create / edit
  const [modalVisible, setModalVisible] = useState(false);
  const [modalTitle, setModalTitle] = useState('新增角色');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState<RoleFormData>({ ...INITIAL_FORM });
  const [formErrors, setFormErrors] = useState({ name: '', description: '' });
  const nameInputRef = useRef<HTMLInputElement>(null);
  const descriptionInputRef = useRef<HTMLInputElement>(null);

  // Permission configuration modal
  const [permModalVisible, setPermModalVisible] = useState(false);
  const [permConfigRole, setPermConfigRole] = useState<RoleItem | null>(null);
  const [permConfigIds, setPermConfigIds] = useState<number[]>([]);
  const [permSaving, setPermSaving] = useState(false);

  // All available permissions for select
  const [allPermissions, setAllPermissions] = useState<PermissionInfo[]>([]);
  const [permissionLoading, setPermissionLoading] = useState(false);
  const [permissionLoadError, setPermissionLoadError] = useState('');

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
  });

  // ---- Permission checks ----
  const canEdit = hasPerm('role:edit');
  const canDelete = hasPerm('role:delete');

  const persistQuery = useCallback((next: Partial<typeof queryRef.current>) => {
    queryRef.current = { ...queryRef.current, ...next };
    saveWorkbenchState('roles', {
      queryState: {
        page: queryRef.current.page,
        pageSize: queryRef.current.pageSize,
        keyword: queryRef.current.keyword,
        sortBy: queryRef.current.sortState.key ?? null,
        sortOrder: queryRef.current.sortState.direction ?? null,
      },
    });
  }, []);

  // ---- API calls ----
  const loadRoles = useCallback(async (): Promise<void> => {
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
      const res = await apiRequest<PagedResult<RoleItem>>(
        `/api/roles?${params}`,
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
        void loadRoles();
        return;
      }
      setRoles(res.data.items);
      setTotal(res.data.total);
    } catch (e: any) {
      if (request.signal.aborted) return;
      setRoles([]);
      setTotal(0);
      setLoadError(e.message || '加载角色列表失败');
      Message.error({
        content: e.message || '加载角色列表失败',
        duration: 3000,
      });
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [persistQuery]);

  const loadPermissions = useCallback(async () => {
    setPermissionLoading(true);
    setPermissionLoadError('');
    try {
      const res = await apiRequest<PermissionInfo[]>('/api/roles/permissions', {
        headers: getAuthHeaders(),
      });
      setAllPermissions(res.data ?? []);
    } catch (e: any) {
      setAllPermissions([]);
      setPermissionLoadError(e.message || '权限目录加载失败');
    } finally {
      setPermissionLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRoles();
    loadPermissions();
    return () => {
      clearTimeout(searchTimer.current);
      requestRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Form submit (create / update) ----
  const handleSubmit = async () => {
    if (!modalVisible) return;
    const submittedId = editingId;
    const name = formData.name.trim();
    const errors = {
      name: !name
        ? '请输入角色名称'
        : name.length < 2 || name.length > 50
          ? '角色名称长度需在 2-50 个字符之间'
          : '',
      description: formData.description.length > 200
        ? '描述长度不能超过 200 字符'
        : '',
    };
    setFormErrors(errors);
    if (errors.name || errors.description) {
      requestAnimationFrame(() => {
        (errors.name ? nameInputRef : descriptionInputRef).current?.focus();
      });
      return;
    }

    try {
      if (editingId) {
        const body: { name: string; description: string; permissionIds?: number[] } = {
          name: formData.name.trim(),
          description: formData.description,
        };
        if (!shouldOmitPermissionIds(roles.find((item) => item.id === editingId), formData.permissionIds)) {
          body.permissionIds = formData.permissionIds;
        }
        await apiRequest(`/api/roles/${editingId}`, {
          method: 'PUT',
          headers: getAuthHeaders(),
          body: JSON.stringify(body),
        });
        Message.success({ content: '角色更新成功', duration: 3000 });
      } else {
        await apiRequest('/api/roles', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            name: formData.name.trim(),
            description: formData.description || null,
            permissionIds: formData.permissionIds,
          }),
        });
        Message.success({ content: '角色创建成功', duration: 3000 });
      }
      setModalVisible(false);
      await loadRoles();
      if (submittedId) focusRoleAction(submittedId);
    } catch (e: any) {
      Message.error({ content: e.message || '操作失败', duration: 3000 });
    }
  };

  // ---- Delete ----
  const handleDelete = async (role: RoleItem) => {
    try {
      await apiRequest<MessageResult>(`/api/roles/${role.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      Message.success({ content: '删除成功', duration: 3000 });
      // 先按最新勾选写工作台状态，再更新状态；页面已卸载时后者不执行，不影响存储。
      const next = selectedRowKeysRef.current.filter((k) => k !== role.id);
      saveWorkbenchState('roles', { selectedRowKeys: next });
      setSelectedRowKeys(next);
      selectedRowKeysRef.current = next;
      await loadRoles();
      focusRoleAction(role.id);
    } catch (e: any) {
      Message.error({ content: e.message || '删除失败', duration: 3000 });
    }
  };

  // ---- Permission configuration ----
  const openPermModal = (role: RoleItem) => {
    setPermConfigRole(role);
    setPermConfigIds(role.permissions.map((p) => p.id));
    setPermModalVisible(true);
  };

  const handlePermSubmit = async () => {
    if (!permConfigRole || permSaving || permissionLoading || permissionLoadError) return;
    const roleId = permConfigRole.id;
    setPermSaving(true);
    try {
      await apiRequest(`/api/roles/${permConfigRole.id}/permissions`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ permissionIds: permConfigIds }),
      });
      Message.success({ content: '权限配置已保存', duration: 3000 });
      setPermModalVisible(false);
      setPermConfigRole(null);
      await loadRoles();
      focusRoleAction(roleId);
    } catch (e: any) {
      Message.error({
        content: e.message || '权限配置失败',
        duration: 3000,
      });
    } finally {
      setPermSaving(false);
    }
  };

  // ---- Export ----
  const openExportModal = () => setExportModalVisible(true);

  const toggleExportField = (key: string) => {
    setExportFields((prev) => {
      const next = prev.includes(key)
        ? prev.filter((f) => f !== key)
        : [...prev, key];
      saveWorkbenchState('roles', {
        exportState: { format: exportFormat, fields: next },
      });
      return next;
    });
  };

  const handleExportFormatChange = (format: ExportFormat) => {
    setExportFormat(format);
    saveWorkbenchState('roles', {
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
      const { keyword: kw, sortState: ss } = queryRef.current;
      await exportData({
        entity: 'roles',
        format: exportFormat,
        fields: exportFields,
        query: {
          keyword: kw,
          sortBy: ss.key ?? undefined,
          sortOrder: ss.direction ?? undefined,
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
  const openCreateModal = () => {
    setFormErrors({ name: '', description: '' });
    setEditingId(null);
    setModalTitle('新增角色');
    setFormData({ ...INITIAL_FORM });
    setModalVisible(true);
  };

  const openEditModal = (role: RoleItem) => {
    setFormErrors({ name: '', description: '' });
    setEditingId(role.id);
    setModalTitle('编辑角色');
    setFormData({
      name: role.name,
      description: role.description || '',
      permissionIds: role.permissions.map((p) => p.id),
    });
    setModalVisible(true);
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
    searchTimer.current = setTimeout(() => { void loadRoles(); }, 300);
  };

  // ---- Column visibility ----
  const handleHiddenColumnsChange = useCallback((nextHiddenKeys: string[]) => {
    setHiddenColumns(new Set(nextHiddenKeys));
    saveWorkbenchState('roles', {
      hiddenColumnKeys: nextHiddenKeys,
    });
  }, []);

  // ---- Table columns ----
  const permissionOptions = useMemo(
    () =>
      allPermissions.map((p) => ({
        label: p.description ? `${p.code} (${p.description})` : p.code,
        value: p.id,
      })),
    [allPermissions],
  );

  const permissionTreeData = useMemo(
    () => buildPermissionTreeData(allPermissions),
    [allPermissions],
  );

  const handlePermTreeCheck = useCallback(
    (checkedKeys: (string | number)[]) => {
      setPermConfigIds(
        checkedKeys.filter((key): key is number => typeof key === 'number'),
      );
    },
    [],
  );

  const columns = useMemo<TableColumn<RoleItem>[]>(() => {
    const cols: TableColumn<RoleItem>[] = [
      {
        key: 'id',
        title: 'ID',
        width: 70,
        align: 'center',
        sortable: true,
        hideInCard: true,
      },
      {
        key: 'name',
        title: '角色名称',
        width: 150,
        sortable: true,
        cardTitle: true,
      },
      {
        key: 'description',
        title: '描述',
        width: 200,
        render: (record) => (
          <span className="p2-text-secondary text-sm">
            {record.description || '-'}
          </span>
        ),
      },
      {
        key: 'permissions',
        title: '权限数',
        width: 100,
        align: 'center',
        render: (record) => (
          <Tag variant="primary" size="sm">
            {record.permissions.length} 项
          </Tag>
        ),
      },
      {
        key: 'users',
        title: '关联用户',
        width: 100,
        align: 'center',
        render: (record) => (
          <Tag variant="info" size="sm">
            {record.users.length} 人
          </Tag>
        ),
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
                    编辑角色
                  </DropdownItem>
                  <DropdownItem onClick={() => openPermModal(record)}>
                    权限配置
                  </DropdownItem>
                </DropdownMenu>
              </Dropdown>
            )}
            {canDelete && (
              <Popconfirm
                title="确认删除角色"
                description={`将删除角色 ${record.name}，此操作不可撤销。`}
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
    loadRoles();
  };

  const handlePageSizeChange = (page: { current: number; pageSize: number }) => {
    persistQuery({ pageSize: page.pageSize, page: 1 });
    setPageSize(page.pageSize);
    setCurrentPage(1);
    loadRoles();
  };

  // ---- Sort ----
  const handleSortChange = useCallback(
    (next: SortState) => {
      setSortState(next);
      persistQuery({ sortState: next, page: 1 });
      setCurrentPage(1);
      loadRoles();
    },
    [loadRoles, persistQuery],
  );

  const handleSelectionChange = (keys: (string | number)[]) => {
    const next = keys.map(Number).filter((id) => Number.isFinite(id));
    setSelectedRowKeys(next);
    selectedRowKeysRef.current = next;
    saveWorkbenchState('roles', { selectedRowKeys: next });
  };

  // ---- Form field helpers ----
  const setField = <K extends keyof RoleFormData>(
    field: K,
    value: RoleFormData[K],
  ) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (field === 'name' || field === 'description') {
      setFormErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const tableToolbar = useMemo(
    () => ({
      searchMode: 'remote' as const,
      searchValue: keyword,
      searchPlaceholder: '搜索角色名称或描述...',
      onSearchChange: handleSearch,
      onSearch: handleSearch,
      selectedKeys: selectedRowKeys,
      selectedCount: selectedRowKeys.length,
      showColumnSettings: true,
    }),
    [handleSearch, keyword, selectedRowKeys],
  );

  const serverPaginationHint = useMemo(() => {
    if (total > pageSize) {
      return `服务端分页：本页 ${pageSize} / 共 ${total} 条；每页最多 100 条，请翻页或筛选查看更多。`;
    }

    return '服务端分页：仅加载本页，每页最多 100 条。';
  }, [pageSize, total]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="角色管理"
        subtitle="维护平台角色与权限配置"
        icon={<ShieldIcon size={24} />}
        tags={[
          { label: '权限中心', variant: 'primary' },
          { label: '已启用', variant: 'success' },
        ]}
      />

      <div className="flex flex-wrap justify-end gap-2">
        <PermissionGuard code="role:view">
          <Button variant="outline" onClick={openExportModal}>
            <span className="flex items-center gap-1">
              <DownloadIcon size={16} />
              导出
            </span>
          </Button>
        </PermissionGuard>
        <PermissionGuard code="role:create">
          <Button className="js-roles-create" variant="primary" onClick={openCreateModal}>
            <span className="flex items-center gap-1">
              <UserPlusIcon size={16} />
              新增角色
            </span>
          </Button>
        </PermissionGuard>
      </div>

      <div className="p2-muted-panel px-4 py-3 text-sm">
        {serverPaginationHint}
      </div>

      {loadError && <div role="alert" className="p2-muted-panel flex items-center justify-between gap-3 p-4">
        <span>{loadError}</span><Button variant="outline" onClick={() => { void loadRoles(); }}>重试加载角色</Button>
      </div>}

      <DataTableWithToolbar
        columns={columns as unknown as TableColumn<Record<string, unknown>>[]}
        dataSource={roles as unknown as Record<string, unknown>[]}
        loading={loading}
        pagination={paginationConfig}
        hiddenColumnKeys={hiddenColumnKeys}
        rowSelection={{
          selectedRowKeys,
        }}
        sort={sortState}
        columnLockable
        rowKey="id"
        rowClassName={roleRowClassName}
        cardClassName={roleRowClassName}
        hoverable
        striped
        responsiveMode="card"
        cardBreakpoint="md"
        cardLayout={ROLE_CARD_LAYOUT}
        emptyText="暂无角色数据"
        className="p2-table-toolbar-stack"
        toolbar={tableToolbar}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
        onSelectionChange={handleSelectionChange}
        onSortChange={handleSortChange}
        onHiddenColumnKeysChange={handleHiddenColumnsChange}
      />

      {/* Create / Edit Modal */}
      <Modal
        open={modalVisible}
        title={modalTitle}
        showDefaultFooter
        okText="确定"
        cancelText="取消"
        onOk={handleSubmit}
        onCancel={() => setModalVisible(false)}>
        <div className="p2-modal-scroll">
        <Form value={formData} labelWidth={88}>
          <FormItem label="角色名称" name="name" error={formErrors.name}>
            <Input
              ref={nameInputRef}
              value={formData.name}
              placeholder="请输入角色名称"
              onChange={(val) => setField('name', normalizeInput(val))}
            />
          </FormItem>
          <FormItem label="描述" name="description" error={formErrors.description}>
            <Input
              ref={descriptionInputRef}
              value={formData.description}
              placeholder="请输入角色描述（选填）"
              onChange={(val) => setField('description', normalizeInput(val))}
            />
          </FormItem>
          <FormItem label="权限" name="permissionIds">
            <Select
              value={formData.permissionIds}
              options={permissionOptions}
              placeholder="请选择权限（可多选）"
              multiple
              onChange={(val) =>
                setField('permissionIds', (val as number[]) ?? [])
              }
            />
          </FormItem>
        </Form>
        </div>
      </Modal>

      {/* Permission Configuration Modal */}
      <Modal
        open={permModalVisible}
        title={`权限配置 — ${permConfigRole?.name ?? ''}`}
        footer={<div className="flex justify-end gap-2">
          <Button variant="outline" disabled={permSaving} onClick={() => setPermModalVisible(false)}>取消</Button>
          <Button loading={permSaving} disabled={permSaving || permissionLoading || Boolean(permissionLoadError)} onClick={() => { void handlePermSubmit(); }}>保存</Button>
        </div>}
        onCancel={() => setPermModalVisible(false)}>
        <div className="p2-modal-scroll space-y-3">
          <div className="flex flex-col gap-2 text-sm text-(--tiger-text-secondary,#64748b) sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <span>按分组勾选权限，保存时仍提交扁平 permissionIds。</span>
            {!permissionLoadError && <Tag variant="primary" size="sm">
              {permConfigIds.length} / {allPermissions.length}
            </Tag>}
          </div>
          {permissionLoading ? (
            <div role="status" className="p2-text-secondary py-8 text-center">权限目录加载中...</div>
          ) : permissionLoadError ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-(--tiger-border,#e2e8f0) p-3">
              <span>{permissionLoadError}</span>
              <Button variant="outline" onClick={() => { void loadPermissions(); }}>重试加载权限</Button>
            </div>
          ) : <div className="max-h-96 overflow-y-auto rounded-lg border border-(--tiger-border,#e2e8f0) p-3">
            <Tree
              treeData={permissionTreeData}
              checkable
              blockNode
              searchable
              defaultExpandAll
              checkStrategy="child"
              checkedKeys={permConfigIds}
              emptyText="暂无可配置的权限"
              ariaLabel="角色权限树"
              onCheck={handlePermTreeCheck}
            />
          </div>}
        </div>
      </Modal>

      {/* Export Modal */}
      <Modal
        open={exportModalVisible}
        title="导出角色数据"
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
    </div>
  );
}

export default RolesPage;
