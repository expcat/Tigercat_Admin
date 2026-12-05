import { FILE_DETAIL_PAGE, IMPORT_RESULT_PAGE } from '../utils/page-map';
import {
  createRouter,
  createWebHashHistory,
  createWebHistory,
  type RouteLocationNormalized,
} from 'vue-router';
import { LoadingBar } from '@expcat/tigercat-vue/LoadingBar';
import {
  SESSION_KEY,
  safeParse,
  getSafeReturnTo,
  createPermissionContext,
  type MenuSchemaPayload,
  type Session,
} from '../utils';
import {
  loadShellMenuSchema,
  subscribeShellMenuSchema,
} from '../utils/shell-navigation';
import { buildVueSchemaChildren, vueRouteName } from '../utils/schema-routes';
import ExceptionPage from '../pages/ExceptionPage.vue';

function isProtectedRoute(route: RouteLocationNormalized) {
  return route.matched.some((record) => record.meta.requiresAuth);
}

const routerMode = import.meta.env.VITE_TIGERCAT_ROUTER_MODE;
const basePath = import.meta.env.VITE_TIGERCAT_BASE_PATH || '/';
const routerBase = import.meta.env.VITE_TIGERCAT_ROUTER_BASE ?? basePath;
const bundledSchemaChildren = buildVueSchemaChildren();

// 原生片段跳转的新条目没有 state。在 vue-router 处理 popstate 前标记，
// 它补写路由字段时会保留此标记，首条目和前进条目也能各自判断。
window.addEventListener('popstate', (event) => {
  if (event.state == null) {
    window.history.replaceState({ manualHashEntry: true }, '');
  }
});

const router = createRouter({
  history:
    routerMode === 'hash'
      ? createWebHashHistory(routerBase)
      : createWebHistory(routerBase),
  routes: [
    {
      path: '/login',
      component: () => import('../components/GuestShell.vue'),
      meta: { requiresGuest: true },
      children: [
        {
          path: '',
          name: 'login',
          component: () => import('../pages/LoginPage.vue'),
        },
      ],
    },
    {
      path: '/register',
      component: () => import('../components/GuestShell.vue'),
      meta: { requiresGuest: true },
      children: [
        {
          path: '',
          name: 'register',
          component: () => import('../pages/RegisterPage.vue'),
        },
      ],
    },
    {
      path: '/forgot-password',
      component: () => import('../components/GuestShell.vue'),
      meta: { requiresGuest: true },
      children: [
        {
          path: '',
          name: 'forgot-password',
          component: () => import('../pages/ForgotPasswordPage.vue'),
        },
      ],
    },
    {
      path: '/register-success',
      component: () => import('../components/GuestShell.vue'),
      meta: { requiresGuest: true },
      children: [
        {
          path: '',
          name: 'register-success',
          component: () => import('../pages/RegisterSuccessPage.vue'),
        },
      ],
    },
    {
      path: '/',
      name: 'protected',
      component: () => import('../components/ProtectedShell.vue'),
      meta: { requiresAuth: true },
      children: [
        {
          path: '',
          name: 'protected-root',
          redirect: '/dashboard',
        },
        ...bundledSchemaChildren,
        {
          path: 'files/:id',
          name: 'files-detail',
          component: FILE_DETAIL_PAGE,
          meta: { menuKey: 'files', requiresPermission: 'media:view' },
        },
        {
          path: 'import/:id',
          name: 'import-result',
          component: IMPORT_RESULT_PAGE,
          meta: { menuKey: 'import', requiresPermission: 'user:create' },
        },
        {
          path: 'projects/:id',
          name: 'projects-detail',
          component: () => import('../pages/ProjectDetailPage.vue'),
          meta: { menuKey: 'projects' },
        },
        {
          path: 'approvals/:id',
          name: 'approvals-detail',
          component: () => import('../pages/ApprovalDetailPage.vue'),
          meta: { menuKey: 'approvals' },
        },
      ],
    },
    {
      path: '/403',
      name: 'exception403',
      component: ExceptionPage,
      props: { status: 403 },
    },
    {
      path: '/404',
      name: 'exception404',
      component: ExceptionPage,
      props: { status: 404 },
    },
    {
      path: '/500',
      name: 'exception500',
      component: ExceptionPage,
      props: { status: 500 },
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'schema-not-found',
      component: ExceptionPage,
      props: { status: 404 },
      meta: { requiresAuth: true },
    },
  ],
});

const permission = createPermissionContext();
let registeredRoutes = bundledSchemaChildren;
let syncedRequest: Promise<MenuSchemaPayload> | undefined;
let navigatingTo: RouteLocationNormalized | undefined;
let pendingRematch: RouteLocationNormalized | undefined;

function menuRedirect(to: RouteLocationNormalized) {
  const replace = router.options.history.location === to.fullPath;
  if (pendingRematch === to) {
    return { path: to.path, query: to.query, hash: to.hash, replace };
  }
  // 超时后保留尚未识别的地址，等菜单返回才能确定是否为 404。
  if (to.name === 'schema-not-found' && syncedRequest === loadShellMenuSchema()) {
    return { path: '/404', replace };
  }
}

function syncSchemaRoutes(payload: MenuSchemaPayload) {
  const request = loadShellMenuSchema();
  if (request === syncedRequest) return;
  const records = buildVueSchemaChildren(payload);
  for (const record of registeredRoutes) router.removeRoute(record.name!);
  for (const record of records) router.addRoute('protected', record);
  registeredRoutes = records;
  syncedRequest = request;

  // 导航中由守卫处理目标地址，避免 replace 当前页取消侧栏跳转。
  const target = navigatingTo ?? router.currentRoute.value;
  const { matched } = router.resolve(target.fullPath);
  const changed = matched.length !== target.matched.length ||
    matched.some((record, i) => record !== target.matched[i]);
  pendingRematch = changed ? target : undefined;
  if (!navigatingTo) {
    const redirect = menuRedirect(target);
    if (redirect) void router.replace(redirect);
  }
}

subscribeShellMenuSchema(syncSchemaRoutes);

let menuRequest: Promise<MenuSchemaPayload> | undefined;
let menuWait: Promise<void>;
function waitForSchemaRoutes() {
  const request = loadShellMenuSchema();
  if (request !== menuRequest) {
    menuRequest = request;
    const registered = request.then(payload => {
      if (request === loadShellMenuSchema()) syncSchemaRoutes(payload);
    });
    let timer: number;
    const timeout = new Promise<void>(resolve => { timer = window.setTimeout(resolve, 5_000); });
    menuWait = Promise.race([registered, timeout]).finally(() => window.clearTimeout(timer));
  }
  return menuWait;
}

router.beforeEach(async (to, _from) => {
  navigatingTo = to;
  pendingRematch = undefined;
  const session = safeParse<Session>(localStorage.getItem(SESSION_KEY));
  const isAuthed = Boolean(session?.token);
  const requiresAuth = to.matched.some((record) => record.meta.requiresAuth);
  const requiresGuest = to.matched.some((record) => record.meta.requiresGuest);
  const requiresPermission = to.matched
    .map((record) => record.meta.requiresPermission)
    .find(
      (code): code is string | string[] =>
        typeof code === 'string' || Array.isArray(code),
    );
  const showLoadingBar =
    isProtectedRoute(to) && to.fullPath !== _from.fullPath;

  if (showLoadingBar) {
    LoadingBar.start();
  }

  if (requiresAuth && !isAuthed) {
    return { name: 'login', query: { redirect: to.fullPath }, replace: router.options.history.location === to.fullPath };
  }

  if (requiresAuth) {
    const ready = waitForSchemaRoutes();
    // 首页只要求登录，可在菜单请求期间先显示，迟到的菜单仍会触发重匹配。
    if (to.name !== vueRouteName('home')) await ready;
    if (navigatingTo !== to) return false;
    const redirect = menuRedirect(to);
    if (redirect) return redirect;
  }

  if (requiresGuest && isAuthed && session?.token) {
    if (!permission.loaded.value) {
      await permission.load(session.token);
    }
    const stillAuthed = Boolean(
      safeParse<Session>(localStorage.getItem(SESSION_KEY))?.token,
    ) && permission.loaded.value;
    if (stillAuthed) {
      return getSafeReturnTo(to.query.redirect);
    }
    return true;
  }

  if (requiresPermission && isAuthed && session?.token) {
    if (!permission.loaded.value) {
      await permission.load(session.token);
      if (navigatingTo !== to) return false;
      const redirect = menuRedirect(to);
      if (redirect) return redirect;
    }
    if (!permission.loaded.value) {
      const stillAuthed = Boolean(
        safeParse<Session>(localStorage.getItem(SESSION_KEY))?.token,
      );
      // 401 会清会话并派发 session-expired；不要再跳到仪表盘，否则登录回跳丢失原目标页。
      if (!stillAuthed) {
        return { name: 'login', query: { redirect: to.fullPath } };
      }
      // 权限接口失败时不要取消首次导航（会留下空白页）；
      // 已有来源页则留在原地，直开受限路由则退回首页。
      if (_from.matched.length === 0) {
        return { name: vueRouteName('home') };
      } else {
        LoadingBar.finish();
        return false;
      }
    }
    const requiredCodes = Array.isArray(requiresPermission)
      ? requiresPermission
      : [requiresPermission];
    if (!permission.has(...requiredCodes)) {
      return '/403';
    }
  }

  return true;
});

// 菜单也可能在加载页面组件期间才注册。
router.beforeResolve(menuRedirect);

router.afterEach((to) => {
  if (navigatingTo === to) navigatingTo = undefined;
  LoadingBar.finish();
});

router.onError((_error, to) => {
  if (navigatingTo === to) navigatingTo = undefined;
  LoadingBar.finish();
});

export default router;
