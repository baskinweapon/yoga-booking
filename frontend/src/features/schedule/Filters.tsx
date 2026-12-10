import type { StyleDto, TeacherDto } from '@yoga/shared';
import { Chip } from '../../components/ui/Chip';
import { haptic } from '../../lib/telegram';

interface Props {
  styles: StyleDto[];
  teachers: TeacherDto[];
  styleId: number | null;
  teacherId: number | null;
  onStyle: (id: number | null) => void;
  onTeacher: (id: number | null) => void;
}

export function Filters({ styles, teachers, styleId, teacherId, onStyle, onTeacher }: Props) {
  const pickStyle = (id: number | null) => {
    haptic.select();
    onStyle(id);
  };
  const pickTeacher = (id: number | null) => {
    haptic.select();
    onTeacher(id);
  };

  return (
    <div className="space-y-2">
      <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 py-0.5">
        <Chip group="style" active={styleId === null} onClick={() => pickStyle(null)}>
          Все практики
        </Chip>
        {styles.map((s) => (
          <Chip key={s.id} group="style" color={s.color} active={styleId === s.id} onClick={() => pickStyle(styleId === s.id ? null : s.id)}>
            {s.name}
          </Chip>
        ))}
      </div>
      <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 py-0.5">
        <Chip group="teacher" active={teacherId === null} onClick={() => pickTeacher(null)}>
          Все преподаватели
        </Chip>
        {teachers.map((t) => (
          <Chip key={t.id} group="teacher" active={teacherId === t.id} onClick={() => pickTeacher(teacherId === t.id ? null : t.id)}>
            {t.name.split(' ')[0]}
          </Chip>
        ))}
      </div>
    </div>
  );
}
