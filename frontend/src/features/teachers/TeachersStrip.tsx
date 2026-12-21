import { motion } from 'motion/react';
import { useTeachers } from '../../api/hooks';
import { useNav } from '../../app/nav';
import { Avatar } from '../../components/Avatar';
import { useT } from '../../i18n/core';
import { haptic } from '../../lib/telegram';
import { teacherMsgs } from './messages';

/** «Наши преподаватели» — лента аватаров, тап открывает карточку учителя. */
export function TeachersStrip() {
  const t = useT(teacherMsgs);
  const { open } = useNav();
  const teachers = useTeachers();
  if (!teachers.data?.length) return null;

  return (
    <section>
      <h2 className="mb-3 px-1 font-display text-[22px] leading-tight font-normal">{t('ourTeachers')}</h2>
      <div className="fade-x -mx-4 -my-3 flex gap-4 overflow-x-auto px-4 py-4">
        {teachers.data.map((tc) => (
          <motion.button
            key={tc.id}
            type="button"
            whileTap={{ scale: 0.95 }}
            onClick={() => {
              haptic.tap();
              open({ kind: 'teacher', teacherId: tc.id });
            }}
            className="flex w-[76px] shrink-0 flex-col items-center gap-2 text-center"
          >
            <span className="rounded-full p-[3px] ring-1 ring-gold/40">
              <Avatar name={tc.name} src={tc.photoUrl} size={64} />
            </span>
            <span className="line-clamp-2 w-full text-[12px] leading-tight font-semibold break-words">{tc.name}</span>
          </motion.button>
        ))}
      </div>
    </section>
  );
}
