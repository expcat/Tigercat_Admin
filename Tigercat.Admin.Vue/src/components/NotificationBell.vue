<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { NotificationConfig, NotificationItem } from '@expcat/tigercat-core'
import { notification } from '@expcat/tigercat-vue/notification'
import { Badge } from '@expcat/tigercat-vue/Badge'
import { NotificationBell as TigerNotificationBell } from '@expcat/tigercat-vue/NotificationBell'
import Icon from './Icon.vue'
import { apiRequest, getAuthHeaders } from '../utils'
import {
  countUnreadNotifications,
  fetchNotifications,
  notifyNotificationsChanged,
  NOTIFICATIONS_CHANGED_EVENT,
  setNotificationReadState,
} from '../utils/notifications'
import type { AdminNotificationItem } from '../utils/types'
import { usePermission } from '../utils/permission'
import { vueRouteName } from '../utils/schema-routes'

const DEMO_MODE = import.meta.env.VITE_TIGERCAT_DEMO === 'true'

const router = useRouter()
const permission = usePermission()
const canEdit = computed(() => permission.has('notification:edit'))

const open = ref(false)
const loading = ref(false)
const items = ref<AdminNotificationItem[]>([])
const errorMessage = ref('')
const readLocked = ref(false)
let loadController: AbortController | null = null
let notificationTimer: number | undefined

const unreadCount = computed(() => countUnreadNotifications(items.value))
const recentItems = computed<NotificationItem[]>(() =>
  items.value.slice(0, 5).map((item) => ({ ...item })),
)

const loadNotifications = async () => {
  loadController?.abort()
  const controller = new AbortController()
  loadController = controller
  loading.value = true
  errorMessage.value = ''
  try {
    const payload = await fetchNotifications(controller.signal)
    if (controller.signal.aborted) return
    items.value = payload.data.items
  } catch (error: unknown) {
    if (controller.signal.aborted) return
    errorMessage.value = error instanceof Error && error.message
      ? error.message
      : '通知加载失败，请稍后重试。'
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}

const handleOpenChange = (next: boolean) => {
  open.value = next
  if (next) void loadNotifications()
}

const handleItemClick = (item: NotificationItem) => {
  const currentItem = items.value.find((candidate) => candidate.id === String(item.id))
  if (!currentItem) return
  const goNotifications = () => {
    void router.push({ name: vueRouteName('notifications') })
  }
  const config: NotificationConfig = {
    title: currentItem.title,
    description: currentItem.description,
    actions: [
      {
        key: 'view',
        label: '查看',
        type: 'primary',
        closeOnClick: true,
        onClick: goNotifications,
      },
    ],
    onCardClick: ({ close }) => {
      goNotifications()
      close()
    },
  }
  switch (currentItem.toastType) {
    case 'success':
      notification.success(config)
      break
    case 'warning':
      notification.warning(config)
      break
    case 'error':
      notification.error(config)
      break
    default:
      notification.info(config)
      break
  }
}

const handleItemReadChange = async (item: NotificationItem, read: boolean) => {
  if (!canEdit.value) {
    notification.warning({
      title: '权限不足',
      description: '当前账号没有修改通知已读状态的权限。',
    })
    return
  }
  const currentItem = items.value.find((candidate) => candidate.id === String(item.id))
  if (!currentItem || readLocked.value) return
  readLocked.value = true
  try {
    await apiRequest<AdminNotificationItem>(`/api/notifications/${currentItem.id}/read`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      json: { read },
    })
    items.value = setNotificationReadState(items.value, currentItem.id, read)
    notifyNotificationsChanged()
  } catch (error: unknown) {
    notification.error({
      title: '通知状态保存失败',
      description: error instanceof Error ? error.message : '请稍后重试。',
    })
  } finally {
    readLocked.value = false
  }
}

const handleMarkAllRead = async () => {
  if (!canEdit.value) {
    notification.warning({
      title: '权限不足',
      description: '当前账号没有修改通知已读状态的权限。',
    })
    return
  }
  if (!unreadCount.value || readLocked.value) return
  readLocked.value = true
  try {
    const result = await apiRequest<{ message: string }>('/api/notifications/mark-read', {
      method: 'POST',
      headers: getAuthHeaders(),
      json: { groupKey: null },
    })
    notifyNotificationsChanged()
    notification.success({
      title: result.data.message,
      description: '所有分组的未读通知已清空。',
    })
  } catch (error: unknown) {
    notification.error({
      title: '批量已读失败',
      description: error instanceof Error ? error.message : '请稍后重试。',
    })
  } finally {
    readLocked.value = false
  }
}

const handleViewAll = () => {
  void router.push({ name: vueRouteName('notifications') })
}

function onNotificationsChanged() {
  void loadNotifications()
}

onMounted(() => {
  void loadNotifications()
  window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onNotificationsChanged)
  if (DEMO_MODE) {
    notificationTimer = window.setInterval(() => void loadNotifications(), 15_000)
  }
})

onUnmounted(() => {
  window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onNotificationsChanged)
  if (notificationTimer !== undefined) window.clearInterval(notificationTimer)
  loadController?.abort()
})
</script>

<template>
  <TigerNotificationBell
    :items="recentItems"
    :open="open"
    :loading="loading"
    loading-text="正在加载通知..."
    empty-text="暂无通知"
    mark-all-read-text="全部已读"
    view-all-text="查看全部通知"
    @update:open="handleOpenChange"
    @item-click="handleItemClick"
    @item-read-change="handleItemReadChange"
    @mark-all-read="handleMarkAllRead"
    @view-all="handleViewAll"
  >
    <template #trigger="{ open: triggerOpen }">
      <button
        type="button"
        data-tour="notification-bell"
        aria-label="通知"
        class="flex h-10 w-10 items-center justify-center rounded-lg text-(--tiger-text,#1f2937) transition-colors hover:bg-(--tiger-bg-hover,#f1f5f9)"
        :class="{ 'bg-(--tiger-bg-hover,#f1f5f9)': triggerOpen }"
      >
        <Badge
          :content="unreadCount"
          :max="99"
          :show-zero="false"
          :standalone="false"
          variant="danger"
        >
          <Icon name="bell" :size="20" />
        </Badge>
      </button>
    </template>

    <template #footer v-if="errorMessage || DEMO_MODE">
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <div v-if="errorMessage" role="alert" class="text-sm text-red-600 dark:text-red-400">
          {{ errorMessage }}
        </div>
        <div v-if="DEMO_MODE" class="text-xs text-(--tiger-text-secondary,#64748b)">
          演示模式每 15 秒刷新通知
        </div>
      </div>
    </template>
  </TigerNotificationBell>
</template>
