/** «Добавить в календарь»: Google Calendar (ссылка-шаблон) и .ics с сервера (Apple, Outlook, Android). */
import type { ClassDto } from '@yoga/shared';
import { API_URL } from '../api/client';
import { downloadFile, openExternal } from './telegram';

const STUDIO = import.meta.env.VITE_STUDIO_NAME ?? 'The Holy Yoga';
const gDate = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export const icsUrl = (classId: number) => `${API_URL}/api/calendar/class/${classId}.ics`;

export function googleCalendarUrl(cls: ClassDto): string {
  const start = new Date(cls.startsAt);
  const end = new Date(start.getTime() + cls.durationMin * 60_000);
  const name = cls.title ?? cls.style.name;
  const place = cls.place ? [cls.place.name, cls.place.address].filter(Boolean).join(', ') : (cls.location ?? '');
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${name} · ${STUDIO}`,
    dates: `${gDate(start)}/${gDate(end)}`,
    details: `${name} — ${cls.teacher.name}`,
    ...(place ? { location: place } : {}),
  });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

export const addToGoogle = (cls: ClassDto) => openExternal(googleCalendarUrl(cls));
export const downloadIcs = (cls: ClassDto) => downloadFile(icsUrl(cls.id), `yoga-class-${cls.id}.ics`);
