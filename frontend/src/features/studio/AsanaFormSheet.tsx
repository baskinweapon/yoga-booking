import type { AsanaLevel } from '@yoga/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useCreateAsana } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { CameraIcon, CloseIcon } from '../../components/ui/Icons';
import { Field, inputCls, Segmented, Toggle } from '../../components/ui/Form';
import { PrimaryAction } from '../../components/ui/PrimaryAction';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/Toast';
import { prepareImage } from '../../lib/image';
import { haptic } from '../../lib/telegram';
import { useT } from '../../i18n/core';
import { studioMsgs } from './messages';

/**
 * «Publish to Asana Lab»: фото с телефона (камера или галерея) → сжатие до 1600px →
 * multipart на бэкенд → каталог + пост в топик Asana Lab группы.
 */
export function AsanaFormSheet({ depth, isTop }: { depth: number; isTop: boolean }) {
  const { back } = useNav();
  const toast = useToast();
  const create = useCreateAsana();
  const t = useT(studioMsgs);
  const LEVELS: { value: AsanaLevel; label: string }[] = [
    { value: 'beginner', label: t('levelBeginner') },
    { value: 'intermediate', label: t('levelIntermediate') },
    { value: 'advanced', label: t('levelAdvanced') },
  ];
  const fileRef = useRef<HTMLInputElement>(null);

  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [nameEn, setNameEn] = useState('');
  const [nameSanskrit, setNameSanskrit] = useState('');
  const [description, setDescription] = useState('');
  const [tips, setTips] = useState('');
  const [level, setLevel] = useState<AsanaLevel>('beginner');
  const [publish, setPublish] = useState(true);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast(t('choosePhoto'), 'error');
      return;
    }
    setProcessing(true);
    try {
      const blob = await prepareImage(file);
      setPhoto(blob);
      setPreview(URL.createObjectURL(blob));
      haptic.soft();
    } finally {
      setProcessing(false);
    }
  };

  const tipList = tips
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  const valid = nameEn.trim().length > 0 && nameSanskrit.trim().length > 0 && description.trim().length > 0;

  const submit = () => {
    if (!valid) {
      haptic.error();
      toast(t('asanaRequired'), 'error');
      return;
    }
    create.mutate(
      { nameEn: nameEn.trim(), nameSanskrit: nameSanskrit.trim(), description: description.trim(), alignmentTips: tipList, level, photo, publish },
      {
        onSuccess: (r) => {
          haptic.success();
          if (!publish) toast(t('savedToLab'), 'success');
          else if (r.posted) toast(t('publishedToLab'), 'success');
          else toast(t('savedNotPosted', { reason: r.postError ?? t('groupNotConnected') }), 'error');
          back();
        },
        onError: (e) => {
          haptic.error();
          toast(e.message, 'error');
        },
      },
    );
  };

  return (
    <Sheet
      onClose={back}
      depth={depth}
      header={
        <div className="pb-4">
          <p className="text-[11px] font-bold tracking-widest text-muted uppercase">Asana Lab</p>
          <h2 className="mt-1 font-display text-2xl font-medium">{t('publishPose')}</h2>
        </div>
      }
      footer={isTop ? <PrimaryAction text={publish ? t('publishAsana') : t('saveToCatalog')} onClick={submit} loading={create.isPending} disabled={!valid || processing} /> : undefined}
    >
      <div className="space-y-5 pb-6">
        {/* фото */}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <AnimatePresence mode="wait" initial={false}>
          {preview ? (
            <motion.div
              key="preview"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="relative overflow-hidden rounded-[24px] shadow-soft"
            >
              <img src={preview} alt={t('posePreview')} className="aspect-[4/3] w-full object-cover" />
              <div className="absolute inset-x-0 bottom-0 flex justify-between gap-2 bg-gradient-to-t from-black/50 to-transparent p-3 pt-10">
                <button type="button" onClick={() => fileRef.current?.click()} className="glass rounded-full px-4 py-2 text-xs font-bold text-ink">
                  {t('replacePhoto')}
                </button>
                <button
                  type="button"
                  aria-label={t('removePhoto')}
                  onClick={() => {
                    setPhoto(null);
                    setPreview(null);
                  }}
                  className="glass flex size-9 items-center justify-center rounded-full text-ink"
                >
                  <CloseIcon width={16} height={16} />
                </button>
              </div>
            </motion.div>
          ) : (
            <motion.button
              key="pick"
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => fileRef.current?.click()}
              disabled={processing}
              className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 rounded-[24px] border-2 border-dashed border-line bg-bg text-muted"
            >
              <span className="flex size-14 items-center justify-center rounded-full bg-clay-soft text-clay">
                {processing ? <span className="size-6 animate-spin rounded-full border-2 border-clay/30 border-t-clay" /> : <CameraIcon width={26} height={26} />}
              </span>
              <span className="text-sm font-semibold text-ink">{processing ? t('preparingPhoto') : t('addPhoto')}</span>
              <span className="text-xs">{t('addPhotoHelp')}</span>
            </motion.button>
          )}
        </AnimatePresence>

        <Field label={t('poseName')}>
          <input value={nameEn} maxLength={80} onChange={(e) => setNameEn(e.target.value)} placeholder="Tree Pose" className={inputCls} />
        </Field>
        <Field label={t('sanskritName')}>
          <input value={nameSanskrit} maxLength={80} onChange={(e) => setNameSanskrit(e.target.value)} placeholder="Vrksasana" className={`${inputCls} font-display italic`} />
        </Field>
        <Field label={t('level')}>
          <Segmented group="asana-level-form" options={LEVELS} value={level} onChange={setLevel} />
        </Field>
        <Field label={t('description')}>
          <textarea
            value={description}
            maxLength={1500}
            rows={4}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('poseDescriptionPlaceholder')}
            className={`${inputCls} resize-none`}
          />
        </Field>
        <Field label={t('alignmentTips')} hint={tipList.length ? t('tipsCount', { n: tipList.length }) : t('onePerLine')}>
          <textarea
            value={tips}
            rows={4}
            onChange={(e) => setTips(e.target.value)}
            placeholder={t('tipsPlaceholder')}
            className={`${inputCls} resize-none`}
          />
        </Field>

        <Toggle checked={publish} onChange={setPublish} label={t('postToTopic')} />
      </div>
    </Sheet>
  );
}
