import { todayISO } from '@shared/dates';
import { monthlyAttendance, subjectSummaries, termAverages } from '@shared/education';
import { type Loan, loanState } from '@shared/loans';
import type { Caregiver, TranslateFn } from '@shared/types';
import { Landmark, UserCheck } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useActiveChild } from '../../hooks/useActiveChild';
import { useEducation } from '../../hooks/useEducation';
import { useLoans } from '../../hooks/useLoans';
import { subjectName } from '../education/shared';
import { fmtMoney } from '../loans/format';
import { Card, IconTile, Section } from '../UI';

/** School and loan charts for the Analytics screen: grades by term and subject, attendance by month, and what each loan's payments went to. */
export const FamilyAnalytics: React.FC<{ caregivers: Caregiver[]; isDark: boolean; lang: string; t: TranslateFn }> = ({ caregivers, isDark, lang, t }) => {
  const { child } = useActiveChild(caregivers);
  const edu = useEducation(child?.id);
  const { data: loanDoc } = useLoans();
  const today = todayISO();
  const axis = isDark ? '#94a3b8' : '#64748b';
  const grid = isDark ? '#334155' : '#e2e8f0';
  const tooltip = {
    contentStyle: {
      borderRadius: 12,
      border: 'none',
      boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
      fontSize: 13,
      background: 'var(--tooltip-bg)',
      color: 'var(--tooltip-text)',
    },
  };

  const school = useMemo(() => {
    const year = edu.profile?.academicYear;
    const inYear = edu.assessments.filter((a) => !year || a.academicYear === year);
    return {
      terms: (edu.profile ? termAverages(inYear, edu.profile.terms, year) : [])
        .filter((r) => r.average !== null)
        .map((r) => ({ name: r.term, value: r.average })),
      subjects: subjectSummaries(edu.subjects, inYear)
        .filter((s) => s.average !== null)
        .map((s) => ({
          name: subjectName(
            edu.subjects.find((x) => x.id === s.subjectId),
            lang,
          ),
          value: s.average,
        })),
      attendance: monthlyAttendance(edu.attendance, Number(today.slice(0, 4)))
        .filter((m) => m.rate !== null)
        .map((m) => ({ name: new Date(2026, m.month - 1, 1).toLocaleDateString(lang, { month: 'short' }), value: m.rate })),
    };
  }, [edu, lang, today]);

  const loans = useMemo(
    () =>
      (loanDoc?.loans ?? [])
        .map((l: Loan) => ({ loan: l, s: loanState(l, loanDoc?.payments ?? [], today) }))
        .filter(({ s }) => s.totalPaid > 0)
        .map(({ loan, s }) => ({ name: loan.name, currency: loan.currency, principal: s.principalPaid, interest: s.interestPaid, fees: s.feesPaid })),
    [loanDoc, today],
  );

  const hasSchool = school.terms.length + school.subjects.length + school.attendance.length > 0;
  if (!hasSchool && loans.length === 0) return null;

  const chart = (data: { name: string; value: number | null }[], format: (v: number) => string, color: string) => (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ left: -12, right: 4 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={grid} />
        <XAxis dataKey="name" stroke={axis} fontSize={11} tickLine={false} axisLine={false} />
        <YAxis stroke={axis} fontSize={11} tickLine={false} axisLine={false} domain={[0, 100]} tickFormatter={format} />
        <Tooltip cursor={{ fill: 'transparent' }} formatter={(v) => format(Number(v))} {...tooltip} />
        <Bar dataKey="value" fill={color} radius={[6, 6, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
  const pct = (v: number) => `${Math.round(v)}%`;

  return (
    <>
      {hasSchool && (
        <Section title={`${t('education')}${child ? ` · ${child.name.replace(/\s*\(.*\)$/, '')}` : ''}`}>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {school.terms.length > 0 && (
              <Card title={t('eduTerms')} subtitle={t('eduAverage')}>
                <div className="mt-2 h-52">{chart(school.terms, pct, 'rgb(var(--color-primary))')}</div>
              </Card>
            )}
            {school.subjects.length > 0 && (
              <Card title={t('eduSubjects')} subtitle={t('eduAverage')}>
                <div className="mt-2 h-52">{chart(school.subjects, pct, '#10b981')}</div>
              </Card>
            )}
            {school.attendance.length > 0 && (
              <Card title={t('eduAttendance')} subtitle={t('eduAttendanceRate')} icon={<UserCheck />}>
                <div className="mt-2 h-52">{chart(school.attendance, pct, '#3b82f6')}</div>
              </Card>
            )}
          </div>
        </Section>
      )}

      {loans.length > 0 && (
        <Section title={t('loans')}>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {loans.map((l) => (
              <Card key={l.name} title={l.name} subtitle={t('loanTotalPaid')} icon={<Landmark />}>
                <div className="mt-2 h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={[{ name: l.name, principal: l.principal, interest: l.interest, fees: l.fees }]} margin={{ left: -12, right: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={grid} />
                      <XAxis dataKey="name" stroke={axis} fontSize={11} tickLine={false} axisLine={false} />
                      <YAxis
                        stroke={axis}
                        fontSize={11}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => (l.currency === 'KHR' ? `${Math.round(v / 1000)}k` : `$${v}`)}
                      />
                      <Tooltip cursor={{ fill: 'transparent' }} formatter={(v) => fmtMoney(Number(v), l.currency)} {...tooltip} />
                      <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="principal" name={t('loanPrincipalPart')} stackId="a" fill="#10b981" maxBarSize={56} />
                      <Bar dataKey="interest" name={t('loanInterestPart')} stackId="a" fill="#f59e0b" maxBarSize={56} />
                      <Bar dataKey="fees" name={t('loanFeesPart')} stackId="a" fill="#8b5cf6" radius={[6, 6, 0, 0]} maxBarSize={56} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            ))}
          </div>
          <p className="mt-2 flex items-center gap-2 px-1 text-footnote text-slate-500 dark:text-slate-400">
            <IconTile icon={<Landmark />} tone="gray" size="sm" /> {t('loanNotExpense')}
          </p>
        </Section>
      )}
    </>
  );
};
