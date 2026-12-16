import { STANDARD_MILESTONES, WHO_GROWTH_STANDARDS } from '@shared/constants';
import { todayISO } from '@shared/dates';
import { similarGrowth, similarMilestones } from '@shared/duplicates';
import type { GrowthRecord, Milestone, TranslateFn } from '@shared/types';
import { Brain, Check, Footprints, Loader2, Ruler, Scale, Smile, Trophy, Upload, Weight } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { deleteGrowthRecord, deleteMilestone, saveGrowthRecord, saveMilestone } from '../../services/api';
import { newId } from '../../services/id';
import { processImageUpload } from '../../services/imageUpload';
import { confirmNotDuplicate, confirmUnusual, deleteWithUndo, useDiscardGuard } from '../safety';
import { toast } from '../Toast';
import {
  AddButton,
  Badge,
  Button,
  Card,
  ConfettiBurst,
  DatePicker,
  DetailHeader,
  EmptyState,
  IconTile,
  InfoList,
  Input,
  List,
  ListRow,
  Modal,
  PageHero,
  RadioGroup,
  Section,
  Segmented,
  SheetActions,
  StatTile,
  TextArea,
  type Tone,
  uiLocale,
} from '../UI';

interface Props {
  milestones: Milestone[];
  onToggleMilestone: (id: string) => void;
  growthRecords: GrowthRecord[];
  onRefresh: (scope?: string[]) => void;
  isDark: boolean;
  t: TranslateFn;
  childDob?: string;
  /** The child these records belong to; new measurements and milestones are saved under it. */
  childId?: string;
  lang?: string;
  deepLink?: { id: string; type: string } | null;
  onConsumeDeepLink?: () => void;
}

/** A age in months as years, months, weeks and days ("1y 6m"). */
const formatAgeDisplay = (months: number) => {
  const y = Math.floor(months / 12);
  const m = Math.floor(months % 12);
  const weeks = Math.floor((months % 1) * 4.345);
  const days = Math.floor(((months % 1) * 4.345 - weeks) * 7);

  const parts = [];
  if (y > 0) parts.push(`${y}y`);
  if (m > 0) parts.push(`${m}m`);
  if (weeks > 0) parts.push(`${weeks}w`);
  if (days > 0) parts.push(`${days}d`);

  return parts.join(' ') || '0d';
};

/** The chart tooltip: the age at the point, the date it was measured (or the WHO average) and each line's value. */
const CustomTooltip = ({ active, payload, label, t }: { active?: boolean; payload?: any[]; label?: number | string; t: TranslateFn }) => {
  if (active && payload?.length) {
    const userPoint = payload.find(
      (p: any) => p.dataKey === 'weightKg' || p.dataKey === 'heightCm' || p.dataKey === 'bmi' || p.dataKey === 'headCircumferenceCm',
    );
    const date = userPoint?.payload?.date;
    const ageFormatted = formatAgeDisplay(Number(label));
    return (
      <div className="glass-modal p-3 rounded-xl min-w-[170px] shadow-lg">
        <p className="text-footnote font-semibold text-slate-900 dark:text-white">{ageFormatted}</p>
        <p className="text-caption text-slate-500 dark:text-slate-400 mb-2">{date ? date : t('whoAverage')}</p>
        <div className="space-y-1">
          {payload.map((p: any) => (
            <div key={p.dataKey} className="flex items-center justify-between gap-4 text-footnote">
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 min-w-0">
                <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                <span className="truncate max-w-[110px]">{p.name}</span>
              </span>
              <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{p.value}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return null;
};

export const DevelopmentView: React.FC<Props> = ({
  milestones: propMilestones,
  onToggleMilestone,
  growthRecords,
  onRefresh,
  isDark,
  t,
  childDob,
  childId,
  deepLink,
  onConsumeDeepLink,
}) => {
  const [activeTab, setActiveTab] = useState<'milestones' | 'growth'>('milestones');
  const [localMilestones, setLocalMilestones] = useState<Milestone[]>(propMilestones);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isGrowthModalOpen, setIsGrowthModalOpen] = useState(false);
  const [isViewGrowthModalOpen, setIsViewGrowthModalOpen] = useState(false);
  const [editingGrowthId, setEditingGrowthId] = useState<string | null>(null);
  const [viewingGrowthRecord, setViewingGrowthRecord] = useState<GrowthRecord | null>(null);
  const [growthFormData, setGrowthFormData] = useState<Partial<GrowthRecord>>({ date: todayISO() });
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [selectedMilestone, setSelectedMilestone] = useState<Milestone | null>(null);
  const [showConfetti, setShowConfetti] = useState(false);
  const [growthErrors, setGrowthErrors] = useState<{ date?: string; heightCm?: string; weightKg?: string }>({});
  const [milestoneError, setMilestoneError] = useState<string>();
  const { guard: growthGuard, markSaved: markGrowthSaved } = useDiscardGuard(t, isGrowthModalOpen, growthFormData);
  const { guard: milestoneGuard, markSaved: markMilestoneSaved } = useDiscardGuard(t, isEditModalOpen, selectedMilestone);
  useEffect(() => {
    if (isGrowthModalOpen) setGrowthErrors({});
  }, [isGrowthModalOpen]);
  useEffect(() => {
    if (isEditModalOpen) setMilestoneError(undefined);
  }, [isEditModalOpen]);

  const handleToggleWithConfetti = (id: string) => {
    const m = localMilestones.find((x) => x.id === id);
    if (m && !m.completed) {
      setShowConfetti(true);
      setTimeout(() => setShowConfetti(false), 3000);
    }
    onToggleMilestone(id);
  };

  const handleEditMilestone = (m: Milestone) => {
    setSelectedMilestone(m);
    setIsEditModalOpen(true);
  };
  const handleViewMilestone = useCallback((m: Milestone) => {
    setSelectedMilestone(m);
    setIsViewModalOpen(true);
  }, []);
  const handleAddNewMilestone = () => {
    setSelectedMilestone({ id: newId(), title: '', category: 'Physical', ageMonth: 0, completed: false, childId });
    setIsEditModalOpen(true);
  };

  const handleDeleteMilestone = async (id: string, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    const milestone = localMilestones.find((m) => m.id === id);
    if (!milestone) return;
    await deleteWithUndo(
      t,
      milestone.title,
      async () => {
        setIsViewModalOpen(false);
        const prevMilestones = [...localMilestones];
        setLocalMilestones((prev) => prev.filter((m) => m.id !== id));
        try {
          if (!(await deleteMilestone(id))) throw new Error(t('networkError'));
          await onRefresh(['milestones']);
        } catch (err) {
          setLocalMilestones(prevMilestones);
          toast(err instanceof Error ? err.message : t('networkError'), 'error');
          throw err;
        }
      },
      async () => {
        await saveMilestone(milestone);
        await onRefresh(['milestones']);
      },
    );
  };

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!selectedMilestone) return;
    const val = e.target.value;
    const updates: any = { title: val };
    const match = STANDARD_MILESTONES.find((m) => t(m.key as any) === val || m.key === val);
    if (match) {
      updates.ageMonth = match.age;
      updates.category = match.category;
      updates.title = t(match.key as any);
    }
    setSelectedMilestone((prev) => (prev ? { ...prev, ...updates } : null));
  };

  const calculateAgeFromDate = (dateStr: string) => {
    if (!childDob) return 0;
    const birth = new Date(childDob);
    const current = new Date(dateStr);
    const diffTime = current.getTime() - birth.getTime();
    if (Number.isNaN(diffTime) || diffTime < 0) return 0;
    const diffMonths = diffTime / (1000 * 60 * 60 * 24 * 30.4375);
    return parseFloat(diffMonths.toFixed(1));
  };

  const calculateBMI = (heightCm: number, weightKg: number) => {
    if (!heightCm || !weightKg) return 0;
    return weightKg / (heightCm / 100) ** 2;
  };

  const getBMICategory = (bmi: number) => {
    if (bmi < 18.5)
      return { label: 'Underweight', color: 'text-blue-500 dark:text-blue-400', bg: 'bg-blue-500', border: 'border-blue-200 dark:border-blue-900/50' };
    if (bmi < 25)
      return { label: 'Healthy Weight', color: 'text-green-500 dark:text-green-400', bg: 'bg-green-500', border: 'border-green-200 dark:border-green-900/50' };
    if (bmi < 30)
      return { label: 'Overweight', color: 'text-rust-500 dark:text-rust-400', bg: 'bg-rust-500', border: 'border-rust-200 dark:border-rust-900/50' };
    return { label: 'Obese', color: 'text-red-500 dark:text-red-400', bg: 'bg-red-500', border: 'border-red-200 dark:border-red-900/50' };
  };

  const handleOpenGrowthModal = (record?: GrowthRecord) => {
    if (record) {
      setEditingGrowthId(record.id);
      setGrowthFormData(record);
    } else {
      setEditingGrowthId(null);
      const today = todayISO();
      const initialAge = childDob ? calculateAgeFromDate(today) : undefined;
      setGrowthFormData({ date: today, ageMonths: initialAge, heightCm: undefined, weightKg: undefined, headCircumferenceCm: undefined });
    }
    setIsGrowthModalOpen(true);
  };

  const handleViewGrowth = (record: GrowthRecord) => {
    setViewingGrowthRecord(record);
    setIsViewGrowthModalOpen(true);
  };

  const handleSaveGrowth = async () => {
    const errors: typeof growthErrors = {};
    if (!growthFormData.date) errors.date = t('fieldRequired');
    if (!(Number(growthFormData.heightCm) > 0)) errors.heightCm = t('fieldRequired');
    if (!(Number(growthFormData.weightKg) > 0)) errors.weightKg = t('fieldRequired');
    setGrowthErrors(errors);
    if (Object.keys(errors).length) return;
    const record: GrowthRecord = {
      id: editingGrowthId || newId(),
      date: growthFormData.date || todayISO(),
      ageMonths: Number(growthFormData.ageMonths),
      heightCm: Number(growthFormData.heightCm),
      weightKg: Number(growthFormData.weightKg),
      headCircumferenceCm: Number(growthFormData.headCircumferenceCm) || 0,
      childId: growthFormData.childId ?? childId,
    };
    // Children don't shrink, and weight doesn't jump by a fifth between two check-ups: most likely a typo.
    const previous = growthRecords.filter((r) => r.id !== record.id && r.date < record.date).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (
      previous &&
      (record.heightCm < previous.heightCm - 1 ||
        record.heightCm > previous.heightCm * 1.25 ||
        Math.abs(record.weightKg - previous.weightKg) > previous.weightKg * 0.2)
    ) {
      const ok = await confirmUnusual(
        t,
        t('unusualGrowthTitle'),
        t('unusualGrowthMessage')
          .replace('{before}', `${previous.heightCm} cm · ${previous.weightKg} kg`)
          .replace('{now}', `${record.heightCm} cm · ${record.weightKg} kg`),
      );
      if (!ok) return;
    }
    const similar = similarGrowth(record, growthRecords).map((r) => `${r.date} · ${r.heightCm} cm · ${r.weightKg} kg`);
    if (!(await confirmNotDuplicate(t, similar))) return;
    try {
      await saveGrowthRecord(record);
      markGrowthSaved();
      setIsGrowthModalOpen(false);
      toast(t('saved'));
      onRefresh(['growth']);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('networkError'), 'error');
    }
  };

  const handleDeleteGrowth = async (id: string) => {
    const record = growthRecords.find((r) => r.id === id);
    if (!record) return;
    await deleteWithUndo(
      t,
      record.date,
      async () => {
        setIsViewGrowthModalOpen(false);
        try {
          await deleteGrowthRecord(id);
        } catch (err) {
          toast(err instanceof Error ? err.message : t('networkError'), 'error');
          throw err;
        } finally {
          onRefresh(['growth']);
        }
      },
      async () => {
        await saveGrowthRecord(record);
        onRefresh(['growth']);
      },
    );
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedMilestone) return;
    setIsCompressing(true);
    try {
      const optimizedDataUrl = await processImageUpload(file);
      setSelectedMilestone({ ...selectedMilestone, photoUrl: optimizedDataUrl });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not process that image.', 'error');
    } finally {
      setIsCompressing(false);
    }
  };

  const handleNoteSave = async () => {
    if (!selectedMilestone?.title?.trim()) {
      setMilestoneError(t('fieldRequired'));
      return;
    }
    if (selectedMilestone?.title) {
      const similar = similarMilestones(selectedMilestone, localMilestones).map((m) => m.title);
      if (!(await confirmNotDuplicate(t, similar))) return;
      markMilestoneSaved();
      setIsEditModalOpen(false);
      const milestoneToSave = { ...selectedMilestone };
      if (milestoneToSave.completed && !milestoneToSave.dateCompleted) {
        milestoneToSave.dateCompleted = todayISO();
      }
      if (milestoneToSave.completed && !selectedMilestone.completed) {
        setShowConfetti(true);
        setTimeout(() => setShowConfetti(false), 3000);
      }
      try {
        await saveMilestone(milestoneToSave);
        toast(t('saved'));
      } catch (err) {
        toast(err instanceof Error ? err.message : t('networkError'), 'error');
      }
      onRefresh(['milestones']);
    }
  };

  const _getActualAge = (completedDate?: string) => {
    if (!completedDate || !childDob) return 'N/A';
    const start = new Date(childDob);
    const end = new Date(completedDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
    const diffTime = end.getTime() - start.getTime();
    if (diffTime < 0) return 0;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return (diffDays / 30.44).toFixed(1);
  };

  useEffect(() => {
    setLocalMilestones(propMilestones);
  }, [propMilestones]);

  useEffect(() => {
    if (deepLink && onConsumeDeepLink) {
      if (deepLink.type === 'Milestone') {
        const milestone = localMilestones.find((m) => m.id === deepLink.id);
        if (milestone) {
          setActiveTab('milestones');
          handleViewMilestone(milestone);
          onConsumeDeepLink();
        }
      } else if (deepLink.type === 'Growth') {
        setActiveTab('growth');
        onConsumeDeepLink();
      }
    }
  }, [deepLink, localMilestones, onConsumeDeepLink, handleViewMilestone]);

  const chartData = useMemo(() => {
    const dataMap = new Map<number, any>();
    WHO_GROWTH_STANDARDS.forEach((d) => {
      dataMap.set(d.age, { ageMonths: d.age, standardHeight: d.height, standardWeight: d.weight, standardHead: d.headCircumference });
    });
    growthRecords.forEach((r) => {
      const existing = dataMap.get(r.ageMonths) || { ageMonths: r.ageMonths };
      existing.weightKg = r.weightKg;
      existing.heightCm = r.heightCm;
      existing.headCircumferenceCm = r.headCircumferenceCm;
      existing.date = r.date;
      if (r.heightCm > 0) {
        const heightM = r.heightCm / 100;
        const bmi = r.weightKg / (heightM * heightM);
        existing.bmi = parseFloat(bmi.toFixed(1));
      }
      dataMap.set(r.ageMonths, existing);
    });
    return Array.from(dataMap.values()).sort((a, b) => a.ageMonths - b.ageMonths);
  }, [growthRecords]);

  const sortedHistory = useMemo(() => {
    return [...growthRecords]
      .sort((a, b) => b.ageMonths - a.ageMonths)
      .map((r) => {
        let bmi = 'N/A';
        if (r.heightCm > 0) bmi = (r.weightKg / (r.heightCm / 100) ** 2).toFixed(1);
        return { ...r, bmi };
      });
  }, [growthRecords]);

  const progressStats = useMemo(() => {
    const cats = ['Physical', 'Cognitive', 'Social'];
    return cats.map((c) => {
      const total = localMilestones.filter((m) => m.category === c).length;
      const done = localMilestones.filter((m) => m.category === c && m.completed).length;
      return { category: c, total, done, percent: total > 0 ? (done / total) * 100 : 0 };
    });
  }, [localMilestones]);

  const CAT: Record<string, { icon: React.ReactNode; tone: Tone }> = {
    Physical: { icon: <Footprints />, tone: 'blue' },
    Cognitive: { icon: <Brain />, tone: 'purple' },
    Social: { icon: <Smile />, tone: 'green' },
  };
  const fmt = (iso?: string) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const chartMargin = { top: 8, right: 8, left: -12, bottom: 0 };
  const axis = { stroke: isDark ? '#64748b' : '#94a3b8', fontSize: 12, tickLine: false, axisLine: false };
  const grid = <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e293b' : '#eef2f7'} vertical={false} />;
  const legend = <Legend verticalAlign="top" height={32} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />;

  return (
    <div className="space-y-5">
      <ConfettiBurst show={showConfetti} />
      <PageHero
        title={t('development')}
        action={
          <AddButton
            text={t('add')}
            label={activeTab === 'milestones' ? t('addMilestone') : t('addGrowth')}
            onClick={() => (activeTab === 'milestones' ? handleAddNewMilestone() : handleOpenGrowthModal())}
          />
        }
      />
      <Segmented
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { value: 'milestones' as const, label: t('milestones') },
          { value: 'growth' as const, label: t('growth') },
        ]}
      />

      {activeTab === 'milestones' && (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-2.5">
            {progressStats.map((stat) => (
              <StatTile
                key={stat.category}
                icon={CAT[stat.category].icon}
                tone={CAT[stat.category].tone}
                label={t(stat.category.toLowerCase() as any)}
                value={`${stat.percent.toFixed(0)}%`}
                hint={`${stat.done}/${stat.total}`}
              />
            ))}
          </div>
          <Section title={t('milestones')}>
            <List>
              {localMilestones.length === 0 && (
                <EmptyState
                  icon={<Trophy />}
                  title={t('emptyMilestonesTitle')}
                  message={t('emptyMilestonesMsg')}
                  action={<AddButton text={t('addMilestone')} onClick={handleAddNewMilestone} />}
                />
              )}
              {[...localMilestones]
                .sort((a, b) => {
                  if (a.completed && b.completed) return new Date(b.dateCompleted || 0).getTime() - new Date(a.dateCompleted || 0).getTime();
                  if (!a.completed && !b.completed) return a.ageMonth - b.ageMonth;
                  return a.completed ? 1 : -1;
                })
                .map((m) => {
                  const standardInfo = STANDARD_MILESTONES.find((sm) => sm.key === m.title || t(sm.key as any) === m.title);
                  const expectedAge = m.ageMonth > 0 ? m.ageMonth : (standardInfo?.age ?? '?');
                  return (
                    <div key={m.id} className="flex items-center">
                      <button
                        type="button"
                        aria-pressed={m.completed}
                        aria-label={m.title}
                        onClick={() => handleToggleWithConfetti(m.id)}
                        className="shrink-0 pl-4 pr-1 self-stretch flex items-center"
                      >
                        <span
                          className={`size-6 rounded-full border-2 flex items-center justify-center transition ${m.completed ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-edge dark:border-edge-dark'}`}
                        >
                          {m.completed && <Check size={14} strokeWidth={3} />}
                        </span>
                      </button>
                      <ListRow
                        className="!pl-2"
                        onClick={() => handleViewMilestone(m)}
                        leading={
                          m.photoUrl ? (
                            <img src={m.photoUrl} alt="" className="size-10 rounded-xl object-cover" />
                          ) : (
                            <IconTile icon={CAT[m.category]?.icon ?? <Trophy />} tone={m.completed ? (CAT[m.category]?.tone ?? 'gray') : 'gray'} />
                          )
                        }
                        title={<span className={m.completed ? '' : 'text-slate-700 dark:text-slate-300'}>{m.title}</span>}
                        subtitle={`${t(m.category.toLowerCase() as any)} · ${m.completed ? fmt(m.dateCompleted) : `${t('expected')} ${expectedAge} ${t('months')}`}`}
                      />
                    </div>
                  );
                })}
            </List>
          </Section>
        </div>
      )}

      {activeTab === 'growth' && (
        <div className="space-y-5">
          <Card title={t('growthCharts')} subtitle={`${t('height')} · ${t('weight')}`}>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={chartMargin}>
                  {grid}
                  <XAxis dataKey="ageMonths" type="number" domain={[0, 'auto']} {...axis} />
                  <YAxis yAxisId="left" {...axis} stroke="#ec4899" />
                  <YAxis yAxisId="right" orientation="right" {...axis} stroke="#F97316" />
                  <Tooltip content={<CustomTooltip t={t} />} />
                  {legend}
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="standardWeight"
                    name={`${t('whoAverage')} ${t('weight')}`}
                    stroke="#ec4899"
                    strokeDasharray="5 5"
                    dot={false}
                    opacity={0.35}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="standardHeight"
                    name={`${t('whoAverage')} ${t('height')}`}
                    stroke="#F97316"
                    strokeDasharray="5 5"
                    dot={false}
                    opacity={0.35}
                  />
                  <Line yAxisId="left" type="monotone" dataKey="weightKg" name={`${t('weight')} (kg)`} stroke="#ec4899" strokeWidth={2.5} dot={{ r: 3 }} />
                  <Line yAxisId="right" type="monotone" dataKey="heightCm" name={`${t('height')} (cm)`} stroke="#F97316" strokeWidth={2.5} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Card title="BMI" subtitle={t('bmiSubtitle')}>
            <div className="h-56 w-full">
              {chartData.some((d) => d.bmi) ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={chartMargin}>
                    {grid}
                    <XAxis dataKey="ageMonths" type="number" domain={[0, 'auto']} {...axis} />
                    <YAxis domain={[10, 35]} {...axis} />
                    <Tooltip content={<CustomTooltip t={t} />} />
                    <Line type="monotone" dataKey="bmi" name="BMI" stroke="#8b5cf6" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <EmptyState icon={<Scale />} title={t('emptyGrowthTitle')} message={t('bmiNeedsData')} />
              )}
            </div>
          </Card>
          <Card title={t('headCirc')} subtitle={t('headCircSubtitle')}>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={chartMargin}>
                  {grid}
                  <XAxis dataKey="ageMonths" type="number" domain={[0, 'auto']} {...axis} />
                  <YAxis domain={['dataMin - 2', 'dataMax + 2']} {...axis} />
                  <Tooltip content={<CustomTooltip t={t} />} />
                  {legend}
                  <Line type="monotone" dataKey="standardHead" name={t('whoAverage')} stroke="#10b981" strokeDasharray="5 5" dot={false} opacity={0.35} />
                  <Line
                    type="monotone"
                    dataKey="headCircumferenceCm"
                    name={`${t('headCirc')} (cm)`}
                    stroke="#10b981"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
          <Section title={t('history_growth')}>
            <List>
              {sortedHistory.length === 0 && (
                <EmptyState
                  icon={<Ruler />}
                  title={t('emptyGrowthTitle')}
                  message={t('emptyGrowthMsg')}
                  action={<AddButton text={t('addGrowth')} onClick={() => handleOpenGrowthModal()} />}
                />
              )}
              {sortedHistory.map((record) => (
                <ListRow
                  key={record.id}
                  onClick={() => handleViewGrowth(record)}
                  leading={<IconTile icon={<Ruler />} tone="teal" />}
                  title={`${record.heightCm} cm · ${record.weightKg} kg`}
                  subtitle={`${fmt(record.date)} · ${record.ageMonths} ${t('months')}${record.headCircumferenceCm ? ` · ${record.headCircumferenceCm} cm` : ''}`}
                  trailing={
                    record.bmi && record.bmi !== 'N/A' ? (
                      <Badge color={parseFloat(record.bmi) < 18.5 ? 'blue' : parseFloat(record.bmi) > 25 ? 'orange' : 'green'}>BMI {record.bmi}</Badge>
                    ) : undefined
                  }
                />
              ))}
            </List>
          </Section>
        </div>
      )}

      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        guard={milestoneGuard}
        title={selectedMilestone && localMilestones.some((m) => m.id === selectedMilestone.id) ? t('edit') : t('addMilestone')}
        footer={
          <Button size="lg" className="w-full" onClick={() => handleNoteSave()} disabled={isCompressing}>
            {t('save')}
          </Button>
        }
      >
        {selectedMilestone && (
          <div>
            <RadioGroup
              label={t('category')}
              options={[
                { value: 'Physical', label: t('physical'), icon: <Footprints size={16} /> },
                { value: 'Cognitive', label: t('cognitive'), icon: <Brain size={16} /> },
                { value: 'Social', label: t('social'), icon: <Smile size={16} /> },
              ]}
              value={selectedMilestone.category}
              onChange={(v) => setSelectedMilestone({ ...selectedMilestone, category: v })}
              gridCols={3}
            />
            <Input
              label={t('title')}
              autoComplete="off"
              value={selectedMilestone.title}
              onChange={(e) => {
                handleTitleChange(e);
                setMilestoneError(undefined);
              }}
              error={milestoneError}
              list="milestone-suggestions-modal"
              placeholder={t('selectOrType')}
            />
            <datalist id="milestone-suggestions-modal">
              {STANDARD_MILESTONES.map((m) => (
                <option key={m.key} value={t(m.key as any)} />
              ))}
            </datalist>
            <div className="grid grid-cols-2 gap-4">
              <Input
                label={t('expected')}
                type="number"
                value={selectedMilestone.ageMonth?.toString() || ''}
                onChange={(e) => setSelectedMilestone({ ...selectedMilestone, ageMonth: parseFloat(e.target.value) || 0 })}
              />
              <DatePicker
                label={t('completedDate')}
                value={selectedMilestone.dateCompleted || ''}
                onChange={(e) => {
                  const date = e.target.value;
                  setSelectedMilestone((prev) => (prev ? { ...prev, dateCompleted: date, completed: !!date } : null));
                }}
              />
            </div>
            <div className="mb-4">
              <div
                className={`relative cursor-pointer w-full h-32 rounded-2xl flex items-center justify-center overflow-hidden ${isCompressing ? 'bg-primary/10' : 'bg-slate-100 dark:bg-white/[0.06]'}`}
              >
                {isCompressing ? (
                  <Loader2 className="animate-spin text-primary" size={32} />
                ) : selectedMilestone.photoUrl ? (
                  <img src={selectedMilestone.photoUrl} alt="Milestone" className="w-full h-full object-cover" />
                ) : (
                  <div className="text-center">
                    <Upload className="text-slate-500 mb-1.5 mx-auto" size={24} />
                    <p className="text-footnote font-medium text-slate-600 dark:text-slate-300">{t('uploadPhoto')}</p>
                  </div>
                )}
                <input
                  type="file"
                  className="opacity-0 absolute inset-0 cursor-pointer"
                  onChange={handlePhotoUpload}
                  accept="image/*"
                  disabled={isCompressing}
                />
              </div>
            </div>
            <TextArea
              label={t('notes')}
              value={selectedMilestone.notes || ''}
              onChange={(e) => setSelectedMilestone({ ...selectedMilestone, notes: e.target.value })}
            />
          </div>
        )}
      </Modal>

      {selectedMilestone && (
        <Modal isOpen={isViewModalOpen} onClose={() => setIsViewModalOpen(false)} title={t('recordDetails')}>
          <DetailHeader
            icon={CAT[selectedMilestone.category]?.icon ?? <Trophy />}
            tone={CAT[selectedMilestone.category]?.tone ?? 'gray'}
            title={selectedMilestone.title}
            subtitle={t(selectedMilestone.category.toLowerCase())}
            badges={<Badge color={selectedMilestone.completed ? 'green' : 'gray'}>{selectedMilestone.completed ? t('completed') : t('upcoming')}</Badge>}
          />
          {selectedMilestone.photoUrl && <img src={selectedMilestone.photoUrl} className="w-full max-h-64 object-cover rounded-2xl mb-4" alt="" />}
          <InfoList
            items={[
              { label: t('expected'), value: `${selectedMilestone.ageMonth} ${t('months')}` },
              { label: t('completedDate'), value: selectedMilestone.dateCompleted && fmt(selectedMilestone.dateCompleted) },
              { label: t('notes'), value: selectedMilestone.notes },
            ]}
          />
          <SheetActions
            editLabel={t('edit')}
            deleteLabel={t('delete')}
            onEdit={() => {
              setIsViewModalOpen(false);
              handleEditMilestone(selectedMilestone);
            }}
            onDelete={() => handleDeleteMilestone(selectedMilestone.id)}
          />
        </Modal>
      )}
      <Modal
        isOpen={isGrowthModalOpen}
        onClose={() => setIsGrowthModalOpen(false)}
        guard={growthGuard}
        title={editingGrowthId ? t('edit') : t('logMeasurement')}
        footer={
          <Button size="lg" className="w-full" onClick={handleSaveGrowth}>
            {editingGrowthId ? t('update') : t('save')}
          </Button>
        }
      >
        <div>
          <div className="grid grid-cols-2 gap-3">
            <DatePicker
              label={t('date')}
              error={growthErrors.date}
              value={growthFormData.date || ''}
              onChange={(e) => {
                const newDate = e.target.value;
                let newAge = growthFormData.ageMonths;
                if (childDob && newDate) newAge = calculateAgeFromDate(newDate);
                setGrowthFormData({ ...growthFormData, date: newDate, ageMonths: newAge });
              }}
            />
            <Input
              label={t('ageMonths')}
              type="number"
              value={growthFormData.ageMonths?.toString() || ''}
              onChange={(e) => setGrowthFormData({ ...growthFormData, ageMonths: parseFloat(e.target.value) || 0 })}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Input
              label={`${t('height')} (cm)`}
              error={growthErrors.heightCm}
              inputMode="decimal"
              type="number"
              value={growthFormData.heightCm?.toString() || ''}
              onChange={(e) => setGrowthFormData({ ...growthFormData, heightCm: parseFloat(e.target.value) || 0 })}
            />
            <Input
              label={`${t('weight')} (kg)`}
              error={growthErrors.weightKg}
              inputMode="decimal"
              type="number"
              value={growthFormData.weightKg?.toString() || ''}
              onChange={(e) => setGrowthFormData({ ...growthFormData, weightKg: parseFloat(e.target.value) || 0 })}
            />
            <Input
              label={`${t('headCirc')} (cm)`}
              type="number"
              value={growthFormData.headCircumferenceCm?.toString() || ''}
              onChange={(e) => setGrowthFormData({ ...growthFormData, headCircumferenceCm: parseFloat(e.target.value) || 0 })}
            />
          </div>
        </div>
      </Modal>
      {viewingGrowthRecord && (
        <Modal isOpen={isViewGrowthModalOpen} onClose={() => setIsViewGrowthModalOpen(false)} title={t('recordDetails')}>
          {(() => {
            const bmi = calculateBMI(viewingGrowthRecord.heightCm, viewingGrowthRecord.weightKg);
            const { label, color } = getBMICategory(bmi);
            const percent = Math.min(100, Math.max(0, ((bmi - 12) / (32 - 12)) * 100));
            return (
              <div>
                <DetailHeader icon={<Ruler />} tone="teal" title={`${viewingGrowthRecord.ageMonths} ${t('months')}`} subtitle={fmt(viewingGrowthRecord.date)} />
                <div className="grid grid-cols-2 gap-2.5 mb-4">
                  <StatTile icon={<Ruler />} tone="blue" label={t('height')} value={`${viewingGrowthRecord.heightCm} cm`} />
                  <StatTile icon={<Weight />} tone="pink" label={t('weight')} value={`${viewingGrowthRecord.weightKg} kg`} />
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.04]">
                  <div className="flex items-baseline justify-between">
                    <span className="text-footnote text-slate-500 dark:text-slate-400">BMI</span>
                    <span className={`text-footnote font-semibold ${color}`}>{label}</span>
                  </div>
                  <p className="text-title tabular-nums text-slate-900 dark:text-white">{bmi.toFixed(1)}</p>
                  <div className="relative mt-3 h-2 rounded-full bg-gradient-to-r from-sky-300 via-emerald-400 to-rose-400">
                    <span className="absolute -top-1 size-4 rounded-full bg-white border-2 border-slate-700 -translate-x-1/2" style={{ left: `${percent}%` }} />
                  </div>
                  <div className="mt-1.5 flex justify-between text-caption text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>12</span>
                    <span>18.5–25</span>
                    <span>32+</span>
                  </div>
                  <p className="mt-3 text-caption text-slate-500 dark:text-slate-400">{t('bmiNote')}</p>
                </div>
                <SheetActions
                  editLabel={t('edit')}
                  deleteLabel={t('delete')}
                  onEdit={() => {
                    setIsViewGrowthModalOpen(false);
                    handleOpenGrowthModal(viewingGrowthRecord);
                  }}
                  onDelete={() => handleDeleteGrowth(viewingGrowthRecord.id)}
                />
              </div>
            );
          })()}
        </Modal>
      )}
    </div>
  );
};
