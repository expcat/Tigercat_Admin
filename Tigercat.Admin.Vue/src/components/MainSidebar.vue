<script setup lang="ts">
import { ref, computed, h, watch, nextTick } from 'vue'
import { Menu } from '@expcat/tigercat-vue/Menu'
import { Sidebar } from '@expcat/tigercat-vue/Sidebar'
import type { MenuItem } from '@expcat/tigercat-core'
import Icon from './Icon.vue'
import AppLogo from './AppLogo.vue'
import { usePermission } from '../utils/permission'
import {
  filterShellMenuSchema,
  getShellExpandedKeys,
  schemaToShellMenuItems,
  useShellMenuSchema,
} from '../utils/shell-navigation'

const props = withDefaults(defineProps<{
  collapsed: boolean
  activeMenu: string
  showCollapseToggle?: boolean
  sidebarWidth?: string
  collapsedWidth?: string
}>(), {
  showCollapseToggle: true,
  sidebarWidth: '240px',
  collapsedWidth: '64px'
})

const emit = defineEmits<{
  (e: 'update:collapsed', value: boolean): void
  (e: 'update:activeMenu', value: string): void
  (e: 'select', key: string): void
}>()

const expandedKeys = ref<(string | number)[]>(['system'])
const popupOpenKeys = ref<(string | number)[]>([])
const menuNav = ref<HTMLElement | null>(null)

function scrollLastMenuItemIntoView() {
  const nav = menuNav.value
  if (!nav) return
  const items = nav.querySelectorAll<HTMLElement>('button, a, [role="menuitem"]')
  items[items.length - 1]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

const handleMenuSelect = (key: string | number) => {
  const k = String(key)
  emit('update:activeMenu', k)
  emit('select', k)
}

const toggleCollapsed = () => {
  emit('update:collapsed', !props.collapsed)
}

const displayCollapsed = computed(() =>
  props.showCollapseToggle ? props.collapsed : false
)

watch(displayCollapsed, () => {
  popupOpenKeys.value = []
})

function handleOpenKeysChange(keys: (string | number)[]) {
  if (displayCollapsed.value) popupOpenKeys.value = keys
  else expandedKeys.value = keys
}

const { has: hasPerm } = usePermission()
const menuSchema = useShellMenuSchema()
const filteredMenuItems = computed(() =>
  filterShellMenuSchema(menuSchema.value.items, hasPerm)
)
const filteredBottomMenuItems = computed(() =>
  filterShellMenuSchema(menuSchema.value.bottomItems, hasPerm)
)

watch(
  [() => props.activeMenu, filteredMenuItems],
  ([activeMenu, items]) => {
    expandedKeys.value = getShellExpandedKeys(activeMenu, items)
  },
  { immediate: true }
)

watch(
  expandedKeys,
  () => {
    void nextTick(scrollLastMenuItemIntoView)
  },
  { deep: true }
)

const menuIcon = (name?: string, size = 20) => h(Icon, { name: name || 'placeholder', size })

function withMenuIcons(items: MenuItem[]): MenuItem[] {
  return items.map((item) => ({
    ...item,
    icon:
      typeof item.icon === 'string'
        ? menuIcon(
            item.icon,
            item.key === 'home' || item.key === 'system' || item.key === 'about'
              ? 20
              : 18,
          )
        : item.icon,
    children: item.children ? withMenuIcons(item.children) : undefined,
  }))
}

const mainMenuItems = computed(() =>
  withMenuIcons(schemaToShellMenuItems(filteredMenuItems.value)),
)
const bottomMenuItems = computed(() =>
  withMenuIcons(schemaToShellMenuItems(filteredBottomMenuItems.value)),
)
</script>

<template>
  <Sidebar
    :collapsed="displayCollapsed"
    :width="props.sidebarWidth"
    :collapsed-width="props.collapsedWidth"
    class="h-full shrink-0"
  >
    <div class="flex h-full min-h-0 flex-col overflow-hidden">
      <!-- Logo -->
      <div
        class="flex h-16 shrink-0 items-center overflow-hidden border-b border-(--tiger-border,#e2e8f0)/30"
        :class="displayCollapsed ? 'justify-center' : 'justify-start px-6'"
      >
        <div class="flex items-center" :class="displayCollapsed ? 'gap-0' : 'gap-3'">
          <AppLogo :size="36" />
          <span 
            class="overflow-hidden whitespace-nowrap font-bold text-lg text-(--tiger-text,#1f2937) tracking-wide transition-[max-width,opacity,transform] duration-300 ease-in-out"
            :class="displayCollapsed ? 'max-w-0 -translate-x-2 opacity-0 pointer-events-none' : 'max-w-32 translate-x-0 opacity-100'"
          >
            Tigercat
          </span>
        </div>
      </div>

      <!-- Menu -->
      <nav ref="menuNav" class="min-h-0 flex-1 overflow-y-auto py-2">
        <Menu
          :selected-keys="[activeMenu]"
          :open-keys="displayCollapsed ? popupOpenKeys : expandedKeys"
          :collapsed="displayCollapsed"
          popup-portal
          mode="inline"
          :items="mainMenuItems"
          :searchable="!displayCollapsed"
          search-placeholder="搜索菜单"
          empty-text="没有匹配的菜单"
          class="!min-w-0"
          :inline-indent="40"
          @select="handleMenuSelect"
          @update:open-keys="handleOpenKeysChange"
        />
      </nav>

      <!-- Bottom menu -->
      <div class="shrink-0 border-t border-(--tiger-border,#e2e8f0)/30 py-2">
        <Menu
          :selected-keys="[activeMenu]"
          :collapsed="displayCollapsed"
          popup-portal
          mode="inline"
          :items="bottomMenuItems"
          class="!min-w-0"
          @select="handleMenuSelect"
        />
      </div>

      <!-- 折叠按钮 -->
      <div v-if="props.showCollapseToggle" class="shrink-0 border-t border-(--tiger-border,#e2e8f0)/30 p-3 overflow-hidden">
        <button 
          type="button"
          :aria-label="props.collapsed ? '展开菜单' : '收起菜单'"
          :aria-expanded="!props.collapsed"
          @click="toggleCollapsed" 
          class="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm text-(--tiger-text-secondary,#64748b) hover:bg-(--tiger-bg-hover,#f3f4f6) hover:text-(--tiger-text,#1f2937) transition-all duration-200"
        >
          <span class="shrink-0">
            <Icon :name="props.collapsed ? 'chevronRight' : 'chevronLeft'" :size="18" />
          </span>
          <span 
            class="overflow-hidden whitespace-nowrap transition-[max-width,opacity,transform] duration-300 ease-in-out"
            :class="props.collapsed ? 'max-w-0 -translate-x-2 opacity-0 pointer-events-none' : 'max-w-20 translate-x-0 opacity-100'"
          >
            {{ props.collapsed ? '展开菜单' : '收起菜单' }}
          </span>
        </button>
      </div>
    </div>
  </Sidebar>
</template>
