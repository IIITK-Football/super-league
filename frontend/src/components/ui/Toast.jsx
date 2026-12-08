/* eslint-disable react/prop-types -- this codebase does not use prop-types */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { noticeClass } from './controls';

const ToastContext = createContext(null);
const DISPLAY_MS = 4000;
const SWIPE_PX = 45;

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const swipe = useRef(null);
  const nextId = useRef(0);
  const show = useCallback((message) => setToast({ message, id: ++nextId.current }), []);
  const dismiss = useCallback((shown) => setToast((current) => current === shown ? null : current), []);

  useEffect(() => {
    if (!toast) return undefined;
    let remaining = DISPLAY_MS;
    let started = 0;
    let timer = null;
    const updateTimer = () => {
      if (document.hidden && timer !== null) {
        clearTimeout(timer);
        timer = null;
        remaining -= performance.now() - started;
      } else if (!document.hidden && timer === null) {
        started = performance.now();
        timer = setTimeout(() => dismiss(toast), remaining);
      }
    };
    updateTimer();
    document.addEventListener('visibilitychange', updateTimer);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', updateTimer);
    };
  }, [toast, dismiss]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div role="status" aria-atomic="true" className="pointer-events-none fixed inset-x-0 bottom-[calc(16px+env(safe-area-inset-bottom))] z-(--z-sheet) grid justify-items-center pl-[max(16px,env(safe-area-inset-left))] pr-[max(16px,env(safe-area-inset-right))]">
        {toast && (
          <p key={toast.id} className={`${noticeClass} pointer-events-auto max-w-md touch-none bg-surface-card shadow-(--elevation-2)`}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              swipe.current = { toast, id: event.pointerId, y: event.clientY };
              event.currentTarget.setPointerCapture?.(event.pointerId);
            }}
            onPointerUp={(event) => {
              const start = swipe.current;
              if (start?.id !== event.pointerId) return;
              swipe.current = null;
              if (event.clientY - start.y >= SWIPE_PX) dismiss(start.toast);
            }}
            onPointerCancel={() => { swipe.current = null; }}>
            {toast.message}
          </p>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
