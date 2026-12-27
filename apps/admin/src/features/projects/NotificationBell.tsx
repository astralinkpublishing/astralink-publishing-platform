import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, X } from 'lucide-react';
import type { BookProductionNotification } from './bookProductionModel';
import { formatShortDate } from './bookProductionModel';

interface NotificationBellProps {
  notifications: BookProductionNotification[];
  onSelect: (notification: BookProductionNotification) => void;
  onMarkAllRead?: () => void;
  earningsUpdate?: {label:string; open:()=>void};
  emptyLabel?: string;
}

export default function NotificationBell({
  notifications,
  onSelect,
  onMarkAllRead,
  earningsUpdate,
  emptyLabel = 'No notifications yet. Updates about drafts, covers, ISBNs, and publishing will appear here.',
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="book-notif-wrap">
      <button
        type="button"
        className="book-notif-trigger"
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <Bell className="size-4.5" aria-hidden="true" />
        <span className="book-notif-trigger__label">Updates</span>
        {unreadCount > 0 && (
          <span className="book-notif-trigger__count" aria-hidden="true">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="In-app notifications"
          className="book-notif-popover"
        >
          <div className="book-notif-popover__head">
            <div>
              <strong className="text-[15px] font-semibold text-[#242A30]">Notifications</strong>
              <p className="text-[13px] text-[#606B75]">
                {unreadCount > 0
                  ? `${unreadCount} unread update${unreadCount === 1 ? '' : 's'}`
                  : 'All caught up'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && onMarkAllRead && (
                <button
                  type="button"
                  className="text-link inline-flex items-center gap-1 text-[13px]"
                  onClick={onMarkAllRead}
                >
                  <CheckCheck className="size-3.5" aria-hidden="true" />
                  Mark all read
                </button>
              )}
              <button
                type="button"
                className="icon-button"
                aria-label="Close notifications"
                onClick={() => setOpen(false)}
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {earningsUpdate && <button type="button" className="block w-full border-b border-[var(--ds-border)] px-4 py-3 text-left text-sm font-medium text-[var(--ds-navy)]"
            onClick={()=>{setOpen(false);earningsUpdate.open();}}>{earningsUpdate.label} →</button>}
          {notifications.length === 0 ? (
            <p className="px-4 py-6 text-[14px] text-[#606B75]">{earningsUpdate ? 'No other updates.' : emptyLabel}</p>
          ) : (
            <ul className="book-notif-list">
              {notifications.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="book-notif-item"
                    data-unread={item.read ? 'false' : 'true'}
                    onClick={() => {
                      setOpen(false);
                      onSelect(item);
                    }}
                  >
                    <span className="book-notif-item__dot" aria-hidden="true" />
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block text-[14px] font-semibold text-[#242A30]">
                        {item.title}
                      </span>
                      <span className="mt-0.5 block text-[13px] text-[#606B75] leading-snug">
                        {item.message}
                      </span>
                      <span className="mt-1 block text-[12px] text-[#606B75]">
                        {item.bookTitle} · {formatShortDate(item.createdAt)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="book-notif-popover__foot">
            In-app workspace updates · Email alerts are not connected yet.
          </div>
        </div>
      )}
    </div>
  );
}
