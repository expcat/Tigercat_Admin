import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { UNSAFE_NavigationContext, useLocation } from 'react-router-dom';
import { Content } from '@expcat/tigercat-react/Content';
import { Drawer } from '@expcat/tigercat-react/Drawer';
import { Layout } from '@expcat/tigercat-react/Layout';
import { Watermark } from '@expcat/tigercat-react/Watermark';
import { MainHeader } from './MainHeader';
import { MainSidebar } from './MainSidebar';
import { CommandPalette } from './CommandPalette';
import { ChatDock } from './ChatDock';
import { ShellQuickActions } from './ShellQuickActions';
import { OnboardingTour } from './OnboardingTour';
import type { ThemePreferences } from '../utils/types';
import {
  getWatermarkContent,
  SHELL_WATERMARK_CLASS,
  SHELL_WATERMARK_OVERLAY_CLASS,
  SHELL_WATERMARK_PANE_CLASS,
  useWatermarkEnabled,
} from '../utils/watermark';
import {
  collectShellMenuNodes,
  getShellBreadcrumbItems,
  getShellNavigatePath,
  getShellPageTitle,
  useShellMenuSchema,
} from '../utils/shell-navigation';
import { useTagsView } from '../utils/tags-view';
import { TagsView } from './TagsView';
import { LockScreen } from './LockScreen';
import { ShellFooter } from './ShellFooter';
import { useLockScreen } from '../utils/lock-screen';

const MOBILE_BREAKPOINT_QUERY = '(max-width: 767px)';
const DEMO_MODE = import.meta.env.VITE_TIGERCAT_DEMO === 'true';

interface MainLayoutProps {
  children: React.ReactNode;
  user: { username: string } | null;
  themePrefs: ThemePreferences;
  onLogout: () => void;
  onChangePassword: () => void;
  onToggleTheme: () => void;
  onUpdateTheme: (prefs: ThemePreferences) => void;
  onProfile: () => void;
  activeMenu: string;
  onNavigate?: (key: string) => void;
}

export function MainLayout({
  children,
  user,
  themePrefs,
  onLogout,
  onChangePassword,
  onToggleTheme,
  onUpdateTheme,
  onProfile,
  activeMenu,
  onNavigate,
}: MainLayoutProps) {
  const location = useLocation();
  useLayoutEffect(() => {
    document.getElementById('main-content-scroll')?.scrollTo({
      top: 0,
      left: 0,
      behavior: 'instant',
    });
  }, [location.pathname]);
  const fillMain = /^\/approvals\/.+/.test(location.pathname);
  const compactMode = themePrefs.compactMode;
  const [collapsed, setCollapsed] = useState(compactMode);
  const [isMobile, setIsMobile] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const currentPageKey = activeMenu;
  const menuSchema = useShellMenuSchema();
  const schemaNodes = collectShellMenuNodes(menuSchema);
  const tagsView = useTagsView(currentPageKey, onNavigate);
  const { navigator } = useContext(UNSAFE_NavigationContext);
  // The previous page stays mounted until the next route has loaded, so activeMenu still names
  // the page being left. During that window compare the tab with the router's real location;
  // otherwise a click back to the page being left is taken for the current tab and dropped.
  const selectTab = (key: string) => {
    const livePath = (navigator as { location?: { pathname: string } }).location?.pathname;
    if (livePath === undefined || livePath === location.pathname) {
      tagsView.selectTab(key);
    } else if (getShellNavigatePath(key, schemaNodes) !== livePath) {
      onNavigate?.(key);
    }
  };
  const { locked, lock, unlock } = useLockScreen();
  const wasLockedRef = useRef(locked);

  useEffect(() => {
    if (wasLockedRef.current && !locked) {
      requestAnimationFrame(() => {
        document.querySelector<HTMLButtonElement>('.p2-header-user-btn')?.focus();
      });
    }
    wasLockedRef.current = locked;
  }, [locked]);
  const { watermarkEnabled } = useWatermarkEnabled();
  const watermarkContent = getWatermarkContent(user?.username);

  useEffect(() => {
    setCollapsed(compactMode);
  }, [compactMode]);

  useEffect(() => {
    const mediaQuery = window.matchMedia(MOBILE_BREAKPOINT_QUERY);

    const syncMobileState = (matches: boolean) => {
      setIsMobile(matches);
      setSidebarOpen(false);
    };

    syncMobileState(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      syncMobileState(event.matches);
    };

    mediaQuery.addEventListener('change', handleChange);

    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, []);

  const handleMenuSelect = (key: string) => {
    if (isMobile) {
      setSidebarOpen(false);
    }
    onNavigate?.(key);
  };

  const handleSidebarToggle = () => {
    if (isMobile) {
      setSidebarOpen((prev) => !prev);
    } else {
      setCollapsed((prev) => !prev);
    }
  };

  const handleSidebarClose = () => {
    setSidebarOpen(false);
  };

  const detailTitle = /^\/files\/.+/.test(location.pathname) ? '媒体详情' : /^\/import\/.+/.test(location.pathname) ? '导入结果' : '';
  const pageTitle = detailTitle || getShellPageTitle(activeMenu, schemaNodes);
  const breadcrumbItems = [...getShellBreadcrumbItems(activeMenu, schemaNodes), ...(detailTitle ? [detailTitle] : [])];

  return (
    <div className="relative h-screen w-full">
      <div
        className="h-screen w-full"
        inert={locked ? true : undefined}
        aria-hidden={locked || undefined}
      >
    <Layout className="h-screen w-full overflow-hidden !flex-row"
      onClickCapture={(event) => {
        if (!(event.target instanceof Element) || !event.target.closest('a[href="#main-content-scroll"]')) return;
        // Keep the skip link from replacing the hash route.
        event.preventDefault();
        document.getElementById('main-content-scroll')?.focus();
      }}>
      {/* Sidebar */}
      {isMobile ? (
        <Drawer
          placement="left"
          open={sidebarOpen}
          onClose={handleSidebarClose}
          onAfterClose={() => {
            document
              .querySelector<HTMLButtonElement>('[aria-controls="main-sidebar"]')
              ?.focus();
          }}
          closable={false}
          mask={true}
          maskClosable={true}
          destroyOnClose={true}
          fullscreenOnMobile={false}
          width="240px"
          panelStyle={{
            width: '240px',
            maxWidth: '240px',
          }}
          bodyClassName="!p-0 h-full"
        >
          <div id="main-sidebar" data-collapsed="false" className="h-full">
            <MainSidebar
              collapsed={false}
              activeMenu={activeMenu}
              showCollapseToggle={false}
              sidebarWidth="240px"
              collapsedWidth="64px"
              onCollapsedChange={setCollapsed}
              onMenuSelect={handleMenuSelect}
            />
          </div>
        </Drawer>
      ) : (
        <div
          id="main-sidebar"
          data-collapsed={collapsed ? 'true' : 'false'}
          className="relative h-full shrink-0 overflow-hidden"
        >
          <MainSidebar
            collapsed={collapsed}
            activeMenu={activeMenu}
            showCollapseToggle={true}
            sidebarWidth="240px"
            collapsedWidth="64px"
            onCollapsedChange={setCollapsed}
            onMenuSelect={handleMenuSelect}
          />
        </div>
      )}

      {/* Main Content Area */}
      <Layout className="h-full min-h-0 min-w-0 flex-1">
        {/* Header */}
        <MainHeader
          session={user}
          pageTitle={pageTitle}
          breadcrumbItems={breadcrumbItems}
          themePrefs={themePrefs}
          showSidebarToggle={true}
          sidebarOpen={!isMobile ? !collapsed : sidebarOpen}
          onLogout={onLogout}
          onChangePassword={onChangePassword}
          onToggleTheme={onToggleTheme}
          onUpdateTheme={onUpdateTheme}
          onProfile={onProfile}
          onLockScreen={lock}
          onToggleSidebar={handleSidebarToggle}
          demoMode={DEMO_MODE}
          chatDock={<><ChatDock open={chatOpen} floating={false} onOpenChange={setChatOpen} /><ShellQuickActions /></>}
        />

        <div className={`relative ${SHELL_WATERMARK_PANE_CLASS}`}>
          <TagsView
            getTitle={(key) => getShellPageTitle(key, schemaNodes)}
            keys={tagsView.keys}
            activeKey={currentPageKey}
            onSelect={selectTab}
            onClose={tagsView.closeTab}
            onCloseCurrent={tagsView.closeCurrent}
            onCloseOthers={tagsView.closeOthers}
            onCloseAll={tagsView.closeAll}
          />
          <Content as="main" id="main-content-scroll" padding={false} tabIndex={-1} className="min-h-0 flex-1 overflow-auto p-4 pb-20 scroll-smooth md:p-6 md:pb-20">
            <div
              className={`mx-auto max-w-7xl animate-fade-in${
                fillMain ? ' flex min-h-full w-full flex-col md:h-full md:min-h-0' : ''
              }`}>
              <div className={fillMain ? 'min-h-0 min-w-0 flex-1' : undefined}>{children}</div>
              <ShellFooter />
            </div>
          </Content>
          {watermarkEnabled ? (
            <div
              className={SHELL_WATERMARK_OVERLAY_CLASS}
              data-testid="shell-watermark"
            >
              <Watermark
                content={watermarkContent}
                className={SHELL_WATERMARK_CLASS}
                width={180}
                height={80}
                font={{ fontSize: 14 }}
              />
            </div>
          ) : null}
        </div>
      </Layout>

      {/* 全局 Shell 挂件 */}
      <CommandPalette
        onToggleTheme={onToggleTheme}
        onChangePassword={onChangePassword}
        onLogout={onLogout}
        onOpenChat={() => setChatOpen(true)}
      />
      <OnboardingTour />
    </Layout>
      </div>
      {locked ? <LockScreen session={user} onUnlock={unlock} /> : null}
    </div>
  );
}
