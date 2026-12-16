import { ageOn, formatAge } from '@shared/age';
import { childName, forChild } from '@shared/children';
import { todayISO } from '@shared/dates';
import { educationSnapshot } from '@shared/education';
import type { Activity } from '@shared/records';
import { type Caregiver, Category, type GrowthRecord, type MedicalRecord, type TranslateFn } from '@shared/types';
import { Activity as ActivityIcon, Droplet, FileText, GraduationCap, Heart, Stethoscope, TriangleAlert, Users } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useActiveChild } from '../../hooks/useActiveChild';
import { useEducation } from '../../hooks/useEducation';
import { useRecords } from '../../hooks/useRecords';
import { ChildSwitcher } from '../ChildSwitcher';
import { ActivitiesTab } from '../children/ActivitiesTab';
import { ActivitySheet, blankActivity } from '../children/ActivitySheet';
import { pct, shortDate } from '../education/shared';
import { Avatar } from '../shell/Avatar';
import { Button, Card, EmptyState, InfoList, List, ListRow, PageHero, Section, Segmented, StatTile } from '../UI';

type Tab = 'overview' | 'activities';

/**
 * One child at a time: who they are, how they are growing, their health, school and activities, with a way to switch between
 * children. It reads the same records as the other screens; nothing here is stored twice.
 */
export const ChildrenView: React.FC<{
  caregivers: Caregiver[];
  growthRecords: GrowthRecord[];
  healthRecords: MedicalRecord[];
  t: TranslateFn;
  deepLink?: { id: string; type: string } | null;
  onConsumeDeepLink?: () => void;
  onNavigate: (category: Category, id?: string, type?: string) => void;
}> = ({ caregivers, growthRecords, healthRecords, t, deepLink, onConsumeDeepLink, onNavigate }) => {
  const { children, child, select } = useActiveChild(caregivers);
  const edu = useEducation(child?.id);
  const acts = useRecords(['activity'], child?.id, !!child);
  const today = todayISO();
  const [tab, setTab] = useState<Tab>(deepLink?.type === 'activities' ? 'activities' : 'overview');
  const [sheet, setSheet] = useState<{ record: Activity; isNew: boolean } | null>(null);
  useEffect(() => {
    if (deepLink) onConsumeDeepLink?.();
  }, [deepLink, onConsumeDeepLink]);

  const model = useMemo(() => {
    if (!child) return null;
    const growth = [...forChild(growthRecords, child.id, children)].sort((a, b) => b.date.localeCompare(a.date))[0];
    const visit = healthRecords
      .filter((r) => r.memberId === child.id && r.status === 'Scheduled' && r.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    return { growth, visit, school: educationSnapshot(edu, today), age: ageOn(child.dateOfBirth, today) };
  }, [child, children, growthRecords, healthRecords, edu, today]);

  if (!child || !model)
    return (
      <div className="space-y-4">
        <PageHero title={t('children')} subtitle={t('childrenSubtitle')} />
        <EmptyState
          icon={<Users />}
          title={t('childrenNone')}
          message={t('childrenNoneHint')}
          action={<Button onClick={() => onNavigate(Category.Caregivers)}>{t('childrenAdd')}</Button>}
        />
      </div>
    );

  const { school } = model;
  return (
    <div className="space-y-4">
      <PageHero title={childName(child)} subtitle={model.age ? formatAge(model.age, t) : t('children')} />
      <ChildSwitcher kids={children} active={child} onSelect={select} t={t} />
      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'overview', label: t('childrenOverview') },
          { value: 'activities', label: t('activities') },
        ]}
      />

      {tab === 'activities' ? (
        <>
          <ActivitiesTab
            activities={acts.data?.activity ?? []}
            today={today}
            t={t}
            onAdd={() => setSheet({ record: blankActivity(child.id, today), isNew: true })}
            onOpen={(record) => setSheet({ record, isNew: false })}
          />
          {sheet && <ActivitySheet key={sheet.record.id} initial={sheet.record} isNew={sheet.isNew} childId={child.id} t={t} onClose={() => setSheet(null)} />}
        </>
      ) : (
        <div className="space-y-5">
          <Card className="!rounded-3xl">
            <div className="flex items-center gap-4">
              <Avatar name={child.name} src={child.photoUrl} size={64} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-title text-slate-900 dark:text-white">{childName(child)}</p>
                <p className="text-footnote text-slate-600 dark:text-slate-300">
                  {[model.age ? formatAge(model.age, t) : null, child.dateOfBirth ? shortDate(child.dateOfBirth.slice(0, 10)) : null]
                    .filter(Boolean)
                    .join(' · ') || t('childrenNoBirthday')}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => onNavigate(Category.Caregivers, child.id)}>
                {t('edit')}
              </Button>
            </div>
            {(child.bloodType || child.allergies || child.doctorName) && (
              <InfoList
                className="mt-3"
                items={[
                  ...(child.bloodType ? [{ label: t('bloodType'), value: child.bloodType }] : []),
                  ...(child.allergies ? [{ label: t('allergies'), value: child.allergies }] : []),
                  ...(child.doctorName ? [{ label: t('doctor'), value: child.doctorName }] : []),
                ]}
              />
            )}
          </Card>

          <div className="grid grid-cols-2 gap-3">
            <StatTile
              icon={<ActivityIcon />}
              tone="teal"
              label={t('childrenGrowth')}
              value={model.growth ? `${model.growth.heightCm} cm` : '–'}
              hint={model.growth ? `${model.growth.weightKg} kg · ${shortDate(model.growth.date)}` : t('childrenNoGrowth')}
              onClick={() => onNavigate(Category.Development)}
            />
            <StatTile
              icon={<Stethoscope />}
              tone="red"
              label={t('childrenNextVisit')}
              value={model.visit ? shortDate(model.visit.date) : '–'}
              hint={model.visit?.title ?? t('noUpcoming')}
              onClick={() => onNavigate(Category.Health, model.visit?.id)}
            />
            <StatTile
              icon={<GraduationCap />}
              tone="purple"
              label={t('eduAverage')}
              value={pct(school.average)}
              hint={
                [school.grade, school.openHomework ? `${school.openHomework} ${t('eduOpenHomework').toLowerCase()}` : null].filter(Boolean).join(' · ') ||
                undefined
              }
              onClick={() => onNavigate(Category.Education)}
            />
            <StatTile
              icon={<Heart />}
              tone="green"
              label={t('eduAttendanceMonth')}
              value={pct(school.attendanceRate)}
              onClick={() => onNavigate(Category.Education, undefined, 'attendance')}
            />
          </div>

          {(school.overdueHomework > 0 || school.nextEvent) && (
            <Section title={t('childrenAttention')}>
              <List>
                {school.overdueHomework > 0 && (
                  <ListRow
                    leading={<TriangleAlert size={20} className="text-rose-600" aria-hidden="true" />}
                    title={t('eduOverdueNote').replace('{n}', String(school.overdueHomework))}
                    onClick={() => onNavigate(Category.Education, undefined, 'homework')}
                  />
                )}
                {school.nextEvent && (
                  <ListRow
                    leading={<Droplet size={20} className="text-sky-600" aria-hidden="true" />}
                    title={school.nextEvent.title}
                    subtitle={shortDate(school.nextEvent.date)}
                    onClick={() => onNavigate(Category.Education, undefined, 'school')}
                  />
                )}
              </List>
            </Section>
          )}

          <Section title={t('childrenOpen')}>
            <List>
              <ListRow leading={<ActivityIcon size={20} aria-hidden="true" />} title={t('development')} onClick={() => onNavigate(Category.Development)} />
              <ListRow leading={<Heart size={20} aria-hidden="true" />} title={t('health')} onClick={() => onNavigate(Category.Health)} />
              <ListRow leading={<GraduationCap size={20} aria-hidden="true" />} title={t('education')} onClick={() => onNavigate(Category.Education)} />
              <ListRow leading={<FileText size={20} aria-hidden="true" />} title={t('activities')} onClick={() => setTab('activities')} />
            </List>
          </Section>
        </div>
      )}
    </div>
  );
};
