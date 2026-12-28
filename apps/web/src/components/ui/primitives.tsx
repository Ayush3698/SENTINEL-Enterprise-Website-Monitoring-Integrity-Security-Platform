import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { Loader2, AlertCircle, Inbox } from 'lucide-react';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[15px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent-blue disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-accent-blue text-white hover:bg-accent-blue-hover border border-transparent',
        secondary: 'bg-hover text-ink border border-line-strong hover:bg-[#232833]',
        outline: 'border border-line-strong bg-transparent text-ink-secondary hover:bg-hover hover:text-ink',
        ghost: 'text-ink-secondary hover:bg-hover hover:text-ink border border-transparent',
        destructive: 'bg-[#E5534B] text-white hover:bg-[#CF463F] border border-transparent',
        warning: 'bg-[#D29922] text-[#0D0F13] hover:bg-[#C08A1C] font-semibold border border-transparent',
      },
      size: {
        sm: 'h-7 px-2.5 text-sm',
        default: 'h-8 px-3.5',
        lg: 'h-9 px-4 text-base',
        icon: 'h-8 w-8',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, loading, children, disabled, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  )
);
Button.displayName = 'Button';

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('bg-surface border border-line rounded-lg', className)} {...props} />;
}

export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col space-y-1 px-4 pt-4 pb-2.5', className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-[15px] font-semibold tracking-tight text-ink', className)} {...props} />;
}

export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm text-ink-muted', className)} {...props} />;
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-4 pb-4 pt-1.5', className)} {...props} />;
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'flex h-8 w-full rounded-md border border-line-strong bg-input-bg px-3 py-1 text-[15px] text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:border-accent-blue disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        'flex min-h-[80px] w-full rounded-md border border-line-strong bg-input-bg px-3 py-2 text-[15px] text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:border-accent-blue disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
);
Textarea.displayName = 'Textarea';

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <select
      ref={ref}
      className={cn(
        'flex h-8 w-full rounded-md border border-line-strong bg-input-bg px-2.5 py-1 text-[15px] text-ink focus-visible:outline-none focus-visible:border-accent-blue disabled:opacity-50',
        className
      )}
      {...props}
    >
      {children}
    </select>
  )
);
Select.displayName = 'Select';

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-sm font-medium text-ink-secondary', className)} {...props} />;
}

export function Badge({
  className,
  variant = 'default',
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  variant?: 'default' | 'teal' | 'orange' | 'red' | 'amber' | 'sky' | 'slate' | 'ok' | 'warn' | 'crit' | 'accent';
}) {
  const styles: Record<string, string> = {
    default: 'bg-[rgba(139,148,158,0.10)] text-[#9AA4B2] border-line-strong',
    slate: 'bg-[rgba(139,148,158,0.10)] text-[#8B949E] border-line-strong',
    teal: 'bg-[rgba(63,185,121,0.10)] text-[#3FB979] border-[rgba(63,185,121,0.28)]',
    ok: 'bg-[rgba(63,185,121,0.10)] text-[#3FB979] border-[rgba(63,185,121,0.28)]',
    amber: 'bg-[rgba(210,153,34,0.10)] text-[#D29922] border-[rgba(210,153,34,0.28)]',
    orange: 'bg-[rgba(210,153,34,0.10)] text-[#D29922] border-[rgba(210,153,34,0.28)]',
    warn: 'bg-[rgba(210,153,34,0.10)] text-[#D29922] border-[rgba(210,153,34,0.28)]',
    red: 'bg-[rgba(229,83,75,0.10)] text-[#E5534B] border-[rgba(229,83,75,0.28)]',
    crit: 'bg-[rgba(229,83,75,0.10)] text-[#E5534B] border-[rgba(229,83,75,0.28)]',
    sky: 'bg-[rgba(76,130,251,0.10)] text-[#7FA6FA] border-[rgba(76,130,251,0.28)]',
    accent: 'bg-[rgba(76,130,251,0.10)] text-[#7FA6FA] border-[rgba(76,130,251,0.28)]',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[5px] border px-2 py-0.5 text-xs font-medium leading-4 whitespace-nowrap',
        styles[variant] ?? styles.default,
        className
      )}
      {...props}
    />
  );
}

export function PageHeader({
  title,
  description,
  actions,
  badge,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  badge?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-line-subtle mb-5">
      <div className="min-w-[260px] flex-1">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-xl sm:text-[22px] font-semibold tracking-tight text-ink">{title}</h1>
          {badge}
        </div>
        {description && <p className="text-[15px] text-ink-secondary mt-0.5">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  );
}

export function LoadingState({ label = 'Loading telemetry…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-ink-muted gap-2.5">
      <Loader2 className="h-5 w-5 animate-spin text-accent-blue" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card className="p-8 text-center border-[rgba(229,83,75,0.28)]">
      <AlertCircle className="h-6 w-6 text-crit mx-auto mb-2" />
      <p className="text-base font-medium text-ink">Unable to load data</p>
      <p className="text-sm text-ink-secondary mt-1 max-w-md mx-auto">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-4">
          Retry
        </Button>
      )}
    </Card>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon: Icon = Inbox,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center rounded-lg border border-dashed border-line-strong bg-chrome">
      <Icon className="h-7 w-7 text-ink-muted mb-2.5" />
      <p className="text-base font-medium text-ink">{title}</p>
      <p className="text-sm text-ink-secondary mt-1 max-w-sm">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function DemoDataBadge() {
  return (
    <Badge variant="warn" title="Includes development-only seeded demonstration records">
      DEMO DATA
    </Badge>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65">
      <div className={cn('w-full bg-surface border border-line rounded-lg max-h-[90vh] overflow-y-auto', maxWidth)}>
        <div className="flex items-start justify-between px-5 py-4 border-b border-line">
          <div>
            <h2 className="text-[17px] font-semibold text-ink">{title}</h2>
            {description && <p className="text-sm text-ink-secondary mt-1">{description}</p>}
          </div>
          <button
            onClick={onClose}
            className="text-ink-muted hover:text-ink text-sm h-7 w-7 flex items-center justify-center rounded-md hover:bg-hover"
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function TableWrapper({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full text-left text-[15px] border-collapse">{children}</table>
    </div>
  );
}

export function Th({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        'bg-chrome px-3.5 py-2 text-xs font-medium uppercase tracking-wider text-ink-muted border-b border-line whitespace-nowrap',
        className
      )}
      {...props}
    />
  );
}

export function Td({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-3.5 py-2.5 border-b border-line-subtle text-ink align-middle', className)} {...props} />;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  variant = 'destructive',
  loading = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: 'destructive' | 'warning' | 'default';
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <div className="space-y-4">
        <p className="text-[15px] text-ink-secondary leading-relaxed">{description}</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button type="button" variant={variant} size="sm" loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function PaginationBar({
  page,
  pageSize,
  total,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (nextPage: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 text-sm text-ink-muted">
      <span>
        Showing <strong className="text-ink tabular-nums">{start}</strong>–<strong className="text-ink tabular-nums">{end}</strong> of{' '}
        <strong className="text-ink tabular-nums">{total}</strong> records
      </span>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          Previous
        </Button>
        <span className="font-mono text-ink-secondary tabular-nums">
          Page {page} / {totalPages}
        </span>
        <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
