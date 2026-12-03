<script setup lang="ts">
import { computed, ref, watch, provide, onMounted, onUnmounted } from 'vue'
import { useRouter, useRoute, type RouteLocationRaw } from 'vue-router'
import { ConfigProvider } from '@expcat/tigercat-vue/ConfigProvider'
import { Message } from '@expcat/tigercat-vue/Message'
import { LoadingBarContainer } from '@expcat/tigercat-vue/LoadingBarContainer'
import { appLocale } from './utils/tigercatText'
import {
  SESSION_KEY,
  safeParse,
  getSafeReturnTo,
  getSessionToken,
  apiRequest,
  createPermissionContext,
  PERMISSION_KEY,
  getThemePreferences,
  saveThemePreferences,
  applyTheme,
  watchSystemTheme,
  resolveEffectiveMode,
  resetShellMenuSchema,
  isBrowserOnGuestAuthPage,
  isGuestAuthPath,
  type Session,
  type ThemeMode,
  type ThemePreferences,
} from './utils'

void LoadingBarContainer

const permission = createPermissionContext()

const router = useRouter()
const route = useRoute()

// 首个导航完成前（含守卫等待权限加载）RouterView 没有内容，与 React 的 GuestRoute 一样显示占位。
// 首个导航出错时 isReady 会 reject，两种结果都撤掉占位。
const initialNavigationPending = ref(true)
const finishInitialNavigation = () => { initialNavigationPending.value = false }
void router.isReady().then(finishInitialNavigation, finishInitialNavigation)

const changeForm = ref({ oldPassword: '', newPassword: '' })
const session = ref<Session | null>(safeParse(localStorage.getItem(SESSION_KEY)) || null)

const homeMessage = ref('')
const changeSaving = ref(false)
const homeError = ref('')
const changeOpen = ref(false)
const changeError = ref('')

/* ── Theme ────────────────────────────────────── */
const themePrefs = ref<ThemePreferences>(getThemePreferences())

const systemTick = ref(0)
const colorScheme = computed(() => {
  void systemTick.value
  return resolveEffectiveMode(themePrefs.value.mode)
})

const updateTheme = (prefs: ThemePreferences) => {
  themePrefs.value = prefs
  saveThemePreferences(prefs)
  applyTheme(prefs)
}

const toggleThemeMode = () => {
  const order: ThemeMode[] = ['light', 'dark', 'system']
  const idx = order.indexOf(themePrefs.value.mode)
  const next = order[(idx + 1) % order.length]
  updateTheme({ ...themePrefs.value, mode: next })
}

// Apply theme immediately during setup (before first render)
applyTheme(themePrefs.value)

watch(
  [themePrefs, colorScheme],
  () => {
    applyTheme(themePrefs.value)
  },
  { flush: 'post' },
)

const unwatchSystem = watchSystemTheme(
  () => themePrefs.value,
  () => {
    systemTick.value += 1
  },
)
onUnmounted(() => unwatchSystem())

const authHeaders = computed<Record<string, string>>(() => {
  const headers: Record<string, string> = {}
  if (session.value?.token) headers.Authorization = `Bearer ${session.value.token}`
  return headers
})


const persistSession = (nextSession: Session | null) => {
  if (!nextSession) {
    localStorage.removeItem(SESSION_KEY)
  } else {
    localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession))
  }
  session.value = nextSession
}

const onLoginSuccess = async (nextSession: Session) => {
  const returnTo = getSafeReturnTo(route.query.redirect)
  persistSession(nextSession)
  // 登录后重新拉取菜单，首个受保护导航由路由守卫限时等待注册。
  void resetShellMenuSchema()
  await permission.load(nextSession.token)
  if (getSessionToken() !== nextSession.token) return
  router.replace(returnTo)
}

const loadHome = async (tokenOverride?: string) => {
  homeError.value = ''
  try {
    const payload = await apiRequest<string>('/api/home', {
      headers: tokenOverride ? { Authorization: `Bearer ${tokenOverride}` } : authHeaders.value,
    })
    homeMessage.value = payload?.data || ''
  } catch (error: any) {
    homeError.value = error.message
  }
}

async function endSession(login?: RouteLocationRaw) {
  persistSession(null)
  permission.clear()
  homeMessage.value = ''
  homeError.value = ''
  // 登录页就位后再重置菜单，避免重新匹配刚离开的受保护页面。
  if (login) await router.push(login)
  if (!getSessionToken()) void resetShellMenuSchema()
}

const handleLogout = () => {
  const token = session.value?.token
  if (token) {
    void apiRequest('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => undefined)
  }
  void endSession({ name: 'login' })
}

function handleStorage(event: StorageEvent) {
  if (event.key !== SESSION_KEY) return
  const nextSession = safeParse<Session>(event.newValue)
  if (!nextSession?.token) {
    void endSession(route.name === 'login' ? undefined : { name: 'login', replace: true })
    return
  }
  permission.clear()
  homeMessage.value = ''
  homeError.value = ''
  session.value = nextSession
  resetShellMenuSchema()
  void permission.load(nextSession.token)
}

function handleSessionExpired(event: Event) {
  const token = (event as CustomEvent<{ token?: string | null }>).detail?.token
  if (token && token !== getSessionToken()) return
  const onGuest =
    Boolean(route.meta.requiresGuest) ||
    route.name === 'login' ||
    isGuestAuthPath(route.path) ||
    isGuestAuthPath(route.fullPath) ||
    isBrowserOnGuestAuthPage()
  // 首次导航完成前 route 仍是起始占位，历史地址才是用户直开的目标。
  const redirect = route.matched.length ? route.fullPath : router.options.history.location
  if (onGuest) {
    void endSession()
    return
  }
  Message.warning({
    content: '会话已过期，请重新登录',
    duration: 3000
  })
  void endSession({ name: 'login', query: { redirect }, replace: true })
}

onMounted(() => {
  applyTheme(themePrefs.value)
  window.addEventListener('storage', handleStorage)
  window.addEventListener('tigercat:session-expired', handleSessionExpired)
})

onUnmounted(() => {
  window.removeEventListener('storage', handleStorage)
  window.removeEventListener('tigercat:session-expired', handleSessionExpired)
})

const handleChangePassword = async () => {
  if (changeSaving.value) return
  changeSaving.value = true
  changeError.value = ''
  try {
    const payload = await apiRequest<{ message: string }>('/api/auth/change-password', {
      method: 'POST',
      headers: authHeaders.value,
      body: JSON.stringify(changeForm.value),
    })
    Message.success({
      content: payload?.data?.message || '密码修改成功',
      duration: 3000
    })
    changeForm.value = { oldPassword: '', newPassword: '' }
    changeOpen.value = false
    void endSession({ name: 'login', replace: true })
  } catch (error: any) {
    changeError.value = error.message || '密码修改失败'
    return false
  } finally {
    changeSaving.value = false
  }
}

// Load home data when entering dashboard & load permissions on page refresh
watch(
  () => [route.meta.menuKey, session.value?.token] as const,
  ([menuKey, token]) => {
    if (menuKey === 'home' && token) {
      loadHome(token)
    }
  },
  { immediate: true }
)

// Load permissions when session exists but permissions haven't been loaded yet (e.g. page refresh)
if (session.value?.token && !permission.loaded.value) {
  permission.load(session.value.token)
}

provide('session', session)
provide('changeForm', changeForm)
provide('changeOpen', changeOpen)
provide('changeError', changeError)
provide('changeSaving', changeSaving)
provide('handleLogout', handleLogout)
provide('handleChangePassword', handleChangePassword)
provide('homeMessage', homeMessage)
provide('homeError', homeError)
provide(PERMISSION_KEY, permission)
provide('themePrefs', themePrefs)
provide('toggleThemeMode', toggleThemeMode)
provide('updateTheme', updateTheme)
</script>

<template>
  <ConfigProvider :locale="appLocale" theme="modern" :color-scheme="colorScheme">
    <div id="tiger-loading-bar-container-root"></div>
    <div id="tiger-message-container-root"></div>
    <div class="min-h-screen">
      <div v-if="initialNavigationPending || route.name === 'schema-not-found'" class="flex min-h-screen items-center justify-center">
        <div class="p2-text-secondary">加载中...</div>
      </div>
      <RouterView v-else v-slot="{ Component }">
        <component :is="Component" @success="onLoginSuccess" />
      </RouterView>
    </div>
  </ConfigProvider>
</template>
