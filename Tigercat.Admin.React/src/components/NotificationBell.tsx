import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { NotificationConfig, NotificationItem } from '@expcat/tigercat-core';
import { notification } from '@expcat/tigercat-react/notification';
import { Badge } from '@expcat/tigercat-react/Badge';
import { NotificationBell as TigerNotificationBell } from '@expcat/tigercat-react/NotificationBell';
import { BellIcon } from './Icons';
import { apiRequest, getAuthHeaders } from '../utils';
import {
  countUnreadNotifications,
  fetchNotifications,
  notifyNotificationsChanged,
  NOTIFICATIONS_CHANGED_EVENT,
  setNotificationReadState,
} from '../utils/notifications';
import type { AdminNotificationItem } from '../utils/types';
import { usePermission } from '../utils/permission';

const DEMO_MODE = import.meta.env.VITE_TIGERCAT_DEMO === 'true';

export function NotificationBell() {
  const navigate = useNavigate();
  const { has: hasPerm } = usePermission();
  const canEdit = hasPerm('notification:edit');

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<AdminNotificationItem[]>([]);
  const [errorMessage, setErrorMessage] = useState('');
  const loadController = useRef<AbortController | null>(null);
  const readLocked = useRef(false);

  const unreadCount = useMemo(() => countUnreadNotifications(items), [items]);
  const recentItems = useMemo<NotificationItem[]>(
    () => items.slice(0, 5).map((item) => ({ ...item })),
    [items],
  );

  const loadNotifications = useCallback(async () => {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    setLoading(true);
    setErrorMessage('');
    try {
      const payload = await fetchNotifications(controller.signal);
      if (controller.signal.aborted) return;
      setItems(payload.data.items);
    } catch (error) {
      if (controller.signal.aborted) return;
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : '通知加载失败，请稍后重试。',
      );
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
    return () => loadController.current?.abort();
  }, [loadNotifications]);

  useEffect(() => {
    if (!DEMO_MODE) return;
    const timer = window.setInterval(() => void loadNotifications(), 15_000);
    return () => window.clearInterval(timer);
  }, [loadNotifications]);

  useEffect(() => {
    const onChanged = () => {
      void loadNotifications();
    };
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
  }, [loadNotifications]);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) void loadNotifications();
  };

  const handleItemClick = (item: NotificationItem) => {
    const currentItem = items.find((candidate) => candidate.id === String(item.id));
    if (!currentItem) return;
    const goNotifications = () => navigate('/notifications');
    const config: NotificationConfig = {
      title: currentItem.title,
      description: currentItem.description,
      actions: [
        {
          key: 'view',
          label: '查看',
          type: 'primary',
          closeOnClick: true,
          onClick: goNotifications,
        },
      ],
      onCardClick: ({ close }) => {
        goNotifications();
        close();
      },
    };
    switch (currentItem.toastType) {
      case 'success':
        notification.success(config);
        break;
      case 'warning':
        notification.warning(config);
        break;
      case 'error':
        notification.error(config);
        break;
      default:
        notification.info(config);
        break;
    }
  };

  const handleItemReadChange = async (item: NotificationItem, read: boolean) => {
    if (!canEdit) {
      notification.warning({
        title: '权限不足',
        description: '当前账号没有修改通知已读状态的权限。',
      });
      return;
    }
    const currentItem = items.find((candidate) => candidate.id === String(item.id));
    if (!currentItem || readLocked.current) return;
    readLocked.current = true;
    try {
      await apiRequest<AdminNotificationItem>(`/api/notifications/${currentItem.id}/read`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        json: { read },
      });
      setItems((prev) => setNotificationReadState(prev, currentItem.id, read));
      notifyNotificationsChanged();
    } catch (error) {
      notification.error({
        title: '通知状态保存失败',
        description: error instanceof Error ? error.message : '请稍后重试。',
      });
    } finally {
      readLocked.current = false;
    }
  };

  const handleMarkAllRead = async () => {
    if (!canEdit) {
      notification.warning({
        title: '权限不足',
        description: '当前账号没有修改通知已读状态的权限。',
      });
      return;
    }
    if (!unreadCount || readLocked.current) return;
    readLocked.current = true;
    try {
      const result = await apiRequest<{ message: string }>('/api/notifications/mark-read', {
        method: 'POST',
        headers: getAuthHeaders(),
        json: { groupKey: null },
      });
      notifyNotificationsChanged();
      notification.success({
        title: result.data.message,
        description: '所有分组的未读通知已清空。',
      });
    } catch (error) {
      notification.error({
        title: '批量已读失败',
        description: error instanceof Error ? error.message : '请稍后重试。',
      });
    } finally {
      readLocked.current = false;
    }
  };

  const handleViewAll = () => {
    navigate('/notifications');
  };

  const footerContent = errorMessage || DEMO_MODE ? (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      {errorMessage && (
        <div role="alert" className="text-sm text-red-600 dark:text-red-400">
          {errorMessage}
        </div>
      )}
      {DEMO_MODE && (
        <div className="text-xs text-(--tiger-text-secondary,#64748b)">
          演示模式每 15 秒刷新通知
        </div>
      )}
    </div>
  ) : null;

  return (
    <TigerNotificationBell
      items={recentItems}
      open={open}
      loading={loading}
      loadingText="正在加载通知..."
      emptyText="暂无通知"
      markAllReadText="全部已读"
      viewAllText="查看全部通知"
      onOpenChange={handleOpenChange}
      onItemClick={handleItemClick}
      onItemReadChange={handleItemReadChange}
      onMarkAllRead={handleMarkAllRead}
      onViewAll={handleViewAll}
      footer={footerContent}
      trigger={({ open: triggerOpen }) => (
        <button
          type="button"
          data-tour="notification-bell"
          aria-label="通知"
          className={`flex h-10 w-10 items-center justify-center rounded-lg text-(--tiger-text,#1f2937) transition-colors hover:bg-(--tiger-bg-hover,#f1f5f9) ${triggerOpen ? 'bg-(--tiger-bg-hover,#f1f5f9)' : ''}`}
        >
          <Badge
            content={unreadCount}
            max={99}
            showZero={false}
            standalone={false}
            variant="danger"
          >
            <BellIcon size={20} />
          </Badge>
        </button>
      )}
    />
  );
}
