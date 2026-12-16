import { rielOf, usdToRiel } from '@shared/constants';
import { todayISO } from '@shared/dates';
import { refillStats } from '@shared/gas';
import type { Expense, TranslateFn } from '@shared/types';
import { rielPerM3, unpaidBill } from '@shared/water';
import { CalendarClock, Droplet, Flame, Gauge, Info, Timer, Zap } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { Button, Card, EmptyState, IconTile, List, ListRow, Section, Segmented, StatTile, uiLocale } from '../UI';
import { UsualBillsCard } from '../UsualBills';

const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
// In lists, this year's dates leave the year out (more room for what matters).
const listDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), {
    day: 'numeric',
    month: 'short',
    ...(iso.slice(0, 4) === todayISO().slice(0, 4) ? {} : { year: 'numeric' }),
  });
const byNewest = (a: Expense, b: Expense) => b.date.localeCompare(a.date);

const metered = (list: Expense[]) => ({
  spent: list.reduce((a, r) => a + r.amount, 0),
  units: list.reduce((a, r) => a + Math.max(0, (r.currentReading || 0) - (r.previousReading || 0)), 0),
  avg: list.length ? list.reduce((a, r) => a + r.amount, 0) / list.length : 0,
  count: list.length,
});

interface Props {
  expenses: Expense[];
  t: TranslateFn;
  utilityTab: 'gas' | 'electric' | 'water';
  setUtilityTab: (t: 'gas' | 'electric' | 'water') => void;
  onAddExpense: (category: 'Gas' | 'Electricity' | 'Water') => void;
  onView?: (e: Expense) => void;
}

/** Fuel, electricity and water: a summary for each and the list of bills or refills. */
export const UtilitiesTab: React.FC<Props> = ({ expenses, t, utilityTab, setUtilityTab, onAddExpense, onView }) => {
  const gasRecords = useMemo(() => expenses.filter((e) => e.category === 'Gas').sort(byNewest), [expenses]);
  const electricRecords = useMemo(() => expenses.filter((e) => e.category === 'Electricity').sort(byNewest), [expenses]);
  const waterRecords = useMemo(() => expenses.filter((e) => e.category === 'Water').sort(byNewest), [expenses]);

  const today = todayISO();
  const gas = useMemo(() => {
    // Only refills with a price count towards the average (lines from a bank statement have no litres or price).
    const priced = gasRecords.filter((r) => (r.pricePerLiter ?? 0) > 0);
    const rielPriced = priced.filter((r) => r.currency === 'KHR').length;
    const avgPrice = priced.length ? priced.reduce((a, r) => a + (r.pricePerLiter || 0), 0) / priced.length : 0;
    return {
      // Everything is kept in dollars; riel payments are also shown in riel.
      spent: gasRecords.reduce((a, r) => a + r.amount, 0),
      spentKhr: gasRecords.filter((r) => r.currency === 'KHR').reduce((a, r) => a + rielOf(r), 0),
      liters: gasRecords.reduce((a, r) => a + (r.liters || 0), 0),
      price: !priced.length ? '—' : rielPriced * 2 >= priced.length ? `${usdToRiel(avgPrice).toLocaleString()} ៛` : `$${avgPrice.toFixed(2)}`,
      ...refillStats(gasRecords, today),
    };
  }, [gasRecords, today]);
  const days = (n: number) => t(n === 1 ? 'dayCount' : 'daysCount').replace('{n}', String(n));

  const electric = useMemo(() => metered(electricRecords), [electricRecords]);
  const water = useMemo(() => {
    const base = metered(waterRecords);
    const spentRiel = waterRecords.reduce((a, r) => a + rielOf(r), 0);
    // Cost per m³ only from bills that have readings, so a bill typed as just an amount doesn't skew it.
    const withUse = waterRecords.filter((r) => (r.currentReading ?? 0) > (r.previousReading ?? 0));
    const perM3 = rielPerM3(
      withUse.reduce((a, r) => a + rielOf(r), 0),
      withUse.reduce((a, r) => a + ((r.currentReading ?? 0) - (r.previousReading ?? 0)), 0),
    );
    return { ...base, spentRiel, perM3, avgRiel: base.count ? Math.round(spentRiel / base.count) : 0 };
  }, [waterRecords]);

  const now = new Date();
  const start = Math.floor(now.getMonth() / 2) * 2;
  const month = (m: number) => new Date(2000, m, 1).toLocaleDateString(uiLocale(), { month: 'short' });
  const billingPeriod = `${month(start)}–${month(start + 1)} ${now.getFullYear()}`;

  const money = (e: Expense, riel = false) => (riel || e.currency === 'KHR' ? `${rielOf(e).toLocaleString()} ៛` : `$${e.amount.toFixed(2)}`);

  const list = (
    records: Expense[],
    icon: React.ReactNode,
    tone: 'orange' | 'amber' | 'teal',
    subtitle: (r: Expense) => React.ReactNode,
    trailing: (r: Expense) => React.ReactNode,
    empty: string,
    addFirst: string,
    category: 'Gas' | 'Electricity' | 'Water',
  ) =>
    records.length ? (
      <List>
        {records.map((r) => (
          <ListRow
            key={r.id}
            onClick={onView ? () => onView(r) : undefined}
            chevron={false}
            leading={<IconTile icon={icon} tone={tone} />}
            title={category === 'Gas' && r.location && !r.title.toLowerCase().includes(r.location.toLowerCase()) ? `${r.title} · ${r.location}` : r.title}
            subtitle={subtitle(r)}
            trailing={trailing(r)}
          />
        ))}
      </List>
    ) : (
      <List>
        <EmptyState
          icon={icon}
          title={empty}
          action={
            <Button size="sm" onClick={() => onAddExpense(category)}>
              {addFirst}
            </Button>
          }
        />
      </List>
    );

  return (
    <div className="space-y-5">
      <UsualBillsCard payments={expenses} today={today} t={t} />
      <Segmented
        value={utilityTab}
        onChange={setUtilityTab}
        options={[
          { value: 'gas' as const, label: `${t('gas')} ${gasRecords.length}`, icon: <Flame /> },
          { value: 'electric' as const, label: `${t('electricity')} ${electricRecords.length}`, icon: <Zap /> },
          { value: 'water' as const, label: `${t('water')} ${waterRecords.length}`, icon: <Droplet /> },
        ]}
      />

      {utilityTab === 'gas' ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <StatTile
              icon={<Flame />}
              tone="orange"
              label={t('totalSpent')}
              value={`$${gas.spent.toFixed(2)}`}
              hint={gas.spentKhr > 0 ? t('ofWhichRiel').replace('{amount}', `${gas.spentKhr.toLocaleString()} ៛`) : undefined}
            />
            <StatTile label={`${t('liters')} (${t('all')})`} value={`${gas.liters.toFixed(1)} L`} />
            <StatTile label={t('pricePerLiterShort')} value={gas.price} />
            <StatTile label={t('daysSinceRefill')} value={gas.daysSinceLast ?? '—'} />
          </div>
          {gas.typicalDays !== undefined && (
            <Card>
              <p className="text-headline text-slate-900 dark:text-white">{t('refillRhythm')}</p>
              <ul className="mt-3 space-y-3">
                <RhythmRow icon={<Timer />} label={t('typicalRefillGap')} value={t('everyNDays').replace('{n}', String(gas.typicalDays))} />
                {gas.nextRefill && (
                  <RhythmRow
                    icon={<CalendarClock />}
                    label={t('nextRefill')}
                    value={gas.nextRefill <= today ? t('refillDueNow') : shortDate(gas.nextRefill)}
                    tone={gas.nextRefill <= today ? 'text-amber-700 dark:text-amber-300' : undefined}
                  />
                )}
                {gas.costPerDay !== undefined && (
                  <RhythmRow
                    icon={<Gauge />}
                    label={t('fuelPerDay')}
                    value={`$${gas.costPerDay.toFixed(2)}${gas.litersPerDay ? ` · ${gas.litersPerDay.toFixed(1)} L` : ''}`}
                  />
                )}
              </ul>
            </Card>
          )}
          <Section title={t('gasRefillHistory')}>
            {list(
              gasRecords,
              <Flame />,
              'orange',
              (r) => {
                const gap = gas.sincePrevious.get(r.id);
                return [listDate(r.date), gap !== undefined ? t('afterPreviousRefill').replace('{days}', days(gap)) : undefined].filter(Boolean).join(' · ');
              },
              (r) => (
                <div>
                  <div className="font-semibold">{money(r)}</div>
                  {r.liters ? (
                    <div className="text-caption text-slate-500 dark:text-slate-400">
                      {r.liters} L ×{' '}
                      {r.currency === 'KHR'
                        ? `${(r.liters ? Math.round(rielOf(r) / r.liters) : usdToRiel(r.pricePerLiter || 0)).toLocaleString()} ៛`
                        : `$${(r.pricePerLiter || 0).toFixed(2)}`}
                    </div>
                  ) : null}
                </div>
              ),
              t('noGasRefills'),
              t('addFirstRefill'),
              'Gas',
            )}
          </Section>
        </>
      ) : utilityTab === 'water' ? (
        <>
          <p className="flex items-center gap-2 px-1 text-footnote text-slate-500 dark:text-slate-400">
            <Info size={16} className="shrink-0" /> {t('billingNote')} · {billingPeriod}
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <StatTile
              icon={<Droplet />}
              tone="teal"
              label={t('totalSpent')}
              value={`${water.spentRiel.toLocaleString()} ៛`}
              hint={`$${water.spent.toFixed(2)}`}
            />
            <StatTile label={`${t('m3Unit')} (${t('all')})`} value={`${Math.round(water.units * 100) / 100} ${t('m3Unit')}`} />
            <StatTile label={t('avgPerBill')} value={`${water.avgRiel.toLocaleString()} ៛`} />
            <StatTile label={t('wbAvgPerM3')} value={water.perM3 === null ? '—' : `${water.perM3.toLocaleString()} ៛`} />
          </div>
          <Section title={t('waterBillHistory')}>
            {list(
              waterRecords,
              <Droplet />,
              'teal',
              (r) => {
                const base = [shortDate(r.date), `${Math.max(0, (r.currentReading || 0) - (r.previousReading || 0))} ${t('m3Unit')}`].join(' · ');
                const unpaid = unpaidBill(r, today);
                if (!unpaid) return base;
                return (
                  <>
                    {base}
                    <span className={`block font-semibold ${unpaid.days < 0 ? 'text-rose-600 dark:text-rose-300' : 'text-amber-700 dark:text-amber-300'}`}>
                      {unpaid.days < 0 ? t('wbLateTag').replace('{n}', String(-unpaid.days)) : t('wbUnpaidTag').replace('{date}', listDate(unpaid.due))}
                    </span>
                  </>
                );
              },
              (r) => (
                <div>
                  <div className="font-semibold">{money(r, true)}</div>
                  <div className="text-caption text-slate-500 dark:text-slate-400">${r.amount.toFixed(2)}</div>
                </div>
              ),
              t('noWaterBills'),
              t('addFirstWaterBill'),
              'Water',
            )}
          </Section>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <StatTile icon={<Zap />} tone="amber" label={t('totalSpent')} value={`$${electric.spent.toFixed(2)}`} />
            <StatTile label={t('totalKwh')} value={`${electric.units} ${t('kwhUnit')}`} />
            <StatTile label={t('monthlyCost')} value={`$${electric.avg.toFixed(2)}`} />
            <StatTile label={t('total')} value={electric.count} />
          </div>
          <Section title={t('electricBillHistory')}>
            {list(
              electricRecords,
              <Zap />,
              'amber',
              (r) => [shortDate(r.date), `${Math.max(0, (r.currentReading || 0) - (r.previousReading || 0))} ${t('kwhUnit')}`].join(' · '),
              (r) => (
                <div>
                  <div className="font-semibold">{money(r, true)}</div>
                  <div className="text-caption text-slate-500 dark:text-slate-400">${r.amount.toFixed(2)}</div>
                </div>
              ),
              t('noElectricBills'),
              t('addFirstBill'),
              'Electricity',
            )}
          </Section>
        </>
      )}
    </div>
  );
};

const RhythmRow: React.FC<{ icon: React.ReactNode; label: string; value: string; tone?: string }> = ({ icon, label, value, tone }) => (
  <li className="flex items-center gap-3">
    <IconTile icon={icon} tone="orange" size="sm" />
    <span className="flex-1 min-w-0 text-body text-slate-600 dark:text-slate-300">{label}</span>
    <span className={`text-body font-semibold tabular-nums ${tone ?? 'text-slate-900 dark:text-white'}`}>{value}</span>
  </li>
);
