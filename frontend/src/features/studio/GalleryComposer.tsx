import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useShareGallery } from '../../api/hooks';
import { CameraIcon, CloseIcon } from '../../components/ui/Icons';
import { inputCls } from '../../components/ui/Form';
import { useToast } from '../../components/ui/Toast';
import { useT } from '../../i18n/core';
import { prepareImage } from '../../lib/image';
import { haptic } from '../../lib/telegram';
import { studioMsgs } from './messages';

const MAX = 5;

interface Picked {
  blob: Blob;
  url: string;
}

/** Фото с занятия → альбом в тему Gallery (1–5 фото и необязательная подпись). */
export function GalleryComposer({ classId, onDone }: { classId: number; onDone: () => void }) {
  const t = useT(studioMsgs);
  const toast = useToast();
  const share = useShareGallery(classId);
  const fileRef = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [note, setNote] = useState('');
  const [processing, setProcessing] = useState(false);

  // освободить превью при закрытии
  const urls = useRef<string[]>([]);
  urls.current = photos.map((p) => p.url);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const onFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    const room = MAX - photos.length;
    if (files.length > room) toast(t('galleryMax'), 'error');
    setProcessing(true);
    try {
      const next: Picked[] = [];
      for (const f of files.slice(0, Math.max(0, room))) {
        const blob = await prepareImage(f);
        next.push({ blob, url: URL.createObjectURL(blob) });
      }
      setPhotos((cur) => [...cur, ...next]);
      haptic.soft();
    } finally {
      setProcessing(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const remove = (i: number) => {
    haptic.select();
    setPhotos((cur) => {
      URL.revokeObjectURL(cur[i]!.url);
      return cur.filter((_, j) => j !== i);
    });
  };

  const submit = () => {
    if (!photos.length) return;
    share.mutate(
      { photos: photos.map((p) => p.blob), note },
      {
        onSuccess: () => {
          haptic.success();
          toast(t('galleryPosted'), 'success');
          onDone();
        },
        onError: (e) => {
          haptic.error();
          toast(e.message, 'error');
        },
      },
    );
  };

  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="space-y-3 rounded-[24px] bg-card p-4 neu-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold">{t('sharePhotos')}</span>
        <button type="button" onClick={onDone} aria-label={t('closeComposer')} className="text-muted">
          <CloseIcon width={18} height={18} />
        </button>
      </div>
      <p className="text-xs text-muted">{t('galleryHelp')}</p>

      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
      <div className="grid grid-cols-3 gap-2">
        <AnimatePresence initial={false}>
          {photos.map((p, i) => (
            <motion.div
              key={p.url}
              layout
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="relative aspect-square overflow-hidden rounded-2xl bg-bg"
            >
              <img src={p.url} alt="" className="size-full object-cover" />
              <button
                type="button"
                onClick={() => remove(i)}
                aria-label={t('removePhoto')}
                className="absolute end-1.5 top-1.5 flex size-7 items-center justify-center rounded-full bg-black/55 text-white"
              >
                <CloseIcon width={14} height={14} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
        {photos.length < MAX && (
          <button
            type="button"
            disabled={processing}
            onClick={() => fileRef.current?.click()}
            className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-line bg-bg text-muted disabled:opacity-60"
          >
            {processing ? (
              <span className="size-6 animate-spin rounded-full border-2 border-clay/30 border-t-clay" />
            ) : (
              <CameraIcon width={22} height={22} />
            )}
            <span className="text-[11px] font-semibold">
              {t('galleryAdd')} · {photos.length}/{MAX}
            </span>
          </button>
        )}
      </div>

      <label className="block space-y-1.5">
        <span className="text-xs font-semibold text-muted">{t('galleryNote')}</span>
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={t('galleryNotePlaceholder')} className={inputCls} />
      </label>
      <p className="text-[11px] text-muted">{t('galleryConsent')}</p>

      <button
        type="button"
        disabled={!photos.length || processing || share.isPending}
        onClick={submit}
        className="w-full rounded-2xl bg-sage py-3 text-sm font-bold text-on-sage disabled:opacity-50"
      >
        {share.isPending ? '…' : t('galleryPost')}
      </button>
    </motion.div>
  );
}
