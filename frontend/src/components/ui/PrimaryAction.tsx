import { motion } from 'motion/react';
import { useMainButton, type MainButtonOptions } from '../../hooks/telegram-buttons';
import { isTelegram } from '../../lib/telegram';

/**
 * Главное действие экрана.
 * В Telegram — нативная MainButton внизу; в браузере — такая же по смыслу кнопка в потоке страницы.
 */
export function PrimaryAction(props: MainButtonOptions) {
  useMainButton(props);
  if (isTelegram || props.visible === false) return null;

  const { text, onClick, disabled, loading, tone = 'primary' } = props;
  return (
    <div className="shrink-0 border-t border-line/70 bg-card/90 px-5 pt-3 pb-[max(env(safe-area-inset-bottom),16px)] backdrop-blur">
      <motion.button
        type="button"
        whileTap={{ scale: 0.97 }}
        disabled={disabled || loading}
        onClick={onClick}
        className={[
          'flex h-[52px] w-full items-center justify-center rounded-2xl text-[15px] font-bold text-on-sage transition-opacity',
          tone === 'danger' ? 'bg-clay' : 'bg-sage',
          disabled ? 'opacity-45' : '',
        ].join(' ')}
      >
        {loading ? <span className="size-5 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : text}
      </motion.button>
    </div>
  );
}
