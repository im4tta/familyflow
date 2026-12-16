import { daysUntil } from '@shared/education';
import type { SchoolEvent, Subject } from '@shared/records';
import type { TranslateFn } from '@shared/types';
import { GraduationCap, Pencil, Plus } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import type { Education } from '../../hooks/useEducation';
import { Badge, Button, Card, EmptyState, InfoList, List, ListRow, Section } from '../UI';
import { EVENT_KEY, relativeDays, shortDate, subjectName } from './shared';

/** Common subjects offered as a shortcut. Names are plain starting points; each can be renamed, translated or removed. */
export const COMMON_SUBJECTS: { name: string; nameKm: string; nameEn: string }[] = [
  { name: 'Khmer', nameKm: 'ភាសាខ្មែរ', nameEn: 'Khmer' },
  { name: 'Mathematics', nameKm: 'គណិតវិទ្យា', nameEn: 'Mathematics' },
  { name: 'Science', nameKm: 'វិទ្យាសាស្ត្រ', nameEn: 'Science' },
  { name: 'Social studies', nameKm: 'សិក្សាសង្គម', nameEn: 'Social studies' },
  { name: 'English', nameKm: 'ភាសាអង់គ្លេស', nameEn: 'English' },
  { name: 'Art', nameKm: 'សិល្បៈ', nameEn: 'Art' },
  { name: 'Physical education', nameKm: 'អប់រំកាយ', nameEn: 'Physical education' },
  { name: 'Music', nameKm: 'តន្ត្រី', nameEn: 'Music' },
];

/** The school itself: who and where, the subjects the child studies, and the school calendar. */
export const SchoolTab: React.FC<{
  edu: Education;
  today: string;
  lang: string;
  t: TranslateFn;
  onEditProfile: () => void;
  onAddSubject: () => void;
  onEditSubject: (s: Subject) => void;
  onAddCommonSubjects: () => void;
  onAddEvent: () => void;
  onEditEvent: (e: SchoolEvent) => void;
}> = ({ edu, today, lang, t, onEditProfile, onAddSubject, onEditSubject, onAddCommonSubjects, onAddEvent, onEditEvent }) => {
  const p = edu.profile;
  const { upcoming, past } = useMemo(() => {
    const sorted = [...edu.events].sort((a, b) => a.date.localeCompare(b.date));
    return {
      upcoming: sorted.filter((e) => (e.endDate ?? e.date) >= today),
      past: sorted
        .filter((e) => (e.endDate ?? e.date) < today)
        .reverse()
        .slice(0, 5),
    };
  }, [edu.events, today]);

  return (
    <div className="space-y-5">
      {!p ? (
        <EmptyState
          icon={<GraduationCap />}
          title={t('eduNoSchool')}
          message={t('eduNoSchoolHint')}
          action={
            <Button onClick={onEditProfile} icon={<Plus />}>
              {t('eduSetupSchool')}
            </Button>
          }
        />
      ) : (
        <Section
          title={p.schoolName}
          action={
            <Button variant="ghost" size="sm" icon={<Pencil />} onClick={onEditProfile}>
              {t('edit')}
            </Button>
          }
        >
          <Card>
            <p className="mb-3 flex items-center gap-2 text-footnote text-slate-600 dark:text-slate-300">
              <GraduationCap size={16} aria-hidden="true" /> {[p.grade, p.className, p.academicYear].filter(Boolean).join(' · ')}
            </p>
            <InfoList
              items={[
                { label: t('eduCurrentTerm'), value: p.currentTerm ?? p.terms[0] },
                { label: t('eduTerms'), value: p.terms.join(', ') },
                ...(p.teacher ? [{ label: t('eduTeacher'), value: [p.teacher, p.teacherContact].filter(Boolean).join(' · ') }] : []),
                ...(p.studentId ? [{ label: t('eduStudentId'), value: p.studentId }] : []),
                ...(p.contact ? [{ label: t('eduSchoolContact'), value: p.contact }] : []),
                ...(p.address ? [{ label: t('eduSchoolAddress'), value: p.address }] : []),
                {
                  label: t('eduScale'),
                  value: p.gradingScale.length
                    ? [...p.gradingScale]
                        .sort((a, b) => b.min - a.min)
                        .map((b) => `${b.label} ≥${b.min}`)
                        .join(' · ')
                    : t('eduPercentOnly'),
                },
              ]}
            />
          </Card>
        </Section>
      )}

      <Section
        title={t('eduSubjects')}
        action={
          <Button variant="ghost" size="sm" icon={<Plus />} onClick={onAddSubject}>
            {t('eduAddSubject')}
          </Button>
        }
      >
        {edu.subjects.length === 0 ? (
          <EmptyState
            title={t('eduNoSubjects')}
            message={t('eduNoSubjectsHint')}
            action={
              <Button variant="secondary" onClick={onAddCommonSubjects}>
                {t('eduAddCommon')}
              </Button>
            }
          />
        ) : (
          <List>
            {edu.subjects.map((s) => (
              <ListRow
                key={s.id}
                title={subjectName(s, lang)}
                subtitle={[s.teacher, s.target ? `${t('eduTarget')} ${s.target}%` : null].filter(Boolean).join(' · ')}
                onClick={() => onEditSubject(s)}
              />
            ))}
          </List>
        )}
      </Section>

      <Section
        title={t('eduSchoolCalendar')}
        action={
          <Button variant="ghost" size="sm" icon={<Plus />} onClick={onAddEvent}>
            {t('eduAddEvent')}
          </Button>
        }
      >
        {upcoming.length + past.length === 0 ? (
          <EmptyState title={t('eduNoEvents')} message={t('eduNoEventsHint')} />
        ) : (
          <List>
            {[...upcoming, ...past].map((e) => (
              <ListRow
                key={e.id}
                title={e.title}
                subtitle={`${t(EVENT_KEY[e.kind])} · ${shortDate(e.date)}${e.endDate ? ` – ${shortDate(e.endDate)}` : ''}${e.time ? ` · ${e.time}` : ''}`}
                trailing={
                  <Badge color={e.date < today ? 'gray' : daysUntil(e.date, today) <= 7 ? 'orange' : 'blue'}>{relativeDays(daysUntil(e.date, today), t)}</Badge>
                }
                onClick={() => onEditEvent(e)}
              />
            ))}
          </List>
        )}
      </Section>
    </div>
  );
};
