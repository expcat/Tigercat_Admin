import { useLayoutEffect, useRef } from 'react';
import { Button } from '@expcat/tigercat-react/Button';
import {
  Dropdown,
  DropdownItem,
  DropdownMenu,
} from '@expcat/tigercat-react/Dropdown';
import { MoreHorizontalIcon, XIcon } from './Icons';
import { TAGS_VIEW_HOME_KEY } from '../utils/tags-view';

interface TagsViewProps {
  getTitle: (key: string) => string;
  keys: string[];
  activeKey: string;
  onSelect: (key: string) => void;
  onClose: (key: string) => void;
  onCloseCurrent: () => void;
  onCloseOthers: () => void;
  onCloseAll: () => void;
}

export function TagsView({
  getTitle,
  keys,
  activeKey,
  onSelect,
  onClose,
  onCloseCurrent,
  onCloseOthers,
  onCloseAll,
}: TagsViewProps) {
  const tabListRef = useRef<HTMLDivElement>(null);
  const restoreTabFocus = useRef(false);
  useLayoutEffect(() => {
    const list = tabListRef.current;
    if (!list) return;
    const revealActiveTab = () => {
      const activeTab = list.querySelector<HTMLElement>('[data-active="true"]');
      activeTab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (activeTab && restoreTabFocus.current) {
        activeTab.focus();
        restoreTabFocus.current = false;
      }
    };
    revealActiveTab();
    const observer = new ResizeObserver(revealActiveTab);
    observer.observe(list);
    return () => observer.disconnect();
  }, [activeKey, keys]);

  const canCloseCurrent = activeKey !== TAGS_VIEW_HOME_KEY;
  const canCloseOthers = keys.some(
    (key) => key !== TAGS_VIEW_HOME_KEY && key !== activeKey,
  );
  const canCloseAll = keys.some((key) => key !== TAGS_VIEW_HOME_KEY);

  return (
    <div
      data-testid="shell-tags-view"
      className="p2-tags-view flex h-12 min-w-0 w-full shrink-0 items-center gap-1 border-b border-(--tiger-border,#e2e8f0)/30 bg-(--tiger-bg-card,#ffffff) px-3 py-1.5 md:px-6">
      <div
        ref={tabListRef}
        role="tablist"
        aria-label="已打开的页面"
        className="p2-tags-view-list flex h-full min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:thin]">
        {keys.map((key) => {
          const title = getTitle(key);
          const isActive = key === activeKey;
          const pinned = key === TAGS_VIEW_HOME_KEY;

          return (
            <span
              key={key}
              data-testid={`shell-tag-${key}`}
              data-active={isActive ? 'true' : 'false'}
              role="tab"
              tabIndex={0}
              aria-selected={isActive}
              title={title}
              className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[var(--tiger-radius-sm)] px-3 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--tiger-focus-ring) ${
                isActive
                  ? 'bg-(--tiger-outline-bg-hover) font-medium text-(--tiger-primary)'
                  : 'text-(--tiger-text-secondary) hover:bg-(--p2-hover-fill) hover:text-(--tiger-text)'
              }`}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('button')) {
                  return;
                }
                onSelect(key);
              }}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onSelect(key);
                }
              }}>
              {title}
              {!pinned ? (
                <button
                  type="button"
                  aria-label={`关闭${title}`}
                  className="inline-flex h-5 w-5 -me-1 shrink-0 cursor-pointer items-center justify-center rounded-[var(--tiger-radius-sm)] text-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--tiger-focus-ring)"
                  onClick={(event) => {
                    restoreTabFocus.current = event.currentTarget === document.activeElement;
                    event.preventDefault();
                    event.stopPropagation();
                    onClose(key);
                  }}>
                  <XIcon size={12} aria-hidden />
                </button>
              ) : null}
            </span>
          );
        })}
        <span className="inline-block w-1 shrink-0" aria-hidden="true" />
      </div>
      <Dropdown
        trigger="click"
        placement="bottom-end"
        showArrow={false}
        renderTrigger={() => (
          <Button
            variant="ghost"
            size="sm"
            aria-label="标签操作"
            data-testid="shell-tags-view-actions"
            className="h-8 w-8 !p-0 shrink-0">
            <MoreHorizontalIcon size={16} />
          </Button>
        )}>
        <DropdownMenu className="w-40 max-w-[calc(100vw-2rem)]">
          <DropdownItem disabled={!canCloseCurrent} onClick={onCloseCurrent}>
            关闭当前
          </DropdownItem>
          <DropdownItem disabled={!canCloseOthers} onClick={onCloseOthers}>
            关闭其他
          </DropdownItem>
          <DropdownItem disabled={!canCloseAll} onClick={onCloseAll}>
            关闭全部
          </DropdownItem>
        </DropdownMenu>
      </Dropdown>
    </div>
  );
}
