import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { Button } from '@expcat/tigercat-react/Button';
import { Card } from '@expcat/tigercat-react/Card';
import { Input } from '@expcat/tigercat-react/Input';
import { InputNumber } from '@expcat/tigercat-react/InputNumber';
import { Message } from '@expcat/tigercat-react/Message';
import { Modal } from '@expcat/tigercat-react/Modal';
import { Popconfirm } from '@expcat/tigercat-react/Popconfirm';
import { Segmented } from '@expcat/tigercat-react/Segmented';
import { Select } from '@expcat/tigercat-react/Select';
import { Switch } from '@expcat/tigercat-react/Switch';
import { Tag } from '@expcat/tigercat-react/Tag';
import { Text } from '@expcat/tigercat-react/Text';
import { ColorPicker } from '@expcat/tigercat-react/ColorPicker';
import { Collapse } from '@expcat/tigercat-react/Collapse';
import { CollapsePanel } from '@expcat/tigercat-react/CollapsePanel';
import { Skeleton } from '@expcat/tigercat-react/Skeleton';
import { LogoIcon, SettingsIcon } from '../components/Icons';
import { PageHeader } from '../components/PageHeader';
import { apiRequest, getAuthHeaders, normalizeInput } from '../utils';
import { usePermission } from '../utils/permission';
import {
  SETTINGS_GROUP_LABELS,
  getColorPresets,
  getControl,
  getControlOptions,
  groupSettings,
  isSettingTrue,
} from '../utils/settings';
import type { SettingItem } from '../utils/types';
import { uploadMediaFile } from '../utils/media';
import {
  WATERMARK_SETTING_KEY,
  useWatermarkEnabled,
} from '../utils/watermark';

function SettingsPage() {
  const location = useLocation();
  const [settings, setSettings] = useState<SettingItem[]>([]);
  const [editValues, setEditValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const logoUploadController = useRef<AbortController | null>(null);
  const settingsLoadController = useRef<AbortController | null>(null);
  useEffect(() => () => {
    logoUploadController.current?.abort();
    settingsLoadController.current?.abort();
  }, []);
  const [openSettingGroups, setOpenSettingGroups] = useState<(string | number)[]>(
    Object.keys(SETTINGS_GROUP_LABELS),
  );
  const { has: hasPerm } = usePermission();
  const canEdit = hasPerm('setting:edit');
  const { watermarkEnabled, setWatermarkEnabled } = useWatermarkEnabled();
  const targetSettingKey = useMemo(
    () => new URLSearchParams(location.search).get('key') ?? '',
    [location.search],
  );

  const fetchSettings = useCallback(async () => {
    settingsLoadController.current?.abort();
    const controller = new AbortController();
    settingsLoadController.current = controller;
    try {
      setLoading(true);
      setLoadError('');
      const res = await apiRequest<SettingItem[]>('/api/settings', {
        headers: getAuthHeaders(),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setSettings(res.data);
      const values: Record<string, string> = {};
      for (const s of res.data) values[s.key] = s.value;
      setEditValues(values);
    } catch (e: any) {
      if (controller.signal.aborted) return;
      setLoadError(e.message || '加载设置失败');
      Message.error({ content: e.message || '加载设置失败', duration: 3000 });
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  useEffect(() => {
    if (!targetSettingKey || loading) return;
    window.setTimeout(() => {
      document
        .getElementById(`setting-${targetSettingKey}`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 0);
  }, [loading, targetSettingKey]);

  const handleSave = async () => {
    if (!canEdit) return;
    const entries = settings
      .filter((s) => editValues[s.key] !== s.value)
      .map((s) => ({ key: s.key, value: editValues[s.key] ?? s.value }));
    if (entries.length === 0) return;
    try {
      setSaving(true);
      const res = await apiRequest<SettingItem[]>('/api/settings', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ settings: entries }),
      });
      const updated = settings.map(item => res.data.find(value => value.key === item.key) ?? item);
      setSettings(updated);
      setEditValues(Object.fromEntries(updated.map(item => [item.key, item.value])));
      setSaveConfirmOpen(false);
      Message.success({ content: '设置已保存', duration: 3000 });
    } catch (e: any) {
      Message.error({ content: e.message || '保存失败', duration: 3000 });
    } finally {
      setSaving(false);
    }
  };

  const groups = useMemo(() => groupSettings(settings), [settings]);

  useEffect(() => {
    const prefixes = groups.map(([prefix]) => prefix);
    if (prefixes.length === 0) return;
    setOpenSettingGroups((prev) => {
      const next = new Set(prev);
      prefixes.forEach((prefix) => next.add(prefix));
      return Array.from(next);
    });
  }, [groups]);

  useEffect(() => {
    if (!targetSettingKey) return;
    const prefix = targetSettingKey.split('.')[0];
    setOpenSettingGroups((prev) =>
      prev.includes(prefix) ? prev : [...prev, prefix],
    );
  }, [targetSettingKey]);
  const changedSettings = useMemo(
    () => settings.filter((s) => editValues[s.key] !== s.value),
    [settings, editValues],
  );
  const hasChanges = changedSettings.length > 0;
  const hasDefaultOverrides = useMemo(
    () => settings.some((s) => editValues[s.key] !== s.defaultValue),
    [settings, editValues],
  );

  const handleRestoreDefaults = () => {
    setEditValues(
      Object.fromEntries(settings.map((item) => [item.key, item.defaultValue])),
    );
    Message.success({
      content: '已恢复默认值，请确认保存修改',
      duration: 3000,
    });
  };

  const currentLogoUrl = editValues['site.logo'] || '';
  const savedLogoUrl = settings.find(item => item.key === 'site.logo')?.value || '';

  const handleLogoUpload = async (file: File) => {
    if (!canEdit || logoUploadController.current) return;
    if (!file.type.startsWith('image/') || file.size > 2 * 1024 * 1024) {
      Message.warning({ content: '请选择不超过 2 MB 的图片', duration: 3000 });
      return;
    }
    const controller = new AbortController();
    logoUploadController.current = controller;
    setLogoUploading(true);
    try {
      const media = await uploadMediaFile(file, 'logo', controller.signal);
      if (controller.signal.aborted) return;
      setEditValues((prev) => ({ ...prev, 'site.logo': media.url }));
      Message.success({
        content: 'Logo 已上传，请保存设置以持久化引用',
        duration: 3000,
      });
    } catch (error: any) {
      if (!controller.signal.aborted) Message.error({ content: error.message || 'Logo 上传失败', duration: 3000 });
    } finally {
      if (logoUploadController.current === controller) {
        logoUploadController.current = null;
        if (!controller.signal.aborted) setLogoUploading(false);
      }
    }
  };

  const cancelLogoUpload = () => {
    logoUploadController.current?.abort();
    logoUploadController.current = null;
    setLogoUploading(false);
    requestAnimationFrame(() => document.getElementById('logo-upload-select')?.focus());
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="系统设置"
        subtitle="管理系统基础配置与安全策略"
        icon={<SettingsIcon size={24} />}
        tags={[{ label: '配置中心', variant: 'primary' }]}
      />

      {loading ? (
        <Card>
          <div className="space-y-3">
            <Skeleton variant="text" />
            <Skeleton variant="text" />
            <Skeleton variant="button" />
          </div>
        </Card>
      ) : loadError ? (
        <Card>
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3">
            <span>{loadError}</span>
            <Button variant="outline" onClick={() => { void fetchSettings(); }}>重试加载设置</Button>
          </div>
        </Card>
      ) : (
        <>
          <Card title="站点 Logo" className="overflow-hidden">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
              <div className="space-y-4 rounded-lg border border-dashed border-(--tiger-border,#e2e8f0) p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Text weight="bold">站点 Logo</Text>
                    <Text size="sm" color="secondary">
                      上传后会写入 site.logo 表单值，保存设置后建立媒体引用。
                    </Text>
                  </div>
                  <Tag variant="primary" size="sm">
                    Media
                  </Tag>
                </div>

                <div className="flex min-h-44 items-center justify-center rounded-lg bg-(--tiger-bg-hover,#f8fafc) p-4 sm:p-6">
                  {currentLogoUrl ? (
                    <img
                      src={currentLogoUrl}
                      alt="站点 Logo 预览"
                      className="max-h-28 max-w-full rounded-lg object-contain"
                    />
                  ) : (
                    <div className="p2-text-secondary flex flex-col items-center gap-3 text-center">
                      <LogoIcon size={56} />
                      <Text size="sm" color="secondary">
                        暂无 Logo，上传后会在这里显示本地预览
                      </Text>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button id="logo-upload-select" variant="outline" disabled={!canEdit || logoUploading || saving} onClick={() => logoInputRef.current?.click()}>
                    {logoUploading ? '正在上传…' : '选择 Logo 图片'}
                  </Button>
                  <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml,.png,.jpg,.jpeg,.gif,.webp,.svg" className="hidden" onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) void handleLogoUpload(file);
                  }} />
                  {logoUploading && <Button variant="outline" onClick={cancelLogoUpload}>取消上传</Button>}
                  <Text size="sm" color="secondary">支持 PNG、JPEG、GIF、WebP、SVG，不超过 2 MB</Text>
                </div>

                <div className="p2-muted-panel space-y-1 break-all px-4 py-3 text-sm">
                  <p>当前表单值：{currentLogoUrl || '未设置'}</p>
                  <p>当前持久化值：{savedLogoUrl || '未设置'}</p>
                </div>
              </div>

              <div className="p2-muted-panel flex items-center p-5 text-sm">
                Logo 媒体被设置引用后，文件管理页会阻止直接删除；恢复默认值并保存后会解除引用。
              </div>
            </div>
          </Card>

          <Card title="内容水印">
            <div
              id={`setting-${WATERMARK_SETTING_KEY}`}
              data-testid="setting-theme-watermark"
              className={`flex flex-col gap-3 rounded-md p-2 sm:flex-row sm:items-center sm:justify-between ${targetSettingKey === WATERMARK_SETTING_KEY ? 'ring-2 ring-(--tiger-color-primary,#2563eb)' : ''}`}>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Text size="sm" weight="medium">
                    全局内容水印
                  </Text>
                  <Tag
                    variant={targetSettingKey === WATERMARK_SETTING_KEY ? 'warning' : 'primary'}
                    size="sm">
                    {WATERMARK_SETTING_KEY}
                  </Tag>
                </div>
                <Text size="sm" color="secondary">
                  在内容区（含多标签条）叠加当前用户名与日期。立即生效，保存在本机；不影响内容页草稿水印演示。
                </Text>
              </div>
              <Switch
                aria-label="全局内容水印"
                checked={watermarkEnabled}
                onChange={(val) => setWatermarkEnabled(val)}
                data-testid="setting-theme-watermark-switch"
              />
            </div>
          </Card>

          <Collapse
            accordion={false}
            activeKey={openSettingGroups}
            onChange={setOpenSettingGroups}>
            {groups.map(([prefix, items]) => (
              <CollapsePanel
                key={prefix}
                panelKey={prefix}
                header={SETTINGS_GROUP_LABELS[prefix] ?? prefix}>
                <div className="space-y-4">
                  {items.map((item) => {
                    const ctrl = getControl(item.key);
                    return (
                      <div
                        key={item.key}
                        id={`setting-${item.key}`}
                        className={`space-y-1 rounded-md p-2 ${targetSettingKey === item.key ? 'ring-2 ring-(--tiger-color-primary,#2563eb)' : ''}`}>
                        <div className="flex items-center gap-2">
                          <Text size="sm" weight="medium">
                            {item.description ?? item.key}
                          </Text>
                          <Tag
                            variant={targetSettingKey === item.key ? 'warning' : 'primary'}
                            size="sm">
                            {item.key}
                          </Tag>
                        </div>

                        {ctrl.type === 'switch' ? (
                          <Switch
                            aria-label={item.description ?? item.key}
                            checked={isSettingTrue(editValues[item.key])}
                            onChange={(val) =>
                              setEditValues((prev) => ({
                                ...prev,
                                [item.key]: String(val),
                              }))
                            }
                            disabled={!canEdit}
                          />
                        ) : ctrl.type === 'segmented' ? (
                          <Segmented
                            value={editValues[item.key] ?? ''}
                            options={getControlOptions(item.key)}
                            onChange={(val) =>
                              setEditValues((prev) => ({
                                ...prev,
                                [item.key]: String(val),
                              }))
                            }
                            disabled={!canEdit}
                            block
                          />
                        ) : ctrl.type === 'select' ? (
                          <Select
                            value={editValues[item.key] ?? ''}
                            options={getControlOptions(item.key)}
                            onChange={(val) =>
                              setEditValues((prev) => ({
                                ...prev,
                                [item.key]: String(val),
                              }))
                            }
                            placeholder={`选择 ${item.description ?? item.key}`}
                            disabled={!canEdit}
                            clearable={false}
                          />
                        ) : ctrl.type === 'color' ? (
                          <ColorPicker
                            value={editValues[item.key] || '#2563eb'}
                            presets={getColorPresets(item.key)}
                            onChange={(val) =>
                              setEditValues((prev) => ({
                                ...prev,
                                [item.key]: val ?? '',
                              }))
                            }
                            disabled={!canEdit}
                          />
                        ) : ctrl.type === 'number' ? (
                          <InputNumber
                            value={Number(editValues[item.key]) || 0}
                            onChange={(val) =>
                              setEditValues((prev) => ({
                                ...prev,
                                [item.key]: String(val ?? 0),
                              }))
                            }
                            min={ctrl.min}
                            max={ctrl.max}
                            step={ctrl.step}
                            disabled={!canEdit}
                          />
                        ) : (
                          <Input
                            value={editValues[item.key] ?? ''}
                            onChange={(event) =>
                              setEditValues((prev) => ({
                                ...prev,
                                [item.key]: normalizeInput(event),
                              }))
                            }
                            placeholder={`输入 ${item.key} 的值`}
                            disabled={!canEdit}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </CollapsePanel>
            ))}
          </Collapse>

          {canEdit && (
            <div className="flex flex-col justify-end gap-3 sm:flex-row sm:flex-wrap">
              <Popconfirm
                title="恢复默认值"
                description="会将当前表单恢复为系统默认配置，提交后才会真正生效。"
                okText="恢复默认值"
                cancelText="取消"
                placement="top"
                onConfirm={handleRestoreDefaults}>
                <Button
                  variant="outline"
                  disabled={!hasDefaultOverrides || saving || logoUploading}>
                  恢复默认值
                </Button>
              </Popconfirm>
              <Button
                variant="primary"
                onClick={() => setSaveConfirmOpen(true)}
                disabled={!hasChanges || saving || logoUploading}>
                {saving ? '保存中…' : '保存修改'}
              </Button>
            </div>
          )}

          <Modal
            open={saveConfirmOpen}
            title="确认保存设置"
            showDefaultFooter
            okText={saving ? '保存中…' : '确认保存'}
            cancelText="取消"
            onOk={handleSave}
            onCancel={() => setSaveConfirmOpen(false)}>
            <div className="p2-modal-scroll space-y-4">
              <Text>
                将提交 {changedSettings.length}{' '}
                项设置变更。保存后会立即影响当前系统配置。
              </Text>
              <div className="flex flex-wrap gap-2">
                {changedSettings.map((item) => (
                  <Tag key={item.key} variant="primary" size="sm">
                    {item.key}
                  </Tag>
                ))}
              </div>
            </div>
          </Modal>
        </>
      )}
    </div>
  );
}

export default SettingsPage;
