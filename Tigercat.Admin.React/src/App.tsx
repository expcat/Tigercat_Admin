import { FILE_DETAIL_PAGE as FileDetailPage, IMPORT_RESULT_PAGE as ImportResultPage } from './utils/page-map';
import {
  Component,
  lazy,
  Suspense,
  useContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import {
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
  Outlet,
  resolvePath,
  UNSAFE_NavigationContext,
} from 'react-router-dom';
import { Container } from '@expcat/tigercat-react/Container';
import { Alert } from '@expcat/tigercat-react/Alert';
import { Button } from '@expcat/tigercat-react/Button';
import { Form } from '@expcat/tigercat-react/Form';
import { FormItem } from '@expcat/tigercat-react/FormItem';
import { Input } from '@expcat/tigercat-react/Input';
import { Message } from '@expcat/tigercat-react/Message';
import { Modal } from '@expcat/tigercat-react/Modal';
import { ConfigProvider } from '@expcat/tigercat-react/ConfigProvider';
import { LoadingBar } from '@expcat/tigercat-react/LoadingBar';
import { LoadingBarContainer } from '@expcat/tigercat-react/LoadingBarContainer';
import { MessageContainer } from '@expcat/tigercat-react/MessageContainer';
import { appLocale } from './utils/tigercatText';
import { MainLayout } from './components/MainLayout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { GuestRoute } from './components/GuestRoute';
import { PermissionRoute } from './components/PermissionRoute';
import {
  collectShellMenuNodes,
  getShellNavigatePath,
  loadShellMenuSchema,
  resetShellMenuSchema,
  resolveShellPageKey,
  useShellMenuSchema,
  type ShellPageKey,
} from './utils/shell-navigation';
import {
  buildReactSchemaRoutes,
  routeGuardPermission,
} from './utils/schema-routes';
import {
  SESSION_KEY,
  isProtectedAppPath,
  safeParse,
  getSafeReturnTo,
  getSessionToken,
  apiRequest,
  normalizeInput,
  Session,
  usePermission,
  getThemePreferences,
  saveThemePreferences,
  applyTheme,
  watchSystemTheme,
  resolveEffectiveMode,
  isBrowserOnGuestAuthPage,
  isGuestAuthPath,
  type ThemeMode,
  type ThemePreferences,
} from './utils';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const RegisterSuccessPage = lazy(() => import('./pages/RegisterSuccessPage'));
const ProjectDetailPage = lazy(() => import('./pages/ProjectDetailPage'));
const ApprovalDetailPage = lazy(() => import('./pages/ApprovalDetailPage'));
const ExceptionPage = lazy(() => import('./pages/ExceptionPage'));

void LoadingBarContainer;

type MenuKey = ShellPageKey;

const DEFAULT_MENU: MenuKey = 'home';

type ChangePasswordForm = { oldPassword: string; newPassword: string };
type ChangePasswordField = keyof ChangePasswordForm;

type LocationState = {
  returnTo?: string;
};

function PageLoader() {
  return (
    <div className="flex items-center justify-center h-full min-h-50">
      <div className="p2-text-secondary">加载中...</div>
    </div>
  );
}

function RouteLandingFinish({ onReady }: { onReady: () => void }) {
  const location = useLocation();
  useEffect(() => {
    onReady();
  }, [location.pathname, location.search, location.key, onReady]);
  return null;
}

class RouteErrorBoundary extends Component<
  { onError: () => void; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    this.props.onError();
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6">
          <Alert
            type="error"
            title="页面渲染失败"
            description="页面发生错误，请重试。"
          />
          <Button
            className="mt-4"
            onClick={() => this.setState({ hasError: false })}>
            重试
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

function GuestLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-(--tiger-bg-page,#f8fafc) p-4 flex items-center justify-center sm:p-6">
      <Container className="w-full max-w-4xl" padding={false}>
        {children}
      </Container>
    </div>
  );
}

interface HomeContext {
  homeMessage: string;
  homeError: string;
  username?: string;
}

interface ProtectedLayoutProps {
  user: { username: string } | null;
  activeMenu: string;
  themePrefs: ThemePreferences;
  onLogout: () => void;
  onChangePassword: () => void;
  onToggleTheme: () => void;
  onUpdateTheme: (prefs: ThemePreferences) => void;
  onProfile: () => void;
  onNavigate: (key: string) => void;
  changeOpen: boolean;
  changeSaving: boolean;
  changeError: string;
  changeForm: ChangePasswordForm;
  onChangeField: (field: ChangePasswordField, value: string) => void;
  onChangePasswordSubmit: () => void;
  onCloseChangeModal: () => void;
  homeContext: HomeContext;
  onRouteLanded: () => void;
}

function ProtectedLayout({
  user,
  activeMenu,
  themePrefs,
  onLogout,
  onChangePassword,
  onToggleTheme,
  onUpdateTheme,
  onProfile,
  onNavigate,
  changeOpen,
  changeSaving,
  changeError,
  changeForm,
  onChangeField,
  onChangePasswordSubmit,
  onCloseChangeModal,
  homeContext,
  onRouteLanded,
}: ProtectedLayoutProps) {
  const location = useLocation();

  return (
    <MainLayout
      user={user}
      themePrefs={themePrefs}
      onLogout={onLogout}
      onChangePassword={onChangePassword}
      onToggleTheme={onToggleTheme}
      onUpdateTheme={onUpdateTheme}
      onProfile={onProfile}
      activeMenu={activeMenu}
      onNavigate={onNavigate}>
      <RouteErrorBoundary key={location.pathname} onError={onRouteLanded}>
        <RouteLandingFinish onReady={onRouteLanded} />
        <Outlet context={homeContext} />
      </RouteErrorBoundary>
      <Modal
        open={changeOpen}
        title="修改密码"
        closable={!changeSaving}
        keyboard={!changeSaving}
        maskClosable={!changeSaving}
        showDefaultFooter
        okText="确认修改"
        cancelText="取消"
        onOk={onChangePasswordSubmit}
        onCancel={onCloseChangeModal}>
        {changeError && (
          <Alert type="error" title="密码修改失败" description={changeError} className="mb-4" />
        )}
        <Form value={changeForm} labelWidth={88}>
          <FormItem name="oldPassword" label="旧密码">
            <Input
              type="password"
              autoComplete="current-password"
              value={changeForm.oldPassword}
              placeholder="请输入旧密码"
              onChange={(value) =>
                onChangeField('oldPassword', normalizeInput(value))
              }
            />
          </FormItem>
          <FormItem name="newPassword" label="新密码">
            <Input
              type="password"
              autoComplete="new-password"
              value={changeForm.newPassword}
              placeholder="请输入新密码"
              onChange={(value) =>
                onChangeField('newPassword', normalizeInput(value))
              }
            />
          </FormItem>
        </Form>
      </Modal>
    </MainLayout>
  );
}

function renderSchemaBusinessRoutes(
  routes: ReturnType<typeof buildReactSchemaRoutes>,
) {
  return routes.map((route) => {
    const Page = route.component as ComponentType<{
      src?: string;
      title?: string;
    }>;
    const element = route.usesIframe ? (
      <Page src={route.iframeSrc} title={route.meta.title} />
    ) : (
      <Page />
    );
    const pageRoute = (
      <Route key={route.key} path={route.path} element={element} />
    );
    const permission = routeGuardPermission(route.key, route.permission);
    if (permission) {
      return (
        <Route
          key={`${route.key}-guard`}
          element={<PermissionRoute code={permission} />}>
          {pageRoute}
        </Route>
      );
    }
    return pageRoute;
  });
}

function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const permission = usePermission();
  const menuSchema = useShellMenuSchema();
  const [menuSchemaReady, setMenuSchemaReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void loadShellMenuSchema().then(() => {
      if (!cancelled) setMenuSchemaReady(true);
    });
    return () => { cancelled = true; };
  }, []);
  const schemaNodes = useMemo(
    () => collectShellMenuNodes(menuSchema),
    [menuSchema],
  );
  const boundRoutes = useMemo(
    () => buildReactSchemaRoutes(menuSchema),
    [menuSchema],
  );
  const routeBarStartedRef = useRef(false);

  const startRouteBar = useCallback(() => {
    if (routeBarStartedRef.current) return;
    routeBarStartedRef.current = true;
    queueMicrotask(() => LoadingBar.start());
  }, []);

  const finishRouteBar = useCallback(() => {
    if (routeBarStartedRef.current) {
      queueMicrotask(() => LoadingBar.finish());
      routeBarStartedRef.current = false;
    }
  }, []);

  useLayoutEffect(() => {
    const history = navigator as typeof navigator & {
      location: { pathname: string; search: string };
    };
    const updateRouteBar = (to: Parameters<typeof history.push>[0]) => {
      const nextPath = resolvePath(to, history.location.pathname);
      const isSameLocation = nextPath.pathname === history.location.pathname
        && nextPath.search === history.location.search;
      if (!isSameLocation && isProtectedAppPath(nextPath.pathname)) startRouteBar();
      else finishRouteBar();
    };
    const originalPush = history.push;
    const originalReplace = history.replace;
    const push = originalPush.bind(history);
    const replace = originalReplace.bind(history);
    history.push = (to, state, options) => {
      updateRouteBar(to);
      push(to, state, options);
    };
    history.replace = (to, state, options) => {
      updateRouteBar(to);
      replace(to, state, options);
    };
    const handlePopState = () => {
      if (isProtectedAppPath(history.location.pathname)) startRouteBar();
      else finishRouteBar();
    };
    updateRouteBar(history.location);
    window.addEventListener('popstate', handlePopState);
    return () => {
      history.push = originalPush;
      history.replace = originalReplace;
      window.removeEventListener('popstate', handlePopState);
      finishRouteBar();
    };
  }, [navigator, startRouteBar, finishRouteBar]);

  const [changeForm, setChangeForm] = useState<ChangePasswordForm>({
    oldPassword: '',
    newPassword: '',
  });
  const [session, setSession] = useState<Session | null>(
    () => safeParse<Session>(localStorage.getItem(SESSION_KEY)) || null,
  );
  const [homeMessage, setHomeMessage] = useState('');
  const [homeError, setHomeError] = useState('');
  const [changeOpen, setChangeOpen] = useState(false);
  const [changeSaving, setChangeSaving] = useState(false);
  const [changeError, setChangeError] = useState('');

  /* ── Theme ────────────────────────────────────── */
  const [themePrefs, setThemePrefs] =
    useState<ThemePreferences>(getThemePreferences);
  const [systemTick, setSystemTick] = useState(0);
  const colorScheme = useMemo(() => {
    void systemTick;
    return resolveEffectiveMode(themePrefs.mode);
  }, [systemTick, themePrefs.mode]);

  const updateTheme = useCallback((next: ThemePreferences) => {
    saveThemePreferences(next);
    applyTheme(next);
    setThemePrefs(next);
  }, []);

  const toggleThemeMode = useCallback(() => {
    setThemePrefs((prev) => {
      const order: ThemeMode[] = ['light', 'dark', 'system'];
      const idx = order.indexOf(prev.mode);
      const next: ThemePreferences = {
        ...prev,
        mode: order[(idx + 1) % order.length],
      };
      saveThemePreferences(next);
      applyTheme(next);
      return next;
    });
  }, []);

  // Runs after ConfigProvider writes inline theme vars, so primary and the
  // app dark palette stay on top of the preset.
  useLayoutEffect(() => {
    applyTheme(themePrefs);
  }, [themePrefs, colorScheme]);

  useEffect(() => {
    return watchSystemTheme(
      () => themePrefs,
      () => setSystemTick((tick) => tick + 1),
    );
  }, [themePrefs]);

  const authHeaders = useMemo(() => {
    if (!session?.token) return {};
    return { Authorization: `Bearer ${session.token}` } as HeadersInit;
  }, [session?.token]);

  const persistSession = useCallback((nextSession: Session | null) => {
    if (!nextSession) {
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
    }
    setSession(nextSession);
  }, []);

  const onLoginSuccess = async (nextSession: Session) => {
    const returnTo = getSafeReturnTo((location.state as LocationState | null)?.returnTo);
    persistSession(nextSession);
    // Guest 401 falls back to bundled schema; SPA login must refetch live tree
    // (iframeSrc-only nodes) before the first protected navigation.
    await Promise.all([
      permission.load(nextSession.token),
      resetShellMenuSchema(),
    ]);
    if (getSessionToken() !== nextSession.token) return;
    navigate(returnTo, {
      replace: true,
    });
  };

  const loadHome = useCallback(
    async (tokenOverride?: string) => {
      setHomeError('');
      try {
        const headers = tokenOverride
          ? { Authorization: `Bearer ${tokenOverride}` }
          : authHeaders;
        const payload = await apiRequest<string>('/api/home', {
          headers: headers as HeadersInit,
        });
        setHomeMessage(payload?.data || '');
      } catch (error: any) {
        setHomeError(error.message);
      }
    },
    [authHeaders],
  );

  // Load home data when entering dashboard
  useEffect(() => {
    if (location.pathname === '/dashboard' && session?.token) {
      loadHome(session.token);
    }
  }, [location.pathname, session?.token, loadHome]);

  // Load permissions on page refresh when session exists but permissions haven't been loaded yet
  useEffect(() => {
    if (session?.token && !permission.loaded) {
      permission.load(session.token);
    }
    // Only run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearAuthenticatedState = useCallback(() => {
    persistSession(null);
    permission.clear();
    resetShellMenuSchema();
    setHomeMessage('');
    setHomeError('');
  }, [permission, persistSession]);

  const handleLogout = () => {
    const token = session?.token;
    if (token) {
      void apiRequest('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
    clearAuthenticatedState();
    navigate('/login');
  };

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_KEY) return;
      const nextSession = safeParse<Session>(event.newValue);
      if (!nextSession?.token) {
        clearAuthenticatedState();
        if (location.pathname !== '/login') {
          navigate('/login', { replace: true });
        }
        return;
      }
      permission.clear();
      setHomeMessage('');
      setHomeError('');
      setSession(nextSession);
      resetShellMenuSchema();
      void permission.load(nextSession.token);
    };

    const handleSessionExpired = (event: Event) => {
      const token = (event as CustomEvent<{ token?: string | null }>).detail
        ?.token;
      if (token && token !== getSessionToken()) return;
      const onGuest =
        isGuestAuthPath(location.pathname) ||
        isGuestAuthPath(`${location.pathname}${location.hash}`) ||
        isBrowserOnGuestAuthPage();
      const returnTo = `${location.pathname}${location.search}${location.hash}`;
      clearAuthenticatedState();
      if (onGuest) return;
      Message.warning({
        content: '会话已过期，请重新登录',
        duration: 3000,
      });
      navigate('/login', {
        replace: true,
        state: { returnTo },
      });
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('tigercat:session-expired', handleSessionExpired);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('tigercat:session-expired', handleSessionExpired);
    };
  }, [
    clearAuthenticatedState,
    location.hash,
    location.pathname,
    location.search,
    navigate,
  ]);

  const handleChangePassword = async () => {
    if (changeSaving) return;
    setChangeSaving(true);
    setChangeError('');
    try {
      const payload = await apiRequest('/api/auth/change-password', {
        method: 'POST',
        headers: authHeaders,
        json: changeForm,
      });
      Message.success({
        content: payload?.data?.message || '密码修改成功',
        duration: 3000,
      });
      setChangeForm({ oldPassword: '', newPassword: '' });
      setChangeOpen(false);
      clearAuthenticatedState();
      navigate('/login', { replace: true });
    } catch (error: any) {
      setChangeError(error.message || '密码修改失败');
    } finally {
      setChangeSaving(false);
    }
  };

  const handleCloseChangeModal = () => {
    if (changeSaving) return;
    setChangeOpen(false);
    setChangeError('');
    setChangeForm({ oldPassword: '', newPassword: '' });
  };

  const activeMenu = useMemo(() => {
    const exact = boundRoutes.find((route) => route.path === location.pathname);
    if (exact) {
      return exact.key;
    }
    return resolveShellPageKey(location.pathname, DEFAULT_MENU);
  }, [boundRoutes, location.pathname]);
  const homeContext = useMemo(
    () => ({
      homeMessage,
      homeError,
      username: session?.username,
    }),
    [homeMessage, homeError, session?.username],
  );
  const handleNavigate = useCallback(
    (key: string) => {
      const path = getShellNavigatePath(key, schemaNodes);
      if (!path) {
        return;
      }
      navigate(path);
    },
    [navigate, schemaNodes],
  );
  const handleChangeField = useCallback(
    (field: ChangePasswordField, value: string) => {
      setChangeForm((prev) => ({ ...prev, [field]: value }));
    },
    [],
  );

  return (
    <ConfigProvider locale={appLocale} theme="modern" colorScheme={colorScheme}>
      <div id="tiger-loading-bar-container-root" />
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route element={<GuestRoute />}>
            <Route
              path="/login"
              element={
                <GuestLayout>
                  <LoginPage onSuccess={onLoginSuccess} />
                </GuestLayout>
              }
            />
            <Route
              path="/register"
              element={
                <GuestLayout>
                  <RegisterPage />
                </GuestLayout>
              }
            />
            <Route
              path="/forgot-password"
              element={
                <GuestLayout>
                  <ForgotPasswordPage />
                </GuestLayout>
              }
            />
            <Route
              path="/register-success"
              element={
                <GuestLayout>
                  <RegisterSuccessPage />
                </GuestLayout>
              }
            />
          </Route>

          <Route element={<ProtectedRoute />}>
            <Route
              element={
                <ProtectedLayout
                  user={session ? { username: session.username } : null}
                  activeMenu={activeMenu}
                  themePrefs={themePrefs}
                  onLogout={handleLogout}
                  onChangePassword={() => { setChangeError(''); setChangeOpen(true); }}
                  onToggleTheme={toggleThemeMode}
                  onUpdateTheme={updateTheme}
                  onProfile={() => navigate('/profile')}
                  onNavigate={handleNavigate}
                  changeOpen={changeOpen}
                  changeSaving={changeSaving}
                  changeError={changeError}
                  changeForm={changeForm}
                  onChangeField={handleChangeField}
                  onChangePasswordSubmit={handleChangePassword}
                  onCloseChangeModal={handleCloseChangeModal}
                  homeContext={homeContext}
                  onRouteLanded={finishRouteBar}
                />
              }>
              {renderSchemaBusinessRoutes(boundRoutes)}
              <Route element={<PermissionRoute code="media:view" />}><Route path="/files/:id" element={<FileDetailPage />} /></Route>
              <Route element={<PermissionRoute code="user:create" />}><Route path="/import/:id" element={<ImportResultPage />} /></Route>
              <Route path="/projects/:id" element={<ProjectDetailPage />} />
              <Route path="/approvals/:id" element={<ApprovalDetailPage />} />
            </Route>
            <Route path="*" element={menuSchemaReady ? <Navigate to="/404" replace /> : <PageLoader />} />
          </Route>

          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route
            path="/403"
            element={<ExceptionPage status={403} />}
          />
          <Route
            path="/404"
            element={<ExceptionPage status={404} />}
          />
          <Route
            path="/500"
            element={<ExceptionPage status={500} />}
          />
        </Routes>
      </Suspense>
      <MessageContainer />
    </ConfigProvider>
  );
}

export default App;
