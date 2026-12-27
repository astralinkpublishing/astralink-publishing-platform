import * as React from 'react';
import {
  Dialog as UiDialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export interface DialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg';
  className?: string;
}

const widthClasses = {
  sm: 'sm:max-w-[420px]',
  md: 'sm:max-w-[560px]',
  lg: 'sm:max-w-[720px]',
};

export function Dialog({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  children,
  footer,
  maxWidth = 'md',
  className,
}: DialogProps) {
  return (
    <UiDialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger render={trigger as React.ReactElement} />}
      <DialogContent
        className={cn(
          'ds-primitive flex max-h-[min(88dvh,780px)] flex-col overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 sm:p-6 text-[var(--ds-text)] shadow-[var(--shadow-dialog)] ring-0',
          'duration-[var(--motion-panel)] ease-[var(--ease-standard)]',
          widthClasses[maxWidth],
          className,
        )}
      >
        <DialogHeader className="shrink-0 gap-1.5 pr-8">
          <DialogTitle className="text-[18px] font-bold tracking-[-0.02em] text-[var(--ds-text)]">
            {title}
          </DialogTitle>
          {description && (
            <DialogDescription className="text-[13px] leading-relaxed text-[var(--ds-slate)]">
              {description}
            </DialogDescription>
          )}
        </DialogHeader>
        <div className="ds-scroll-thin min-w-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">
          {children}
        </div>
        {footer && (
          <DialogFooter className="-mx-4 -mb-4 sm:-mx-6 sm:-mb-6 mt-2 flex shrink-0 flex-col-reverse gap-2 rounded-b-[var(--radius-panel)] border-t border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)] px-4 py-4 sm:px-6 sm:flex-row sm:justify-end">
            {footer}
          </DialogFooter>
        )}
      </DialogContent>
    </UiDialog>
  );
}

export { DialogClose };
