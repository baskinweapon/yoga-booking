import type { LocationDto } from '@yoga/shared';
import { asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { locations, type Location } from '../db/schema.js';
import { AppError, notFound, validation } from '../lib/errors.js';
import type { Actor } from '../middleware/auth.js';

export interface LocationFields {
  name: string;
  address: string | null;
  mapsUrl: string | null;
  notes: string | null;
  outdoor: boolean;
}

export const toLocationDto = (l: Location): LocationDto => ({
  id: l.id,
  name: l.name,
  address: l.address,
  mapsUrl: l.mapsUrl,
  notes: l.notes,
  outdoor: l.outdoor,
  isActive: l.isActive,
});

/** Ссылка на Google Maps: заданная вручную или поиск по адресу / названию. */
export function mapsHref(l: Pick<Location, 'name' | 'address' | 'mapsUrl'>): string {
  if (l.mapsUrl) return l.mapsUrl;
  const q = l.address ? `${l.name}, ${l.address}` : l.name;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function listLocations(includeArchived = false): LocationDto[] {
  const q = db.select().from(locations);
  return (includeArchived ? q : q.where(eq(locations.isActive, true)))
    .orderBy(desc(locations.isActive), asc(locations.name))
    .all()
    .map(toLocationDto);
}

export function getLocation(id: number): Location {
  const row = db.select().from(locations).where(eq(locations.id, id)).get();
  if (!row) throw notFound('Location not found');
  return row;
}

export function createLocation(input: LocationFields, actor: Actor): LocationDto {
  const dup = db.select().from(locations).all().find((l) => l.isActive && l.name.toLowerCase() === input.name.toLowerCase());
  if (dup) throw validation(`“${dup.name}” is already in the list`);
  return toLocationDto(db.insert(locations).values({ ...input, createdBy: actor.id }).returning().get());
}

function assertCanEdit(l: Location, actor: Actor) {
  if (actor.role !== 'admin' && l.createdBy !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'Only the studio admin or the teacher who added this location can change it.');
  }
}

export function updateLocation(id: number, input: LocationFields, actor: Actor): LocationDto {
  assertCanEdit(getLocation(id), actor);
  return toLocationDto(db.update(locations).set(input).where(eq(locations.id, id)).returning().get()!);
}

/** Архивируем, а не удаляем: прошлые занятия продолжают показывать своё место. */
export function setLocationActive(id: number, isActive: boolean, actor: Actor): LocationDto {
  assertCanEdit(getLocation(id), actor);
  return toLocationDto(db.update(locations).set({ isActive }).where(eq(locations.id, id)).returning().get()!);
}
