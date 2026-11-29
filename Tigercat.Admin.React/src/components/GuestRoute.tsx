import { useMemo } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import {
  SESSION_KEY,
  getSafeReturnTo,
  safeParse,
  type Session,
  usePermission,
} from '../utils';

export function GuestRoute() {
  const location = useLocation();
  const session = safeParse<Session>(localStorage.getItem(SESSION_KEY));
  const permission = usePermission();
  const isAuthed = Boolean(session?.token) && permission.loaded;
  // 进入当前地址时的会话 token，只在导航到新地址时重新读取。带会话进入游客页时等权限
  // 加载完成再决定是否跳转（与 Vue 守卫的 await 一致），避免先闪现登录表单；
  // 登录成功流程里会话是后来写入的，不属于这种情况，保留表单直到跳转。
  // 空 token 不算会话：App 只对真值 token 发起权限加载，等下去不会有结果。
  const entryToken = useMemo(
    () => safeParse<Session>(localStorage.getItem(SESSION_KEY))?.token ?? null,
    [location.key],
  );
  const waitingForPermissions =
    Boolean(entryToken) &&
    entryToken === session?.token &&
    !permission.loaded &&
    !permission.error;

  if (isAuthed) {
    const returnTo = (location.state as { returnTo?: string } | null)?.returnTo;
    const target = getSafeReturnTo(returnTo);
    return <Navigate to={target} replace />;
  }

  if (waitingForPermissions) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="p2-text-secondary">加载中...</div>
      </div>
    );
  }

  return <Outlet />;
}
