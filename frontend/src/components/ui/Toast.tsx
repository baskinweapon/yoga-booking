import { AnimatePresence, motion } from 'motion/react';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { spring } from '../../lib/motion';

type Tone = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  text: string;
  tone: Tone;
}

const ToastContext = createContext<(text: string, tone?: Tone) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const seq = useRef(0);

  const show = useCallback((text: string, tone: Tone = 'info') => {
    window.clearTimeout(timer.current);
    setToast({ id: ++seq.current, text, tone });
    timer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center px-4 pt-[max(env(safe-area-inset-top),12px)]">
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -24, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1, transition: spring }}
              exit={{ opacity: 0, y: -16, scale: 0.96, transition: { duration: 0.18 } }}
              className={[
                'flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold shadow-soft backdrop-blur-md',
                toast.tone === 'success' && 'bg-sage text-on-sage',
                toast.tone === 'error' && 'bg-clay text-white',
                toast.tone === 'info' && 'bg-elev/95 text-ink',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {toast.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
