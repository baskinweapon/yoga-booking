/** Значок погоды по коду WMO (Open-Meteo). */
export function weatherEmoji(code: number): string {
  if (code >= 95) return '⛈️';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return '🌧️';
  if (code >= 71 && code <= 77) return '🌨️';
  if (code >= 45) return '🌫️';
  if (code === 3) return '☁️';
  if (code === 2) return '⛅';
  return '☀️';
}
