import {
  schemaToRouteRecords,
  type MenuRouteMeta,
  type MenuSchemaNode,
} from '@expcat/tigercat-core';
import type { RouteComponent, RouteRecordRaw } from 'vue-router';
import {
  BUNDLED_MENU_SCHEMA_PAYLOAD,
  collectShellMenuNodes,
  normalizeShellPath,
} from './shell-navigation';
import type { MenuSchemaPayload } from './types';
import { SHELL_IFRAME_PAGE, SHELL_PAGE_MAP } from './page-map';

export type BoundSchemaRoute<T> = {
  key: string;
  path: string;
  childPath: string;
  component: T;
  permission?: string | string[];
  iframeSrc?: string;
  usesIframe: boolean;
  hideInBreadcrumb?: boolean;
  meta: MenuRouteMeta;
};

export function isSafeIframeSrc(src: string | undefined): src is string {
  if (!src) {
    return false;
  }
  const trimmed = src.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith('/')) {
    // 浏览器解析 URL 前会先去掉制表符和换行；去掉后第二个字符是 / 或 \ 的地址是
    // 协议相对地址（//host、/\host），会解析到站外，其余都是站内路径。
    return !/^\/[/\\]/.test(trimmed.replace(/[\t\n\r]/g, ''));
  }
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function resolveRecordPath(
  name: string,
  path: string,
  iframeSrc: string | undefined,
): string | undefined {
  const fromSchema = normalizeShellPath(path);
  if (fromSchema) {
    return fromSchema;
  }
  if (iframeSrc) {
    return `/${name}`;
  }
  return undefined;
}

export function routeGuardPermission(
  key: string,
  permission: string | string[] | undefined,
): string | string[] | undefined {
  if (key === 'home' || permission == null) {
    return undefined;
  }
  if (Array.isArray(permission)) {
    const codes = permission.filter((code) => code !== '');
    return codes.length > 0 ? codes : undefined;
  }
  return permission === '' ? undefined : permission;
}

export function vueRouteName(schemaKey: string): string {
  return schemaKey === 'home' ? 'dashboard' : schemaKey;
}

export function bindSchemaPageMap<T>(
  nodes: readonly MenuSchemaNode[],
  pageMap: Record<string, T>,
  iframeFallback?: T,
): BoundSchemaRoute<T>[] {
  const records = schemaToRouteRecords(nodes);
  const result: BoundSchemaRoute<T>[] = [];
  const seenPaths = new Set<string>();

  for (const record of records) {
    const iframeSrc = isSafeIframeSrc(record.meta.iframeSrc)
      ? record.meta.iframeSrc
      : undefined;
    const path = resolveRecordPath(record.name, record.path, iframeSrc);
    if (!path || seenPaths.has(path)) {
      continue;
    }

    const hasPage = Object.prototype.hasOwnProperty.call(pageMap, record.name);
    const component = hasPage ? pageMap[record.name] : iframeFallback;
    if (component == null) {
      continue;
    }

    seenPaths.add(path);
    result.push({
      key: record.name,
      path,
      childPath: path.replace(/^\//, ''),
      component,
      permission: record.meta.permission,
      iframeSrc,
      usesIframe: !hasPage && Boolean(iframeSrc),
      hideInBreadcrumb: record.meta.hideInBreadcrumb,
      meta: record.meta,
    });
  }

  return result;
}

export function bindShellBusinessRoutes<T>(
  payload: MenuSchemaPayload,
  pageMap: Record<string, T>,
  iframeFallback?: T,
): BoundSchemaRoute<T>[] {
  const bundled = bindSchemaPageMap(
    collectShellMenuNodes(BUNDLED_MENU_SCHEMA_PAYLOAD),
    pageMap,
    iframeFallback,
  );
  const live = bindSchemaPageMap(
    collectShellMenuNodes(payload),
    pageMap,
    iframeFallback,
  );
  const byKey = new Map(bundled.map((route) => [route.key, route]));
  for (const route of live) {
    byKey.set(route.key, route);
  }
  return [...byKey.values()];
}

export function toVueChildRoute(
  route: BoundSchemaRoute<RouteComponent>,
): RouteRecordRaw {
  const permission = routeGuardPermission(route.key, route.permission);
  const record: RouteRecordRaw = {
    path: route.childPath,
    name: vueRouteName(route.key),
    component: route.component,
    meta: {
      menuKey: route.key,
      title: route.meta.title,
      iframeSrc: route.iframeSrc,
      hideInBreadcrumb: route.hideInBreadcrumb,
      requiresPermission: permission,
    },
  };
  if (route.usesIframe && route.iframeSrc) {
    record.props = { src: route.iframeSrc };
  }
  return record;
}

export function buildVueSchemaChildren(
  payload: MenuSchemaPayload = BUNDLED_MENU_SCHEMA_PAYLOAD,
): RouteRecordRaw[] {
  return bindShellBusinessRoutes(
    payload,
    SHELL_PAGE_MAP,
    SHELL_IFRAME_PAGE,
  ).map(toVueChildRoute);
}
