<script setup lang="ts">
import { Button } from '@expcat/tigercat-vue/Button'
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
} from '@expcat/tigercat-vue/Dropdown'
import Icon from './Icon.vue'
import { TAGS_VIEW_HOME_KEY } from '../utils/tags-view'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps<{
  getTitle: (key: string) => string
  keys: string[]
  activeKey: string
}>()

const emit = defineEmits<{
  (e: 'select', key: string): void
  (e: 'close', key: string): void
  (e: 'close-current'): void
  (e: 'close-others'): void
  (e: 'close-all'): void
}>()

const tabList = ref<HTMLDivElement | null>(null)
let restoreTabFocus = false
function revealActiveTab() {
  const activeTab = tabList.value?.querySelector<HTMLElement>('[data-active="true"]')
  activeTab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  if (activeTab && restoreTabFocus) {
    activeTab.focus()
    restoreTabFocus = false
  }
}
watch([() => props.activeKey, () => props.keys, tabList], revealActiveTab, { flush: 'post' })
let resizeObserver: ResizeObserver | null = null
onMounted(() => {
  if (!tabList.value) return
  resizeObserver = new ResizeObserver(revealActiveTab)
  resizeObserver.observe(tabList.value)
})
onBeforeUnmount(() => resizeObserver?.disconnect())

const canCloseCurrent = computed(() => props.activeKey !== TAGS_VIEW_HOME_KEY)
const canCloseOthers = computed(() =>
  props.keys.some((key) => key !== TAGS_VIEW_HOME_KEY && key !== props.activeKey),
)
const canCloseAll = computed(() =>
  props.keys.some((key) => key !== TAGS_VIEW_HOME_KEY),
)

function tabTitle(key: string): string {
  return props.getTitle(key)
}

function handleClose(event: Event | undefined, key: string) {
  restoreTabFocus = event?.currentTarget === document.activeElement
  event?.preventDefault?.()
  event?.stopPropagation?.()
  emit('close', key)
}

function handleSelect(event: MouseEvent, key: string) {
  if ((event.target as HTMLElement).closest('button')) {
    return
  }
  emit('select', key)
}

function handleTabKeydown(event: KeyboardEvent, key: string) {
  if (event.target !== event.currentTarget) return
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    emit('select', key)
  }
}
</script>

<template>
  <div
    data-testid="shell-tags-view"
    class="p2-tags-view flex h-12 min-w-0 w-full shrink-0 items-center gap-1 border-b border-(--tiger-border,#e2e8f0)/30 bg-(--tiger-bg-card,#ffffff) px-3 py-1.5 md:px-6"
  >
    <div
      ref="tabList"
      role="tablist"
      aria-label="已打开的页面"
      class="p2-tags-view-list flex h-full min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:thin]"
    >
      <span
        v-for="key in props.keys"
        :key="key"
        :data-testid="`shell-tag-${key}`"
        :data-active="key === props.activeKey ? 'true' : 'false'"
        role="tab"
        tabindex="0"
        :aria-selected="key === props.activeKey"
        :title="tabTitle(key)"
        class="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[var(--tiger-radius-sm)] px-3 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--tiger-focus-ring)"
        :class="key === props.activeKey
          ? 'bg-(--tiger-outline-bg-hover) font-medium text-(--tiger-primary)'
          : 'text-(--tiger-text-secondary) hover:bg-(--p2-hover-fill) hover:text-(--tiger-text)'"
        @click="handleSelect($event, key)"
        @keydown="handleTabKeydown($event, key)"
      >
        {{ tabTitle(key) }}
        <button
          v-if="key !== TAGS_VIEW_HOME_KEY"
          type="button"
          :aria-label="`关闭${tabTitle(key)}`"
          class="inline-flex h-5 w-5 -me-1 shrink-0 cursor-pointer items-center justify-center rounded-[var(--tiger-radius-sm)] text-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--tiger-focus-ring)"
          @click="handleClose($event, key)"
        >
          <Icon name="x" :size="12" aria-hidden="true" />
        </button>
      </span>
      <span class="inline-block w-1 shrink-0" aria-hidden="true" />
    </div>
    <Dropdown trigger="click" placement="bottom-end" :show-arrow="false">
      <template #trigger>
        <Button
          variant="ghost"
          size="sm"
          aria-label="标签操作"
          data-testid="shell-tags-view-actions"
          class="h-8 w-8 !p-0 shrink-0"
        >
          <Icon name="moreHorizontal" :size="16" />
        </Button>
      </template>
      <DropdownMenu class-name="w-40 max-w-[calc(100vw-2rem)]">
        <DropdownItem :disabled="!canCloseCurrent" @click="emit('close-current')">
          关闭当前
        </DropdownItem>
        <DropdownItem :disabled="!canCloseOthers" @click="emit('close-others')">
          关闭其他
        </DropdownItem>
        <DropdownItem :disabled="!canCloseAll" @click="emit('close-all')">
          关闭全部
        </DropdownItem>
      </DropdownMenu>
    </Dropdown>
  </div>
</template>
