import type { Lang, MeDto, TeacherNotify, TeacherProfileEditDto } from '@yoga/shared';
import { useRef, useState } from 'react';
import { useSaveTeacherProfile, useTeacherEdit, useUploadTeacherPhoto } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { Avatar } from '../../components/Avatar';
import { CardSkeleton, EmptyState } from '../../components/EmptyState';
import { CameraIcon } from '../../components/ui/Icons';
import { Field, inputCls, Segmented, Toggle } from '../../components/ui/Form';
import { PrimaryAction } from '../../components/ui/PrimaryAction';
import { Sheet } from '../../components/ui/Sheet';
import { useToast } from '../../components/ui/Toast';
import { LANG_NATIVE, LANGS, useT } from '../../i18n/core';
import { prepareImage } from '../../lib/image';
import { haptic } from '../../lib/telegram';
import { teacherMsgs } from './messages';

/** Teacher Studio: учитель правит свою карточку (admin — любую). */
export function TeacherEditSheet({ teacherId, me, depth, isTop }: { teacherId: number; me: MeDto; depth: number; isTop: boolean }) {
  const { back } = useNav();
  const t = useT(teacherMsgs);
  const q = useTeacherEdit(teacherId);
  const own = me.teacherId === teacherId;

  const header = (
    <div className="pb-4">
      <p className="text-[11px] font-bold tracking-widest text-muted uppercase">{t('editKicker')}</p>
      <h2 className="mt-1 font-display text-2xl font-medium">{own ? t('editTitle') : t('editTitleOther')}</h2>
    </div>
  );

  if (q.isPending || q.isError) {
    return (
      <Sheet onClose={back} depth={depth} header={header}>
        <div className="pb-6">{q.isError ? <EmptyState title={t('loadError')} text={q.error.message} /> : <CardSkeleton />}</div>
      </Sheet>
    );
  }
  return <Form key={q.data.id} initial={q.data} depth={depth} isTop={isTop} header={header} />;
}

function Form({ initial, depth, isTop, header }: { initial: TeacherProfileEditDto; depth: number; isTop: boolean; header: React.ReactNode }) {
  const { back } = useNav();
  const t = useT(teacherMsgs);
  const toast = useToast();
  const save = useSaveTeacherProfile(initial.id);
  const upload = useUploadTeacherPhoto(initial.id);
  const fileRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(initial.name);
  const [tagline, setTagline] = useState(initial.tagline ?? '');
  const [bio, setBio] = useState(initial.bio ?? '');
  const [langs, setLangs] = useState<Lang[]>(initial.languages);
  const [since, setSince] = useState(initial.teachingSince ? String(initial.teachingSince) : '');
  const [certs, setCerts] = useState(initial.certifications.join('\n'));
  const [instagram, setInstagram] = useState(initial.instagram ?? '');
  const [payment, setPayment] = useState(initial.paymentNote ?? '');
  const [photoUrl, setPhotoUrl] = useState(initial.photoUrl);
  const [notify, setNotify] = useState<TeacherNotify>(initial.notifyBookings);
  const [digest, setDigest] = useState(initial.dailyDigest);

  const year = since.trim() ? Number(since.trim()) : null;
  const yearOk = year === null || (Number.isInteger(year) && year >= 1960 && year <= new Date().getFullYear());

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast(t('choosePhoto'), 'error');
      return;
    }
    const blob = await prepareImage(file);
    upload.mutate(blob, {
      onSuccess: (dto) => {
        haptic.success();
        setPhotoUrl(dto.photoUrl);
        toast(t('photoUpdated'), 'success');
      },
      onError: (e) => {
        haptic.error();
        toast(e.message, 'error');
      },
    });
  };

  const submit = () => {
    if (name.trim().length < 2) {
      haptic.error();
      toast(t('nameRequired'), 'error');
      return;
    }
    if (!yearOk) {
      haptic.error();
      toast(t('yearInvalid'), 'error');
      return;
    }
    save.mutate(
      {
        name: name.trim(),
        tagline: tagline.trim() || null,
        bio: bio.trim() || null,
        languages: langs,
        teachingSince: year,
        certifications: certs
          .split('\n')
          .map((c) => c.replace(/^\s*[-•*]\s*/, '').trim())
          .filter(Boolean),
        instagram: instagram.trim() || null,
        paymentNote: payment.trim() || null,
        notifyBookings: notify,
        dailyDigest: digest,
      },
      {
        onSuccess: () => {
          haptic.success();
          toast(t('saved'), 'success');
          back();
        },
        onError: (e) => {
          haptic.error();
          toast(e.message, 'error');
        },
      },
    );
  };

  const toggleLang = (l: Lang) => {
    haptic.select();
    setLangs((ls) => (ls.includes(l) ? ls.filter((x) => x !== l) : [...ls, l]));
  };

  return (
    <Sheet
      onClose={back}
      depth={depth}
      header={header}
      footer={isTop ? <PrimaryAction text={t('save')} onClick={submit} loading={save.isPending} disabled={upload.isPending} /> : undefined}
    >
      <div className="space-y-5 pb-6">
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
        <div className="flex items-center gap-4">
          <span className={upload.isPending ? 'animate-pulse' : ''}>
            <Avatar name={name || initial.name} src={photoUrl} size={76} />
          </span>
          <button
            type="button"
            onClick={() => {
              haptic.tap();
              fileRef.current?.click();
            }}
            disabled={upload.isPending}
            className="flex items-center gap-2 rounded-full bg-bg px-4 py-2.5 text-[14px] font-semibold neu-sm"
          >
            <CameraIcon width={17} height={17} />
            {photoUrl ? t('changePhoto') : t('addPhoto')}
          </button>
        </div>

        <Field label={t('name')}>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" />
        </Field>

        <Field label={t('tagline')} hint={t('taglineHint')}>
          <input className={inputCls} value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={90} placeholder={t('taglinePlaceholder')} />
        </Field>

        <Field label={t('bio')} hint={`${bio.length}/2000`}>
          <textarea
            className={`${inputCls} min-h-[140px] resize-y leading-relaxed`}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            maxLength={2000}
            placeholder={t('bioPlaceholder')}
          />
        </Field>

        <div>
          <p className="mb-2 text-[11px] font-bold tracking-widest text-muted uppercase">{t('languages')}</p>
          <div className="flex flex-wrap gap-2">
            {LANGS.map((l) => {
              const on = langs.includes(l);
              return (
                <button
                  key={l}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleLang(l)}
                  className={`rounded-full px-4 py-2 text-[14px] font-semibold ring-1 transition-colors ${on ? 'bg-sage text-on-sage ring-sage' : 'bg-bg text-ink/80 ring-transparent neu-sm'}`}
                >
                  <span dir={l === 'he' ? 'rtl' : 'ltr'}>{LANG_NATIVE[l]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <Field label={t('teachingSince')}>
          <input
            className={`${inputCls} ${yearOk ? '' : 'ring-2 ring-clay'}`}
            inputMode="numeric"
            value={since}
            onChange={(e) => setSince(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder={t('teachingSincePlaceholder')}
          />
        </Field>

        <Field label={t('certs')} hint={t('certsHint')}>
          <textarea
            className={`${inputCls} min-h-[92px] resize-y`}
            value={certs}
            onChange={(e) => setCerts(e.target.value)}
            placeholder={t('certsPlaceholder')}
          />
        </Field>

        <Field label={t('instagram')}>
          <div className="relative" dir="ltr">
            <span className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-[15px] text-muted">@</span>
            <input
              className={`${inputCls} ps-8`}
              value={instagram}
              onChange={(e) => setInstagram(e.target.value.replace(/^@/, '').trim())}
              maxLength={40}
              placeholder={t('instagramPlaceholder')}
              autoCapitalize="none"
              autoCorrect="off"
            />
          </div>
        </Field>

        <div className="rounded-2xl bg-gold/10 p-3.5 ring-1 ring-gold/25">
          <Field label={t('payment')} hint={t('paymentHint')}>
            <textarea
              className={`${inputCls} min-h-[72px] resize-y`}
              value={payment}
              onChange={(e) => setPayment(e.target.value)}
              maxLength={300}
              placeholder={t('paymentPlaceholder')}
            />
          </Field>
          <p className="mt-2 text-[12px] leading-snug text-muted">{t('paymentNote')}</p>
        </div>

        {/* уведомления от бота: записи и вечерняя сводка */}
        <section className="space-y-3 rounded-2xl bg-sage-soft/50 p-3.5 ring-1 ring-sage/20">
          <p className="text-[11px] font-bold tracking-widest text-muted uppercase">{t('alerts')}</p>
          <Field label={t('alertsBookings')}>
            <Segmented
              group="teacher-notify"
              options={[
                { value: 'events' as const, label: t('notifyEvents') },
                { value: 'all' as const, label: t('notifyAll') },
                { value: 'off' as const, label: t('notifyOff') },
              ]}
              value={notify}
              onChange={setNotify}
            />
          </Field>
          <Toggle checked={digest} onChange={setDigest} label={t('digest')} />
          <p className="text-[12px] leading-snug text-muted">{initial.hasAccount ? t('alertsHint') : t('alertsNoAccount')}</p>
        </section>
      </div>
    </Sheet>
  );
}
