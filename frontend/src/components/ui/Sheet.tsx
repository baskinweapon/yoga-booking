import { motion, useDragControls, type PanInfo } from 'motion/react';
import type { ReactNode } from 'react';
import { haptic } from '../../lib/telegram';

interface SheetProps {
  onClose: () => void;
  children: ReactNode;
  /** Фиксированная часть сверху (заголовок), за неё можно тянуть шторку вниз. */
  header?: ReactNode;
  /** Нижний слот (кнопка в браузере вне Telegram) */
  footer?: ReactNode;
  depth?: number;
}

/**
 * Нижняя шторка в стиле iOS: пружинное появление, свайп вниз за «ручку» закрывает.
 * Контент внутри скроллится независимо (dragListener=false, тянем только за шапку).
 */
export function Sheet({ onClose, children, header, footer, depth = 0 }: SheetProps) {
  const controls = useDragControls();

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 110 || info.velocity.y > 600) {
      haptic.soft();
      onClose();
    }
  };

  return (
    <div className="fixed inset-0" style={{ zIndex: 40 + depth * 2 }}>
      <motion.div
        className="absolute inset-0 bg-[rgb(20_24_18/0.45)]"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
      />
      <motion.div
        role="dialog"
        aria-modal="true"
        className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[92dvh] max-w-md flex-col rounded-t-[28px] bg-card shadow-soft will-change-transform"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 340, damping: 36 }}
        drag="y"
        dragControls={controls}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.04, bottom: 0.6 }}
        onDragEnd={onDragEnd}
      >
        <div
          className="shrink-0 cursor-grab touch-none px-5 pt-2.5 active:cursor-grabbing"
          onPointerDown={(e) => controls.start(e)}
        >
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line" />
          {header}
        </div>
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(env(safe-area-inset-bottom),20px)]">
          {children}
        </div>
        {footer}
      </motion.div>
    </div>
  );
}
