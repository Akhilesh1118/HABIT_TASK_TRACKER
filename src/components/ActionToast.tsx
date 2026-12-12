import React from 'react';
import { CheckCircle2, Info, AlertTriangle, RotateCcw, X } from 'lucide-react';

export interface ToastNotificationState {
  id: number;
  title?: string;
  message: string;
  tone?: 'success' | 'info' | 'warning' | 'error';
  undoLabel?: string;
  onUndo?: () => void;
}

interface ActionToastProps {
  toast: ToastNotificationState | null;
  onDismiss: () => void;
}

export const ActionToast: React.FC<ActionToastProps> = React.memo(({ toast, onDismiss }) => {
  if (!toast) return null;

  const tone = toast.tone || 'success';

  const iconWrapClass =
    tone === 'error'
      ? 'bg-rose-500/20 text-rose-400'
      : tone === 'warning'
      ? 'bg-amber-500/20 text-amber-400'
      : tone === 'info'
      ? 'bg-sky-500/20 text-sky-400'
      : 'bg-emerald-500/20 text-emerald-400';

  const borderClass =
    tone === 'error'
      ? 'border-rose-500/40'
      : tone === 'warning'
      ? 'border-amber-500/40'
      : tone === 'info'
      ? 'border-sky-500/40'
      : 'border-emerald-500/40';

  const titleClass =
    tone === 'error'
      ? 'text-rose-300'
      : tone === 'warning'
      ? 'text-amber-300'
      : tone === 'info'
      ? 'text-sky-300'
      : 'text-emerald-300';

  return (
    <aside
      role="status"
      aria-live="polite"
      className={`fixed bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:bottom-5 left-3 right-3 sm:left-auto sm:right-5 z-[90] flex items-center gap-3 bg-stone-900/95 text-stone-100 border ${borderClass} px-3.5 sm:px-4 py-3 rounded-2xl shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-4 duration-150 sm:max-w-md`}
    >
      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${iconWrapClass}`} aria-hidden="true">
        {tone === 'warning' || tone === 'error' ? (
          <AlertTriangle className="w-4 h-4" />
        ) : tone === 'info' ? (
          <Info className="w-4 h-4" />
        ) : (
          <CheckCircle2 className="w-4 h-4" />
        )}
      </div>

      <div className="min-w-0 flex-1 text-xs">
        {toast.title && <div className={`font-semibold ${titleClass}`}>{toast.title}</div>}
        <div className="text-stone-200 leading-snug">{toast.message}</div>
      </div>

      {toast.onUndo && (
        <button
          type="button"
          onClick={() => {
            toast.onUndo?.();
            onDismiss();
          }}
          className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{toast.undoLabel || 'Undo'}</span>
        </button>
      )}

      <button
        type="button"
        onClick={onDismiss}
        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-200 hover:bg-white/10 transition-colors cursor-pointer shrink-0"
        aria-label="Dismiss notification"
      >
        <X className="w-4 h-4" />
      </button>
    </aside>
  );
});
