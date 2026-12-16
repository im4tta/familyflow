import { childName } from '@shared/children';
import { todayISO } from '@shared/dates';
import type { Assessment, Assignment, Attendance, SchoolEvent, SchoolProfile, Subject } from '@shared/records';
import { type Caregiver, Category, type TranslateFn } from '@shared/types';
import { Users } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useActiveChild } from '../../hooks/useActiveChild';
import { useEducation } from '../../hooks/useEducation';
import { useRecordActions } from '../../hooks/useRecords';
import { newId } from '../../services/id';
import { ChildSwitcher } from '../ChildSwitcher';
import { AttendanceTab } from '../education/AttendanceTab';
import { GradesTab } from '../education/GradesTab';
import { HomeworkTab } from '../education/HomeworkTab';
import { type EduTab, Overview } from '../education/Overview';
import { COMMON_SUBJECTS, SchoolTab } from '../education/SchoolTab';
import {
  AssessmentSheet,
  AssignmentSheet,
  AttendanceSheet,
  blankAssessment,
  blankAssignment,
  blankEvent,
  blankProfile,
  blankSubject,
  EventSheet,
  ProfileSheet,
  SubjectSheet,
} from '../education/Sheets';
import { longDate } from '../education/shared';
import { Skeleton } from '../Skeleton';
import { Button, EmptyState, PageHero, Segmented } from '../UI';

type Sheet =
  | { kind: 'assessment'; record: Assessment; isNew: boolean }
  | { kind: 'assignment'; record: Assignment; isNew: boolean }
  | { kind: 'event'; record: SchoolEvent; isNew: boolean }
  | { kind: 'subject'; record: Subject; isNew: boolean }
  | { kind: 'profile'; record: SchoolProfile; isNew: boolean }
  | { kind: 'attendance'; date: string; current?: Attendance };

const TAB_FROM_LINK: Record<string, EduTab> = { grades: 'grades', homework: 'homework', attendance: 'attendance', school: 'school' };

/**
 * The education centre for one child at a time: how the year is going, grades, homework, attendance, and the school with its
 * subjects and calendar. Switching child (when the family has several) changes everything on the screen.
 */
export const EducationView: React.FC<{
  caregivers: Caregiver[];
  lang: string;
  t: TranslateFn;
  deepLink?: { id: string; type: string } | null;
  onConsumeDeepLink?: () => void;
  onNavigate: (category: Category) => void;
}> = ({ caregivers, lang, t, deepLink, onConsumeDeepLink, onNavigate }) => {
  const { children, child, select } = useActiveChild(caregivers);
  const edu = useEducation(child?.id);
  const actions = useRecordActions();
  const today = todayISO();
  const [tab, setTab] = useState<EduTab>(() => TAB_FROM_LINK[deepLink?.type.toLowerCase() ?? ''] ?? 'overview');
  const [sheet, setSheet] = useState<Sheet | null>(null);
  // The link (?type=homework) has done its job once the tab is chosen; clear it so Back does not replay it.
  useEffect(() => {
    if (deepLink) onConsumeDeepLink?.();
  }, [deepLink, onConsumeDeepLink]);

  if (!child)
    return (
      <div className="space-y-4">
        <PageHero title={t('education')} subtitle={t('eduSubtitle')} />
        <EmptyState
          icon={<Users />}
          title={t('childrenNone')}
          message={t('childrenNoneHint')}
          action={<Button onClick={() => onNavigate(Category.Caregivers)}>{t('childrenAdd')}</Button>}
        />
      </div>
    );

  const close = () => setSheet(null);
  const common = { childId: child.id, t, lang, onClose: close };
  const addCommonSubjects = () => {
    for (const s of COMMON_SUBJECTS) actions.save('subject', { id: newId(), childId: child.id, ...s });
  };

  return (
    <div className="space-y-4">
      <PageHero title={t('education')} subtitle={childName(child)} />
      <ChildSwitcher kids={children} active={child} onSelect={select} t={t} />
      <Segmented<EduTab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'overview', label: t('eduOverview') },
          { value: 'grades', label: t('eduGrades') },
          { value: 'homework', label: t('eduHomework') },
          { value: 'attendance', label: t('eduAttendance') },
          { value: 'school', label: t('eduSchool') },
        ]}
      />

      {edu.loading ? (
        <div role="status" aria-busy="true" className="space-y-3">
          <Skeleton className="h-28 w-full !rounded-3xl" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : edu.failed ? (
        <EmptyState title={t('serverError')} action={<Button onClick={edu.refetch}>{t('retry')}</Button>} />
      ) : (
        <div role="tabpanel">
          {tab === 'overview' && <Overview edu={edu} today={today} lang={lang} t={t} onOpen={setTab} />}
          {tab === 'grades' && (
            <GradesTab
              edu={edu}
              lang={lang}
              t={t}
              onAdd={() => (edu.profile ? setSheet({ kind: 'assessment', record: blankAssessment(child.id, edu, today), isNew: true }) : setTab('school'))}
              onOpen={(record) => setSheet({ kind: 'assessment', record, isNew: false })}
            />
          )}
          {tab === 'homework' && (
            <HomeworkTab
              edu={edu}
              today={today}
              lang={lang}
              t={t}
              onAdd={() => setSheet({ kind: 'assignment', record: blankAssignment(child.id, today), isNew: true })}
              onOpen={(record) => setSheet({ kind: 'assignment', record, isNew: false })}
            />
          )}
          {tab === 'attendance' && <AttendanceTab edu={edu} today={today} t={t} onMark={(date, current) => setSheet({ kind: 'attendance', date, current })} />}
          {tab === 'school' && (
            <SchoolTab
              edu={edu}
              today={today}
              lang={lang}
              t={t}
              onEditProfile={() =>
                setSheet({
                  kind: 'profile',
                  record: edu.profile ?? blankProfile(child.id, `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`),
                  isNew: !edu.profile,
                })
              }
              onAddSubject={() => setSheet({ kind: 'subject', record: blankSubject(child.id), isNew: true })}
              onEditSubject={(record) => setSheet({ kind: 'subject', record, isNew: false })}
              onAddCommonSubjects={addCommonSubjects}
              onAddEvent={() => setSheet({ kind: 'event', record: blankEvent(child.id, today), isNew: true })}
              onEditEvent={(record) => setSheet({ kind: 'event', record, isNew: false })}
            />
          )}
        </div>
      )}

      {sheet?.kind === 'assessment' && <AssessmentSheet key={sheet.record.id} {...common} initial={sheet.record} isNew={sheet.isNew} edu={edu} />}
      {sheet?.kind === 'assignment' && <AssignmentSheet key={sheet.record.id} {...common} initial={sheet.record} isNew={sheet.isNew} edu={edu} />}
      {sheet?.kind === 'event' && <EventSheet key={sheet.record.id} {...common} initial={sheet.record} isNew={sheet.isNew} />}
      {sheet?.kind === 'subject' && <SubjectSheet key={sheet.record.id} {...common} initial={sheet.record} isNew={sheet.isNew} />}
      {sheet?.kind === 'profile' && <ProfileSheet key={sheet.record.id} {...common} initial={sheet.record} isNew={sheet.isNew} />}
      {sheet?.kind === 'attendance' && <AttendanceSheet key={sheet.date} {...common} date={sheet.date} current={sheet.current} title={longDate(sheet.date)} />}
    </div>
  );
};
