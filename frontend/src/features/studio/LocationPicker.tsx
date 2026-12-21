import type { LocationDto } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useCreateLocation, useLocations, useUpdateLocation } from '../../api/hooks';
import { inputCls, Toggle } from '../../components/ui/Form';
import { PinIcon, PlusIcon } from '../../components/ui/Icons';
import { useToast } from '../../components/ui/Toast';
import { spring } from '../../lib/motion';
import { haptic } from '../../lib/telegram';
import { useT } from '../../i18n/core';
import { studioMsgs } from './messages';

/**
 * Выбор локации из справочника + добавление новой прямо из формы занятия
 * (раскрывающаяся мини-форма: название, адрес, ссылка Google Maps, заметки).
 */
export function LocationPicker({ value, onChange, current }: { value: number | null; onChange: (id: number | null) => void; current?: LocationDto | null }) {
  const q = useLocations();
  const create = useCreateLocation();
  const toast = useToast();
  const t = useT(studioMsgs);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [mapsUrl, setMapsUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [outdoor, setOutdoor] = useState(false);
  const update = useUpdateLocation();

  // архивная локация уже выбранного занятия тоже должна быть видна
  const list = [...(q.data ?? [])];
  if (current && !list.some((l) => l.id === current.id)) list.push(current);

  const save = () => {
    if (name.trim().length < 2) {
      toast(t('locationNameRequired'), 'error');
      return;
    }
    create.mutate(
      { name: name.trim(), address: address.trim() || null, mapsUrl: mapsUrl.trim() || null, notes: notes.trim() || null, outdoor },
      {
        onSuccess: (loc) => {
          haptic.success();
          onChange(loc.id);
          setAdding(false);
          setName('');
          setAddress('');
          setMapsUrl('');
          setNotes('');
          setOutdoor(false);
        },
        onError: (e) => {
          haptic.error();
          toast(e.message, 'error');
        },
      },
    );
  };

  const selected = list.find((l) => l.id === value) ?? null;
  const setSelectedOutdoor = (v: boolean) => {
    if (!selected) return;
    const { name: n, address: a, mapsUrl: u, notes: no } = selected;
    update.mutate(
      { id: selected.id, input: { name: n, address: a, mapsUrl: u, notes: no, outdoor: v } },
      {
        onError: (e) => {
          haptic.error();
          toast(e.message, 'error');
        },
      },
    );
  };

  return (
    <div className="space-y-2">
      <div className="space-y-2">
        {list.map((l) => {
          const active = l.id === value;
          return (
            <motion.button
              key={l.id}
              type="button"
              layout
              whileTap={{ scale: 0.98 }}
              onClick={() => {
                haptic.select();
                onChange(active ? null : l.id);
              }}
              className={`relative flex w-full items-start gap-3 rounded-2xl p-3.5 text-start ring-1 transition-colors ${active ? 'neu-in bg-sage-soft ring-sage/40' : 'neu-sm bg-bg ring-transparent'}`}
            >
              <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full ${active ? 'bg-sage text-on-sage' : 'bg-card text-muted neu-in-sm'}`}>
                <PinIcon width={16} height={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  {l.name}
                  {l.outdoor && <span className="ms-1.5 text-sm" aria-hidden>🌤</span>}
                </span>
                {(l.address || l.notes) && (
                  <span className="mt-0.5 block text-xs leading-snug text-muted">{[l.address, l.notes].filter(Boolean).join(' · ')}</span>
                )}
              </span>
              {active && (
                <motion.span layoutId="location-check" transition={spring} className="mt-1.5 size-2.5 shrink-0 rounded-full bg-sage" />
              )}
            </motion.button>
          );
        })}
      </div>

      {selected && !adding && (
        <div>
          <Toggle checked={selected.outdoor} onChange={setSelectedOutdoor} label={t('outdoor')} />
          <p className="mt-1.5 px-1 text-xs leading-snug text-muted">{t('outdoorHint')}</p>
        </div>
      )}

      <AnimatePresence initial={false} mode="popLayout">
        {adding ? (
          <motion.div
            key="form"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="space-y-2 rounded-[24px] bg-sand/60 p-3.5">
              <p className="px-1 text-[11px] font-bold tracking-widest text-muted uppercase">{t('newLocation')}</p>
              <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Gordon Beach" className={inputCls} autoFocus />
              <input value={address} maxLength={160} onChange={(e) => setAddress(e.target.value)} placeholder={t('addressOptional')} className={inputCls} />
              <input
                value={mapsUrl}
                maxLength={500}
                inputMode="url"
                onChange={(e) => setMapsUrl(e.target.value)}
                placeholder={t('mapsOptional')}
                className={inputCls}
              />
              <textarea
                value={notes}
                maxLength={300}
                rows={2}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('locationNotesPlaceholder')}
                className={`${inputCls} resize-none`}
              />
              <Toggle checked={outdoor} onChange={setOutdoor} label={t('outdoor')} />
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setAdding(false)} className="flex-1 rounded-2xl bg-card py-3 text-sm font-bold text-muted neu-sm">
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  onClick={save}
                  disabled={create.isPending}
                  className="neu-sm flex-1 rounded-2xl bg-sage py-3 text-sm font-bold text-on-sage disabled:opacity-50"
                >
                  {t('saveLocation')}
                </button>
              </div>
            </div>
          </motion.div>
        ) : (
          <motion.button
            key="add"
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              haptic.tap();
              setAdding(true);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line py-3 text-sm font-bold text-sage"
          >
            <PlusIcon width={16} height={16} /> {t('addLocation')}
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
