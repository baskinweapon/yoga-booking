import SDK from '@twa-dev/sdk';

/**
 * В production-сборке default-импорт CJS-пакета приходит обёрнутым (`__toESM(…, 1)`):
 * вместо WebApp — объект модуля { default: WebApp }. Разворачиваем, если нужно.
 */
const sdkModule = SDK as typeof SDK & { default?: typeof SDK };
export const WebApp: typeof SDK = sdkModule.default ?? SDK;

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

/** Внешняя ссылка (Google Maps и т.п.): в Telegram — WebApp.openLink, иначе новая вкладка. */
export function openExternal(url: string) {
  if (isTelegram) WebApp.openLink(url);
  else window.open(url, '_blank', 'noopener');
}

/** Поделиться ссылкой через выбор чата Telegram. */
export function shareLink(url: string, text: string) {
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  if (isTelegram) WebApp.openTelegramLink(share);
  else window.open(share, '_blank', 'noopener');
}

/** Google Maps: заданная ссылка или поиск по адресу / названию. */
export function mapsHref(place: { name: string; address: string | null; mapsUrl: string | null }): string {
  if (place.mapsUrl) return place.mapsUrl;
  const q = place.address ? `${place.name}, ${place.address}` : place.name;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

/**
 * Скачать файл: в Telegram ≥ 8.0 — системный диалог (WebApp.downloadFile),
 * иначе — открыть ссылку (iOS/Android сами предложат добавить .ics в календарь).
 */
export function downloadFile(url: string, fileName: string) {
  const tg = WebApp as unknown as { downloadFile?: (p: { url: string; file_name: string }) => void };
  if (atLeast('8.0') && typeof tg.downloadFile === 'function') {
    try {
      tg.downloadFile({ url, file_name: fileName });
      return;
    } catch {
      // старый клиент — откроем ссылку
    }
  }
  openExternal(url);
}

/** Ссылка, открывающая занятие / мероприятие прямо в Mini App (обрабатывается в App: start_param class_<id>). */
export function classShareUrl(appLink: string, classId: number): string {
  const sep = appLink.includes('?') ? '&' : '?';
  return `${appLink}${sep}startapp=class_${classId}`;
}

/** class_<id> из ссылки t.me/<bot>/<app>?startapp=… (или ?startapp= в обычном браузере) */
export function startClassId(): number | null {
  const fromTg = (WebApp.initDataUnsafe as { start_param?: string } | undefined)?.start_param;
  const p = fromTg ?? new URLSearchParams(location.search).get('startapp') ?? new URLSearchParams(location.search).get('tgWebAppStartParam');
  const m = p?.match(/^class_(\d+)$/);
  return m ? Number(m[1]) : null;
}
