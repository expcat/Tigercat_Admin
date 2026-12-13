<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, h, nextTick } from 'vue'
import { Avatar } from '@expcat/tigercat-vue/Avatar'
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
import { Text } from '@expcat/tigercat-vue/Text'
import { ContextMenu, ContextMenuItem, ContextMenuMenu, ContextMenuSub } from '@expcat/tigercat-vue/ContextMenu'
import { CropUpload } from '../utils/lazyTigercat'
import type { TableColumn, TableCardLayoutItem, SortState, TableToolbarFilterValue, TableToolbarAction } from '@expcat/tigercat-core'
import PageHeader from '../components/PageHeader.vue'
import Icon from '../components/Icon.vue'
import { apiRequest, getAuthHeaders, safeParse, SESSION_KEY, loadWorkbenchState, saveWorkbenchState, subscribeWorkbenchSelection, removeWorkbenchSelection, clearWorkbenchSelection, loadUserViews, saveUserViews, userViewSnapshot, type Session, type WorkbenchState, type UserViewsState } from '../utils'
import { exportData, type ExportFormat } from '../utils/export'
import type { RoleInfo, UserItem, PagedResult, MessageResult } from '../utils/types'
import { usePermission } from '../utils/permission'
import { uploadMediaBlob } from '../utils/media'

// ---- Permission ----
const { has: hasPerm } = usePermission()
const canEdit = computed(() => hasPerm('user:edit'))
const canDelete = computed(() => hasPerm('user:delete'))
const canCreate = computed(() => hasPerm('user:create'))
const contextUser = ref<UserItem | null>(null)
const contextDeleteOpen = ref(false)

function userRowClassName(record: UserItem | Record<string, unknown>) {
  return `js-user-row-${(record as UserItem).id}`
}

function focusUserAction(userId?: number) {
  requestAnimationFrame(() => {
    const row = userId
      ? document.querySelector<HTMLElement>(`.js-user-row-${userId}`)
      : null
    const target = row?.querySelector<HTMLElement>('.p2-table-card-actions button:not(:disabled)')
      ?? document.querySelector<HTMLElement>('[class*="js-user-row-"] .p2-table-card-actions button:not(:disabled)')
      ?? document.querySelector<HTMLElement>('.js-users-create')
    target?.focus()
  })
}

function resolveUserFromEvent(event: MouseEvent | KeyboardEvent): UserItem | null {
  const marked = (event.target as HTMLElement | null)?.closest('[class*="js-user-row-"]')
  if (marked) {
    const match = Array.from(marked.classList).find((cls) => cls.startsWith('js-user-row-'))
    const id = Number(match?.slice('js-user-row-'.length))
    if (Number.isFinite(id)) {
      return users.value.find((user) => user.id === id) ?? null
    }
  }
  const row = (event.target as HTMLElement | null)?.closest('[data-tiger-table-row-index]')
  if (row instanceof HTMLElement) {
    const index = Number(row.dataset.tigerTableRowIndex)
    if (Number.isFinite(index) && users.value[index]) {
      return users.value[index]
    }
  }
  return null
}

function onUsersContextMenu(event: MouseEvent) {
  contextUser.value = resolveUserFromEvent(event)
  if (!contextUser.value) {
    event.stopPropagation()
  }
}

function onUsersKeyDown(event: KeyboardEvent) {
  if (event.key !== 'F10' || !event.shiftKey) return
  contextUser.value = resolveUserFromEvent(event)
  if (!contextUser.value) event.stopPropagation()
}

function editContextUser() {
  const user = contextUser.value
  if (!user || !canEdit.value) return
  openEditModal(user)
}

function enableContextUser() {
  const user = contextUser.value
  if (!user || !canEdit.value) return
  handleBatchStatus(0, [user.id])
}

function disableContextUser() {
  const user = contextUser.value
  if (!user || !canEdit.value) return
  handleBatchStatus(1, [user.id])
}

function deleteContextUser() {
  const user = contextUser.value
  if (!user || !canDelete.value) return
  contextDeleteOpen.value = true
}

function confirmContextDelete() {
  const user = contextUser.value
  contextDeleteOpen.value = false
  if (!user || !canDelete.value) return
  void handleDelete(user)
}

// ---- Session ----
const account = safeParse<Session>(localStorage.getItem(SESSION_KEY))?.username ?? ''
const userViews = ref(loadUserViews(account))
const viewName = ref(userViews.value.activeViewName ?? '')
const viewControlsOpen = ref(true)
// 低于 md：与卡片模式 cardBreakpoint、Shell 左侧菜单隐藏断点一致。
const NARROW_VIEWPORT_QUERY = '(max-width: 767px)'
// 低于 md 时批量动作只在勾选后出现，断点与卡片模式、Shell 菜单一致。
const narrowViewport = ref(window.matchMedia(NARROW_VIEWPORT_QUERY).matches)
let viewControlsQuery: MediaQueryList | null = null
const syncViewControls = () => {
  viewControlsOpen.value = !(viewControlsQuery?.matches ?? false)
  narrowViewport.value = viewControlsQuery?.matches ?? false
}
function onViewControlsToggle(event: Event) {
  viewControlsOpen.value = (event.currentTarget as HTMLDetailsElement).open
}

const DEFAULT_EXPORT_FIELDS = ['id', 'username', 'displayName', 'status', 'createdAt', 'updatedAt', 'roles']
const USER_CARD_LAYOUT: TableCardLayoutItem[] = [
  { key: 'displayName', colSpan: 12, labelPosition: 'left' },
  { key: 'status', colSpan: 12, labelPosition: 'left' },
  { key: 'roles', colSpan: 12, labelPosition: 'left' },
  { key: 'createdAt', colSpan: 12, labelPosition: 'left' },
  { key: 'actions', colSpan: 12, hideLabel: true },
]
const savedWorkbench = loadWorkbenchState('users', {
  queryState: { page: 1, pageSize: 10, status: null },
  selectedRowKeys: [],
  hiddenColumnKeys: [],
  exportState: { format: 'csv', fields: DEFAULT_EXPORT_FIELDS },
}, account)
const restoredView = userViews.value.views.find(view => view.name === userViews.value.activeViewName)
if (restoredView) {
  savedWorkbench.queryState = { ...restoredView.queryState, page: 1 }
  savedWorkbench.hiddenColumnKeys = restoredView.hiddenColumnKeys
}
const savedQuery = savedWorkbench.queryState

function persistWorkbench(state: Partial<WorkbenchState>) {
  saveWorkbenchState('users', state, account)
}

// ---- State ----
const users = ref<UserItem[]>([])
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

// Status filter
const statusFilter = ref<number | null>(savedQuery.status === 0 || savedQuery.status === 1 ? savedQuery.status : null)

// Column visibility
const hiddenColumns = ref<Set<string>>(new Set(savedWorkbench.hiddenColumnKeys))

// Modal state
const modalVisible = ref(false)
const modalTitle = ref('新增用户')
const editingId = ref<number | null>(null)
const editingAvatarId = ref<number | null>(null)
let avatarUploadVersion = 0
const avatarUploading = ref(false)
const formErrors = ref({ username: '', password: '' })
const usernameInputRef = ref<{ focus: () => void } | null>(null)
const passwordInputRef = ref<{ focus: () => void } | null>(null)
const formData = ref({
  username: '',
  password: '',
  displayName: '',
  status: 0,
  avatarMediaId: null as number | null,
  avatarUrl: null as string | null,
  roleIds: [] as number[],
})

const batchDeleteConfirmVisible = ref(false)
const batchStatusConfirmVisible = ref(false)
const batchStatusValue = ref<0 | 1>(1)
const batchStatusIds = ref<number[]>([])

// All roles for select
const allRoles = ref<RoleInfo[]>([])

// ---- Export state ----
const exportModalVisible = ref(false)
const exportFormat = ref<ExportFormat>(savedWorkbench.exportState?.format ?? 'csv')
const exportFields = ref<string[]>(savedWorkbench.exportState?.fields?.length ? savedWorkbench.exportState.fields : DEFAULT_EXPORT_FIELDS)
const exporting = ref(false)

const EXPORT_FIELD_OPTIONS = [
  { key: 'id', label: 'ID' },
  { key: 'username', label: '用户名' },
  { key: 'displayName', label: '显示名' },
  { key: 'status', label: '状态' },
  { key: 'createdAt', label: '创建时间' },
  { key: 'updatedAt', label: '更新时间' },
  { key: 'roles', label: '角色' },
] as const

const FORMAT_OPTIONS = [
  { label: 'CSV', value: 'csv' },
  { label: 'JSON', value: 'json' },
  { label: 'XLSX', value: 'xlsx' },
]

function persistQuery() {
  persistWorkbench({
    queryState: {
      page: currentPage.value,
      pageSize: pageSize.value,
      keyword: keyword.value,
      sortBy: sortState.value.key ?? null,
      sortOrder: sortState.value.direction ?? null,
      status: statusFilter.value,
    },
  })
}

// ---- API calls ----
async function loadUsers() {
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
    if (statusFilter.value !== null) {
      params.set('status', String(statusFilter.value))
    }
    const res = await apiRequest<PagedResult<UserItem>>(`/api/users?${params}`, {
      headers: getAuthHeaders(),
      signal: request.signal,
    })
    if (request.signal.aborted) return
    const lastPage = Math.max(1, Math.ceil(res.data.total / ps))
    if (page > lastPage) {
      currentPage.value = lastPage
      persistQuery()
      void loadUsers()
      return
    }
    users.value = res.data.items
    total.value = res.data.total
  } catch (e: any) {
    if (request.signal.aborted) return
    users.value = []
    total.value = 0
    loadError.value = e.message || '加载用户列表失败'
    Message.error({ content: e.message || '加载用户列表失败', duration: 3000 })
  } finally {
    if (!request.signal.aborted) loading.value = false
  }
}

async function loadRoles() {
  if (!hasPerm('role:view')) return
  try {
    const first = await apiRequest<PagedResult<RoleInfo>>('/api/roles?page=1&pageSize=100', {
      headers: getAuthHeaders(),
    })
    const items = [...first.data.items]
    const lastPage = Math.ceil(first.data.total / 100)
    for (let page = 2; page <= lastPage; page += 1) {
      const res = await apiRequest<PagedResult<RoleInfo>>(`/api/roles?page=${page}&pageSize=100`, {
        headers: getAuthHeaders(),
      })
      items.push(...res.data.items)
    }
    allRoles.value = items.map((role) => ({ id: role.id, name: role.name }))
  } catch {
    // Roles may not be accessible if user lacks permission
    allRoles.value = []
  }
}

function closeModal() {
  avatarUploadVersion += 1
  avatarUploading.value = false
  modalVisible.value = false
}

async function handleSubmit() {
  if (modalVisible.value === false) {
    return
  }
  const submittedId = editingId.value

  const errors = {
    username: !editingId.value && !formData.value.username.trim() ? '请输入用户名' : '',
    password: !editingId.value
      ? !formData.value.password ? '请输入密码'
        : formData.value.password.length < 6 ? '密码长度不能少于 6 位' : ''
      : '',
  }
  formErrors.value = errors
  if (errors.username || errors.password) {
    await nextTick()
    const input = errors.username ? usernameInputRef : passwordInputRef
    input.value?.focus()
    return false
  }

  try {
    if (editingId.value) {
      // Update
      const body: Record<string, any> = {
        displayName: formData.value.displayName,
        status: formData.value.status,
        roleIds: formData.value.roleIds,
      }
      if (formData.value.avatarMediaId !== editingAvatarId.value) {
        body.avatarMediaId = formData.value.avatarMediaId ?? 0
      }
      if (formData.value.password) {
        body.password = formData.value.password
      }
      await apiRequest(`/api/users/${editingId.value}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        json: body,
      })
      Message.success({ content: '用户更新成功', duration: 3000 })
    } else {
      // Create
      await apiRequest('/api/users', {
        method: 'POST',
        headers: getAuthHeaders(),
        json: {
          username: formData.value.username.trim(),
          password: formData.value.password,
          displayName: formData.value.displayName || null,
          roleIds: formData.value.roleIds,
        },
      })
      Message.success({ content: '用户创建成功', duration: 3000 })
    }
    closeModal()
    await loadUsers()
    if (submittedId) focusUserAction(submittedId)
  } catch (e: any) {
    Message.error({ content: e.message || '操作失败', duration: 3000 })
    return false
  }
}

async function handleDelete(user: UserItem) {
  const userId = user.id

  try {
    await apiRequest(`/api/users/${userId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    })
    Message.success({ content: '删除成功', duration: 3000 })
    removeWorkbenchSelection('users', userId, account)
    await loadUsers()
    focusUserAction(userId)
  } catch (e: any) {
    Message.error({ content: e.message || '删除失败', duration: 3000 })
  }
}

async function handleBatchDelete(keys = selectedRowKeys.value) {
  if (keys.length === 0) {
    Message.error({ content: '请选择要删除的用户', duration: 3000 })
    return
  }
  const next = keys.map(Number).filter(Number.isFinite)
  persistWorkbench({ selectedRowKeys: next })
  batchDeleteConfirmVisible.value = true
}

async function confirmBatchDelete() {
  try {
    const res = await apiRequest<MessageResult>('/api/users/batch-delete', {
      method: 'POST',
      headers: getAuthHeaders(),
      json: { ids: selectedRowKeys.value },
    })
    Message.success({ content: res.data.message || '批量删除成功', duration: 3000 })
    batchDeleteConfirmVisible.value = false
    clearWorkbenchSelection('users', account)
    await loadUsers()
    focusUserAction()
  } catch (e: any) {
    Message.error({ content: e.message || '批量删除失败', duration: 3000 })
    return false
  }
}

async function handleBatchStatus(status: 0 | 1, keys = selectedRowKeys.value) {
  if (keys.length === 0) {
    Message.error({ content: '请选择要更新状态的用户', duration: 3000 })
    return
  }
  batchStatusIds.value = keys.map(Number).filter(id => Number.isFinite(id))
  batchStatusValue.value = status
  batchStatusConfirmVisible.value = true
}

async function confirmBatchStatus() {
  try {
    const res = await apiRequest<MessageResult>('/api/users/batch-status', {
      method: 'POST',
      headers: getAuthHeaders(),
      json: { ids: batchStatusIds.value, status: batchStatusValue.value },
    })
    Message.success({ content: res.data.message || '批量状态更新成功', duration: 3000 })
    batchStatusConfirmVisible.value = false
    clearWorkbenchSelection('users', account)
    await loadUsers()
    focusUserAction(batchStatusIds.value.length === 1 ? batchStatusIds.value[0] : undefined)
  } catch (e: any) {
    Message.error({ content: e.message || '批量状态更新失败', duration: 3000 })
    return false
  }
}

function openCreateModal() {
  avatarUploadVersion += 1
  avatarUploading.value = false
  formErrors.value = { username: '', password: '' }
  editingId.value = null
  editingAvatarId.value = null
  modalTitle.value = '新增用户'
  formData.value = { username: '', password: '', displayName: '', status: 0, avatarMediaId: null, avatarUrl: null, roleIds: [] }
  modalVisible.value = true
}

function openEditModal(user: UserItem) {
  avatarUploadVersion += 1
  avatarUploading.value = false
  formErrors.value = { username: '', password: '' }
  editingId.value = user.id
  editingAvatarId.value = user.avatarMediaId
  modalTitle.value = '编辑用户'
  formData.value = {
    username: user.username,
    password: '',
    displayName: user.displayName || '',
    status: user.status,
    avatarMediaId: user.avatarMediaId,
    avatarUrl: user.avatarUrl,
    roleIds: user.roles.map(r => r.id),
  }
  modalVisible.value = true
}

async function handleAvatarCropComplete(result: { blob: Blob }) {
  const userId = editingId.value
  if (!userId) return
  const uploadVersion = ++avatarUploadVersion
  try {
    avatarUploading.value = true
    const media = await uploadMediaBlob(result.blob, `avatar-${userId}.png`, 'avatar')
    if (avatarUploadVersion !== uploadVersion) return
    formData.value = {
      ...formData.value,
      avatarMediaId: media.id,
      avatarUrl: media.url,
    }
    Message.success({ content: '头像已上传，请保存用户资料', duration: 3000 })
  } catch (e: any) {
    if (avatarUploadVersion !== uploadVersion) return
    Message.error({ content: e.message || '头像上传失败', duration: 3000 })
  } finally {
    if (avatarUploadVersion === uploadVersion) avatarUploading.value = false
  }
}

// ---- Table columns ----
const hiddenColumnKeys = computed(() => Array.from(hiddenColumns.value))

function handleHiddenColumnsChange(nextHiddenKeys: string[]) {
  hiddenColumns.value = new Set(nextHiddenKeys)
  persistWorkbench({ hiddenColumnKeys: nextHiddenKeys })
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
      key: 'username',
      title: '用户名',
      width: 190,
      sortable: true,
      cardTitle: true,
      render: (record: any) =>
        h('div', { class: 'flex items-center gap-2' }, [
          h(Avatar, {
            src: record.avatarUrl || undefined,
            bgColor: 'primary',
            textColor: 'primaryForeground',
          }, () => String(record.username).charAt(0).toUpperCase()),
          h('span', String(record.username)),
        ]),
    },
    { key: 'displayName', title: '显示名', width: 150, sortable: true },
    {
      key: 'status',
      title: '状态',
      width: 100,
      align: 'center',
      render: (record: any) =>
        h(Tag, {
          variant: record.status === 0 ? 'success' : 'danger',
          size: 'sm',
        }, () => record.status === 0 ? '正常' : '禁用'),
    },
    {
      key: 'roles',
      title: '角色',
      width: 200,
      render: (record: any) => {
        const roles = record.roles as RoleInfo[]
        if (!roles || roles.length === 0) return h('span', { class: 'p2-text-secondary text-sm' }, '无角色')
        return h('div', { class: 'flex flex-wrap gap-1' },
          roles.map(r => h(Tag, { variant: 'primary', size: 'sm', key: r.id }, () => r.name))
        )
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
        const user = record as UserItem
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
                      onClick: () => openEditModal(user),
                    }, () => '编辑用户')
                  ],
                }),
              ],
            })
          )
        }
        if (canDelete.value) {
          buttons.push(
            h(Popconfirm, {
              title: '确认删除用户',
              description: `将删除用户 ${user.username}，此操作不可撤销。`,
              okText: '删除',
              cancelText: '取消',
              okType: 'danger',
              placement: 'left',
              asChild: true,
              onConfirm: () => handleDelete(user),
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
  loadUsers()
}

function handlePageSizeChange(page: { current: number; pageSize: number }) {
  pageSize.value = page.pageSize
  currentPage.value = 1
  persistQuery()
  loadUsers()
}

function handleSelectionChange(keys: (string | number)[]) {
  const next = keys.map(Number).filter(Number.isFinite)
  persistWorkbench({ selectedRowKeys: next })
}

// ---- Sort ----
function handleSortChange(next: SortState) {
  sortState.value = next
  currentPage.value = 1
  persistQuery()
  loadUsers()
}

// ---- Status filter ----
const statusFilterOptions = [
  { label: '正常', value: 0 },
  { label: '禁用', value: 1 },
]

function handleStatusFilter(value: TableToolbarFilterValue) {
  statusFilter.value = value === null || value === '' ? null : Number(value)
  currentPage.value = 1
  persistQuery()
  loadUsers()
}

function handleToolbarFiltersChange(filters: Record<string, TableToolbarFilterValue>) {
  handleStatusFilter(filters.status ?? null)
}

// ---- Search ----
function handleSearch(val: string) {
  keyword.value = val
  currentPage.value = 1
  persistQuery()
  clearTimeout(searchTimer)
  requestController?.abort()
  loading.value = true
  searchTimer = setTimeout(() => { void loadUsers() }, 300)
}

const currentView = computed(() => userViewSnapshot({
  keyword: keyword.value, pageSize: pageSize.value, status: statusFilter.value,
  sortBy: sortState.value.key, sortOrder: sortState.value.direction,
}, hiddenColumnKeys.value))
const activeView = computed(() => userViews.value.views.find(view => view.name === userViews.value.activeViewName))
const viewModified = computed(() => activeView.value && JSON.stringify(currentView.value) !==
  JSON.stringify(userViewSnapshot(activeView.value.queryState, activeView.value.hiddenColumnKeys)))

function persistViews(next: UserViewsState) {
  try {
    saveUserViews(account, next)
    userViews.value = next
    return true
  } catch {
    Message.error({ content: '保存用户视图失败，请检查浏览器存储后重试', duration: 3000 })
    return false
  }
}

function switchUserView(value: unknown) {
  const name = typeof value === 'string' && value ? value : null
  const view = userViews.value.views.find(item => item.name === name)
  if (!persistViews({ ...userViews.value, activeViewName: view?.name ?? null })) return
  viewName.value = view?.name ?? ''
  clearWorkbenchSelection('users', account)
  if (view) {
    const query = view.queryState
    keyword.value = query.keyword
    pageSize.value = query.pageSize
    statusFilter.value = query.status
    sortState.value = { key: query.sortBy, direction: query.sortOrder }
    currentPage.value = 1
    hiddenColumns.value = new Set(view.hiddenColumnKeys)
    persistWorkbench({ hiddenColumnKeys: view.hiddenColumnKeys })
    persistQuery()
  }
  void loadUsers()
}

function saveUserView() {
  const name = viewName.value.trim()
  if (!name) return
  const view = { name, ...currentView.value }
  const views = [...userViews.value.views.filter(item => item.name !== name), view]
  if (persistViews({ views, activeViewName: name })) {
    viewName.value = name
    Message.success({ content: '用户视图已保存', duration: 3000 })
  }
}

function deleteUserView() {
  if (persistViews({ views: userViews.value.views.filter(view => view.name !== userViews.value.activeViewName), activeViewName: null })) {
    viewName.value = ''
  }
}

// ---- Bulk actions ----
// 集中分发工具栏批量动作（v1.5.0 onBulkAction），按 action.key 路由到具体处理器
function handleBulkAction(action: TableToolbarAction, keys: (string | number)[]) {
  const ids = keys.map(Number).filter(id => Number.isFinite(id))
  switch (action.key) {
    case 'batch-enable':
      handleBatchStatus(0, ids)
      break
    case 'batch-disable':
      handleBatchStatus(1, ids)
      break
    case 'batch-delete':
      handleBatchDelete(ids)
      break
  }
}

// Role select options
const roleOptions = computed(() =>
  allRoles.value.map(r => ({ label: r.name, value: r.id }))
)

// 桌面始终显示批量按钮，零选择时由组件禁用；窄屏零选择时不渲染批量区。
const showBulkActions = computed(() => !narrowViewport.value || selectedRowKeys.value.length > 0)

const tableToolbar = computed(() => ({
  searchMode: 'remote' as const,
  searchValue: keyword.value,
  searchPlaceholder: '搜索用户名或显示名...',
  onSearchChange: handleSearch,
  onSearch: handleSearch,
  filters: [
    {
      key: 'status',
      label: '状态',
      placeholder: '筛选状态',
      options: statusFilterOptions,
      value: statusFilter.value,
    },
  ],
  bulkActions: showBulkActions.value && (canEdit.value || canDelete.value)
    ? [
        ...(canEdit.value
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
        ...(canDelete.value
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
  persistWorkbench({
    exportState: { format: exportFormat.value, fields: exportFields.value },
  })
}

function handleExportFormatChange(value: unknown) {
  const format = value as ExportFormat
  exportFormat.value = format
  persistWorkbench({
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
      entity: 'users',
      format: exportFormat.value,
      fields: exportFields.value,
      query: {
        keyword: keyword.value,
        sortBy: sortState.value.key ?? undefined,
        sortOrder: sortState.value.direction ?? undefined,
        status: statusFilter.value,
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
const unsubscribeSelection = subscribeWorkbenchSelection('users', keys => { selectedRowKeys.value = keys }, account)
onMounted(() => {
  viewControlsQuery = window.matchMedia(NARROW_VIEWPORT_QUERY)
  syncViewControls()
  viewControlsQuery.addEventListener('change', syncViewControls)
  persistWorkbench({
    queryState: savedWorkbench.queryState,
    hiddenColumnKeys: savedWorkbench.hiddenColumnKeys,
    exportState: savedWorkbench.exportState,
    ...(restoredView ? { selectedRowKeys: [] } : {}),
  })
  loadUsers()
  loadRoles()
})
onBeforeUnmount(() => {
  unsubscribeSelection()
  viewControlsQuery?.removeEventListener('change', syncViewControls)
  clearTimeout(searchTimer)
  requestController?.abort()
  avatarUploadVersion += 1
})
</script>

<template>
  <div class="space-y-6">
    <PageHeader
      title="用户管理"
      subtitle="管理平台用户账号、角色与权限"
      icon="users"
      :tags="[
        { label: '核心模块', variant: 'primary' },
        { label: '运行中', variant: 'success' }
      ]"
    >
      <template #extra>
        <Button
          v-permission="'user:view'"
          variant="outline"
          @click="openExportModal"
        >
          <span class="flex items-center gap-1">
            <Icon name="download" :size="16" />
            导出
          </span>
        </Button>
        <Button
          v-if="canCreate"
          class="js-users-create"
          @click="openCreateModal"
        >
          <span class="flex items-center gap-1">
            <Icon name="userPlus" :size="16" />
            新增用户
          </span>
        </Button>
      </template>
    </PageHeader>

    <details class="p2-muted-panel" :open="viewControlsOpen" @toggle="onViewControlsToggle">
      <summary class="cursor-pointer px-4 py-3 text-sm font-medium md:hidden">视图管理</summary>
      <div class="space-y-2 border-t border-[var(--tiger-border)]/30 p-4 md:border-t-0">
        <p class="p2-text-secondary text-sm">{{ serverPaginationHint }}</p>
        <div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <Select aria-label="用户筛选视图" placeholder="选择已保存视图" class="w-full sm:w-52"
            :model-value="userViews.activeViewName ?? undefined" clearable
            :options="userViews.views.map(view => ({ label: view.name, value: view.name }))"
            @update:model-value="switchUserView" />
          <Input aria-label="视图名称" placeholder="视图名称" :maxlength="40" class="w-full sm:w-52" v-model="viewName" />
          <Button variant="outline" :disabled="!account || !viewName.trim()" @click="saveUserView">保存视图</Button>
          <Button variant="ghost" :disabled="!userViews.activeViewName" @click="deleteUserView">删除视图</Button>
        </div>
        <p class="p2-text-secondary text-sm" role="status">
          <template v-if="activeView">当前视图：{{ activeView.name }}{{ viewModified ? '（已修改，尚未保存）' : '' }}。</template>
          视图仅保存在当前浏览器的当前账号下，包含筛选、排序、每页条数和可见列；切换或重新载入视图不会恢复勾选项。
        </p>
      </div>
    </details>
    <div v-if="loadError" role="alert" class="p2-muted-panel flex items-center justify-between gap-3 p-4">
      <span>{{ loadError }}</span><Button variant="outline" @click="loadUsers">重试加载用户</Button>
    </div>

    <ContextMenu as-child>
      <div class="p2-table-toolbar-stack min-w-0" @contextmenu.capture="onUsersContextMenu" @keydown.capture="onUsersKeyDown">
        <DataTableWithToolbar
          :columns="columns"
          :data-source="users as any"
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
          :row-class-name="userRowClassName"
          :card-class-name="userRowClassName"
          :hoverable="true"
          :striped="true"
          responsive-mode="card"
          card-breakpoint="md"
          card-selection-position="title-inline"
          :card-layout="USER_CARD_LAYOUT"
          empty-text="暂无用户数据"
          :toolbar="tableToolbar"
          @filters-change="handleToolbarFiltersChange"
          @page-change="handlePageChange"
          @page-size-change="handlePageSizeChange"
          @selection-change="handleSelectionChange"
          @sort-change="handleSortChange"
          @bulk-action="handleBulkAction"
          @hidden-column-keys-change="handleHiddenColumnsChange"
        />
      </div>
      <ContextMenuMenu>
        <ContextMenuItem :disabled="!contextUser || !canEdit" @click="editContextUser">
          编辑
        </ContextMenuItem>
        <ContextMenuSub title="启停">
          <ContextMenuItem
            :disabled="!contextUser || !canEdit || contextUser.status === 0"
            @click="enableContextUser"
          >
            启用
          </ContextMenuItem>
          <ContextMenuItem
            :disabled="!contextUser || !canEdit || contextUser.status === 1"
            @click="disableContextUser"
          >
            禁用
          </ContextMenuItem>
        </ContextMenuSub>
        <ContextMenuItem
          v-if="canDelete"
          :disabled="!contextUser"
          divided
          @click="deleteContextUser"
        >
          删除
        </ContextMenuItem>
      </ContextMenuMenu>
    </ContextMenu>

    <!-- Create / Edit Modal -->
    <Modal
      v-model:open="modalVisible"
      :title="modalTitle"
      show-default-footer
      ok-text="确定"
      cancel-text="取消"
      @ok="handleSubmit"
      @cancel="closeModal"
    >
      <div class="p2-modal-scroll">
      <Form :model-value="formData" :label-width="88">
        <FormItem label="用户名" name="username" :error="formErrors.username">
          <Input
            ref="usernameInputRef"
            v-model="formData.username"
            @update:model-value="formErrors.username = ''"
            placeholder="请输入用户名"
            :disabled="!!editingId"
          />
        </FormItem>
        <FormItem label="密码" name="password" :error="formErrors.password">
          <Input
            ref="passwordInputRef"
            v-model="formData.password"
            @update:model-value="formErrors.password = ''"
            type="password"
            :placeholder="editingId ? '留空则不修改密码' : '请输入密码'"
          />
        </FormItem>
        <FormItem label="显示名称" name="displayName">
          <Input
            v-model="formData.displayName"
            placeholder="请输入显示名称（选填）"
          />
        </FormItem>
        <FormItem v-if="editingId" label="状态" name="status">
          <Select
            v-model="formData.status"
            :options="[
              { label: '正常', value: 0 },
              { label: '禁用', value: 1 },
            ]"
            placeholder="请选择状态"
          />
        </FormItem>
        <FormItem v-if="editingId" label="头像" name="avatarMediaId">
          <div class="flex flex-wrap items-center gap-3">
            <Avatar :src="formData.avatarUrl || undefined" class="h-14 w-14">
              {{ formData.username.charAt(0).toUpperCase() }}
            </Avatar>
            <CropUpload
              accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml,.png,.jpg,.jpeg,.gif,.webp,.svg"
              :max-size="2 * 1024 * 1024"
              modal-title="裁剪头像"
              @crop-complete="handleAvatarCropComplete"
            >
              <Button variant="outline" :disabled="avatarUploading">
                {{ avatarUploading ? '上传中…' : '选择头像并裁剪' }}
              </Button>
            </CropUpload>
            <Button
              v-if="formData.avatarMediaId"
              variant="ghost"
              danger
              :disabled="avatarUploading"
              @click="formData.avatarMediaId = null; formData.avatarUrl = null"
            >
              移除头像
            </Button>
            <Text size="sm" color="secondary">支持 PNG、JPEG、GIF、WebP、SVG，不超过 2 MB</Text>
          </div>
        </FormItem>
        <FormItem label="角色" name="roleIds">
          <Select
            v-model="formData.roleIds"
            :options="roleOptions"
            placeholder="请选择角色（可多选）"
            aria-label="请选择角色（可多选）"
            multiple
          />
        </FormItem>
      </Form>
      </div>
    </Modal>

    <Modal
      v-model:open="contextDeleteOpen"
      title="确认删除用户"
      show-default-footer
      ok-text="删除"
      cancel-text="取消"
      @ok="confirmContextDelete"
      @cancel="contextDeleteOpen = false"
    >
      <p class="p2-text-secondary">
        将删除用户 {{ contextUser?.username }}，此操作不可撤销。
      </p>
    </Modal>

    <!-- Batch Delete Confirm -->
    <Modal
      v-model:open="batchDeleteConfirmVisible"
      title="确认批量删除"
      show-default-footer
      ok-text="确认删除"
      cancel-text="取消"
      @ok="confirmBatchDelete"
      @cancel="batchDeleteConfirmVisible = false"
    >
      <p class="p2-text-secondary">
        确定要删除选中的
        <span class="p2-text-primary font-semibold">{{ selectedRowKeys.length }}</span>
        个用户吗？此操作不可撤销。
      </p>
    </Modal>

    <Modal
      v-model:open="batchStatusConfirmVisible"
      :title="batchStatusValue === 0 ? '确认批量启用' : '确认批量禁用'"
      show-default-footer
      :ok-text="batchStatusValue === 0 ? '确认启用' : '确认禁用'"
      cancel-text="取消"
      @ok="confirmBatchStatus"
      @cancel="batchStatusConfirmVisible = false"
    >
      <p class="p2-text-secondary">
        将选中的
        <span class="p2-text-primary font-semibold">{{ batchStatusIds.length }}</span>
        个用户设为{{ batchStatusValue === 0 ? '正常' : '禁用' }}状态。
      </p>
    </Modal>

    <!-- Export Modal -->
    <Modal
      v-model:open="exportModalVisible"
      title="导出用户数据"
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
