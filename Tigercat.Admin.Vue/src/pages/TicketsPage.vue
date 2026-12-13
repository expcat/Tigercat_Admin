<script setup lang="ts">
import { computed, h, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button } from '@expcat/tigercat-vue/Button'
import { Alert } from '@expcat/tigercat-vue/Alert'
import { Pagination } from '@expcat/tigercat-vue/Pagination'
import { Empty } from '@expcat/tigercat-vue/Empty'
import { Card } from '@expcat/tigercat-vue/Card'
import { Input } from '@expcat/tigercat-vue/Input'
import { Message } from '@expcat/tigercat-vue/Message'
import { Tag } from '@expcat/tigercat-vue/Tag'
import { Text } from '@expcat/tigercat-vue/Text'
import { Splitter } from '@expcat/tigercat-vue/Splitter'
import { Resizable } from '@expcat/tigercat-vue/Resizable'
import { Steps, StepsItem } from '@expcat/tigercat-vue/Steps'
import { ChatWindow } from '@expcat/tigercat-vue/ChatWindow'
import { CommentThread } from '@expcat/tigercat-vue/CommentThread'
import { Mentions } from '@expcat/tigercat-vue/Mentions'
import { Descriptions } from '@expcat/tigercat-vue/Descriptions'
import { Rate } from '@expcat/tigercat-vue/Rate'
import { Drawer } from '@expcat/tigercat-vue/Drawer'
import { Popover } from '@expcat/tigercat-vue/Popover'
import { Textarea } from '@expcat/tigercat-vue/Textarea'
import { RadioGroup } from '@expcat/tigercat-vue/RadioGroup'
import { Radio } from '@expcat/tigercat-vue/Radio'
import { Divider } from '@expcat/tigercat-vue/Divider'
import { AssigneePicker } from '@expcat/tigercat-vue/AssigneePicker'
import { WorkflowActionBar, WorkflowTimeline } from '@expcat/tigercat-vue/WorkflowTimeline'
import type {
  ChatMessage,
  CommentNode,
  MentionOption,
  DescriptionsItem,
  WorkflowActionBarItem,
  WorkflowActionPayload,
  WorkflowAssigneePickerContext,
} from '@expcat/tigercat-core'
import PageHeader from '../components/PageHeader.vue'
import MutedPanel from '../components/MutedPanel.vue'
import Icon from '../components/Icon.vue'
import {
  createTicket,
  fetchTicket,
  fetchTickets,
  getTicketWorkflowSteps,
  nextTicketStatusForWorkflow,
  sendTicketMessage,
  TICKET_WORKFLOW_ACTIONS,
  updateTicket,
} from '../utils/tickets'
import { ApiError } from '../utils/request'
import { createComment, fetchComments } from '../utils/comments'
import { fetchRelatedApproval } from '../utils/approvals'
import type { CommentItem, Ticket, TicketPriority, TicketStatus } from '../utils/types'

interface TicketView extends Ticket {
  notes: CommentNode[]
}

const toCommentNodes = (items: CommentItem[]): CommentNode[] => items as CommentNode[]

// ── 生命周期与状态映射 ─────────────────────────────
const LIFECYCLE = ['已创建', '已受理', '处理中', '已解决', '已关闭']
const STATUS_META: Record<
  TicketStatus,
  { label: string; variant: 'warning' | 'info' | 'primary' | 'success' | 'default'; step: number }
> = {
  open: { label: '待受理', variant: 'warning', step: 0 },
  accepted: { label: '已受理', variant: 'info', step: 1 },
  progress: { label: '处理中', variant: 'primary', step: 2 },
  resolved: { label: '已解决', variant: 'success', step: 3 },
  closed: { label: '已关闭', variant: 'default', step: 4 },
}
const PRIORITY_META: Record<
  TicketPriority,
  { label: string; variant: 'danger' | 'warning' | 'info' }
> = {
  high: { label: '高', variant: 'danger' },
  medium: { label: '中', variant: 'warning' },
  low: { label: '低', variant: 'info' },
}

const assignees: MentionOption[] = [
  { value: '王小虎', label: '王小虎 · 前端' },
  { value: '李工', label: '李工 · 后端' },
  { value: '张运维', label: '张运维 · 运维' },
  { value: '陈测试', label: '陈测试 · 测试' },
]

const toTicketView = (ticket: Ticket, notes: CommentNode[] = []): TicketView => ({
  ...ticket,
  messages: ticket.messages ?? [],
  notes,
})

const readErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback

// ── 工单数据（Api / MockApi）────────────────────────
let listController: AbortController | null = null
let detailController: AbortController | null = null
const errorMessage = ref('')
const detailError = ref('')
const notesError = ref('')
const notesLoading = ref(false)
const page = ref(1)
const total = ref(0)
const acting = ref(false)
const creating = ref(false)
const confirmingClose = ref(false)
const closeTicketId = ref<string | null>(null)
const tickets = ref<TicketView[]>([])
const loading = ref(false)
const detailLoading = ref(false)

const keyword = ref('')
const statusFilter = ref<'all' | TicketStatus>('all')
const statusFilters: { value: 'all' | TicketStatus; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'open', label: '待受理' },
  { value: 'accepted', label: '已受理' },
  { value: 'progress', label: '处理中' },
  { value: 'resolved', label: '已解决' },
  { value: 'closed', label: '已关闭' },
]

const filteredTickets = computed(() => tickets.value)

const route = useRoute()
const router = useRouter()
const requestedTicketId = computed(() => {
  const raw = route.query.ticket
  const value = Array.isArray(raw) ? raw[0] : raw
  return value ? String(value) : ''
})
const selectedId = ref<string | null>(null)
const selected = ref<TicketView | null>(null)
const relatedApprovalId = ref<string | null>(null)
const hasActiveTicketFilters = computed(
  () => Boolean(keyword.value.trim()) || statusFilter.value !== 'all',
)

function clearTicketFilters() {
  keyword.value = ''
  statusFilter.value = 'all'
  page.value = 1
}

watch(
  selectedId,
  async (id) => {
    relatedApprovalId.value = null
    if (!id) return
    const related = await fetchRelatedApproval(id)
    if (selectedId.value === id) {
      relatedApprovalId.value = related?.id ?? null
    }
  },
  { immediate: true },
)

function updateTicketView(ticket: Ticket) {
  tickets.value = tickets.value.map((item) => item.id === ticket.id ? toTicketView(ticket, item.notes) : item)
  if (selected.value?.id === ticket.id) selected.value = toTicketView(ticket, selected.value.notes)
}

async function loadNotes(id: string, signal?: AbortSignal) {
  notesError.value = ''
  notesLoading.value = true
  try {
    const payload = await fetchComments('ticket', id, signal)
    if (signal?.aborted) return
    if (selected.value?.id === id) selected.value = { ...selected.value, notes: toCommentNodes(payload.data ?? []) }
  } catch (error) {
    if (!signal?.aborted) notesError.value = readErrorMessage(error, '内部备注加载失败')
  } finally {
    if (!signal?.aborted) notesLoading.value = false
  }
}

async function loadTicketDetail(id: string) {
  detailController?.abort()
  const controller = new AbortController()
  detailController = controller
  selectedId.value = id
  selected.value = null
  confirmingClose.value = false
  closeTicketId.value = null
  draft.value = ''
  noteDraft.value = ''
  detailError.value = ''
  notesError.value = ''
  detailLoading.value = true
  try {
    const payload = await fetchTicket(id, controller.signal)
    if (controller.signal.aborted) return
    selected.value = toTicketView(payload.data)
    void loadNotes(id, controller.signal)
  } catch (error) {
    if (controller.signal.aborted) return
    detailError.value = error instanceof ApiError && error.status === 404 ? `没有找到工单 ${id}`
      : error instanceof ApiError && error.status === 403 ? '当前账号无权查看该工单'
      : readErrorMessage(error, '工单详情加载失败')
  } finally {
    if (!controller.signal.aborted) detailLoading.value = false
  }
}

async function loadTickets() {
  listController?.abort()
  const controller = new AbortController()
  listController = controller
  loading.value = true
  errorMessage.value = ''
  tickets.value = []
  total.value = 0
  try {
    const payload = await fetchTickets({ page: page.value, pageSize: 50, status: statusFilter.value, keyword: keyword.value }, controller.signal)
    if (controller.signal.aborted) return
    const items = payload.data.items ?? []
    const lastPage = Math.max(1, Math.ceil(payload.data.total / 50))
    if (page.value > lastPage) { page.value = lastPage; return }
    tickets.value = items.map((item) => toTicketView(item))
    total.value = payload.data.total
    if (!requestedTicketId.value && items[0]) void router.replace({ path: '/tickets', query: { ticket: items[0].id } })
  } catch (error) {
    if (!controller.signal.aborted) errorMessage.value = readErrorMessage(error, '工单列表加载失败')
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}

function selectTicket(id: string) {
  if (acting.value) return
  void router.push({ path: '/tickets', query: { ticket: id } })
}

watch([keyword, statusFilter], () => { page.value = 1 })
watch([keyword, statusFilter, page, requestedTicketId], () => { void loadTickets() })
watch(requestedTicketId, () => {
  if (requestedTicketId.value) void loadTicketDetail(requestedTicketId.value)
  else { detailController?.abort(); selected.value = null; selectedId.value = null }
})

const selectedDescriptions = computed<DescriptionsItem[]>(() => {
  const t = selected.value
  if (!t) return []
  return [
    { label: '工单号', content: t.id, labelClassName: 'whitespace-nowrap' },
    { label: '提交人', content: t.requester, labelClassName: 'whitespace-nowrap' },
    { label: '分类', content: t.category, labelClassName: 'whitespace-nowrap' },
    { label: '优先级', content: PRIORITY_META[t.priority].label, labelClassName: 'whitespace-nowrap' },
    {
      label: '创建时间',
      content: t.createdAt,
      labelClassName: 'whitespace-nowrap',
      contentClassName: 'break-words',
    },
    {
      label: '更新时间',
      content: t.updatedAt,
      labelClassName: 'whitespace-nowrap',
      contentClassName: 'break-words',
    },
  ]
})

const workflowSteps = computed(() => (selected.value ? getTicketWorkflowSteps(selected.value) : []))
const workflowActionsDisabled = computed(
  () => acting.value || detailLoading.value || selected.value?.status === 'resolved' || selected.value?.status === 'closed',
)

async function handleWorkflowAction(item: WorkflowActionBarItem, actionPayload?: WorkflowActionPayload) {
  const t = selected.value
  if (!t || workflowActionsDisabled.value) return
  const actionComment = actionPayload?.comment?.trim()
  acting.value = true
  try {
    if (item.action === 'transfer' || item.action === 'comment') {
      const text = item.action === 'transfer'
        ? `已转交给 ${actionPayload?.assignee?.name ?? actionPayload?.assignee?.id ?? ''}（演示写回）。完整实例状态机见审批中心。`
        : actionComment || '已添加评论（演示写回）。'
      const payload = await sendTicketMessage(t.id, text)
      updateTicketView(payload.data)
      Message.success({
        content: item.action === 'transfer' ? '已写回工单对话（转交演示）' : '已写回工单对话（评论）',
        duration: 2200,
      })
      return
    }
    const nextStatus = nextTicketStatusForWorkflow(t.status, item.action)
    if (!nextStatus) {
      Message.info({ content: '当前工单状态不能再流转', duration: 2200 })
      return
    }
    let payload = await updateTicket(t.id, { status: nextStatus })
    if (item.action === 'reject' && actionComment) {
      payload = await sendTicketMessage(t.id, `驳回意见：${actionComment}`)
    }
    updateTicketView(payload.data)
    void loadTickets()
    Message.success({ content: `已写回工单状态：${nextStatus}`, duration: 2200 })
  } catch (error: unknown) {
    Message.error({ content: readErrorMessage(error, '审批动作写回失败'), duration: 3000 })
  } finally {
    acting.value = false
  }
}

// ── 对话 ──────────────────────────────────────────
const draft = ref('')
async function handleSend(value: string) {
  const t = selected.value
  const text = value.trim()
  if (!t || !text || acting.value) return
  const controller = detailController
  acting.value = true
  try {
    const payload = await sendTicketMessage(t.id, text)
    if (controller !== detailController || controller?.signal.aborted) return
    draft.value = ''
    updateTicketView(payload.data)
  } catch (error: unknown) {
    Message.error({ content: readErrorMessage(error, '发送工单消息失败'), duration: 3000 })
  } finally {
    acting.value = false
  }
}

// ── 内部备注（@指派人）─────────────────────────────
const noteDraft = ref('')
async function handleAddNote() {
  const t = selected.value
  const text = noteDraft.value.trim()
  if (!t || !text || notesLoading.value || notesError.value || acting.value) return
  const controller = detailController
  acting.value = true
  try {
    const payload = await createComment({ targetType: 'ticket', targetId: t.id, body: text })
    if (controller !== detailController || controller?.signal.aborted) return
    if (selected.value?.id === t.id) selected.value = { ...selected.value, notes: [...selected.value.notes, payload.data as CommentNode] }
    noteDraft.value = ''
    Message.success({ content: '已添加内部备注', duration: 2000 })
  } catch (error: unknown) {
    Message.error({ content: readErrorMessage(error, '添加内部备注失败'), duration: 3000 })
  } finally {
    acting.value = false
  }
}

// ── 关闭工单 ───────────────────────────────────────
function requestClose() {
  if (!selected.value) return
  captureDrawerTrigger()
  closeTicketId.value = selected.value.id
  confirmingClose.value = true
}
async function confirmClose() {
  if (acting.value) return
  const id = closeTicketId.value
  if (!id || selected.value?.id !== id || requestedTicketId.value !== id) {
    confirmingClose.value = false
    closeTicketId.value = null
    return
  }
  acting.value = true
  try {
    const payload = await updateTicket(id, { status: 'closed' })
    updateTicketView(payload.data)
    confirmingClose.value = false
    closeTicketId.value = null
    void loadTickets()
    Message.success({ content: '工单已关闭', duration: 2000 })
  } catch (error: unknown) {
    Message.error({ content: readErrorMessage(error, '关闭工单失败'), duration: 3000 })
  } finally {
    acting.value = false
  }
}

// ── 新建工单 ───────────────────────────────────────
const drawerOpen = ref(false)
const form = ref({ title: '', category: '缺陷', priority: 'medium' as TicketPriority, description: '' })
let drawerTrigger: HTMLElement | null = null
function captureDrawerTrigger() {
  drawerTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
}
function focusDrawerTrigger() {
  drawerTrigger?.focus()
}
function openDrawer() {
  captureDrawerTrigger()
  form.value = { title: '', category: '缺陷', priority: 'medium', description: '' }
  drawerOpen.value = true
}
async function submitTicket() {
  if (creating.value) return
  const title = form.value.title.trim()
  if (!title || title.length > 120 || form.value.description.trim().length > 2000) {
    document.getElementById('ticket-title')?.focus()
    Message.warning({ content: '请填写 1–120 字标题，描述不超过 2000 字', duration: 2000 })
    return
  }
  creating.value = true
  try {
    const payload = await createTicket({
      title,
      category: form.value.category,
      priority: form.value.priority,
      description: form.value.description.trim() || '（无描述）',
    })
    statusFilter.value = 'all'
    keyword.value = ''
    drawerOpen.value = false
    page.value = 1
    await router.push({ path: '/tickets', query: { ticket: payload.data.id } })
    Message.success({ content: `工单 ${payload.data.id} 已创建`, duration: 2400 })
  } catch (error: unknown) {
    Message.error({ content: readErrorMessage(error, '创建工单失败'), duration: 3000 })
  } finally {
    creating.value = false
  }
}

// ── 响应式：宽屏左右分栏，窄屏上下分栏 ──────────────
const isWide = ref(true)
let mql: MediaQueryList | null = null
const syncWide = () => {
  isWide.value = mql ? mql.matches : true
}
onMounted(() => {
  mql = window.matchMedia('(min-width: 1024px)')
  syncWide()
  mql.addEventListener('change', syncWide)
  void loadTickets()
  if (requestedTicketId.value) void loadTicketDetail(requestedTicketId.value)
})
onBeforeUnmount(() => {
  listController?.abort()
  detailController?.abort()
  mql?.removeEventListener('change', syncWide)
})
/** ChatWindow fills this box; textarea resize would fight the Resizable bottom handle. */
const TICKET_CHAT_WINDOW_CLASS = 'h-full min-h-0 [&_textarea]:resize-none'

const openCount = computed(
  () => tickets.value.filter((t) => t.status !== 'closed' && t.status !== 'resolved').length,
)

const CHAT_STATUS: Record<
  TicketStatus,
  { text: string; variant: 'warning' | 'info' | 'primary' | 'success' | 'default' }
> = {
  open: { text: '工单待受理', variant: 'warning' },
  accepted: { text: '工单已受理', variant: 'info' },
  progress: { text: '工单进行中', variant: 'primary' },
  resolved: { text: '工单已解决', variant: 'success' },
  closed: { text: '工单已关闭', variant: 'default' },
}

const chatStatus = computed(() =>
  selected.value ? CHAT_STATUS[selected.value.status] : CHAT_STATUS.progress,
)

function renderAssigneePicker(ctx: WorkflowAssigneePickerContext) {
  return h(AssigneePicker, {
    'aria-label': '转交给',
    options: assignees.map((user) => ({ id: String(user.value), name: String(user.label ?? user.value) })),
    selectedIds: ctx.value?.id ? [String(ctx.value.id)] : [],
    onChange: (ids: string[]) => {
      const user = assignees.find((item) => String(item.value) === String(ids[ids.length - 1]))
      ctx.onChange(user ? { id: String(user.value), name: String(user.label ?? user.value) } : undefined)
    },
  })
}
</script>

<template>
  <div class="min-w-0 space-y-6">
    <PageHeader
      icon="ticket"
      title="工单中心"
      subtitle="跟进工单状态、对话和内部备注，并处理关联审批。"
      :tags="[
        { label: '协作', variant: 'primary' },
        { label: '演示数据', variant: 'info' },
      ]"
    />

    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-2">
        <Text weight="bold">工单列表</Text>
        <Text weight="bold" class="tabular-nums text-[var(--tiger-primary,#2563eb)]">{{ openCount }}</Text>
        <Text size="sm" color="secondary">个本页待跟进 / 共 {{ total }} 条</Text>
      </div>
      <Button @click="openDrawer">
        <Icon name="plus" :size="16" class="mr-1" />
        新建工单
      </Button>
    </div>

    <Card class="min-w-0 lg:overflow-hidden">
      <component
        :is="isWide ? Splitter : 'div'"
        v-bind="isWide
          ? { orientation: 'horizontal', sizes: ['28%', '72%'], min: 220, gutterSize: 8, class: 'p2-ticket-split', style: { height: '640px' } }
          : { class: 'p2-ticket-split space-y-6' }"
      >
        <!-- 左：列表 -->
        <div class="flex min-w-0 flex-col gap-3 lg:h-full lg:overflow-hidden lg:pr-1">
          <Input v-model="keyword" :disabled="acting" aria-label="搜索工单" placeholder="搜索标题 / 提交人 / 工单号" clearable />
          <div class="flex flex-wrap gap-2">
            <button
              v-for="f in statusFilters"
              :key="f.value"
              type="button"
              class="p2-filter-chip rounded-full px-3 py-1 text-xs transition-colors"
              :class="
                statusFilter === f.value
                  ? 'bg-(--tiger-primary,#3b82f6) text-(--tiger-primary-foreground)'
                  : 'bg-(--tiger-bg-hover,#f1f5f9) text-(--tiger-text-secondary,#64748b)'
              "
              :disabled="acting"
              :aria-pressed="statusFilter === f.value"
              @click="statusFilter = f.value"
            >
              {{ f.label }}
            </button>
          </div>

          <div class="space-y-2 lg:flex-1 lg:overflow-y-auto">
            <button
              v-for="t in filteredTickets"
              :key="t.id"
              type="button"
              class="w-full rounded-lg border p-3 text-left transition-colors"
              :class="
                t.id === selectedId
                  ? 'border-(--tiger-primary,#3b82f6) bg-(--tiger-primary,#3b82f6)/5'
                  : 'hover:bg-(--p2-hover-fill) border-(--tiger-border)/30'
              "
              :disabled="acting"
              :aria-pressed="t.id === selectedId"
              @click="selectTicket(t.id)"
            >
              <div class="flex items-center justify-between gap-2">
                <Text weight="medium" class="min-w-0 truncate">{{ t.title }}</Text>
                <Tag :variant="PRIORITY_META[t.priority].variant" size="sm" class="shrink-0">
                  {{ PRIORITY_META[t.priority].label }}
                </Tag>
              </div>
              <div class="mt-2 flex items-center justify-between gap-2">
                <Text size="sm" color="secondary" class="truncate">
                  {{ t.id }} · {{ t.requester }}
                </Text>
                <Tag :variant="STATUS_META[t.status].variant" size="sm">
                  {{ STATUS_META[t.status].label }}
                </Tag>
              </div>
            </button>

            <div v-if="errorMessage" role="alert"><Alert type="error" :title="errorMessage" /><Button @click="loadTickets">重试列表</Button></div>
            <MutedPanel
              v-else-if="loading && filteredTickets.length === 0"
              compact
              description="正在加载工单…"
            />
            <Empty
              v-else-if="filteredTickets.length === 0"
              preset="no-results"
              description="没有符合条件的工单，试试调整筛选或搜索关键词。"
            >
              <template #extra>
                <Button
                  v-if="hasActiveTicketFilters"
                  size="sm"
                  variant="outline"
                  @click="clearTicketFilters"
                >
                  清除筛选
                </Button>
              </template>
            </Empty>
          </div>
          <Pagination :current="page" :page-size="50" :total="total" :disabled="acting" @change="(current: number) => page = current" />
        </div>

        <!-- 桌面详情内滚；窄屏随主区滚动，操作条保持在可视区底部。 -->
        <div
          class="flex min-w-0 flex-col lg:h-full lg:overflow-hidden lg:pl-1"
          data-ticket-detail-pane
        >
          <template v-if="selected">
            <MutedPanel v-if="!loading && !tickets.some((item) => item.id === selected?.id)" compact description="当前工单不在本页筛选结果中，详情按工单号独立加载。" />
            <div class="flex min-w-0 shrink-0 flex-wrap items-center justify-between gap-2">
              <div class="flex min-w-0 flex-1 basis-full items-start gap-2 lg:basis-0">
                <Text size="lg" weight="bold" class="min-w-0 break-words">{{ selected.title }}</Text>
                <Tag :variant="STATUS_META[selected.status].variant" size="sm" class="shrink-0">
                  {{ STATUS_META[selected.status].label }}
                </Tag>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <Button
                  v-if="relatedApprovalId"
                  variant="ghost"
                  size="sm"
                  @click="router.push(`/approvals/${encodeURIComponent(relatedApprovalId)}`)"
                >
                  打开审批 {{ relatedApprovalId }}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  :disabled="acting || selected.status === 'closed'"
                  @click="requestClose"
                >
                  关闭工单
                </Button>
              </div>
            </div>

            <div class="mt-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto" data-ticket-detail-body>
            <div>
              <div>
                <Text weight="bold" class="mb-3 block">工单信息</Text>
                <Descriptions
                  :items="selectedDescriptions"
                  :column="1"
                  :layout="isWide ? 'horizontal' : 'vertical'"
                  colon
                  :label-style="{ backgroundColor: 'transparent', color: 'var(--tiger-text-secondary)' }"
                />
                <div class="mt-3 flex flex-wrap items-center gap-2">
                  <Text size="sm" color="secondary">满意度</Text>
                  <Rate :model-value="selected.satisfaction" disabled allow-half />
                  <Popover trigger="hover" placement="top" :width="240">
                    <template #trigger>
                      <span
                        class="inline-flex h-5 w-5 items-center justify-center rounded-full text-(--tiger-text-secondary,#64748b)"
                      >
                        <Icon name="help" :size="14" />
                      </span>
                    </template>
                    <template #content>
                      <div class="p-3 text-sm">满意度为提交人对本次服务的评分（演示数据）。</div>
                    </template>
                  </Popover>
                </div>
              </div>

              <Divider spacing="md" />

              <div>
                <Text weight="bold" class="mb-3 block">工单生命周期</Text>
                <Steps :current="STATUS_META[selected.status].step" orientation="vertical" size="sm">
                  <StepsItem
                    v-for="(label, idx) in LIFECYCLE"
                    :key="label"
                    :title="label"
                    :description="idx === STATUS_META[selected.status].step ? '当前阶段' : ''"
                  />
                </Steps>
              </div>

              <Divider spacing="md" />

              <div class="min-w-0">
                <Text weight="bold" class="mb-3 block">审批进度</Text>
              <div class="min-w-0 overflow-x-auto">
                <WorkflowTimeline :steps="workflowSteps" />
              </div>
              <Text size="sm" color="secondary" class="mt-2 block">
                工单详情动作会写回工单状态；完整待办/已办/抄送实例见审批中心。
              </Text>
              </div>

              <Divider spacing="md" />

              <div class="min-w-0">
                <Text weight="bold" class="mb-3 block">对话</Text>
              <Resizable
                v-if="isWide"
                axis="vertical"
                :handles="['bottom']"
                :default-height="300"
                :min-height="200"
                :max-height="460"
                class="w-full overflow-hidden"
                :style="{ width: '100%' }"
                aria-label="调整对话区高度"
              >
                <ChatWindow
                  v-model="draft"
                  :messages="(selected.messages as ChatMessage[])"
                  :class="TICKET_CHAT_WINDOW_CLASS"
                  :input-rows="2"
                  placeholder="回复提交人，回车发送"
                  send-text="发送"
                  :empty-text="detailLoading ? '正在加载对话…' : '暂无对话，开始回复吧'"
                  :status-text="chatStatus.text"
                  :status-variant="chatStatus.variant"
                  :show-avatar="false"
                  :show-name="false"
                  :disabled="acting"
                  @send="handleSend"
                />
              </Resizable>
              <div v-else class="h-[280px] min-h-0 overflow-hidden">
                <ChatWindow
                  v-model="draft"
                  :messages="(selected.messages as ChatMessage[])"
                  :class="TICKET_CHAT_WINDOW_CLASS"
                  :input-rows="2"
                  placeholder="回复提交人，回车发送"
                  send-text="发送"
                  :empty-text="detailLoading ? '正在加载对话…' : '暂无对话，开始回复吧'"
                  :status-text="chatStatus.text"
                  :status-variant="chatStatus.variant"
                  :show-avatar="false"
                  :show-name="false"
                  :disabled="acting"
                  @send="handleSend"
                />
              </div>
              </div>

              <Divider spacing="md" />

              <div>
                <Text weight="bold" class="mb-3 block">内部备注</Text>
              <div v-if="notesError" role="alert"><Alert type="error" :title="notesError" /><Button :disabled="acting || notesLoading" @click="loadNotes(selected.id, detailController?.signal)">重试备注</Button></div>
              <CommentThread
                v-else-if="selected.notes.length"
                :nodes="selected.notes"
                :show-reply="false"
                :show-like="false"
                :show-more="false"
                empty-text="暂无内部备注"
              />
              <MutedPanel v-else compact description="还没有内部备注，可在下方 @ 同事记录处理进展。" />
              <Divider spacing="sm" />
              <Text v-if="notesLoading" size="sm" color="secondary">正在加载内部备注…</Text>
              <Mentions
                :disabled="acting || notesLoading || Boolean(notesError)"
                v-model="noteDraft"
                :options="assignees"
                :rows="2"
                placeholder="输入内部备注，使用 @ 提及同事"
              />
              <div class="mt-2 flex justify-end">
                <Button size="sm" :disabled="acting || notesLoading || Boolean(notesError) || !noteDraft.trim()" @click="handleAddNote">
                  添加备注
                </Button>
              </div>
              </div>
            </div>
            </div>

            <div
              class="sticky bottom-0 z-10 mt-4 shrink-0 border-t border-(--tiger-border)/30 bg-[var(--tiger-bg-card,#fff)] px-1 py-3 lg:mt-auto"
              data-ticket-detail-action
            >
              <WorkflowActionBar
                :items="TICKET_WORKFLOW_ACTIONS"
                :disabled="workflowActionsDisabled"
                aria-label="审批操作"
                :style="{ flexWrap: 'wrap', overflowX: 'visible' }"
                :render-assignee-picker="renderAssigneePicker"
                @action="handleWorkflowAction"
              />
            </div>
          </template>

          <div v-else class="flex h-full items-center justify-center">
            <div v-if="detailError" role="alert"><Alert type="error" :title="detailError" /><Button @click="loadTicketDetail(requestedTicketId)">重试详情</Button></div>
            <MutedPanel v-else-if="detailLoading || loading" description="正在加载工单…" />
            <Empty
              v-else
              preset="no-data"
              description="请选择左侧工单查看详情、对话与内部协作。"
            />
          </div>
        </div>
      </component>
    </Card>

    <!-- 新建工单 -->
    <Drawer
      placement="right"
      :open="drawerOpen"
      title="新建工单"
      width="420px"
      :mask="true"
      :mask-closable="!creating"
      :closable="!creating"
      :keyboard="!creating"
      @close="!creating && (drawerOpen = false)"
      @after-close="focusDrawerTrigger"
    >
      <div class="space-y-4">
        <div>
          <Text weight="medium" class="mb-1 block">标题</Text>
          <Input id="ticket-title" aria-label="工单标题" :disabled="creating" v-model="form.title" placeholder="简要描述问题或需求" />
        </div>
        <div>
          <Text weight="medium" class="mb-1 block">分类</Text>
          <RadioGroup v-model="form.category" aria-label="工单分类" :disabled="creating">
            <Radio value="缺陷">缺陷</Radio>
            <Radio value="需求">需求</Radio>
            <Radio value="咨询">咨询</Radio>
          </RadioGroup>
        </div>
        <div>
          <Text weight="medium" class="mb-1 block">优先级</Text>
          <RadioGroup v-model="form.priority" aria-label="工单优先级" :disabled="creating">
            <Radio value="high">高</Radio>
            <Radio value="medium">中</Radio>
            <Radio value="low">低</Radio>
          </RadioGroup>
        </div>
        <div>
          <Text weight="medium" class="mb-1 block">描述</Text>
          <Textarea :disabled="creating" v-model="form.description" :rows="4" placeholder="补充复现步骤或背景信息" />
        </div>
        <div>
          <Text weight="medium" class="mb-1 block">附件</Text>
          <Text size="sm" color="secondary">附件尚未接入上传；当前仅保存标题、分类、优先级和描述。</Text>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <Button variant="outline" :disabled="creating" @click="drawerOpen = false">取消</Button>
          <Button :loading="creating" @click="submitTicket">创建工单</Button>
        </div>
      </div>
    </Drawer>

    <!-- 关闭确认 -->
    <Drawer
      placement="right"
      :open="confirmingClose && closeTicketId === requestedTicketId"
      title="确认关闭工单"
      width="360px"
      :mask="true"
      :mask-closable="!acting"
      :closable="!acting"
      :keyboard="!acting"
      @close="!acting && (confirmingClose = false)"
      @after-close="focusDrawerTrigger"
    >
      <div class="space-y-4">
        <MutedPanel description="关闭后工单将标记为“已关闭”，演示环境下可重新创建。" />
        <div class="flex justify-end gap-2">
          <Button variant="outline" :disabled="acting" @click="confirmingClose = false">取消</Button>
          <Button danger :loading="acting" @click="confirmClose">确认关闭</Button>
        </div>
      </div>
    </Drawer>
  </div>
</template>
