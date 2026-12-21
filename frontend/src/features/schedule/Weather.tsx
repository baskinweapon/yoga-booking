/** Погода для занятий под открытым небом: значок в карточке и подробности в раскрытой карточке. */
import type { ClassWeatherDto } from '@yoga/shared';
import { useT } from '../../i18n/core';
import { scheduleMsgs } from './messages';

/** Значок погоды по коду WMO (Open-Meteo) */
export function weatherEmoji(code: number): string {
  if (code >= 95) return '⛈️';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return '🌧️';
  if (code >= 71 && code <= 77) return '🌨️';
  if (code >= 45) return '🌫️';
  if (code === 3) return '☁️';
  if (code === 2) return '⛅';
  return '☀️';
}

/** Коротко, для свёрнутой карточки: «☀️ 22° · 🌅 16:40» или «🌧️ 22° · 70%» при плохом прогнозе */
export function WeatherChip({ w }: { w: ClassWeatherDto }) {
  return (
    <span
      dir="ltr"
      className={`mt-1.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold tabular-nums ${
        w.bad ? 'bg-clay-soft text-clay' : 'neu-in-sm bg-bg text-ink/80'
      }`}
    >
      <span aria-hidden>{weatherEmoji(w.code)}</span>
      {w.tempC}°
      {w.bad ? (
        <span>· 💧{w.rainPct}%</span>
      ) : (
        w.sunset && (
          <span className="text-muted">
            · <span aria-hidden>🌅</span> {w.sunset}
          </span>
        )
      )}
    </span>
  );
}

/** Подробно: температура, ветер, дождь, закат и что взять; если прогноз плохой — предупреждение. */
export function WeatherCard({ w, own }: { w: ClassWeatherDto; own: boolean }) {
  const t = useT(scheduleMsgs);
  return (
    <div className={`rounded-[20px] p-3.5 ${w.bad ? 'bg-clay-soft ring-1 ring-clay/30 ring-inset' : 'neu-in bg-bg'}`}>
      <p className="text-[11px] font-bold tracking-wide text-muted uppercase">{t('w_title')}</p>
      <div className="mt-2 flex items-center gap-3">
        <span className="text-[34px] leading-none" aria-hidden>
          {weatherEmoji(w.code)}
        </span>
        <span className="font-display text-[30px] leading-none font-medium tabular-nums">{w.tempC}°</span>
        <div className="ms-auto grid gap-0.5 text-end text-[12.5px] font-semibold text-ink/80">
          <span className={w.windKmh >= 35 ? 'text-clay' : ''}>{t('w_wind', { n: w.windKmh })}</span>
          <span className={w.rainPct >= 40 ? 'text-clay' : ''}>{t('w_rain', { n: w.rainPct })}</span>
          {w.sunset && <span>🌅 {t('w_sunset', { t: w.sunset })}</span>}
        </div>
      </div>
      <p className={`mt-3 text-[13px] leading-snug ${w.bad ? 'font-semibold text-clay' : 'text-ink/75'}`}>
        {w.bad ? (own ? t('w_badOwn') : t('w_bad')) : t('w_bring')}
      </p>
      <p className="mt-1.5 text-[10.5px] text-muted/80">{t('w_src')}</p>
    </div>
  );
}
