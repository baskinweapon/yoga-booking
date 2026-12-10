import WebApp from '@twa-dev/sdk';

export { WebApp };

/** Открыто ли приложение внутри Telegram (а не в обычном браузере). */
export const isTelegram =
  typeof WebApp?.initData === 'string' && WebApp.initData.length > 0 && typeof WebApp.isVersionAtLeast === 'function';

const atLeast = (v: string) => isTelegram && WebApp.isVersionAtLeast(v);

export const haptic = {
  tap() {
    if (atLeast('6.1')) WebApp.HapticFeedback.impactOccurred('light');
  },
  soft() {
    if (atLeast('6.1')) WebApp.HapticFeedback.impactOccurred('soft');
  },
  /** Запись на занятие — ощутимый, но мягкий отклик */
  medium() {
    if (atLeast('6.1')) WebApp.HapticFeedback.impactOccurred('medium');
  },
  select() {
    if (atLeast('6.1')) WebApp.HapticFeedback.selectionChanged();
  },
  success() {
    if (atLeast('6.1')) WebApp.HapticFeedback.notificationOccurred('success');
  },
  error() {
    if (atLeast('6.1')) WebApp.HapticFeedback.notificationOccurred('error');
  },
  warning() {
    if (atLeast('6.1')) WebApp.HapticFeedback.notificationOccurred('warning');
  },
};

export const cssVar = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function currentScheme(): 'light' | 'dark' {
  if (isTelegram) return WebApp.colorScheme;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme() {
  document.documentElement.dataset.theme = currentScheme();
  const bg = cssVar('--app-bg');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  if (atLeast('6.1')) {
    WebApp.setHeaderColor(bg as `#${string}`);
    WebApp.setBackgroundColor(bg as `#${string}`);
  }
  if (atLeast('7.10')) WebApp.setBottomBarColor(bg);
}

/** Вызывается один раз при старте. */
export function initTelegram() {
  applyTheme();
  if (isTelegram) {
    WebApp.ready();
    WebApp.expand();
    // Иначе свайп вниз по шторке занятия закрывает всё приложение.
    if (atLeast('7.7')) WebApp.disableVerticalSwipes();
    WebApp.onEvent('themeChanged', applyTheme);
  } else {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  }
}

export function confirmDialog(message: string): Promise<boolean> {
  if (atLeast('6.2')) {
    return new Promise((resolve) => WebApp.showConfirm(message, (ok) => resolve(ok)));
  }
  return Promise.resolve(window.confirm(message));
}

/** Попросить разрешение писать в личку (для подтверждений и напоминаний). */
export function requestWriteAccess(): Promise<boolean> {
  if (!atLeast('6.9')) return Promise.resolve(false);
  return new Promise((resolve) => WebApp.requestWriteAccess((granted) => resolve(granted)));
}

export function openTelegramProfile(username: string) {
  const url = `https://t.me/${username}`;
  if (isTelegram) WebApp.openTelegramLink(url);
  else window.open(url, '_blank', 'noopener');
}

export function telegramFirstName(): string | null {
  return isTelegram ? (WebApp.initDataUnsafe?.user?.first_name ?? null) : null;
}
