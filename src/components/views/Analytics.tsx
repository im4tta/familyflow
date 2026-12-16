import { addDays, todayISO } from '@shared/dates';
import { frequencyLabel } from '@shared/frequency';
import { refillStats } from '@shared/gas';
import type { Caregiver, Expense, GrowthRecord, MedicalRecord, Milestone, TranslateFn, Trip } from '@shared/types';
import { readableTitle } from '@shared/vaccines';
import {
  Activity,
  DollarSign,
  Download,
  FileSpreadsheet,
  FileText,
  Flame,
  Heart,
  Map as MapIcon,
  RefreshCw,
  Ruler,
  Search,
  Star,
  Syringe,
  Thermometer,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { exportToCSV } from '../../services/exportService';
import { utilityRows } from '../../services/reportData';
import { FamilyAnalytics } from '../analytics/FamilyAnalytics';
import { FilterPicker, MultiFilterPicker } from '../FilterSheet';
import { toast } from '../Toast';
import {
  Badge,
  Button,
  Card,
  DetailHeader,
  EmptyState,
  IconButton,
  IconTile,
  InfoList,
  Input,
  List,
  ListRow,
  Modal,
  PageHero,
  Section,
  Segmented,
  StatTile,
  type Tone,
} from '../UI';

interface Props {
  expenses: Expense[];
  healthRecords: MedicalRecord[];
  growthRecords: GrowthRecord[];
  milestones: Milestone[];
  trips: Trip[];
  caregivers: Caregiver[];
  isDark: boolean;
  lang: 'en' | 'km';
  t: TranslateFn;
}

const firstOfYear = () => `${todayISO().slice(0, 4)}-01-01`;

const HEALTH_COLORS = ['#3b82f6', '#10b981', '#ef4444', '#f59e0b', '#8b5cf6', '#ec4899'];
const VACCINE_COLORS = ['#10b981', '#3b82f6', '#ef4444', '#f59e0b']; // Green, Blue, Red, Orange

export const AnalyticsView: React.FC<Props> = ({ expenses, healthRecords, growthRecords, milestones, trips, caregivers, isDark, lang, t }) => {
  const [activeTab, setActiveTab] = useState<'reports' | 'history'>('reports');
  const [startDate, setStartDate] = useState(() => firstOfYear());
  const [endDate, setEndDate] = useState(todayISO());

  // History Tab State
  const [historySearch, setHistorySearch] = useState('');
  // The record types shown in History; none chosen shows everything.
  const [historyTypes, setHistoryTypes] = useState<string[]>([]);
  const [selectedHistoryItem, setSelectedHistoryItem] = useState<any>(null);

  const [exporting, setExporting] = useState<'xlsx' | 'pdf' | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [historyLimit, setHistoryLimit] = useState(50);

  const filterTexts = { apply: t('apply'), reset: t('resetFilter'), all: t('all') };

  const rangePresets = [
    { key: 'thisMonth', range: () => [`${todayISO().slice(0, 7)}-01`, todayISO()] },
    { key: 'last30Days', range: () => [addDays(todayISO(), -30), todayISO()] },
    { key: 'thisYear', range: () => [firstOfYear(), todayISO()] },
    { key: 'allTime', range: () => [earliestDate, todayISO()] },
  ] as const;

  const exportExcel = async () => {
    setExporting('xlsx');
    try {
      const { exportWorkbook } = await import('../../services/workbook');
      await exportWorkbook({ expenses, healthRecords, growthRecords, milestones, trips, caregivers, startDate, endDate, lang, t });
    } catch {
      toast(t('exportFailed'), 'error');
    } finally {
      setExporting(null);
    }
  };

  const exportReport = async () => {
    // Open the tab inside the tap (before any await) or the browser treats it as a blocked pop-up.
    const win = window.open('', '_blank');
    if (!win) return toast(t('noPopup'), 'error');
    setExporting('pdf');
    try {
      const [{ renderReport, showReport }, data] = await Promise.all([import('../../services/reportService'), import('../../services/reportData')]);
      const rows = utilityRows(filteredExpenses);
      showReport(
        win,
        renderReport({
          title: t('analyticsTitle'),
          dateRange: `${startDate} - ${endDate}`,
          lang,
          t,
          kpis: [
            { label: t('periodSpending'), value: `$${totalSpent.toFixed(0)}` },
            { label: t('milestones'), value: `${milestonesAchieved}` },
            { label: t('healthEvents'), value: `${filteredHealth.length}` },
            { label: t('sickDaysAvg'), value: `${avgDuration} ${t('days')}` },
          ],
          expenseByMonth,
          categories: data.spendByCategory(filteredExpenses).map((c) => ({ ...c, name: t(c.name.toLowerCase()) })),
          vaccineStatus: vaccineStatusData,
          healthByType,
          illnessByMonth,
          children: data.childSummaries(caregivers, healthRecords, new Date()),
          growth: data.growthRows(growthRecords),
          utilities: data.utilityTotals(rows),
          expenseTable: filteredExpenses.map((e) => ({
            date: e.date,
            title: e.title,
            category: t(e.category.toLowerCase()),
            amount: `$${e.amount.toFixed(2)}`,
          })),
          healthTable: filteredHealth.map((h) => ({
            date: h.date,
            title: readableTitle(h.title, t),
            type: t(h.type.toLowerCase()),
            status: t(h.status.toLowerCase()),
          })),
        }),
      );
    } catch {
      win.close();
      toast(t('exportFailed'), 'error');
    } finally {
      setExporting(null);
    }
  };

  const earliestDate = useMemo(
    () => [...expenses.map((e) => e.date), ...healthRecords.map((h) => h.date), ...growthRecords.map((g) => g.date)].filter(Boolean).sort()[0] ?? firstOfYear(),
    [expenses, healthRecords, growthRecords],
  );

  // Filter data based on date range
  const filteredExpenses = useMemo(() => expenses.filter((e) => e.date >= startDate && e.date <= endDate), [expenses, startDate, endDate]);

  const filteredHealth = useMemo(() => healthRecords.filter((r) => r.date >= startDate && r.date <= endDate), [healthRecords, startDate, endDate]);

  const filteredVaccines = useMemo(() => healthRecords.filter((r) => r.type === 'Vaccine'), [healthRecords]);

  const filteredMilestones = useMemo(
    () => milestones.filter((m) => !m.dateCompleted || (m.dateCompleted >= startDate && m.dateCompleted <= endDate)),
    [milestones, startDate, endDate],
  );

  const filteredTrips = useMemo(() => trips.filter((tr) => tr.startDate >= startDate && tr.startDate <= endDate), [trips, startDate, endDate]);

  // Calculations
  const totalSpent = filteredExpenses.reduce((acc, curr) => acc + curr.amount, 0);
  const milestonesAchieved = milestones.filter((m) => m.completed && m.dateCompleted && m.dateCompleted >= startDate && m.dateCompleted <= endDate).length;

  // Health Specific Metrics
  const illnesses = filteredHealth.filter((r) => r.type === 'Illness');
  const _totalIllnesses = illnesses.length;
  const completedIllnesses = illnesses.filter((r) => r.endDate);

  const avgDuration = useMemo(() => {
    if (completedIllnesses.length === 0) return 0;
    const totalDays = completedIllnesses.reduce((acc, curr) => {
      if (!curr.endDate) return acc;
      const start = new Date(curr.date).getTime();
      const end = new Date(curr.endDate).getTime();
      const days = Math.ceil((end - start) / (1000 * 3600 * 24));
      return acc + (days || 1);
    }, 0);
    return (totalDays / completedIllnesses.length).toFixed(1);
  }, [completedIllnesses]);

  // Chart Data Preparation
  const expenseByMonth = useMemo(() => {
    const data: Record<string, number> = {};
    filteredExpenses.forEach((e) => {
      const month = e.date.substring(0, 7); // YYYY-MM
      data[month] = (data[month] || 0) + e.amount;
    });
    return Object.entries(data)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [filteredExpenses]);

  const healthByType = useMemo(() => {
    const data: Record<string, number> = {};
    filteredHealth.forEach((r) => {
      const translatedType = t(r.type.toLowerCase() as any);
      data[translatedType] = (data[translatedType] || 0) + 1;
    });
    return Object.entries(data).map(([name, value]) => ({ name, value }));
  }, [filteredHealth, t]);

  const vaccineStatusData = useMemo(() => {
    const completed = filteredVaccines.filter((v) => v.status === 'Completed').length;
    const scheduled = filteredVaccines.filter((v) => v.status === 'Scheduled').length;
    const overdue = filteredVaccines.filter((v) => v.status === 'Overdue').length;

    const data = [
      { name: t('completed'), value: completed },
      { name: t('scheduled'), value: scheduled },
    ];

    if (overdue > 0) data.push({ name: t('overdue'), value: overdue });

    return data;
  }, [filteredVaccines, t]);

  const illnessByMonth = useMemo(() => {
    const data: Record<string, number> = {};
    illnesses.forEach((r) => {
      const month = r.date.substring(0, 7);
      data[month] = (data[month] || 0) + 1;
    });
    return Object.entries(data)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [illnesses]);

  // Gas Tracking Metrics
  const gasRecords = useMemo(() => expenses.filter((e) => e.category === 'Gas'), [expenses]);
  const filteredGas = useMemo(() => gasRecords.filter((e) => e.date >= startDate && e.date <= endDate), [gasRecords, startDate, endDate]);

  const gasByMonth = useMemo(() => {
    const data: Record<string, number> = {};
    filteredGas.forEach((e) => {
      const month = e.date.substring(0, 7);
      data[month] = (data[month] || 0) + e.amount;
    });
    return Object.entries(data)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [filteredGas]);

  const gasTotalSpent = filteredGas.reduce((acc, r) => acc + r.amount, 0);
  const gasTotalLiters = filteredGas.reduce((acc, r) => acc + (r.liters || 0), 0);
  // Refills with a price only: bank statement lines have no litres or price and would pull the average towards zero.
  // How long a tank lasts, over all refills (not just the chosen period: gaps need the refill before).
  const gasRhythm = useMemo(() => refillStats(gasRecords, todayISO()), [gasRecords]);
  const pricedGas = filteredGas.filter((r) => (r.pricePerLiter ?? 0) > 0);
  const gasAvgPrice = pricedGas.length > 0 ? pricedGas.reduce((acc, r) => acc + (r.pricePerLiter || 0), 0) / pricedGas.length : 0;

  // Electric Tracking Metrics
  const electricRecords = useMemo(() => expenses.filter((e) => e.category === 'Electricity'), [expenses]);
  const filteredElectric = useMemo(() => electricRecords.filter((e) => e.date >= startDate && e.date <= endDate), [electricRecords, startDate, endDate]);

  const electricByMonth = useMemo(() => {
    const data: Record<string, number> = {};
    filteredElectric.forEach((e) => {
      const month = e.date.substring(0, 7);
      data[month] = (data[month] || 0) + e.amount;
    });
    return Object.entries(data)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [filteredElectric]);

  const electricTotalSpent = filteredElectric.reduce((acc, r) => acc + r.amount, 0);
  const electricTotalKwh = filteredElectric.reduce((acc, r) => acc + Math.max(0, (r.currentReading || 0) - (r.previousReading || 0)), 0);

  // House Utilities Total
  const utilitiesTotal = gasTotalSpent + electricTotalSpent;

  // Unified History List
  const unifiedHistory = useMemo(() => {
    let items: any[] = [
      ...expenses.map((e) => ({ ...e, recordType: 'Expense', displayDate: e.date, displayTitle: e.title, detail: `$${e.amount}` })),
      ...healthRecords.map((h) => ({
        ...h,
        recordType: 'Health',
        subType: h.type,
        displayDate: h.date,
        displayTitle: readableTitle(h.title, t),
        detail: t(h.type.toLowerCase()),
      })),
      ...milestones
        .filter((m) => m.completed)
        .map((m) => ({ ...m, recordType: 'Milestone', displayDate: m.dateCompleted ?? '', displayTitle: m.title, detail: t(m.category.toLowerCase()) })),
      ...trips.map((tr) => ({ ...tr, recordType: 'Trip', displayDate: tr.startDate, displayTitle: tr.title, detail: tr.location })),
      ...growthRecords.map((g) => ({
        ...g,
        recordType: 'Growth',
        displayDate: g.date,
        displayTitle: t('growthCharts'),
        detail: `${g.heightCm}cm / ${g.weightKg}kg`,
      })),
    ];

    // Filter
    if (historyTypes.length) {
      items = items.filter((i) => historyTypes.some((type) => i.recordType === type || i.subType === type || i.category === type));
    }

    // Search
    if (historySearch) {
      const lower = historySearch.toLowerCase();
      items = items.filter(
        (i) => i.displayTitle.toLowerCase().includes(lower) || i.detail?.toString().toLowerCase().includes(lower) || i.displayDate.includes(lower),
      );
    }

    return items.sort((a, b) => new Date(b.displayDate).getTime() - new Date(a.displayDate).getTime());
  }, [expenses, healthRecords, milestones, trips, growthRecords, historyTypes, historySearch, t]);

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
  const legend = { iconType: 'circle' as const, iconSize: 8, wrapperStyle: { fontSize: 12 } };
  const empty = (icon: React.ReactNode, text: string) => (
    <div className="h-full flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
      <IconTile icon={icon} tone="gray" />
      <p className="text-footnote">{text}</p>
    </div>
  );

  const hasAnything = expenses.length + healthRecords.length + milestones.length + trips.length + growthRecords.length > 0;
  const recentUtilities = [...filteredGas, ...filteredElectric].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const shownHistory = unifiedHistory.slice(0, historyLimit);
  const sel = selectedHistoryItem;

  const csv: { key: string; label: string; icon: React.ReactNode; tone: Tone; rows: object[]; file: string }[] = [
    { key: 'exp', label: t('financialReport'), icon: <DollarSign />, tone: 'green', rows: filteredExpenses, file: `expenses_${startDate}_${endDate}` },
    { key: 'hl', label: t('healthRecords'), icon: <Heart />, tone: 'red', rows: filteredHealth, file: `health_${startDate}_${endDate}` },
    { key: 'vac', label: t('vaccination_nav'), icon: <Syringe />, tone: 'teal', rows: filteredVaccines, file: 'vaccination_history' },
    { key: 'gr', label: t('growthData'), icon: <Ruler />, tone: 'purple', rows: growthRecords, file: 'growth_data' },
    { key: 'ms', label: t('milestones'), icon: <Star />, tone: 'amber', rows: filteredMilestones, file: `milestones_${startDate}_${endDate}` },
    { key: 'tr', label: t('planning'), icon: <MapIcon />, tone: 'blue', rows: filteredTrips, file: `trips_${startDate}_${endDate}` },
  ];

  return (
    <div className="space-y-5">
      <PageHero
        title={t('analytics')}
        subtitle={`${startDate} – ${endDate}`}
        action={<IconButton label={t('exportData')} icon={<Download />} variant="tinted" onClick={() => setExportOpen(true)} />}
      />

      <Segmented
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { value: 'reports' as const, label: t('reports') },
          { value: 'history' as const, label: t('detailedHistory') },
        ]}
      />

      {activeTab === 'reports' ? (
        !hasAnything ? (
          <>
            <FamilyAnalytics caregivers={caregivers} isDark={isDark} lang={lang} t={t} />
            <List>
              <EmptyState icon={<FileText />} title={t('emptyAnalyticsTitle')} message={t('emptyAnalyticsMsg')} />
            </List>
          </>
        ) : (
          <>
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                <FilterPicker
                  label={t('filterPeriod')}
                  texts={filterTexts}
                  options={[...rangePresets.map((p) => ({ value: p.key as string, label: t(p.key) })), { value: 'custom', label: t('filterCustom') }]}
                  value={rangePresets.find((p) => p.range()[0] === startDate && p.range()[1] === endDate)?.key ?? 'custom'}
                  defaultValue="thisYear"
                  onApply={(key) => {
                    const preset = rangePresets.find((p) => p.key === key);
                    if (!preset) return;
                    const [from, to] = preset.range();
                    setStartDate(from);
                    setEndDate(to);
                  }}
                />
              </div>
              <div className="glass-panel rounded-2xl flex items-center gap-2 px-4 min-h-[48px]">
                <input
                  type="date"
                  aria-label={t('start')}
                  value={startDate}
                  max={endDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent text-base text-slate-900 dark:text-white focus:outline-none"
                />
                <span className="text-slate-500">–</span>
                <input
                  type="date"
                  aria-label={t('end')}
                  value={endDate}
                  min={startDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent text-base text-slate-900 dark:text-white focus:outline-none text-right"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              <StatTile icon={<DollarSign />} tone="green" label={t('periodSpending')} value={`$${totalSpent.toFixed(0)}`} />
              <StatTile icon={<Star />} tone="amber" label={t('milestones')} value={milestonesAchieved} />
              <StatTile icon={<Heart />} tone="red" label={t('healthEvents')} value={filteredHealth.length} />
              <StatTile icon={<Thermometer />} tone="orange" label={t('sickDaysAvg')} value={`${avgDuration} ${t('days')}`} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card title={t('monthlyExpenses')}>
                <div className="h-52 mt-2">
                  {expenseByMonth.length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={expenseByMonth} margin={{ left: -12, right: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={grid} />
                        <XAxis dataKey="name" stroke={axis} fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke={axis} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `$${v}`} />
                        <Tooltip cursor={{ fill: 'transparent' }} {...tooltip} />
                        <Bar dataKey="value" fill="rgb(var(--color-primary))" radius={[6, 6, 0, 0]} maxBarSize={28} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    empty(<DollarSign />, t('emptyPaymentsTitle'))
                  )}
                </div>
              </Card>

              <Card title={t('vaccineProgress')} subtitle={t('protectionLevel')}>
                <div className="h-52 mt-2">
                  {vaccineStatusData.some((d) => d.value > 0) ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={vaccineStatusData} innerRadius={48} outerRadius={72} paddingAngle={3} dataKey="value" stroke="none">
                          {vaccineStatusData.map((d, i) => (
                            <Cell key={d.name} fill={VACCINE_COLORS[i % VACCINE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip {...tooltip} />
                        <Legend {...legend} />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    empty(<Syringe />, t('noHealthData'))
                  )}
                </div>
              </Card>

              <Card title={t('healthBreakdown')} subtitle={t('recordsByType')}>
                <div className="h-52 mt-2">
                  {healthByType.length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={healthByType} innerRadius={48} outerRadius={72} paddingAngle={3} dataKey="value" stroke="none">
                          {healthByType.map((d, i) => (
                            <Cell key={d.name} fill={HEALTH_COLORS[i % HEALTH_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip {...tooltip} />
                        <Legend {...legend} />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    empty(<Heart />, t('noHealthData'))
                  )}
                </div>
              </Card>

              <Card title={t('illnessFrequency')} subtitle={t('illnessOverTime')}>
                <div className="h-52 mt-2">
                  {illnessByMonth.length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={illnessByMonth} margin={{ left: -20, right: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={grid} />
                        <XAxis dataKey="name" stroke={axis} fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis allowDecimals={false} stroke={axis} fontSize={11} tickLine={false} axisLine={false} />
                        <Tooltip cursor={{ stroke: '#f59e0b', strokeWidth: 1 }} {...tooltip} />
                        <Line
                          type="monotone"
                          dataKey="value"
                          stroke="#f59e0b"
                          strokeWidth={2.5}
                          dot={{ r: 3, strokeWidth: 2, fill: '#fff' }}
                          activeDot={{ r: 5 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  ) : (
                    empty(<Activity />, t('noIllnessData'))
                  )}
                </div>
              </Card>
            </div>

            <FamilyAnalytics caregivers={caregivers} isDark={isDark} lang={lang} t={t} />

            {(gasRecords.length > 0 || electricRecords.length > 0) && (
              <Section title={t('utilities')}>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <StatTile
                      icon={<Flame />}
                      tone="orange"
                      label={t('gas')}
                      value={`$${gasTotalSpent.toFixed(2)}`}
                      hint={[
                        `${gasTotalLiters.toFixed(1)} L · $${gasAvgPrice.toFixed(2)}/L`,
                        gasRhythm.typicalDays ? t('everyNDays').replace('{n}', String(gasRhythm.typicalDays)) : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    />
                    <StatTile
                      icon={<Zap />}
                      tone="amber"
                      label={t('electricity')}
                      value={`$${electricTotalSpent.toFixed(2)}`}
                      hint={`${electricTotalKwh} ${t('kwhUnit')}`}
                    />
                    <StatTile
                      icon={<DollarSign />}
                      tone="green"
                      label={t('total')}
                      value={`$${utilitiesTotal.toFixed(2)}`}
                      hint={`${filteredGas.length + filteredElectric.length} ${t('records')}`}
                    />
                    <StatTile
                      icon={<TrendingUp />}
                      tone="gray"
                      label={t('vsTotalSpend')}
                      value={`${totalSpent > 0 ? ((utilitiesTotal / totalSpent) * 100).toFixed(0) : 0}%`}
                    />
                  </div>

                  {(gasByMonth.length > 0 || electricByMonth.length > 0) && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {[
                        { key: 'gas', data: gasByMonth, color: '#f97316', title: t('gasSpendingByMonth') },
                        { key: 'el', data: electricByMonth, color: '#eab308', title: t('electricSpendingByMonth') },
                      ]
                        .filter((c) => c.data.length > 0)
                        .map((c) => (
                          <Card key={c.key} title={c.title}>
                            <div className="h-40 mt-2">
                              <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={c.data} margin={{ left: -12, right: 4 }}>
                                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={grid} />
                                  <XAxis dataKey="name" stroke={axis} fontSize={11} tickLine={false} axisLine={false} />
                                  <YAxis stroke={axis} fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `$${v}`} />
                                  <Tooltip cursor={{ fill: 'transparent' }} {...tooltip} />
                                  <Bar dataKey="value" fill={c.color} radius={[6, 6, 0, 0]} maxBarSize={24} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          </Card>
                        ))}
                    </div>
                  )}

                  {recentUtilities.length > 0 && (
                    <List>
                      {recentUtilities.map((r) => (
                        <ListRow
                          key={r.id}
                          leading={<IconTile icon={r.category === 'Gas' ? <Flame /> : <Zap />} tone={r.category === 'Gas' ? 'orange' : 'amber'} />}
                          title={r.title}
                          subtitle={[r.date, r.location].filter(Boolean).join(' · ')}
                          trailing={<span className="font-semibold">${r.amount.toFixed(2)}</span>}
                        />
                      ))}
                    </List>
                  )}
                </div>
              </Section>
            )}
          </>
        )
      ) : (
        <div className="space-y-3">
          <Input
            placeholder={t('search')}
            icon={<Search />}
            value={historySearch}
            onChange={(e) => {
              setHistorySearch(e.target.value);
              setHistoryLimit(50);
            }}
            type="search"
          />
          <div className="flex flex-wrap gap-2 -mt-1">
            <MultiFilterPicker
              label={t('filterType')}
              texts={filterTexts}
              options={HISTORY_TYPES.map((v) => ({ value: v, label: t(v.toLowerCase()) }))}
              value={historyTypes}
              onApply={(v) => {
                setHistoryTypes(v);
                setHistoryLimit(50);
              }}
            />
          </div>
          {unifiedHistory.length === 0 ? (
            <List>
              <EmptyState icon={<Search />} title={t('noRecordsFound')} />
            </List>
          ) : (
            <>
              <List>
                {shownHistory.map((item: any) => {
                  const kind = historyKind(item);
                  return (
                    <ListRow
                      key={`${item.recordType}-${item.id}`}
                      onClick={() => setSelectedHistoryItem(item)}
                      leading={<IconTile icon={kind.icon} tone={kind.tone} />}
                      title={item.displayTitle}
                      subtitle={[item.displayDate, item.recordType === 'Expense' ? t(item.category.toLowerCase()) : item.detail].filter(Boolean).join(' · ')}
                      trailing={item.recordType === 'Expense' ? <span className="font-semibold">${Number(item.amount).toFixed(2)}</span> : undefined}
                    />
                  );
                })}
              </List>
              {unifiedHistory.length > historyLimit && (
                <Button variant="outline" className="w-full" onClick={() => setHistoryLimit((n) => n + 50)}>
                  {t('more')} · {unifiedHistory.length - historyLimit}
                </Button>
              )}
            </>
          )}
        </div>
      )}

      <Modal isOpen={exportOpen} onClose={() => setExportOpen(false)} title={t('exportData')}>
        <p className="mb-3 text-footnote text-slate-500 dark:text-slate-400">
          {t('downloadReports')} · {startDate} – {endDate}
        </p>
        <List className="mb-5">
          <ListRow
            onClick={exporting ? undefined : exportReport}
            chevron={false}
            leading={<IconTile icon={<FileText />} tone="red" />}
            title={t('exportPDF')}
            trailing={exporting === 'pdf' ? <RefreshCw size={18} className="animate-spin text-slate-500" /> : undefined}
          />
          <ListRow
            onClick={exporting ? undefined : exportExcel}
            chevron={false}
            leading={<IconTile icon={<FileSpreadsheet />} tone="green" />}
            title={t('exportExcel')}
            trailing={exporting === 'xlsx' ? <RefreshCw size={18} className="animate-spin text-slate-500" /> : undefined}
          />
        </List>
        <Section title="CSV">
          <List>
            {csv.map((c) => (
              <ListRow
                key={c.key}
                onClick={c.rows.length ? () => exportToCSV(c.rows, c.file) : undefined}
                chevron={false}
                leading={<IconTile icon={c.icon} tone={c.tone} />}
                title={c.label}
                subtitle={`${c.rows.length} ${t('records')}`}
                trailing={<Download size={18} className={c.rows.length ? 'text-primary' : 'text-slate-300 dark:text-slate-600'} />}
              />
            ))}
          </List>
        </Section>
      </Modal>

      <Modal isOpen={!!sel} onClose={() => setSelectedHistoryItem(null)} title={t('recordDetails')}>
        {sel && (
          <div className="space-y-4">
            <DetailHeader
              icon={historyKind(sel).icon}
              tone={historyKind(sel).tone}
              title={sel.displayTitle}
              subtitle={sel.displayDate}
              badges={<Badge color="gray">{t(sel.subType?.toLowerCase()) || t(sel.recordType.toLowerCase())}</Badge>}
            />
            {sel.recordType === 'Expense' && (
              <InfoList
                items={[
                  { label: t('amount'), value: <span className="font-semibold">${Number(sel.amount).toFixed(2)}</span> },
                  { label: t('category'), value: t(sel.category.toLowerCase()) },
                  { label: t('recurringPayment'), value: sel.isSubscription && sel.frequency ? frequencyLabel(sel.frequency, t) : undefined },
                  { label: t('location'), value: sel.location },
                  { label: t('notes'), value: sel.notes },
                ]}
              />
            )}
            {sel.recordType === 'Health' && (
              <>
                <InfoList
                  items={[
                    { label: t('status'), value: t(sel.status.toLowerCase()) },
                    { label: t('provider'), value: sel.doctorName },
                    { label: t('medicineName'), value: sel.medicineName },
                    { label: t('usage'), value: sel.medicineUsage },
                    { label: t('notes'), value: sel.notes },
                  ]}
                />
                {sel.medicinePhotoUrl && <img src={sel.medicinePhotoUrl} alt={t('medication')} className="w-full max-h-48 object-cover rounded-xl" />}
              </>
            )}
            {sel.recordType === 'Milestone' && (
              <>
                <InfoList
                  items={[
                    { label: t('category'), value: t(sel.category.toLowerCase()) },
                    { label: t('ageAchieved'), value: sel.ageMonth != null ? `${sel.ageMonth} ${t('months')}` : undefined },
                    { label: t('notes'), value: sel.notes },
                  ]}
                />
                {sel.photoUrl && <img src={sel.photoUrl} alt={t('evidence')} className="w-full max-h-56 object-cover rounded-xl" />}
              </>
            )}
            {sel.recordType === 'Trip' && (
              <InfoList
                items={[
                  { label: t('location'), value: sel.location },
                  { label: t('start'), value: sel.startDate },
                  { label: t('end'), value: sel.endDate },
                ]}
              />
            )}
            {sel.recordType === 'Growth' && (
              <InfoList
                items={[
                  { label: t('age'), value: sel.ageMonths != null ? `${sel.ageMonths} ${t('months')}` : undefined },
                  { label: t('height'), value: `${sel.heightCm} cm` },
                  { label: t('weight'), value: `${sel.weightKg} kg` },
                  { label: 'BMI', value: sel.heightCm > 0 ? (sel.weightKg / (sel.heightCm / 100) ** 2).toFixed(1) : undefined },
                ]}
              />
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

const HISTORY_TYPES = ['Expense', 'Gas', 'Electricity', 'Health', 'Milestone', 'Trip', 'Growth'];

const historyKind = (item: { recordType: string; subType?: string; category?: string }): { icon: React.ReactNode; tone: Tone } => {
  switch (item.recordType) {
    case 'Expense':
      return item.category === 'Gas'
        ? { icon: <Flame />, tone: 'orange' }
        : item.category === 'Electricity'
          ? { icon: <Zap />, tone: 'amber' }
          : { icon: <DollarSign />, tone: 'green' };
    case 'Health':
      return item.subType === 'Vaccine' ? { icon: <Syringe />, tone: 'teal' } : { icon: <Heart />, tone: 'red' };
    case 'Milestone':
      return { icon: <Star />, tone: 'amber' };
    case 'Trip':
      return { icon: <MapIcon />, tone: 'blue' };
    default:
      return { icon: <Ruler />, tone: 'purple' };
  }
};
