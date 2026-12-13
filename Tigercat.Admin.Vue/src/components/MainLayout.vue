<script setup lang="ts">
import { ref, watch, computed, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Content } from '@expcat/tigercat-vue/Content'
import { Drawer } from '@expcat/tigercat-vue/Drawer'
import { Layout } from '@expcat/tigercat-vue/Layout'
import { Watermark } from '@expcat/tigercat-vue/Watermark'
import MainHeader from './MainHeader.vue'
import MainSidebar from './MainSidebar.vue'
import CommandPalette from './CommandPalette.vue'
import ChatDock from './ChatDock.vue'
import ShellQuickActions from './ShellQuickActions.vue'
import OnboardingTour from './OnboardingTour.vue'
import type { ThemePreferences } from '../utils/types'
import {
  getWatermarkContent,
  SHELL_WATERMARK_CLASS,
  SHELL_WATERMARK_OVERLAY_CLASS,
  SHELL_WATERMARK_PANE_CLASS,
  useWatermarkEnabled,
} from '../utils/watermark'
import {
  collectShellMenuNodes,
  getShellBreadcrumbItems,
  getShellNavigatePath,
  getShellPageTitle,
  resolveShellPageKey,
  useShellMenuSchema,
} from '../utils/shell-navigation'
import { useTagsView } from '../utils/tags-view'
import { useLockScreen } from '../utils/lock-screen'
import TagsView from './TagsView.vue'
import LockScreen from './LockScreen.vue'
import ShellFooter from './ShellFooter.vue'

const MOBILE_BREAKPOINT_QUERY = '(max-width: 767px)'
const DEMO_MODE = import.meta.env.VITE_TIGERCAT_DEMO === 'true'

interface Session {
  username: string
}

const props = defineProps<{
  session: Session | null
  themePrefs: ThemePreferences
}>()

defineEmits<{
  (e: 'logout'): void
  (e: 'change-password'): void
  (e: 'toggle-theme'): void
  (e: 'update-theme', prefs: ThemePreferences): void
}>()

const route = useRoute()
const router = useRouter()
const handleSkipLink = (event: MouseEvent) => {
  if (!(event.target instanceof Element) || !event.target.closest('a[href="#main-content-scroll"]')) return
  // Keep the skip link from replacing the hash route.
  event.preventDefault()
  document.getElementById('main-content-scroll')?.focus()
}
watch(() => route.path, () => {
  document.getElementById('main-content-scroll')?.scrollTo({
    top: 0,
    left: 0,
    behavior: 'instant',
  })
}, { flush: 'post' })
const fillMain = computed(() => /^\/approvals\/.+/.test(route.path))
const menuSchema = useShellMenuSchema()
const schemaNodes = computed(() => collectShellMenuNodes(menuSchema.value))

const collapsed = ref(props.themePrefs.compactMode)
const isMobile = ref(false)
const sidebarOpen = ref(false)
const chatOpen = ref(false)

const selectedMenuKey = ref('home')
const activeMenu = ref('home')

const detailTitle = computed(() => /^\/files\/.+/.test(route.path) ? '媒体详情' : /^\/import\/.+/.test(route.path) ? '导入结果' : '')
const pageTitle = computed(() => detailTitle.value || getShellPageTitle(selectedMenuKey.value, schemaNodes.value))
const breadcrumbItems = computed(() =>
  [...getShellBreadcrumbItems(selectedMenuKey.value, schemaNodes.value), ...(detailTitle.value ? [detailTitle.value] : [])],
)

const navigateToPage = (key: string) => {
  const path = getShellNavigatePath(key, schemaNodes.value)
  if (!path) {
    return
  }

  selectedMenuKey.value = key
  if (isMobile.value) {
    handleSidebarClose()
  }
  void router.push(path)
}

const handleMenuSelect = (key: string) => {
  navigateToPage(key)
}

const {
  keys: tagKeys,
  selectTab,
  closeTab,
  closeCurrent,
  closeOthers,
  closeAll,
} = useTagsView(activeMenu, (key) => navigateToPage(key))

const { locked, lock, unlock } = useLockScreen()

watch(locked, (isLocked, wasLocked) => {
  if (wasLocked && !isLocked) {
    nextTick(() => {
      document.querySelector<HTMLButtonElement>('.p2-header-user-btn')?.focus()
    })
  }
})

const { watermarkEnabled } = useWatermarkEnabled()
const watermarkContent = computed(() => getWatermarkContent(props.session?.username))

const handleSidebarToggle = () => {
  if (isMobile.value) {
    sidebarOpen.value = !sidebarOpen.value
  } else {
    collapsed.value = !collapsed.value
  }
}

const focusSidebarToggle = () => {
  nextTick(() => {
    document
      .querySelector<HTMLButtonElement>('[aria-controls="main-sidebar"]')
      ?.focus()
  })
}

const handleDrawerOpenChange = (value: boolean) => {
  sidebarOpen.value = value
}

const handleSidebarClose = () => {
  sidebarOpen.value = false
}

const syncMobileState = (matches: boolean) => {
  isMobile.value = matches
  sidebarOpen.value = false
}

const handleViewportChange = (event: MediaQueryListEvent) => {
  syncMobileState(event.matches)
}

let mediaQuery: MediaQueryList | null = null

onMounted(() => {
  mediaQuery = window.matchMedia(MOBILE_BREAKPOINT_QUERY)
  syncMobileState(mediaQuery.matches)
  mediaQuery.addEventListener('change', handleViewportChange)
})

onBeforeUnmount(() => {
  mediaQuery?.removeEventListener('change', handleViewportChange)
})

watch(
  () => props.themePrefs.compactMode,
  (value) => {
    collapsed.value = value
  },
)

watch(
  () => [route.path, route.meta.menuKey] as const,
  ([path, menuKey]) => {
    const fromMeta = typeof menuKey === 'string' ? menuKey : undefined
    selectedMenuKey.value = fromMeta || resolveShellPageKey(path)
    activeMenu.value = selectedMenuKey.value

    if (isMobile.value) {
      handleSidebarClose()
    }
  },
  { immediate: true }
)
</script>

<template>
  <div class="relative h-screen w-full">
    <div class="h-screen w-full" :inert="locked || undefined" :aria-hidden="locked || undefined">
  <Layout class="h-screen w-full overflow-hidden !flex-row" @click.capture="handleSkipLink">
    <!-- Sidebar -->
    <Drawer
      v-if="isMobile"
      placement="left"
      :open="sidebarOpen"
      :closable="false"
      :mask="true"
      :mask-closable="true"
      :destroy-on-close="true"
      :fullscreen-on-mobile="false"
      width="240px"
      :panel-style="{
        width: '240px',
        maxWidth: '240px'
      }"
      body-class-name="!p-0 h-full"
      @update:open="handleDrawerOpenChange"
      @close="handleSidebarClose"
      @after-close="focusSidebarToggle"
    >
      <div id="main-sidebar" data-collapsed="false" class="h-full">
        <MainSidebar 
          :collapsed="false"
          v-model:active-menu="selectedMenuKey"
          :show-collapse-toggle="false"
          sidebar-width="240px"
          collapsed-width="64px"
          @update:collapsed="(value) => collapsed = value"
          @select="handleMenuSelect" 
        />
      </div>
    </Drawer>

    <div
      v-if="!isMobile"
      id="main-sidebar"
      :data-collapsed="collapsed ? 'true' : 'false'"
      class="relative h-full shrink-0 overflow-hidden"
    >
      <MainSidebar 
        :collapsed="collapsed"
        v-model:active-menu="selectedMenuKey"
        :show-collapse-toggle="true"
        sidebar-width="240px"
        collapsed-width="64px"
        @update:collapsed="(value) => collapsed = value"
        @select="handleMenuSelect" 
      />
    </div>

    <!-- Main Content Area -->
    <Layout class="h-full min-h-0 min-w-0 flex-1">
      <!-- Header -->
      <MainHeader 
        :session="session"
        :page-title="pageTitle"
        :breadcrumb-items="breadcrumbItems"
        :theme-prefs="themePrefs"
        :show-sidebar-toggle="true"
        :sidebar-open="!isMobile ? !collapsed : sidebarOpen"
        :demo-mode="DEMO_MODE"
        @logout="$emit('logout')"
        @change-password="$emit('change-password')"
        @toggle-theme="$emit('toggle-theme')"
        @update-theme="$emit('update-theme', $event)"
        @toggle-sidebar="handleSidebarToggle"
        @profile="router.push('/profile')"
        @lock-screen="lock"
      >
        <template #chat-dock>
          <ChatDock v-model:open="chatOpen" :floating="false" />
          <ShellQuickActions />
        </template>
      </MainHeader>

      <div class="relative" :class="SHELL_WATERMARK_PANE_CLASS">
        <TagsView
          :get-title="(key) => getShellPageTitle(key, schemaNodes)"
          :keys="tagKeys"
          :active-key="activeMenu"
          @select="selectTab"
          @close="closeTab"
          @close-current="closeCurrent"
          @close-others="closeOthers"
          @close-all="closeAll"
        />
        <Content as="main" id="main-content-scroll" :padding="false" :tabindex="-1" class="min-h-0 flex-1 overflow-auto p-4 pb-20 scroll-smooth md:p-6 md:pb-20">
          <div
            class="mx-auto max-w-7xl animate-fade-in"
            :class="fillMain ? 'flex min-h-full w-full flex-col md:h-full md:min-h-0' : ''"
          >
            <div :class="fillMain ? 'min-h-0 min-w-0 flex-1' : ''">
              <slot></slot>
            </div>
            <ShellFooter />
          </div>
        </Content>
        <div
          v-if="watermarkEnabled"
          :class="SHELL_WATERMARK_OVERLAY_CLASS"
          data-testid="shell-watermark"
        >
          <Watermark
            :content="watermarkContent"
            :class-name="SHELL_WATERMARK_CLASS"
            :width="180"
            :height="80"
            :font="{ fontSize: 14 }"
          />
        </div>
      </div>
    </Layout>

    <!-- 全局 Shell 挂件 -->
    <CommandPalette
      @toggle-theme="$emit('toggle-theme')"
      @change-password="$emit('change-password')"
      @logout="$emit('logout')"
      @open-chat="chatOpen = true"
    />
    <OnboardingTour />
  </Layout>
    </div>
    <LockScreen v-if="locked" :session="session" @unlock="unlock" />
  </div>
</template>
