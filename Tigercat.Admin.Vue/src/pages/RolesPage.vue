<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, h, nextTick } from 'vue'
import { Button } from '@expcat/tigercat-vue/Button'
import { Checkbox } from '@expcat/tigercat-vue/Checkbox'
import { DataTableWithToolbar } from '@expcat/tigercat-vue/DataTableWithToolbar'
import {
  Dropdown,
  DropdownMenu,
  DropdownItem,
} from '@expcat/tigercat-vue/Dropdown'
import { Form } from '@expcat/tigercat-vue/Form'
import { FormItem } from '@expcat/tigercat-vue/FormItem'
import { Input } from '@expcat/tigercat-vue/Input'
import { Message } from '@expcat/tigercat-vue/Message'
import { Modal } from '@expcat/tigercat-vue/Modal'
import { Popconfirm } from '@expcat/tigercat-vue/Popconfirm'
import { Select } from '@expcat/tigercat-vue/Select'
import { Tag } from '@expcat/tigercat-vue/Tag'
import { Tree } from '@expcat/tigercat-vue/Tree'
import type { TableColumn, TableCardLayoutItem, SortState } from '@expcat/tigercat-core'
import PageHeader from '../components/PageHeader.vue'
import Icon from '../components/Icon.vue'
import { apiRequest, getAuthHeaders, loadWorkbenchState, saveWorkbenchState, subscribeWorkbenchSelection, removeWorkbenchSelection } from '../utils'
import { exportData, type ExportFormat } from '../utils/export'
import type { PermissionInfo, RoleUserInfo, RoleItem, PagedResult } from '../utils/types'
import { usePermission } from '../utils/permission'
import {
  buildPermissionTreeData,
} from '../utils/permission-helpers'

// ---- Permission ----
const { has: hasPerm } = usePermission()
const canEdit = computed(() => hasPerm('role:edit'))
const canDelete = computed(() => hasPerm('role:delete'))

const DEFAULT_EXPORT_FIELDS = ['id', 'name', 'description', 'createdAt', 'permissions', 'userCount']
const ROLE_CARD_LAYOUT: TableCardLayoutItem[] = [
  { key: 'description', colSpan: 12, labelPosition: 'left' },
  { key: 'permissions', colSpan: 12, labelPosition: 'left' },
  { key: 'users', colSpan: 12, labelPosition: 'left' },
  { key: 'createdAt', colSpan: 12, labelPosition: 'left' },
  { key: 'actions', colSpan: 12, hideLabel: true },
]

function roleRowClassName(record: RoleItem | Record<string, unknown>) {
  return `js-role-row-${(record as RoleItem).id}`
}

function focusRoleAction(roleId?: number) {
  requestAnimationFrame(() => {
    const row = roleId
      ? document.querySelector<HTMLElement>(`.js-role-row-${roleId}`)
      : null
    const target = row?.querySelector<HTMLElement>('.p2-table-card-actions button:not(:disabled)')
      ?? document.querySelector<HTMLElement>('[class*="js-role-row-"] .p2-table-card-actions button:not(:disabled)')
      ?? document.querySelector<HTMLElement>('.js-roles-create')
    target?.focus()
  })
}

// 服务端拒绝 Admin 角色的更新请求带 permissionIds；表单里的权限没有改动时省略该字段，只提交名称和描述。
function shouldOmitPermissionIds(role: RoleItem | undefined, selectedIds: number[]) {
  if (!role || role.name.toLowerCase() !== 'admin') return false
  const storedIds = new Set(role.permissions.map(p => p.id))
  return storedIds.size === selectedIds.length && selectedIds.every(id => storedIds.has(id))
}

const savedWorkbench = loadWorkbenchState('roles', {
  queryState: { page: 1, pageSize: 10 },
  selectedRowKeys: [],
  hiddenColumnKeys: [],
  exportState: { format: 'csv', fields: DEFAULT_EXPORT_FIELDS },
})
const savedQuery = savedWorkbench.queryState

// ---- State ----
const roles = ref<RoleItem[]>([])
const loading = ref(false)
const loadError = ref('')
let requestController: AbortController | null = null
let searchTimer: ReturnType<typeof setTimeout> | undefined
const keyword = ref(savedQuery.keyword ?? '')
const currentPage = ref(savedQuery.page ?? 1)
const pageSize = ref(savedQuery.pageSize ?? 10)
const total = ref(0)
const selectedRowKeys = ref<number[]>([])

// Sort state (controlled)
const sortState = ref<SortState>({
  key: savedQuery.sortBy ?? null,
  direction: savedQuery.sortOrder ?? null,
})

// Column visibility
const hiddenColumns = ref<Set<string>>(new Set(savedWorkbench.hiddenColumnKeys))

// Modal state
const modalVisible = ref(false)
const modalTitle = ref('新增角色')
const editingId = ref<number | null>(null)
const formData = ref({
  name: '',
  description: '',
  permissionIds: [] as number[],
})
const formErrors = ref({ name: '', description: '' })
const nameInputRef = ref<{ focus: () => void } | null>(null)
const descriptionInputRef = ref<{ focus: () => void } | null>(null)

// Permission config modal
const permModalVisible = ref(false)
const permConfigRole = ref<RoleItem | null>(null)
const permConfigIds = ref<number[]>([])
const permSaving = ref(false)

// All permissions for selection
const allPermissions = ref<PermissionInfo[]>([])
const permissionLoading = ref(false)
const permissionLoadError = ref('')

// ---- Export state ----
const exportModalVisible = ref(false)
const exportFormat = ref<ExportFormat>(savedWorkbench.exportState?.format ?? 'csv')
const exportFields = ref<string[]>(savedWorkbench.exportState?.fields?.length ? savedWorkbench.exportState.fields : DEFAULT_EXPORT_FIELDS)
const exporting = ref(false)

const EXPORT_FIELD_OPTIONS = [
  { key: 'id', label: 'ID' },
  { key: 'name', label: '角色名称' },
  { key: 'description', label: '描述' },
  { key: 'createdAt', label: '创建时间' },
  { key: 'permissions', label: '权限' },
  { key: 'userCount', label: '用户数' },
] as const

const FORMAT_OPTIONS = [
  { label: 'CSV', value: 'csv' },
  { label: 'JSON', value: 'json' },
  { label: 'XLSX', value: 'xlsx' },
]

function persistQuery() {
  saveWorkbenchState('roles', {
    queryState: {
      page: currentPage.value,
      pageSize: pageSize.value,
      keyword: keyword.value,
      sortBy: sortState.value.key ?? null,
      sortOrder: sortState.value.direction ?? null,
    },
  })
}

// ---- API calls ----
async function loadRoles() {
  clearTimeout(searchTimer)
  requestController?.abort()
  const request = new AbortController()
  requestController = request
  loading.value = true
  loadError.value = ''
  try {
    const page = currentPage.value
    const ps = pageSize.value
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(ps),
    })
    if (keyword.value.trim()) {
      params.set('keyword', keyword.value.trim())
    }
    if (sortState.value.key && sortState.value.direction) {
      params.set('sortBy', sortState.value.key)
      params.set('sortOrder', sortState.value.direction)
    }
    const res = await apiRequest<PagedResult<RoleItem>>(`/api/roles?${params}`, {
      headers: getAuthHeaders(),
      signal: request.signal,
    })
    if (request.signal.aborted) return
    const lastPage = Math.max(1, Math.ceil(res.data.total / ps))
    if (page > lastPage) {
      currentPage.value = lastPage
      persistQuery()
      void loadRoles()
      return
    }
    roles.value = res.data.items
    total.value = res.data.total
  } catch (e: any) {
    if (request.signal.aborted) return
    roles.value = []
    total.value = 0
    loadError.value = e.message || '加载角色列表失败'
    Message.error({ content: loadError.value, duration: 3000 })
  } finally {
    if (!request.signal.aborted) loading.value = false
  }
}

async function loadAllPermissions() {
  permissionLoading.value = true
  permissionLoadError.value = ''
  try {
    const res = await apiRequest<PermissionInfo[]>('/api/roles/permissions', {
      headers: getAuthHeaders(),
    })
    allPermissions.value = res.data
  } catch (e: any) {
    allPermissions.value = []
    permissionLoadError.value = e.message || '权限目录加载失败'
  } finally {
    permissionLoading.value = false
  }
}

async function handleSubmit() {
  if (!modalVisible.value) return
  const submittedId = editingId.value
  const name = formData.value.name.trim()
  const errors = {
    name: !name
      ? '请输入角色名称'
      : name.length < 2 || name.length > 50
        ? '角色名称长度需在 2-50 个字符之间'
        : '',
    description: formData.value.description.length > 200
      ? '描述长度不能超过 200 字符'
      : '',
  }
  formErrors.value = errors
  if (errors.name || errors.description) {
    await nextTick()
    const input = errors.name ? nameInputRef : descriptionInputRef
    input.value?.focus()
    return false
  }

  try {
    if (editingId.value) {
      // Update
      const body: { name: string; description: string; permissionIds?: number[] } = {
        name: formData.value.name.trim(),
        description: formData.value.description,
      }
      if (!shouldOmitPermissionIds(roles.value.find(item => item.id === editingId.value), formData.value.permissionIds)) {
        body.permissionIds = formData.value.permissionIds
      }
      await apiRequest(`/api/roles/${editingId.value}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        json: body,
      })
      Message.success({ content: '角色更新成功', duration: 3000 })
    } else {
      // Create
      await apiRequest('/api/roles', {
        method: 'POST',
        headers: getAuthHeaders(),
        json: {
          name: formData.value.name.trim(),
          description: formData.value.description || null,
          permissionIds: formData.value.permissionIds,
        },
      })
      Message.success({ content: '角色创建成功', duration: 3000 })
    }
    modalVisible.value = false
    await loadRoles()
    if (submittedId) focusRoleAction(submittedId)
  } catch (e: any) {
    Message.error({ content: e.message || '操作失败', duration: 3000 })
    return false
  }
}

async function handleDelete(role: RoleItem) {
  try {
    await apiRequest(`/api/roles/${role.id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
    Message.success({ content: '删除成功', duration: 3000 })
    removeWorkbenchSelection('roles', role.id)
    await loadRoles()
    focusRoleAction(role.id)
  } catch (e: any) {
    Message.error({ content: e.message || '删除失败', duration: 3000 })
  }
}

function openCreateModal() {
  formErrors.value = { name: '', description: '' }
  editingId.value = null
  modalTitle.value = '新增角色'
  formData.value = { name: '', description: '', permissionIds: [] }
  modalVisible.value = true
}

function openEditModal(role: RoleItem) {
  formErrors.value = { name: '', description: '' }
  editingId.value = role.id
  modalTitle.value = '编辑角色'
  formData.value = {
    name: role.name,
    description: role.description || '',
    permissionIds: role.permissions.map(p => p.id),
  }
  modalVisible.value = true
}

function openPermModal(role: RoleItem) {
  permConfigRole.value = role
  permConfigIds.value = role.permissions.map(p => p.id)
  permModalVisible.value = true
}

async function handlePermSubmit() {
  if (!permConfigRole.value || permSaving.value || permissionLoading.value || permissionLoadError.value) return false
  const roleId = permConfigRole.value.id
  permSaving.value = true

  try {
    await apiRequest(`/api/roles/${permConfigRole.value.id}/permissions`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      json: { permissionIds: permConfigIds.value },
    })
    Message.success({ content: '权限配置已保存', duration: 3000 })
    permModalVisible.value = false
    permConfigRole.value = null
    await loadRoles()
    focusRoleAction(roleId)
  } catch (e: any) {
    Message.error({ content: e.message || '权限配置失败', duration: 3000 })
    return false
  } finally {
    permSaving.value = false
  }
}

// Permission select options (for create/edit form)
const permissionOptions = computed(() =>
  allPermissions.value.map(p => ({
    label: p.description ? `${p.code} (${p.description})` : p.code,
    value: p.id,
  }))
)

const permissionTreeData = computed(() => buildPermissionTreeData(allPermissions.value))

function handlePermTreeCheck(checkedKeys: (string | number)[]) {
  permConfigIds.value = checkedKeys.filter((key): key is number => typeof key === 'number')
}

// ---- Table columns ----
const hiddenColumnKeys = computed(() => Array.from(hiddenColumns.value))

function handleHiddenColumnsChange(nextHiddenKeys: string[]) {
  hiddenColumns.value = new Set(nextHiddenKeys)
  saveWorkbenchState('roles', { hiddenColumnKeys: nextHiddenKeys })
}

const columns = computed<TableColumn[]>(() => {
  const cols: TableColumn[] = [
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
      render: (record: any) =>
        h('span', { class: 'p2-text-secondary text-sm' },
          record.description || '-'),
    },
    {
      key: 'permissions',
      title: '权限数',
      width: 100,
      align: 'center',
      render: (record: any) => {
        const perms = record.permissions as PermissionInfo[]
        return h(Tag, { variant: 'primary', size: 'sm' }, () => `${perms?.length ?? 0} 项`)
      },
    },
    {
      key: 'users',
      title: '关联用户',
      width: 100,
      align: 'center',
      render: (record: any) => {
        const users = record.users as RoleUserInfo[]
        return h(Tag, { variant: 'info', size: 'sm' }, () => `${users?.length ?? 0} 人`)
      },
    },
    {
      key: 'createdAt',
      title: '创建时间',
      width: 180,
      sortable: true,
      render: (record: any) =>
        h('span', { class: 'p2-text-secondary text-sm' },
          new Date(record.createdAt).toLocaleString('zh-CN')),
    },
  ]

  // Action column (only if user has edit or delete permission)
  if (canEdit.value || canDelete.value) {
    cols.push({
      key: 'actions',
      title: '操作',
      width: 180,
      align: 'center',
      fixed: 'end',
      render: (record: any) => {
        const role = record as RoleItem
        const buttons: any[] = []
        if (canEdit.value) {
          buttons.push(
            h(Dropdown, { trigger: 'click', placement: 'bottom-end' }, {
              trigger: () =>
                h(Button, {
                  size: 'sm',
                  variant: 'ghost',
                }, () => '操作'),
              default: () => [
                h(DropdownMenu, null, {
                  default: () => [
                    h(DropdownItem, {
                      onClick: () => openEditModal(role),
                    }, () => '编辑角色'),
                    h(DropdownItem, {
                      onClick: () => openPermModal(role),
                    }, () => '权限配置')
                  ],
                }),
              ],
            })
          )
        }
        if (canDelete.value) {
          buttons.push(
            h(Popconfirm, {
              title: '确认删除角色',
              description: `将删除角色 ${role.name}，此操作不可撤销。`,
              okText: '删除',
              cancelText: '取消',
              okType: 'danger',
              placement: 'left',
              asChild: true,
              onConfirm: () => handleDelete(role),
            }, {
              default: () =>
                h(Button, {
                  size: 'sm',
                  variant: 'ghost',
                  danger: true,
                }, () => '删除'),
            })
          )
        }
        return h('div', { class: 'p2-table-card-actions flex items-center justify-center gap-2' }, buttons)
      },
    })
  }

  return cols
})

// ---- Pagination ----
const paginationConfig = computed(() => ({
  remote: true,
  current: currentPage.value,
  pageSize: pageSize.value,
  total: total.value,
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
}))

function handlePageChange(page: { current: number; pageSize: number }) {
  if (page.pageSize !== pageSize.value) {
    return
  }

  currentPage.value = page.current
  persistQuery()
  loadRoles()
}

function handlePageSizeChange(page: { current: number; pageSize: number }) {
  pageSize.value = page.pageSize
  currentPage.value = 1
  persistQuery()
  loadRoles()
}

// ---- Sort ----
function handleSortChange(next: SortState) {
  sortState.value = next
  currentPage.value = 1
  persistQuery()
  loadRoles()
}

// ---- Search ----
function handleSearch(val: string) {
  keyword.value = val
  currentPage.value = 1
  persistQuery()
  clearTimeout(searchTimer)
  requestController?.abort()
  loading.value = true
  searchTimer = setTimeout(() => { void loadRoles() }, 300)
}

function handleSelectionChange(keys: (string | number)[]) {
  const next = keys.map(Number).filter(Number.isFinite)
  saveWorkbenchState('roles', { selectedRowKeys: next })
}

const tableToolbar = computed(() => ({
  searchMode: 'remote' as const,
  searchValue: keyword.value,
  searchPlaceholder: '搜索角色名称或描述...',
  onSearchChange: handleSearch,
  onSearch: handleSearch,
  selectedKeys: selectedRowKeys.value,
  selectedCount: selectedRowKeys.value.length,
  showColumnSettings: true,
}))

const serverPaginationHint = computed(() => {
  if (total.value > pageSize.value) {
    return `服务端分页：本页 ${pageSize.value} / 共 ${total.value} 条；每页最多 100 条，请翻页或筛选查看更多。`
  }

  return '服务端分页：仅加载本页，每页最多 100 条。'
})

// ---- Export ----
function openExportModal() {
  exportModalVisible.value = true
}

function toggleExportField(key: string) {
  const idx = exportFields.value.indexOf(key)
  if (idx >= 0) {
    exportFields.value = exportFields.value.filter(f => f !== key)
  } else {
    exportFields.value = [...exportFields.value, key]
  }
  saveWorkbenchState('roles', {
    exportState: { format: exportFormat.value, fields: exportFields.value },
  })
}

function handleExportFormatChange(value: unknown) {
  const format = value as ExportFormat
  exportFormat.value = format
  saveWorkbenchState('roles', {
    exportState: { format, fields: exportFields.value },
  })
}

async function handleExport() {
  if (exportFields.value.length === 0) {
    Message.error({ content: '请至少选择一个导出字段', duration: 3000 })
    return false
  }
  if (total.value === 0) {
    Message.error({ content: '当前筛选没有可导出的结果', duration: 3000 })
    return false
  }
  exporting.value = true
  try {
    await exportData({
      entity: 'roles',
      format: exportFormat.value,
      fields: exportFields.value,
      query: {
        keyword: keyword.value,
        sortBy: sortState.value.key ?? undefined,
        sortOrder: sortState.value.direction ?? undefined,
      },
      headers: getAuthHeaders(),
    })
    Message.success({ content: '导出成功', duration: 3000 })
    exportModalVisible.value = false
  } catch (e: any) {
    Message.error({ content: e.message || '导出失败', duration: 3000 })
    return false
  } finally {
    exporting.value = false
  }
}

// ---- Lifecycle ----
const unsubscribeSelection = subscribeWorkbenchSelection('roles', keys => { selectedRowKeys.value = keys })
onMounted(() => {
  loadRoles()
  loadAllPermissions()
})
onBeforeUnmount(() => {
  unsubscribeSelection()
  clearTimeout(searchTimer)
  requestController?.abort()
})
</script>

<template>
  <div class="space-y-6">
    <PageHeader
      title="角色管理"
      subtitle="维护平台角色与权限配置"
      icon="shield"
      :tags="[
        { label: '权限中心', variant: 'primary' },
        { label: '已启用', variant: 'success' }
      ]"
    >
      <template #extra>
        <Button
          v-permission="'role:view'"
          variant="outline"
          @click="openExportModal"
        >
          <span class="flex items-center gap-1">
            <Icon name="download" :size="16" />
            导出
          </span>
        </Button>
        <Button
          v-permission="'role:create'"
          variant="primary"
          class="js-roles-create"
          @click="openCreateModal"
        >
          <span class="flex items-center gap-1">
            <Icon name="plus" :size="16" />
            新增角色
          </span>
        </Button>
      </template>
    </PageHeader>

    <div v-if="loadError" role="alert" class="p2-muted-panel flex items-center justify-between gap-3 p-4">
      <span>{{ loadError }}</span><Button variant="outline" @click="loadRoles">重试加载角色</Button>
    </div>

    <div class="p2-table-toolbar-stack min-w-0">
      <p class="m-0 mb-3 text-sm p2-text-secondary md:mb-0 md:px-4 md:pt-3">{{ serverPaginationHint }}</p>
      <DataTableWithToolbar
        :columns="columns"
        :data-source="roles as any"
        :loading="loading"
        :pagination="paginationConfig"
        :hidden-column-keys="hiddenColumnKeys"
        :row-selection="{
          selectedRowKeys: selectedRowKeys,
          type: 'checkbox',
        }"
        :sort="sortState"
        column-lockable
        row-key="id"
        :row-class-name="roleRowClassName"
        :card-class-name="roleRowClassName"
        :hoverable="true"
        :striped="true"
        responsive-mode="card"
        card-breakpoint="md"
        card-selection-position="title-inline"
        :card-layout="ROLE_CARD_LAYOUT"
        empty-text="暂无角色数据"
        :toolbar="tableToolbar"
        @page-change="handlePageChange"
        @page-size-change="handlePageSizeChange"
        @selection-change="handleSelectionChange"
        @sort-change="handleSortChange"
        @hidden-column-keys-change="handleHiddenColumnsChange"
      />
    </div>

    <!-- Create / Edit Modal -->
    <Modal
      v-model:open="modalVisible"
      :title="modalTitle"
      show-default-footer
      ok-text="确定"
      cancel-text="取消"
      @ok="handleSubmit"
      @cancel="modalVisible = false"
    >
      <div class="p2-modal-scroll">
      <Form :model-value="formData" :label-width="88">
        <FormItem label="角色名称" name="name" :error="formErrors.name">
          <Input
            ref="nameInputRef"
            v-model="formData.name"
            @update:model-value="formErrors.name = ''"
            placeholder="请输入角色名称（2-50 个字符）"
          />
        </FormItem>
        <FormItem label="描述" name="description" :error="formErrors.description">
          <Input
            ref="descriptionInputRef"
            v-model="formData.description"
            @update:model-value="formErrors.description = ''"
            placeholder="请输入角色描述（选填，最多 200 字符）"
          />
        </FormItem>
        <FormItem label="权限" name="permissionIds">
          <Select
            v-model="formData.permissionIds"
            :options="permissionOptions"
            placeholder="请选择权限（可多选）"
            multiple
          />
        </FormItem>
      </Form>
      </div>
    </Modal>

    <!-- Permission Config Modal -->
    <Modal
      v-model:open="permModalVisible"
      :title="`权限配置 - ${permConfigRole?.name || ''}`"
      @cancel="permModalVisible = false"
    >
      <template #footer>
        <div class="flex justify-end gap-2">
          <Button variant="outline" :disabled="permSaving" @click="permModalVisible = false">取消</Button>
          <Button :loading="permSaving" :disabled="permSaving || permissionLoading || Boolean(permissionLoadError)" @click="handlePermSubmit">保存</Button>
        </div>
      </template>
      <div class="p2-modal-scroll space-y-3">
        <div class="flex flex-col gap-2 text-sm text-(--tiger-text-secondary,#64748b) sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <span>按分组勾选权限，保存时仍提交扁平 permissionIds。</span>
          <Tag v-if="!permissionLoadError" variant="primary" size="sm">
            {{ permConfigIds.length }} / {{ allPermissions.length }}
          </Tag>
        </div>
        <div v-if="permissionLoading" role="status" class="p2-text-secondary py-8 text-center">权限目录加载中...</div>
        <div v-else-if="permissionLoadError" role="alert" class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-(--tiger-border,#e2e8f0)/30 p-3">
          <span>{{ permissionLoadError }}</span>
          <Button variant="outline" @click="loadAllPermissions">重试加载权限</Button>
        </div>
        <div v-else class="max-h-96 overflow-y-auto rounded-lg border border-(--tiger-border,#e2e8f0)/30 p-3">
          <Tree
            :tree-data="permissionTreeData"
            :checked-keys="permConfigIds"
            checkable
            block-node
            searchable
            show-line
            default-expand-all
            check-strategy="child"
            empty-text="暂无可配置的权限"
            aria-label="角色权限树"
            @check="handlePermTreeCheck"
          />
        </div>
      </div>
    </Modal>

    <!-- Export Modal -->
    <Modal
      v-model:open="exportModalVisible"
      title="导出角色数据"
      show-default-footer
      :ok-text="exporting ? '导出中…' : '导出'"
      cancel-text="取消"
      @ok="handleExport"
      @cancel="exportModalVisible = false"
    >
      <div class="p2-modal-scroll">
      <Form :label-width="88">
        <FormItem label="导出格式">
          <Select
            :model-value="exportFormat"
            :options="FORMAT_OPTIONS"
            placeholder="选择导出格式"
            @update:model-value="handleExportFormatChange"
          />
        </FormItem>
        <FormItem label="导出字段">
          <div class="space-y-2">
            <label
              v-for="field in EXPORT_FIELD_OPTIONS"
              :key="field.key"
              class="p2-checkbox-row text-sm"
            >
              <Checkbox
                :model-value="exportFields.includes(field.key)"
                @update:model-value="() => toggleExportField(field.key)"
              />
              <span class="p2-checkbox-label">{{ field.label }}</span>
            </label>
          </div>
        </FormItem>
      </Form>
      </div>
    </Modal>
  </div>
</template>
