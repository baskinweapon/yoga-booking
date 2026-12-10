import { useEffect, useRef } from 'react';
import { cssVar, isTelegram, WebApp } from '../lib/telegram';

export interface MainButtonOptions {
  text: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  tone?: 'primary' | 'danger';
  visible?: boolean;
}

/**
 * Нативная MainButton Telegram. Вне Telegram ничего не делает —
 * для браузера компонент <PrimaryAction> рисует обычную кнопку.
 */
export function useMainButton(opts: MainButtonOptions) {
  const handler = useRef(opts.onClick);
  handler.current = opts.onClick;

  useEffect(() => {
    if (!isTelegram) return;
    const onClick = () => handler.current();
    WebApp.MainButton.onClick(onClick);
    return () => {
      WebApp.MainButton.offClick(onClick);
      WebApp.MainButton.hideProgress();
      WebApp.MainButton.hide();
    };
  }, []);

  const { text, disabled = false, loading = false, tone = 'primary', visible = true } = opts;
  useEffect(() => {
    if (!isTelegram) return;
    const mb = WebApp.MainButton;
    mb.setParams({
      text,
      color: (tone === 'danger' ? cssVar('--app-clay') : cssVar('--app-sage')) as `#${string}`,
      text_color: '#ffffff',
      is_active: !disabled && !loading,
      is_visible: visible,
    });
    if (loading) mb.showProgress(true);
    else mb.hideProgress();
  }, [text, disabled, loading, tone, visible]);
}

/** Нативная кнопка «Назад» в шапке Telegram, пока компонент смонтирован. */
export function useBackButton(onBack: (() => void) | null) {
  const handler = useRef(onBack);
  handler.current = onBack;
  const active = onBack !== null;

  useEffect(() => {
    if (!isTelegram || !active || !WebApp.isVersionAtLeast('6.1')) return;
    const cb = () => handler.current?.();
    WebApp.BackButton.onClick(cb);
    WebApp.BackButton.show();
    return () => {
      WebApp.BackButton.offClick(cb);
      WebApp.BackButton.hide();
    };
  }, [active]);
}
