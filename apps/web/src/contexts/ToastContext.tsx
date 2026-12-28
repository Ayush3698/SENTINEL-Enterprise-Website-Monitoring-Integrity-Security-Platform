import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

type ToastVariant = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  toast: (title: string, opts?: { description?: string; variant?: ToastVariant }) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((title: string, opts?: { description?: string; variant?: ToastVariant }) => {
    const id = `${Date.now()}-${Math.random()}`;
    const variant = opts?.variant ?? 'info';
    setItems((prev) => [...prev.slice(-4), { id, title, description: opts?.description, variant }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismiss = (id: string) => setItems((prev) => prev.filter((i) => i.id !== id));

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0">
        {items.map((item) => (
          <div
            key={item.id}
            className={cn(
              'pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-surface p-3 text-ink transition-all',
              item.variant === 'success' && 'border-[rgba(63,185,121,0.35)]',
              item.variant === 'error' && 'border-[rgba(229,83,75,0.35)]',
              item.variant === 'warning' && 'border-[rgba(210,153,34,0.35)]',
              item.variant === 'info' && 'border-line-strong'
            )}
          >
            {item.variant === 'success' && <CheckCircle2 className="h-4 w-4 text-ok mt-0.5 shrink-0" />}
            {item.variant === 'error' && <XCircle className="h-4 w-4 text-crit mt-0.5 shrink-0" />}
            {item.variant === 'warning' && <AlertTriangle className="h-4 w-4 text-warn mt-0.5 shrink-0" />}
            {item.variant === 'info' && <Info className="h-4 w-4 text-accent-blue mt-0.5 shrink-0" />}
            <div className="flex-1 min-w-0">
              <p className="text-[15px] font-medium text-ink">{item.title}</p>
              {item.description && <p className="text-sm text-ink-secondary mt-0.5 break-words">{item.description}</p>}
            </div>
            <button onClick={() => dismiss(item.id)} className="text-ink-muted hover:text-ink" aria-label="Dismiss notification">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
