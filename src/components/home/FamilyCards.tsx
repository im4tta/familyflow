import type { AttentionItem } from '@shared/attention';
import { attentionText } from '@shared/attentionText';
import { todayISO } from '@shared/dates';
import { educationSnapshot } from '@shared/education';
import { loanState, portfolio } from '@shared/loans';
import { type Caregiver, Category, type TranslateFn } from '@shared/types';
import { FileText, GraduationCap, Landmark, Target } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { useActiveChild } from '../../hooks/useActiveChild';
import { useAttention } from '../../hooks/useAttention';
import { useEducation } from '../../hooks/useEducation';
import { useLoans } from '../../hooks/useLoans';
import { shortDate } from '../education/shared';
import { fmtMoney } from '../loans/format';
import { AREA_TONE, Badge, Card, IconTile, List, ListRow, Section } from '../UI';

type Go = (category: Category, id?: string, type?: string) => void;

const ICON = { Loans: <Landmark />, Education: <GraduationCap />, Documents: <FileText />, Goals: <Target /> } as const;
const TONE = { late: 'red', today: 'amber', soon: 'blue' } as const;
const SHOWN = 5;

/** Where an item opens: the loan, the school tab it belongs to, the document, the goals. */
const open = (item: AttentionItem, go: Go) => {
  if (item.area === 'Loans') go(Category.Loans, item.id);
  else if (item.area === 'Documents') go(Category.Documents, item.id);
  else if (item.area === 'Goals') go(Category.Goals);
  else go(Category.Education, undefined, item.kind === 'schoolEvent' ? 'school' : 'homework');
};

/** The things that need the family's attention today (late loan payments, homework, expiring documents, goals coming due). Empty when there are none. */
export const AttentionCard: React.FC<{ caregivers: Caregiver[]; t: TranslateFn; onNavigate: Go }> = ({ caregivers, t, onNavigate }) => {
  const { items } = useAttention(caregivers);
  if (items.length === 0) return null;
  return (
    <Section title={t('attTitle')}>
      <List>
        {items.slice(0, SHOWN).map((item) => (
          <ListRow
            key={`${item.kind}-${item.id}`}
            leading={<IconTile icon={ICON[item.area]} tone={TONE[item.severity]} size="sm" />}
            title={attentionText(item, t, shortDate)}
            wrap
            onClick={() => open(item, onNavigate)}
          />
        ))}
        {items.length > SHOWN && <ListRow title={t('attMore').replace('{n}', String(items.length - SHOWN))} chevron={false} className="text-slate-500" />}
      </List>
    </Section>
  );
};

/** The chosen child's school at a glance: average, open homework, attendance this month. */
export const SchoolCard: React.FC<{ caregivers: Caregiver[]; t: TranslateFn; onNavigate: Go }> = ({ caregivers, t, onNavigate }) => {
  const { child } = useActiveChild(caregivers);
  const edu = useEducation(child?.id);
  const snap = useMemo(() => educationSnapshot(edu, todayISO()), [edu]);
  if (!child || edu.loading || (!edu.profile && edu.assignments.length === 0 && edu.assessments.length === 0)) return null;
  return (
    <Card tone={AREA_TONE.family} onClick={() => onNavigate(Category.Education)}>
      <div className="flex items-center gap-2.5">
        <IconTile icon={<GraduationCap />} tone="purple" size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-semibold text-ink dark:text-white">{t('homeSchool')}</p>
          <p className="truncate text-caption text-ink/70 dark:text-slate-300">{edu.profile?.schoolName ?? ''}</p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <Fig label={t('eduAverage')} value={snap.average === null ? '–' : `${Math.round(snap.average)}%`} />
        <Fig label={t('eduOpenHomework')} value={String(snap.openHomework)} alert={snap.overdueHomework > 0} />
        <Fig label={t('eduAttendanceMonth')} value={snap.attendanceRate === null ? '–' : `${Math.round(snap.attendanceRate)}%`} />
      </div>
    </Card>
  );
};

const Fig: React.FC<{ label: string; value: string; alert?: boolean }> = ({ label, value, alert }) => (
  <div className="min-w-0">
    <p className={`text-title tabular-nums ${alert ? 'text-rose-700 dark:text-rose-300' : 'text-ink dark:text-white'}`}>{value}</p>
    <p className="line-clamp-2 text-caption text-ink/70 dark:text-slate-300">{label}</p>
  </div>
);

/**
 * The loans in one card: each open loan on its own line (what is still owed and when the next instalment is due), with the
 * total still owed per currency underneath when there is more than one loan. Empty when there are none.
 */
export const LoansCard: React.FC<{ t: TranslateFn; onNavigate: Go }> = ({ t, onNavigate }) => {
  const { data } = useLoans();
  const today = todayISO();
  const model = useMemo(() => {
    const loans = data?.loans ?? [];
    const payments = data?.payments ?? [];
    const rows = loans.map((loan) => ({ loan, state: loanState(loan, payments, today) })).filter((r) => !r.state.closed);
    return {
      rows,
      totals: portfolio(loans, payments, today),
      late: rows.reduce((n, r) => n + r.state.overdue.length, 0),
    };
  }, [data, today]);
  if (!model.rows.length) return null;
  return (
    <Card tone={AREA_TONE.money} onClick={() => onNavigate(Category.Loans)}>
      <div className="flex items-center gap-2.5">
        <IconTile icon={<Landmark />} tone="green" size="sm" />
        <p className="min-w-0 flex-1 truncate text-body font-semibold text-ink dark:text-white">{t('homeLoans')}</p>
        {model.late > 0 && <Badge color="red">{`${t('eduOverdue')}: ${model.late}`}</Badge>}
      </div>
      <ul className="mt-3 space-y-2">
        {model.rows.map(({ loan, state }) => (
          <li key={loan.id} className="rounded-2xl bg-raised/70 px-3 py-2.5 dark:bg-white/[0.06]">
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 truncate text-body font-semibold text-ink dark:text-white">{loan.name}</p>
              <p className="shrink-0 text-body font-semibold tabular-nums text-ink dark:text-white">{fmtMoney(state.balance, loan.currency)}</p>
            </div>
            <div className="flex items-baseline justify-between gap-3 text-footnote text-ink/70 dark:text-slate-300">
              <span className="min-w-0 truncate">
                {state.next ? `${t('homeLoansNext')}: ${shortDate(state.next.date)} · ${fmtMoney(state.next.payment, loan.currency)}` : ''}
              </span>
              <span className="shrink-0">{t('loanRemaining')}</span>
            </div>
          </li>
        ))}
      </ul>
      {model.rows.length > 1 &&
        model.totals.map((c) => (
          <p key={c.currency} className="mt-2 flex justify-between gap-3 px-1 text-footnote font-semibold text-ink dark:text-white">
            <span>{`${t('loanTotalRemaining')} (${c.loans})`}</span>
            <span className="tabular-nums">{fmtMoney(c.balance, c.currency)}</span>
          </p>
        ))}
    </Card>
  );
};
