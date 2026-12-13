import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { Button } from '@expcat/tigercat-react/Button';
import { Card } from '@expcat/tigercat-react/Card';
import { Empty } from '@expcat/tigercat-react/Empty';
import { Form } from '@expcat/tigercat-react/Form';
import { FormItem } from '@expcat/tigercat-react/FormItem';
import { Input } from '@expcat/tigercat-react/Input';
import { Menu } from '@expcat/tigercat-react/Menu';
import { Message } from '@expcat/tigercat-react/Message';
import { Modal } from '@expcat/tigercat-react/Modal';
import { Popconfirm } from '@expcat/tigercat-react/Popconfirm';
import { Select } from '@expcat/tigercat-react/Select';
import { Switch } from '@expcat/tigercat-react/Switch';
import { Tag } from '@expcat/tigercat-react/Tag';
import { Text } from '@expcat/tigercat-react/Text';
import { Tree } from '@expcat/tigercat-react/Tree';
import type { MenuItem, TreeNodeKey } from '@expcat/tigercat-core';
import { PageHeader } from '../components/PageHeader';
import { PermissionGuard } from '../components/PermissionGuard';
import {
  ClockIcon,
  HelpIcon,
  Icons,
  MenuIcon,
  MessageIcon,
  TicketIcon,
  UploadIcon,
  type IconProps,
} from '../components/Icons';
import { normalizeInput } from '../utils';
import { usePermission } from '../utils/permission';
import { resetShellMenuSchema } from '../utils/shell-navigation';
import type { MenuSchemaPayload, RoleItem } from '../utils/types';
import {
  collectDescendantKeys,
  createMenuNode,
  defaultCreateForm,
  deleteMenuNode,
  EMPTY_MENU_FORM,
  fetchMenuSchema,
  fetchRoleDetail,
  fetchRolesForPreview,
  findMenuNode,
  formFromNode,
  formToWrite,
  isMenuRootKey,
  MENU_ICON_OPTIONS,
  parentSelectOptions,
  previewMenuItems,
  previewRouteCount,
  schemaNodes,
  toMenuTreeData,
  updateMenuNode,
  type MenuNodeForm,
} from '../utils/menus';

function readErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

const PREVIEW_ICONS: Record<string, ComponentType<IconProps>> = {
  ...Icons,
  Clock: ClockIcon,
  Help: HelpIcon,
  Message: MessageIcon,
  Ticket: TicketIcon,
  Upload: UploadIcon,
};

function withPreviewIcons(items: MenuItem[]): MenuItem[] {
  return items.map((item) => {
    const iconName = typeof item.icon === 'string' ? item.icon : '';
    const IconComponent = PREVIEW_ICONS[
      iconName.charAt(0).toUpperCase() + iconName.slice(1)
    ];
    return {
      ...item,
      icon: IconComponent ? <IconComponent size={16} /> : item.icon,
      children: item.children ? withPreviewIcons(item.children) : undefined,
    };
  });
}

function MenusPage() {
  const { has: hasPerm } = usePermission();
  const canDelete = hasPerm('menu:delete');

  const [schema, setSchema] = useState<MenuSchemaPayload>({
    items: [],
    bottomItems: [],
  });
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [modalTitle, setModalTitle] = useState('新增菜单节点');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [formData, setFormData] = useState<MenuNodeForm>({ ...EMPTY_MENU_FORM });
  const [formErrors, setFormErrors] = useState({ key: '' });
  const keyInputRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [previewRoleId, setPreviewRoleId] = useState<number | null>(null);
  const [previewCodes, setPreviewCodes] = useState<string[]>([]);
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewRequest = useRef<AbortController | null>(null);

  const treeData = useMemo(() => toMenuTreeData(schema), [schema]);
  const selectedKeys = selectedKey ? [selectedKey] : [];
  const selectedNode = useMemo(
    () =>
      selectedKey && !isMenuRootKey(selectedKey)
        ? findMenuNode(schemaNodes(schema), selectedKey)
        : undefined,
    [schema, selectedKey],
  );
  const canDeleteSelected = Boolean(
    canDelete
      && selectedNode
      && selectedNode.key !== 'home'
      && !(selectedNode.children && selectedNode.children.length > 0),
  );
  const parentOptions = useMemo(() => {
    const exclude = editingKey
      ? [
          editingKey,
          ...collectDescendantKeys(
            findMenuNode(schemaNodes(schema), editingKey) ?? { key: editingKey },
          ),
        ]
      : [];
    return parentSelectOptions(schema, exclude);
  }, [editingKey, schema]);
  const roleOptions = useMemo(
    () => roles.map((role) => ({ label: role.name, value: role.id })),
    [roles],
  );
  const previewItems = useMemo(
    () => previewMenuItems(schemaNodes(schema), previewCodes),
    [previewCodes, schema],
  );
  const previewMenuData = useMemo(() => withPreviewIcons(previewItems), [previewItems]);
  const previewRouteTotal =
    previewRoleId == null ? 0 : previewRouteCount(schemaNodes(schema), previewCodes);

  const loadSchema = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetchMenuSchema();
      setSchema(res.data);
      setSelectedKey((current) => {
        if (!current || isMenuRootKey(current)) return current;
        return findMenuNode(schemaNodes(res.data), current) ? current : null;
      });
    } catch (error: unknown) {
      setLoadError(readErrorMessage(error, '菜单加载失败'));
      Message.error({
        content: readErrorMessage(error, '菜单 schema 加载失败'),
        duration: 3000,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRoles = useCallback(async () => {
    setPreviewError('');
    try {
      const res = await fetchRolesForPreview();
      setRoles(res.data.items);
    } catch (error: unknown) {
      setPreviewError(
        readErrorMessage(error, '角色列表加载失败，预览需要 role:view'),
      );
      setRoles([]);
    }
  }, []);

  useEffect(() => {
    void Promise.all([loadSchema(), loadRoles()]);
    return () => previewRequest.current?.abort();
  }, [loadRoles, loadSchema]);

  const handleSelectedKeys = (keys: TreeNodeKey[]) => {
    setSelectedKey(keys.length ? String(keys[0]) : null);
  };

  const openCreate = () => {
    setFormErrors({ key: '' });
    setModalTitle('新增菜单节点');
    setEditingKey(null);
    setFormData(defaultCreateForm(selectedKey));
    setModalVisible(true);
  };

  const openEdit = () => {
    if (!selectedNode) {
      Message.warning({ content: '请先选择要编辑的节点', duration: 2000 });
      return;
    }
    setFormErrors({ key: '' });
    setModalTitle('编辑菜单节点');
    setEditingKey(selectedNode.key);
    setFormData(formFromNode(schema, selectedNode));
    setModalVisible(true);
  };

  const submitForm = async () => {
    if (!editingKey && !formData.key.trim()) {
      setFormErrors({ key: '请输入菜单节点 key' });
      requestAnimationFrame(() => keyInputRef.current?.focus());
      return;
    }
    setSubmitting(true);
    try {
      if (editingKey) {
        await updateMenuNode(editingKey, formToWrite(formData, false));
        Message.success({ content: '菜单节点已更新', duration: 2000 });
      } else {
        await createMenuNode(formToWrite(formData, true));
        Message.success({ content: '菜单节点已创建', duration: 2000 });
      }
      setModalVisible(false);
      resetShellMenuSchema();
      await loadSchema();
    } catch (error: unknown) {
      Message.error({
        content: readErrorMessage(error, '保存失败'),
        duration: 3000,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedNode) return;
    try {
      await deleteMenuNode(selectedNode.key);
      Message.success({ content: '菜单节点已删除', duration: 2000 });
      setSelectedKey(null);
      resetShellMenuSchema();
      await loadSchema();
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>('.js-menu-create')?.focus();
      });
    } catch (error: unknown) {
      Message.error({
        content: readErrorMessage(error, '删除失败'),
        duration: 3000,
      });
    }
  };

  const handlePreviewRoleChange = async (value: unknown) => {
    previewRequest.current?.abort();
    const id = value == null || value === '' ? NaN : Number(value);
    const nextId = Number.isFinite(id) && id > 0 ? id : null;
    setPreviewRoleId(nextId);
    setPreviewCodes([]);
    setPreviewError('');
    setPreviewLoading(false);
    if (!nextId) return;
    const request = new AbortController();
    previewRequest.current = request;
    setPreviewLoading(true);
    try {
      const res = await fetchRoleDetail(nextId, request.signal);
      if (!request.signal.aborted) setPreviewCodes((res.data.permissions ?? []).map((item) => item.code));
    } catch (error: unknown) {
      if (!request.signal.aborted) setPreviewError(readErrorMessage(error, '角色权限加载失败'));
    } finally {
      if (!request.signal.aborted) setPreviewLoading(false);
    }
  };

  const patchForm = (patch: Partial<MenuNodeForm>) => {
    setFormData((prev) => ({ ...prev, ...patch }));
    if (patch.key !== undefined) setFormErrors({ key: '' });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="菜单管理"
        subtitle="维护侧栏 MenuSchema，并用角色权限预览过滤后的菜单。"
        icon={<MenuIcon size={24} />}
        tags={[{ label: '轻页', variant: 'info' }]}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <Text weight="medium">菜单树</Text>
            <div className="flex flex-wrap items-center gap-2">
              <PermissionGuard code="menu:create">
                <Button className="js-menu-create" size="sm" onClick={openCreate}>
                  新增节点
                </Button>
              </PermissionGuard>
              <PermissionGuard code="menu:edit">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!selectedNode}
                  onClick={openEdit}>
                  编辑
                </Button>
              </PermissionGuard>
              {canDelete ? (
                <Popconfirm
                  title="确认删除菜单节点"
                  description={`将删除「${selectedNode?.label || selectedNode?.key || ''}」，此操作不可撤销。`}
                  okText="删除"
                  cancelText="取消"
                  okType="danger"
                  disabled={!canDeleteSelected}
                  onConfirm={() => {
                    void handleDelete();
                  }}>
                  <Button
                    size="sm"
                    variant="outline"
                    danger
                    disabled={!canDeleteSelected}>
                    删除
                  </Button>
                </Popconfirm>
              ) : null}
            </div>
          </div>
          <Text size="sm" color="secondary" className="mb-3 block">
            选择节点后可新增子项、编辑或删除。仪表盘节点不可删除；有子节点时请先删子项。
          </Text>
          {loading ? (
            <div className="p2-text-secondary mb-3">菜单树加载中...</div>
          ) : null}
          {loadError ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3">
              <span>{loadError}</span>
              <Button variant="outline" onClick={() => { void loadSchema(); }}>重试加载菜单</Button>
            </div>
          ) : <Tree
            treeData={treeData}
            selectedKeys={selectedKeys}
            defaultExpandAll
            blockNode
            searchable
            showLine
            ariaLabel="菜单树"
            emptyText="暂无菜单节点"
            onSelectedKeysChange={handleSelectedKeys}
          />}
        </Card>

        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <Text weight="medium">角色预览</Text>
            {previewRoleId != null && !previewLoading && !previewError ? (
              <Tag size="sm" variant="primary">
                {previewRouteTotal} 条路由记录
              </Tag>
            ) : null}
          </div>
          <Text size="sm" color="secondary" className="mb-3 block">
            选择角色，预览其有权访问的侧栏菜单和路由数量。
          </Text>
          <Select
            value={previewRoleId ?? undefined}
            options={roleOptions}
            placeholder="选择角色预览"
            disabled={Boolean(previewError) && roles.length === 0}
            className="mb-3"
            onChange={handlePreviewRoleChange}
          />
          {previewError ? (
            <div role="alert" className="mb-3 flex flex-wrap items-center gap-2">
              <Text size="sm" color="danger">{previewError}</Text>
              <Button size="sm" variant="outline" onClick={() => { void (roles.length ? handlePreviewRoleChange(previewRoleId) : loadRoles()); }}>重试预览</Button>
            </div>
          ) : null}
          {previewError ? null : !previewRoleId ? (
            <Empty description="选择一个角色，查看该角色侧栏会看到的菜单" />
          ) : previewLoading ? (
            <div className="p2-text-secondary py-8 text-center">预览加载中...</div>
          ) : previewItems.length === 0 ? (
            <Empty description="该角色过滤后没有可见菜单" />
          ) : (
            <Menu
              mode="inline"
              items={previewMenuData}
              selectedKeys={[]}
              aria-label="角色菜单预览"
            />
          )}
        </Card>
      </div>

      <Modal
        open={modalVisible}
        title={modalTitle}
        showDefaultFooter
        okText={submitting ? '保存中…' : '确定'}
        cancelText="取消"
        onOk={submitForm}
        onCancel={() => setModalVisible(false)}>
        <div className="p2-modal-scroll">
          <Form labelWidth={96}>
            <FormItem label="Key" name="key" required error={formErrors.key}>
              <Input
                ref={keyInputRef}
                value={formData.key}
                placeholder="例如 reports"
                disabled={Boolean(editingKey)}
                onChange={(value) => patchForm({ key: normalizeInput(value) })}
              />
            </FormItem>
            <FormItem label="显示名">
              <Input
                value={formData.label}
                placeholder="请输入显示名"
                onChange={(value) => patchForm({ label: normalizeInput(value) })}
              />
            </FormItem>
            <FormItem label="图标">
              <Select
                value={formData.icon}
                options={MENU_ICON_OPTIONS}
                placeholder="选择图标"
                onChange={(value) => patchForm({ icon: String(value ?? 'menu') })}
              />
            </FormItem>
            <FormItem label="路径">
              <Input
                value={formData.path}
                placeholder="例如 /help"
                onChange={(value) => patchForm({ path: normalizeInput(value) })}
              />
            </FormItem>
            <FormItem label="权限码">
              <Input
                value={formData.permission}
                placeholder="例如 menu:view，可空"
                onChange={(value) =>
                  patchForm({ permission: normalizeInput(value) })
                }
              />
            </FormItem>
            <FormItem label="父节点">
              <Select
                value={formData.parentKey}
                options={parentOptions}
                placeholder="选择父节点"
                onChange={(value) =>
                  patchForm({ parentKey: String(value ?? '') })
                }
              />
            </FormItem>
            <FormItem label="iframe">
              <Input
                value={formData.iframeSrc}
                placeholder="可选 iframe 地址"
                onChange={(value) =>
                  patchForm({ iframeSrc: normalizeInput(value) })
                }
              />
            </FormItem>
            <FormItem label="隐藏菜单">
              <Switch
                checked={formData.hideInMenu}
                onChange={(checked) => patchForm({ hideInMenu: checked })}
              />
            </FormItem>
            <FormItem label="面包屑隐藏">
              <Switch
                checked={formData.hideInBreadcrumb}
                onChange={(checked) =>
                  patchForm({ hideInBreadcrumb: checked })
                }
              />
            </FormItem>
            <FormItem label="平铺子菜单">
              <Switch
                checked={formData.flatMenu}
                onChange={(checked) => patchForm({ flatMenu: checked })}
              />
            </FormItem>
          </Form>
        </div>
      </Modal>
    </div>
  );
}

export default MenusPage;
