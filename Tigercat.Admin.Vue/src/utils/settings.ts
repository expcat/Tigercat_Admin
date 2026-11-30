import { COLOR_PRESETS } from './constants';
import type { SettingItem } from './types';

/* ── 控件类型映射 ────────────────────────────── */

export type SettingControl =
  | { type: 'input' }
  | { type: 'switch' }
  | { type: 'select'; options: { label: string; value: string }[] }
  | { type: 'segmented'; options: { label: string; value: string }[] }
  | { type: 'color'; presets?: string[] }
  | { type: 'number'; min?: number; max?: number; step?: number };

/** 设置分组中文标签 */
export const SETTINGS_GROUP_LABELS: Record<string, string> = {
  site: '站点设置',
  auth: '认证安全',
  ops: '运维设置',
  security: '安全基线',
  theme: '主题与个性化',
};

/** 特殊设置项的控件映射 */
export const SETTING_CONTROLS: Record<string, SettingControl> = {
  'auth.sessionTimeout': {
    type: 'number',
    min: 5,
    max: 43200,
    step: 5,
  },
  'auth.maxAttempts': {
    type: 'number',
    min: 1,
    max: 20,
    step: 1,
  },
  'auth.loginLockoutMinutes': {
    type: 'number',
    min: 1,
    max: 1440,
    step: 1,
  },
  'auth.passwordMinLength': {
    type: 'number',
    min: 6,
    max: 128,
    step: 1,
  },
  'auth.requireComplexPassword': {
    type: 'switch',
  },
  'theme.mode': {
    type: 'segmented',
    options: [
      { label: '浅色', value: 'light' },
      { label: '深色', value: 'dark' },
      { label: '跟随系统', value: 'system' },
    ],
  },
  'theme.primaryColor': {
    type: 'color',
    presets: COLOR_PRESETS.map((c) => c.value),
  },
  'theme.compactMode': {
    type: 'switch',
  },
};

// 与 .NET bool.TryParse 的裁剪范围一致：首尾的 char.IsWhiteSpace 空白（Unicode White_Space，含 U+0085，不含 U+FEFF）和 U+0000。
const DOT_NET_BOOL_TRIM_CHARS = '[\\u0000\\u0009-\\u000D\\u0020\\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000]';
const DOT_NET_BOOL_TRIM = new RegExp(`^${DOT_NET_BOOL_TRIM_CHARS}+|${DOT_NET_BOOL_TRIM_CHARS}+$`, 'g');

/** 布尔设置项是否开启。与 .NET bool.TryParse 的语义一致：去掉首尾空白和 U+0000、忽略大小写，只认 true。 */
export function isSettingTrue(value: string | undefined): boolean {
  return (value ?? '').replace(DOT_NET_BOOL_TRIM, '').toLowerCase() === 'true';
}

/** 获取设置项的控件类型 */
export function getControl(key: string): SettingControl {
  return SETTING_CONTROLS[key] ?? { type: 'input' };
}

/** 获取 select 类型控件的选项列表 */
export function getControlOptions(
  key: string,
): { label: string; value: string }[] {
  const ctrl = SETTING_CONTROLS[key];
  return ctrl?.type === 'select' || ctrl?.type === 'segmented'
    ? ctrl.options
    : [];
}

export function getColorPresets(key: string): string[] {
  const ctrl = SETTING_CONTROLS[key];
  return ctrl?.type === 'color' ? (ctrl.presets ?? []) : [];
}

/** 按 key 前缀分组设置项 */
export function groupSettings(items: SettingItem[]): [string, SettingItem[]][] {
  const map: Record<string, SettingItem[]> = {};
  for (const item of items) {
    const prefix = item.key.split('.')[0] || 'other';
    (map[prefix] ??= []).push(item);
  }
  return Object.entries(map);
}
