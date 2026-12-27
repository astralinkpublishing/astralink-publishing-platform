import * as React from 'react';
import { MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

export interface ContextMenuProps {
  items: ContextMenuItem[];
  ariaLabel?: string;
  align?: 'left' | 'right';
  trigger?: React.ReactNode;
  className?: string;
}

export function ContextMenu({
  items,
  ariaLabel = 'More actions',
  align = 'right',
  trigger,
  className,
}: ContextMenuProps) {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const menuId = React.useId();

  React.useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={cn('ds-primitive relative inline-flex', className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'ds-focusable inline-flex size-9 items-center justify-center rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] text-[var(--ds-slate)]',
          'transition-colors duration-[var(--motion-fast)] hover:bg-[var(--ds-surface-hover)] hover:text-[var(--ds-text)]',
          open && 'border-[var(--ds-border-strong)] bg-[var(--ds-surface-hover)] text-[var(--ds-text)]',
        )}
      >
        {trigger ?? <MoreHorizontal className="size-4" aria-hidden="true" />}
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={ariaLabel}
          className={cn(
            'ds-toast-enter absolute top-full z-40 mt-1.5 min-w-[184px] rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-1 shadow-[var(--shadow-panel)]',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {items.map((item) => (
            <React.Fragment key={item.id}>
              {item.dividerBefore && (
                <div role="separator" className="my-1 h-px bg-[var(--ds-border-subtle)]" />
              )}
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
                className={cn(
                  'ds-focusable flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2.5 py-2 text-left text-[13px] font-medium transition-colors duration-[var(--motion-fast)]',
                  'disabled:cursor-not-allowed disabled:opacity-50',
                  item.destructive
                    ? 'text-[var(--ds-danger-text)] hover:bg-[var(--ds-danger-bg)]'
                    : 'text-[var(--ds-text)] hover:bg-[var(--ds-surface-hover)]',
                )}
              >
                {item.icon && (
                  <span className="inline-flex shrink-0 opacity-80" aria-hidden="true">
                    {item.icon}
                  </span>
                )}
                <span className="truncate">{item.label}</span>
              </button>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
