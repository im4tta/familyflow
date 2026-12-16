import { VACCINE_INFO } from '@shared/constants';
import { todayISO } from '@shared/dates';
import { similarHealthRecords } from '@shared/duplicates';
import type { Caregiver, GrowthRecord, MedicalRecord, MedicationItem, TranslateFn } from '@shared/types';
import { getVaccinationStatus, readableTitle } from '@shared/vaccines';
import {
  Activity,
  AlertTriangle,
  BellRing,
  Calendar,
  CalendarDays,
  Camera,
  CheckCircle,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Loader2,
  Maximize2,
  Moon,
  Pill,
  Plus,
  Scissors,
  Stethoscope,
  Syringe,
  Thermometer,
  X,
} from 'lucide-react';
import type React from 'react';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useNow } from '../../hooks/useNow';
import { useRecords } from '../../hooks/useRecords';
import { useScrollLock } from '../../hooks/useScrollLock';
import { deleteHealthRecord, saveHealthRecord } from '../../services/api';
import { newId } from '../../services/id';
import { processImageUpload } from '../../services/imageUpload';
import { getKhmerLunarDate } from '../../services/khmerCalendar';
import { lazyView } from '../../services/lazyView';
import { ask } from '../Dialog';
import { FilterPicker } from '../FilterSheet';
import { StandardsTab } from '../health/StandardsTab';
import { MonthCalendar } from '../MonthCalendar';
import { type DoseEntry, DoseRows, entriesOf } from '../medicine/DoseHistory';
import { DoseSheet } from '../medicine/DoseSheet';
import { fill } from '../medicine/format';
import { IllnessMedicine } from '../medicine/IllnessMedicine';
import { Skeleton } from '../Skeleton';
import { confirmNotDuplicate, deleteWithUndo, useDiscardGuard } from '../safety';
import { Avatar } from '../shell/Avatar';
import { toast } from '../Toast';
import {
  AddButton,
  Badge,
  Button,
  Card,
  Combobox,
  DatePicker,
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
  RadioGroup,
  Section,
  Segmented,
  Select,
  SheetActions,
  StatTile,
  TextArea,
  type Tone,
  uiLocale,
  uniqueStrings,
} from '../UI';
import type { GiveRequest } from './Medicine';

const MedicineView = lazyView(() => import('./Medicine').then((m) => ({ default: m.MedicineView })));
const GlucoseTab = lazyView(() => import('../glucose/GlucoseTab').then((m) => ({ default: m.GlucoseTab })));
const VitalsTab = lazyView(() => import('../vitals/VitalsTab').then((m) => ({ default: m.VitalsTab })));
const LabsTab = lazyView(() => import('../labs/LabsTab').then((m) => ({ default: m.LabsTab })));
const IllnessTab = lazyView(() => import('../illness/IllnessTab').then((m) => ({ default: m.IllnessTab })));

interface Props {
  records: MedicalRecord[];
  /** Who is using the app: saved with each medicine dose they give. */
  userName: string;
  caregivers?: Caregiver[];
  /** Growth measurements: the newest weight sets the children's dose guide. */
  growthRecords?: GrowthRecord[];
  isDark: boolean;
  onRefresh: (scope?: string[]) => void;
  t: TranslateFn;
  lang?: string;
  deepLink?: { id: string; type: string; member?: string } | null;
  onConsumeDeepLink?: () => void;
}

export const HealthView: React.FC<Props> = ({ records, userName, caregivers = [], growthRecords = [], onRefresh, t, deepLink, onConsumeDeepLink }) => {
  // "🕐 Other time" under a medicine notification: the dose sheet to open on the medicine tab (kept here, since the link is cleared at once).
  const [giveRequest, setGiveRequest] = useState<GiveRequest | null>(null);
  const clearGiveRequest = useCallback(() => setGiveRequest(null), []);
  const [selectedMemberId, setSelectedMemberId] = useState<string>(caregivers.find((c) => c.role === 'Child')?.id || 'all');
  // Someone who is ill now is what matters most: Health opens on the Illness tab while an illness is going on.
  const [glucoseAdd, setGlucoseAdd] = useState(0);
  const [vitalsAdd, setVitalsAdd] = useState(0);
  const [labsAdd, setLabsAdd] = useState(0);
  const [activeSubTab, setActiveSubTab] = useState<
    'records' | 'illness' | 'medicine' | 'glucose' | 'vitals' | 'labs' | 'vaccination' | 'calendar' | 'standards'
  >(() => (records.some((r) => r.type === 'Illness' && (r.status === 'Active' || r.status === 'Recovering')) ? 'illness' : 'records'));
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewingRecord, setViewingRecord] = useState<MedicalRecord | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  useScrollLock(!!previewImage);
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<{ title?: string; date?: string }>({});

  const [formData, setFormData] = useState<Partial<MedicalRecord>>({
    type: 'Visit',
    status: 'Scheduled',
    date: todayISO(),
    memberId: selectedMemberId !== 'all' ? selectedMemberId : undefined,
    medications: [],
  });
  const { guard: formGuard, markSaved } = useDiscardGuard(t, isModalOpen, formData);
  useEffect(() => {
    if (isModalOpen) setFormErrors({});
  }, [isModalOpen]);
  const [tempMed, setTempMed] = useState<Partial<MedicationItem>>({});
  const [isCompressing, setIsCompressing] = useState(false);

  const [calendarDate, setCalendarDate] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState(todayISO());

  // The medicine plan's doses show on the calendar and under the illness they treat; one dose at a time opens to change.
  const medicine = useRecords(['medCourse', 'doseLog']);
  const now = new Date(useNow(60_000));
  const [doseOpen, setDoseOpen] = useState<DoseEntry | null>(null);
  const courses = useMemo(() => medicine.data?.medCourse ?? [], [medicine.data]);
  const doses = useMemo(() => medicine.data?.doseLog ?? [], [medicine.data]);
  const doseEntries = useMemo(
    () =>
      entriesOf(
        courses.filter((c) => selectedMemberId === 'all' || c.memberId === selectedMemberId),
        doses,
        (c) => caregivers.find((m) => m.id === c.memberId)?.name.replace(/\s*\(.*\)$/, '') ?? c.patientName ?? '',
      ),
    [courses, doses, selectedMemberId, caregivers],
  );

  // Suggestion lists drawn from records already on file, so re-entering the same
  // doctor or medicine can be picked from a dropdown instead of retyped.
  const doctorSuggestions = useMemo(() => uniqueStrings([...records.map((r) => r.doctorName), ...caregivers.map((c) => c.doctorName)]), [records, caregivers]);
  const medicineSuggestions = useMemo(() => uniqueStrings(records.flatMap((r) => [r.medicineName, ...(r.medications || []).map((m) => m.name)])), [records]);

  const handleEdit = (record: MedicalRecord) => {
    setEditingId(record.id);
    setFormData({ ...record, medications: Array.isArray(record.medications) ? record.medications : [] });
    setIsModalOpen(true);
  };
  const handleView = useCallback((record: MedicalRecord) => {
    setViewingRecord(record);
    setIsViewModalOpen(true);
  }, []);
  const handleDelete = async (id: string) => {
    const record = records.find((r) => r.id === id);
    if (!record) return;
    await deleteWithUndo(
      t,
      readableTitle(record.title, t),
      async () => {
        setIsViewModalOpen(false);
        try {
          await deleteHealthRecord(id);
        } catch (e) {
          toast(e instanceof Error ? e.message : t('networkError'), 'error');
          throw e;
        } finally {
          onRefresh(['health']);
        }
      },
      async () => {
        await saveHealthRecord(record);
        onRefresh(['health']);
      },
    );
  };

  useEffect(() => {
    if (!deepLink || !onConsumeDeepLink) return;
    // /health?open=vaccines&member=<id> opens a child's vaccination schedule
    if (deepLink.id === 'vaccines') {
      if (deepLink.member) setSelectedMemberId(deepLink.member);
      setActiveSubTab('vaccination');
      onConsumeDeepLink();
      return;
    }
    // /health?open=glucose opens the blood sugar log book (for one person when named)
    if (deepLink.id === 'glucose') {
      setSelectedMemberId(deepLink.member ?? 'all');
      setActiveSubTab('glucose');
      // ?type=add (the Add sheet's "Blood sugar") opens the new-reading form straight away
      if (deepLink.type === 'add') setGlucoseAdd(Date.now());
      onConsumeDeepLink();
      return;
    }
    // /health?open=vitals or ?open=labs: the grown-ups' blood pressure and weight, or their lab results (?type=add opens the form)
    if (deepLink.id === 'vitals' || deepLink.id === 'labs') {
      const tab = deepLink.id;
      setSelectedMemberId(deepLink.member && caregivers.find((c) => c.id === deepLink.member)?.role !== 'Child' ? deepLink.member : 'all');
      setActiveSubTab(tab);
      if (deepLink.type === 'add') (tab === 'vitals' ? setVitalsAdd : setLabsAdd)(Date.now());
      onConsumeDeepLink();
      return;
    }
    // /health?open=medicine (and the old /medicine) opens the medicine plan, for the whole family unless one person is named
    if (deepLink.id === 'medicine') {
      setSelectedMemberId(deepLink.member ?? 'all');
      setActiveSubTab('medicine');
      const q = new URLSearchParams(window.location.search);
      const courseId = q.get('give');
      const drugId = q.get('drug');
      if (courseId && drugId) setGiveRequest({ courseId, drugId, slot: q.get('slot') });
      onConsumeDeepLink();
      return;
    }
    const record = records.find((r) => r.id === deepLink.id);
    if (record) {
      handleView(record);
      onConsumeDeepLink();
    }
  }, [deepLink, records, onConsumeDeepLink, handleView, caregivers]);

  const displayedRecords = useMemo(() => {
    let filtered = records;
    if (selectedMemberId !== 'all') filtered = records.filter((r) => r.memberId === selectedMemberId);
    return filtered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [records, selectedMemberId]);

  const { upcoming, history } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const up: MedicalRecord[] = [];
    const hist: MedicalRecord[] = [];
    displayedRecords.forEach((r) => {
      const rDate = new Date(r.date);
      const isRemindable = r.status === 'Scheduled' || r.status === 'Active' || r.status === 'Recovering' || r.status === 'Overdue';
      if (isRemindable && (r.status === 'Active' || r.status === 'Recovering' || r.status === 'Overdue' || rDate >= today)) up.push(r);
      else hist.push(r);
    });
    up.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    return { upcoming: up, history: hist };
  }, [displayedRecords]);

  const selectedCaregiver = caregivers.find((c) => c.id === selectedMemberId);
  // Vitals and lab results are for the grown-ups: picking a child leaves those tabs for the records.
  const adults = useMemo(() => caregivers.filter((c) => c.role !== 'Child'), [caregivers]);
  useEffect(() => {
    if (selectedCaregiver?.role === 'Child' && (activeSubTab === 'vitals' || activeSubTab === 'labs')) setActiveSubTab('records');
  }, [selectedCaregiver, activeSubTab]);

  const vaccinationStatus = useMemo(() => {
    if (selectedCaregiver?.role !== 'Child') return null;
    const status = getVaccinationStatus(selectedCaregiver, records, caregivers.filter((c) => c.role === 'Child').length, new Date());
    if (!status) return { missingDob: true as const };
    return {
      childAgeMonths: status.ageMonths,
      dueNow: status.overdue.map((v) => ({ name: v.name, ageMonths: v.ageMonths })),
      schedule: status.schedule.map((g) => ({ ageMonths: g.ageMonths, vaccines: g.vaccines.map((v) => ({ ...v, info: VACCINE_INFO[v.name] })) })),
      progressPercent: status.progressPercent,
      totalDone: status.totalDone,
      totalScheduled: status.totalScheduled,
    };
  }, [selectedCaregiver, records, caregivers]);

  const healthEventsByDate = useMemo(() => {
    const map: Record<string, MedicalRecord[]> = {};
    displayedRecords.forEach((r) => {
      if (!map[r.date]) map[r.date] = [];
      map[r.date].push(r);
    });
    return map;
  }, [displayedRecords]);

  const handleSave = async () => {
    const errors: typeof formErrors = {};
    if (!formData.title?.trim()) errors.title = t('fieldRequired');
    if (!formData.date) errors.date = t('fieldRequired');
    setFormErrors(errors);
    if (errors.title || errors.date || !formData.date) return;
    const record: MedicalRecord = {
      id: editingId || newId(),
      title: (formData.title ?? '').trim(),
      type: (formData.type as any) || 'Visit',
      date: formData.date,
      endDate: formData.endDate,
      time: formData.time,
      status: formData.status as any,
      notes: formData.notes,
      doctorName: formData.doctorName,
      nextDueDate: formData.nextDueDate,
      reminderDate: formData.reminderDate,
      memberId: formData.memberId || (selectedMemberId !== 'all' ? selectedMemberId : undefined),
      medications: Array.isArray(formData.medications) ? formData.medications : [],
    };
    const similar = similarHealthRecords(record, records).map((r) => `${r.title} · ${shortDate(r.date)}`);
    if (!(await confirmNotDuplicate(t, similar))) return;
    // The sheet stays open until the record is safely saved, so nothing typed is lost on a bad connection.
    setSaving(true);
    try {
      await saveHealthRecord(record);
      markSaved();
      setIsModalOpen(false);
      setEditingId(null);
      setTempMed({});
      toast(t('saved'));
      onRefresh(['health']);
    } catch (e) {
      toast(e instanceof Error ? e.message : t('networkError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleMedicinePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsCompressing(true);
    try {
      const optimizedDataUrl = await processImageUpload(file);
      setTempMed((prev) => ({ ...prev, photoUrl: optimizedDataUrl }));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not process that image.', 'error');
    } finally {
      setIsCompressing(false);
    }
  };

  const handleAddMedication = () => {
    if (!tempMed.name) return;
    const newMed: MedicationItem = {
      id: newId(),
      name: tempMed.name,
      dosage: tempMed.dosage || '',
      frequency: tempMed.frequency || '',
      usage: tempMed.usage || '',
      photoUrl: tempMed.photoUrl || '',
    };
    setFormData((prev) => ({ ...prev, medications: [...(prev.medications || []), newMed] }));
    setTempMed({});
  };

  const handleRemoveMedication = (id: string) => {
    setFormData((prev) => ({ ...prev, medications: (prev.medications || []).filter((m) => m.id !== id) }));
  };

  const handleMarkVaccineDone = async (vaccineName: string, _milestoneAgeMonths: number) => {
    if (!selectedCaregiver?.dateOfBirth) return;
    const completionDate = todayISO();
    await saveHealthRecord({
      id: newId(),
      title: vaccineName,
      type: 'Vaccine',
      date: completionDate,
      status: 'Completed',
      memberId: selectedCaregiver.id,
      medications: [],
    });
    onRefresh(['health']);
  };

  const handleQuickStatusUpdate = async (e: React.MouseEvent, record: MedicalRecord, newStatus: MedicalRecord['status']) => {
    e.stopPropagation();
    const ok = await ask({
      title: newStatus === 'Recovered' ? t('markRecoveredConfirm') : `${t('save')}?`,
      message: readableTitle(record.title, t),
      confirm: newStatus === 'Recovered' ? t('markRecovered') : t('save'),
      cancel: t('cancel'),
    });
    if (ok) {
      await saveHealthRecord({ ...record, status: newStatus, endDate: newStatus === 'Recovered' ? todayISO() : record.endDate });
      onRefresh(['health']);
    }
  };

  const getIcon = (type: MedicalRecord['type'], size = 18) => {
    switch (type) {
      case 'Vaccine':
        return <Syringe className="text-blue-500 dark:text-blue-400" size={size} />;
      case 'Visit':
        return <Calendar className="text-rust-500 dark:text-rust-400" size={size} />;
      case 'Allergy':
        return <AlertTriangle className="text-red-500 dark:text-red-400" size={size} />;
      case 'Medication':
        return <Pill className="text-emerald-500 dark:text-emerald-400" size={size} />;
      case 'Illness':
        return <Thermometer className="text-rust-500 dark:text-rust-400" size={size} />;
      case 'Grooming':
        return <Scissors className="text-pink-500 dark:text-pink-400" size={size} />;
      default:
        return <FileText className="text-slate-500" size={size} />;
    }
  };

  const TYPE_COLOR: Record<MedicalRecord['type'], string> = {
    Vaccine: '#0284C7',
    Visit: '#EA580C',
    Allergy: '#E11D48',
    Medication: '#059669',
    Illness: '#D97706',
    Grooming: '#DB2777',
  };

  const MEDICINE_COLOR = '#0D9488';

  const renderCalendar = () => {
    const dots: Record<string, string[]> = Object.fromEntries(
      Object.entries(healthEventsByDate).map(([d, list]) => [d, list.map((r) => TYPE_COLOR[r.type] ?? '#94A3B8')]),
    );
    for (const day of new Set(doseEntries.map((e) => e.log.day))) dots[day] = [...(dots[day] ?? []), MEDICINE_COLOR];
    const events = healthEventsByDate[selectedDay] ?? [];
    const dayDoses = doseEntries.filter((e) => e.log.day === selectedDay).sort((a, b) => Date.parse(a.log.givenAt) - Date.parse(b.log.givenAt));
    const kd = getKhmerLunarDate(new Date(selectedDay));
    return (
      <div className="space-y-5">
        <Card>
          <MonthCalendar
            month={calendarDate}
            onMonthChange={setCalendarDate}
            selected={selectedDay}
            onSelect={setSelectedDay}
            dots={dots}
            todayLabel={t('today')}
          />
        </Card>
        <Section
          title={new Date(`${selectedDay}T00:00:00`).toLocaleDateString(uiLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}
          action={
            <Button
              variant="ghost"
              size="sm"
              icon={<Plus />}
              onClick={() => {
                setEditingId(null);
                setFormData({ date: selectedDay, medications: [] });
                setIsModalOpen(true);
              }}
            >
              {t('add')}
            </Button>
          }
        >
          <p className="px-1 -mt-1 mb-2 text-footnote text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Moon size={14} className="text-gilt-500" /> {kd.compactDate}
          </p>
          {(events.length > 0 || dayDoses.length === 0) && (
            <List>
              {events.length ? (
                events.map((r) => (
                  <ListRow
                    key={r.id}
                    onClick={() => handleView(r)}
                    leading={typeTile(r.type)}
                    title={readableTitle(r.title, t)}
                    subtitle={[r.time, t(r.type.toLowerCase() as any)].filter(Boolean).join(' · ')}
                    trailing={<Badge color={r.status === 'Completed' ? 'green' : 'blue'}>{t(r.status.toLowerCase() as any)}</Badge>}
                  />
                ))
              ) : (
                <EmptyState icon={<CalendarDays />} title={t('noEvents')} />
              )}
            </List>
          )}
        </Section>
        {dayDoses.length > 0 && (
          <Section
            title={t('medGivenOnDay')}
            action={
              <span className="text-footnote text-slate-500 dark:text-slate-400 tabular-nums">
                {dayDoses.length === 1 ? t('medCountOne') : fill(t('medCountMany'), { n: dayDoses.length })}
              </span>
            }
          >
            <DoseRows
              t={t}
              entries={dayDoses}
              showWho={selectedMemberId === 'all' && new Set(doseEntries.map((e) => e.course.memberId)).size > 1}
              onOpen={setDoseOpen}
            />
          </Section>
        )}
      </div>
    );
  };

  const TYPE_TONE: Record<MedicalRecord['type'], Tone> = {
    Vaccine: 'blue',
    Visit: 'orange',
    Allergy: 'red',
    Medication: 'green',
    Illness: 'amber',
    Grooming: 'pink',
  };
  const typeTile = (type: MedicalRecord['type'], size: 'sm' | 'md' = 'md') => (
    <IconTile icon={getIcon(type)} tone={TYPE_TONE[type] ?? 'gray'} size={size} className="[&_svg]:!text-current" />
  );
  const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  const openAdd = () => {
    setEditingId(null);
    setFormData({ date: todayISO(), medications: [] });
    setIsModalOpen(true);
  };

  return (
    <div className="space-y-5">
      <PageHero
        title={t('health')}
        subtitle={`${records.length} ${t('records_nav').toLowerCase()}`}
        action={
          ['medicine', 'illness', 'glucose', 'vitals', 'labs'].includes(activeSubTab) ? undefined : (
            <AddButton text={t('add')} label={t('addRecord')} onClick={openAdd} />
          )
        }
      />

      <div className="space-y-3">
        {/* Whose records: one pill ("Person · All Family ▾") that opens a list, whatever the size of the family, instead of a
            row of chips that runs off the screen. */}
        <FilterPicker
          label={t('filterMember')}
          texts={{ apply: t('apply'), reset: t('resetFilter'), all: t('allFamily') }}
          options={[
            { value: 'all', label: t('allFamily') },
            ...caregivers.map((c) => ({ value: c.id, label: c.name, leading: <Avatar name={c.name} src={c.photoUrl} size={32} /> })),
          ]}
          value={selectedMemberId}
          defaultValue="all"
          onApply={setSelectedMemberId}
        />
        <Segmented
          value={activeSubTab}
          onChange={(v) => setActiveSubTab(v)}
          options={[
            { value: 'records' as const, label: t('records_nav') },
            { value: 'illness' as const, label: t('illTab') },
            { value: 'medicine' as const, label: t('medicine') },
            { value: 'glucose' as const, label: t('gluTab') },
            ...(selectedCaregiver?.role !== 'Child'
              ? [
                  { value: 'vitals' as const, label: t('vitTab') },
                  { value: 'labs' as const, label: t('labTab') },
                ]
              : []),
            ...(selectedCaregiver?.role === 'Child' ? [{ value: 'vaccination' as const, label: t('vaccination_nav') }] : []),
            { value: 'standards' as const, label: t('stdTab') },
            { value: 'calendar' as const, label: t('health_calendar_nav') },
          ]}
        />
      </div>

      {activeSubTab === 'standards' && (
        <StandardsTab
          t={t}
          person={selectedCaregiver ?? caregivers.find((c) => c.role === 'Child')}
          kids={caregivers.filter((c) => c.role === 'Child')}
          growth={growthRecords}
        />
      )}

      {activeSubTab === 'records' && (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-2.5">
            <StatTile icon={<BellRing />} tone="red" label={t('upcoming')} value={upcoming.length} />
            <StatTile icon={<Syringe />} tone="blue" label={t('vaccination_nav')} value={records.filter((r) => r.type === 'Vaccine').length} />
            <StatTile icon={<History />} tone="green" label={t('total')} value={displayedRecords.length} />
          </div>

          {upcoming.length > 0 && (
            <Section title={t('upcoming')}>
              <List>
                {upcoming.map((record) => (
                  <ListRow
                    key={record.id}
                    onClick={() => handleView(record)}
                    chevron={false}
                    leading={typeTile(record.type)}
                    title={readableTitle(record.title, t)}
                    subtitle={
                      <>
                        {shortDate(record.date)}
                        {record.time ? ` · ${record.time}` : ''}
                        {record.status === 'Overdue' && <span className="text-rose-600 dark:text-rose-400"> · {t('overdue')}</span>}
                      </>
                    }
                    trailing={
                      <Button variant="secondary" size="sm" onClick={(e) => handleQuickStatusUpdate(e, record, 'Completed')}>
                        {t('done')}
                      </Button>
                    }
                  />
                ))}
              </List>
            </Section>
          )}

          <Section title={t('medicalHistory')} action={<span className="text-footnote text-slate-500 dark:text-slate-400 tabular-nums">{history.length}</span>}>
            {history.length === 0 ? (
              <List>
                <EmptyState
                  icon={<FileText />}
                  title={t('emptyHealthTitle')}
                  message={t('emptyHealthMsg')}
                  action={<AddButton text={t('addRecord')} onClick={openAdd} />}
                />
              </List>
            ) : (
              <List>
                {history.map((record) => (
                  <ListRow
                    key={record.id}
                    onClick={() => handleView(record)}
                    leading={typeTile(record.type)}
                    title={readableTitle(record.title, t)}
                    subtitle={[t(record.type.toLowerCase() as any), record.doctorName].filter(Boolean).join(' · ')}
                    trailing={<span className="text-footnote text-slate-500 dark:text-slate-400">{shortDate(record.date)}</span>}
                  />
                ))}
              </List>
            )}
          </Section>
        </div>
      )}

      {activeSubTab === 'vaccination' && vaccinationStatus && (
        <div className="space-y-5">
          <Card>
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-footnote text-slate-500 dark:text-slate-400">{t('vaccineProgress')}</p>
              <p className="text-footnote text-slate-500 dark:text-slate-400 tabular-nums">
                {vaccinationStatus.totalDone} / {vaccinationStatus.totalScheduled}
              </p>
            </div>
            <p className="mt-1 text-large-title tabular-nums text-slate-900 dark:text-white">{vaccinationStatus.progressPercent}%</p>
            <div className="mt-3 h-2 w-full rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
              <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-700" style={{ width: `${vaccinationStatus.progressPercent}%` }} />
            </div>
          </Card>

          <Section title={t('vaccinesDueNow')}>
            <List>
              {vaccinationStatus.dueNow && vaccinationStatus.dueNow.length > 0 ? (
                vaccinationStatus.dueNow.map((v) => (
                  <ListRow
                    key={`${v.name}-${v.ageMonths}`}
                    leading={<IconTile icon={<Syringe />} tone="red" />}
                    title={t(v.name as any)}
                    subtitle={`${v.ageMonths} ${t('months')}`}
                    trailing={
                      <Button variant="secondary" size="sm" onClick={() => handleMarkVaccineDone(v.name, v.ageMonths)}>
                        {t('markAsDone')}
                      </Button>
                    }
                  />
                ))
              ) : (
                <EmptyState icon={<CheckCircle2 />} title={t('childHealthy')} />
              )}
            </List>
          </Section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {vaccinationStatus.schedule?.map((group) => {
              const current = group.ageMonths === vaccinationStatus.childAgeMonths;
              const past = group.ageMonths < vaccinationStatus.childAgeMonths;
              return (
                <Section
                  key={group.ageMonths}
                  title={`${group.ageMonths} ${t('months')}`}
                  action={<Badge color={past ? 'green' : current ? 'red' : 'gray'}>{past ? t('done') : current ? t('due') : t('notDue')}</Badge>}
                >
                  <List className={current ? 'ring-2 ring-primary/40' : ''}>
                    {group.vaccines.map((v) => (
                      <ListRow
                        key={v.name}
                        leading={<IconTile icon={v.done ? <CheckCircle /> : <Syringe />} tone={v.done ? 'green' : 'gray'} size="sm" />}
                        title={<span className={v.done ? 'text-slate-500 dark:text-slate-400' : ''}>{t(v.name as any)}</span>}
                        subtitle={v.info ? `${t('protectsAgainst')}: ${v.info.protectsAgainst}` : undefined}
                        trailing={
                          !v.done && group.ageMonths <= vaccinationStatus.childAgeMonths ? (
                            <IconButton
                              label={t('markAsDone')}
                              icon={<Plus />}
                              variant="tinted"
                              size="sm"
                              onClick={() => handleMarkVaccineDone(v.name, group.ageMonths)}
                            />
                          ) : undefined
                        }
                      />
                    ))}
                  </List>
                </Section>
              );
            })}
          </div>
        </div>
      )}

      {activeSubTab === 'illness' && (
        <Suspense
          fallback={
            <div role="status" aria-busy="true" className="space-y-3">
              <Skeleton className="h-40 w-full !rounded-3xl" />
            </div>
          }
        >
          <IllnessTab
            t={t}
            userName={userName}
            members={caregivers}
            memberId={selectedMemberId}
            health={records}
            growth={growthRecords}
            onHealthChanged={() => onRefresh(['health'])}
            onOpenIllness={handleView}
          />
        </Suspense>
      )}

      {activeSubTab === 'medicine' && (
        <Suspense
          fallback={
            <div role="status" aria-busy="true" className="space-y-3">
              <Skeleton className="h-40 w-full !rounded-3xl" />
              <Skeleton className="h-32 w-full !rounded-3xl" />
            </div>
          }
        >
          <MedicineView
            t={t}
            userName={userName}
            members={caregivers}
            memberId={selectedMemberId}
            health={records}
            growth={growthRecords}
            onHealthChanged={() => onRefresh(['health'])}
            onOpenIllness={handleView}
            giveRequest={giveRequest}
            onGiveRequestDone={clearGiveRequest}
          />
        </Suspense>
      )}

      {activeSubTab === 'glucose' && (
        <Suspense
          fallback={
            <div role="status" aria-busy="true" className="space-y-3">
              <Skeleton className="h-32 w-full !rounded-3xl" />
            </div>
          }
        >
          <GlucoseTab t={t} members={caregivers} memberId={selectedMemberId} userName={userName} addRequest={glucoseAdd} />
        </Suspense>
      )}

      {(activeSubTab === 'vitals' || activeSubTab === 'labs') && selectedCaregiver?.role !== 'Child' && (
        <Suspense
          fallback={
            <div role="status" aria-busy="true" className="space-y-3">
              <Skeleton className="h-32 w-full !rounded-3xl" />
            </div>
          }
        >
          {activeSubTab === 'vitals' ? (
            <VitalsTab t={t} members={adults} memberId={selectedMemberId} userName={userName} addRequest={vitalsAdd} />
          ) : (
            <LabsTab t={t} members={adults} memberId={selectedMemberId} userName={userName} addRequest={labsAdd} />
          )}
        </Suspense>
      )}

      {activeSubTab === 'calendar' && renderCalendar()}

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        guard={formGuard}
        title={editingId ? t('edit') : t('addRecord')}
        footer={
          <Button size="lg" className="w-full" onClick={handleSave} disabled={isCompressing || saving}>
            {saving ? t('saving') : editingId ? t('update') : t('save')}
          </Button>
        }
      >
        <div>
          <RadioGroup
            label={t('category')}
            options={[
              { value: 'Visit', label: t('visit'), icon: <Calendar size={14} /> },
              { value: 'Vaccine', label: t('vaccine'), icon: <Syringe size={14} /> },
              { value: 'Medication', label: t('medication'), icon: <Pill size={14} /> },
              { value: 'Illness', label: t('illness'), icon: <Thermometer size={14} /> },
              { value: 'Grooming', label: t('grooming'), icon: <Scissors size={14} /> },
            ]}
            value={formData.type || 'Visit'}
            onChange={(v) => setFormData({ ...formData, type: v })}
            gridCols={3}
          />
          <div className="grid grid-cols-2 gap-3">
            <DatePicker
              label={t('date')}
              value={formData.date || ''}
              error={formErrors.date}
              onChange={(e) => setFormData({ ...formData, date: e.target.value })}
            />
            <Input label={t('time')} type="time" value={formData.time || ''} onChange={(e) => setFormData({ ...formData, time: e.target.value })} />
          </div>
          <div>
            <Input
              label={t('title')}
              value={formData.title || ''}
              onChange={(e) => {
                setFormData({ ...formData, title: e.target.value });
                if (formErrors.title) setFormErrors({ ...formErrors, title: undefined });
              }}
              error={formErrors.title}
              placeholder="e.g. Annual Checkup"
              icon={<Activity size={16} />}
            />
            <Combobox
              label={t('provider')}
              value={formData.doctorName || ''}
              onChange={(v) => setFormData({ ...formData, doctorName: v })}
              suggestions={doctorSuggestions}
              placeholder="Doctor or Clinic Name"
              icon={<Stethoscope size={16} />}
            />
            <DatePicker
              label={t('reminder')}
              value={formData.reminderDate || ''}
              onChange={(e) => setFormData({ ...formData, reminderDate: e.target.value })}
            />
            <div className="grid grid-cols-2 gap-3">
              <Select
                label={t('status')}
                options={['Scheduled', 'Completed', 'Active', 'Overdue'].map((s) => ({ value: s, label: t(s.toLowerCase() as any) }))}
                value={formData.status || 'Scheduled'}
                onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
              />
              <Select
                label={t('forWho')}
                options={[{ value: 'all', label: t('allFamily') }, ...caregivers.map((c) => ({ value: c.id, label: c.name }))]}
                value={formData.memberId || 'all'}
                onChange={(e) => setFormData({ ...formData, memberId: e.target.value })}
              />
            </div>
            {(formData.type === 'Medication' || formData.type === 'Illness') && (
              <div className="p-3 mb-4 rounded-2xl bg-slate-50 dark:bg-white/[0.04] space-y-3">
                <h4 className="text-footnote font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Pill size={16} /> {t('medicationsList')}
                </h4>
                <div className="space-y-2">
                  {formData.medications?.map((med) => (
                    <div key={med.id} className="bg-white dark:bg-white/[0.06] p-2.5 rounded-xl flex justify-between items-center">
                      <div className="flex items-center gap-2.5">
                        {med.photoUrl ? (
                          <button type="button" onClick={() => setPreviewImage(med.photoUrl || null)} className="shrink-0">
                            <img src={med.photoUrl} alt={med.name} className="size-8 object-cover rounded-md bg-slate-100 dark:bg-slate-800" />
                          </button>
                        ) : (
                          <IconTile icon={<Pill />} tone="green" size="sm" />
                        )}
                        <div>
                          <p className="text-body font-medium text-slate-900 dark:text-white">{med.name}</p>
                          <p className="text-footnote text-slate-500 dark:text-slate-400">
                            {med.dosage} • {med.frequency}
                          </p>
                        </div>
                      </div>
                      <IconButton label={t('delete')} icon={<X />} size="sm" onClick={() => handleRemoveMedication(med.id)} />
                    </div>
                  ))}
                  {(!formData.medications || formData.medications.length === 0) && (
                    <p className="text-footnote text-center text-slate-500 dark:text-slate-400 py-1.5">{t('noMedications')}</p>
                  )}
                </div>
                <div className="pt-3 border-t border-slate-200/70 dark:border-white/[0.06]">
                  <p className="text-footnote font-medium text-slate-600 dark:text-slate-300 mb-1.5">{t('addMedication')}</p>
                  <Combobox
                    label=""
                    value={tempMed.name || ''}
                    onChange={(v) => setTempMed({ ...tempMed, name: v })}
                    suggestions={medicineSuggestions}
                    placeholder={t('medicineName')}
                    className="mb-1.5"
                  />
                  <div className="grid grid-cols-2 gap-2 mb-1.5">
                    <Input
                      value={tempMed.dosage || ''}
                      onChange={(e) => setTempMed({ ...tempMed, dosage: e.target.value })}
                      placeholder={t('dosage')}
                      className="mb-0"
                    />
                    <Input
                      value={tempMed.frequency || ''}
                      onChange={(e) => setTempMed({ ...tempMed, frequency: e.target.value })}
                      placeholder={t('frequency')}
                      className="mb-0"
                    />
                  </div>
                  <Input
                    value={tempMed.usage || ''}
                    onChange={(e) => setTempMed({ ...tempMed, usage: e.target.value })}
                    placeholder={t('usage')}
                    className="mb-1.5"
                  />
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <div
                        className={`flex items-center justify-center h-9 px-3 rounded-full cursor-pointer transition-colors text-footnote font-semibold gap-1.5 ${tempMed.photoUrl ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-slate-200/70 text-slate-700 dark:bg-white/10 dark:text-slate-200'}`}
                      >
                        {isCompressing ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
                        {tempMed.photoUrl ? 'Photo Attached' : t('uploadPhoto')}
                      </div>
                      <input
                        type="file"
                        className="absolute inset-0 opacity-0 cursor-pointer"
                        onChange={handleMedicinePhotoUpload}
                        accept="image/*"
                        disabled={isCompressing}
                      />
                    </div>
                    {tempMed.photoUrl && (
                      <button type="button" className="size-9 shrink-0 rounded-lg overflow-hidden" onClick={() => setPreviewImage(tempMed.photoUrl || null)}>
                        <img src={tempMed.photoUrl} alt={tempMed.name || t('medication')} className="w-full h-full object-cover" />
                      </button>
                    )}
                    <Button size="sm" variant="secondary" onClick={handleAddMedication} disabled={!tempMed.name || isCompressing}>
                      {t('add')}
                    </Button>
                  </div>
                </div>
              </div>
            )}
            <TextArea label={t('notes')} value={formData.notes || ''} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} />
          </div>
        </div>
      </Modal>

      {viewingRecord && (
        <Modal isOpen={isViewModalOpen} onClose={() => setIsViewModalOpen(false)} title={t('recordDetails')}>
          <div className="space-y-4">
            <DetailHeader
              icon={getIcon(viewingRecord.type)}
              tone={TYPE_TONE[viewingRecord.type] ?? 'gray'}
              title={readableTitle(viewingRecord.title, t)}
              subtitle={[shortDate(viewingRecord.date), viewingRecord.time].filter(Boolean).join(' · ')}
              badges={
                <>
                  <Badge
                    color={
                      viewingRecord.status === 'Completed' || viewingRecord.status === 'Recovered'
                        ? 'green'
                        : viewingRecord.status === 'Overdue'
                          ? 'red'
                          : 'blue'
                    }
                  >
                    {t(viewingRecord.status.toLowerCase() as any)}
                  </Badge>
                  <Badge color="gray">{t(viewingRecord.type.toLowerCase() as any)}</Badge>
                </>
              }
            />
            <InfoList
              items={[
                { label: t('patient'), value: caregivers.find((c) => c.id === viewingRecord.memberId)?.name || t('allFamily') },
                { label: t('provider'), value: viewingRecord.doctorName },
                { label: t('reminder'), value: viewingRecord.reminderDate && shortDate(viewingRecord.reminderDate) },
                { label: t('notes'), value: viewingRecord.notes },
              ]}
            />

            {viewingRecord.type === 'Illness' && (
              <IllnessMedicine
                t={t}
                illness={viewingRecord}
                courses={courses}
                logs={doses}
                now={now}
                onOpenPlan={() => {
                  setIsViewModalOpen(false);
                  setSelectedMemberId(viewingRecord.memberId ?? 'all');
                  setActiveSubTab('medicine');
                }}
                onOpenDose={(entry) => {
                  setIsViewModalOpen(false);
                  setDoseOpen(entry);
                }}
              />
            )}

            {/* Enhanced Medications Rendering (Merged legacy and list) */}
            {(viewingRecord.medications && viewingRecord.medications.length > 0) || viewingRecord.medicineName || viewingRecord.medicinePhotoUrl ? (
              <div>
                <p className="text-footnote font-medium text-slate-500 dark:text-slate-400 mb-2 px-1">{t('medicationsList')}</p>
                <div className="space-y-3">
                  {/* New Format List */}
                  {viewingRecord.medications?.map((med) => (
                    <div key={med.id} className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.04]">
                      <div className="flex justify-between items-start mb-1.5">
                        <h5 className="text-body font-semibold text-slate-900 dark:text-white">{med.name}</h5>
                        {med.dosage && (
                          <Badge color="orange" className="text-xs">
                            {med.dosage}
                          </Badge>
                        )}
                      </div>
                      {med.frequency && (
                        <p className="text-footnote text-slate-600 dark:text-slate-300 mt-0.5 flex items-center gap-1">
                          <Clock size={10} /> {med.frequency}
                        </p>
                      )}
                      {med.usage && <p className="text-footnote text-slate-500 dark:text-slate-400 mt-0.5">{med.usage}</p>}
                      {med.photoUrl && (
                        <button
                          type="button"
                          className="block w-full mt-2 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 cursor-zoom-in bg-white dark:bg-black/20 relative group"
                          onClick={() => setPreviewImage(med.photoUrl || null)}
                        >
                          <img src={med.photoUrl} alt={med.name} className="w-full h-auto max-h-[200px] object-contain" />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors flex items-center justify-center pointer-events-none">
                            <Maximize2 size={20} className="text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow-md" />
                          </div>
                        </button>
                      )}
                    </div>
                  ))}
                  {/* Legacy Format Fallback */}
                  {(!viewingRecord.medications || viewingRecord.medications.length === 0) && (viewingRecord.medicineName || viewingRecord.medicinePhotoUrl) && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.04]">
                      <div className="flex justify-between items-start mb-1.5">
                        <h5 className="text-body font-semibold text-slate-900 dark:text-white">{viewingRecord.medicineName || 'Unnamed Medicine'}</h5>
                        {viewingRecord.dosage && (
                          <Badge color="orange" className="text-xs">
                            {viewingRecord.dosage}
                          </Badge>
                        )}
                      </div>
                      {viewingRecord.frequency && (
                        <p className="text-footnote text-slate-600 dark:text-slate-300 mt-0.5 flex items-center gap-1">
                          <Clock size={10} /> {viewingRecord.frequency}
                        </p>
                      )}
                      {viewingRecord.medicineUsage && <p className="text-footnote text-slate-500 dark:text-slate-400 mt-0.5">{viewingRecord.medicineUsage}</p>}
                      {viewingRecord.medicinePhotoUrl && (
                        <button
                          type="button"
                          className="block w-full mt-2 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 cursor-zoom-in bg-white dark:bg-black/20 relative group"
                          onClick={() => setPreviewImage(viewingRecord.medicinePhotoUrl || null)}
                        >
                          <img src={viewingRecord.medicinePhotoUrl} alt="Medicine" className="w-full h-auto max-h-[200px] object-contain" />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors flex items-center justify-center pointer-events-none">
                            <Maximize2 size={20} className="text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow-md" />
                          </div>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            <SheetActions
              editLabel={t('edit')}
              deleteLabel={t('delete')}
              onEdit={() => {
                setIsViewModalOpen(false);
                handleEdit(viewingRecord);
              }}
              onDelete={() => {
                setIsViewModalOpen(false);
                handleDelete(viewingRecord.id);
              }}
            />
          </div>
        </Modal>
      )}

      {doseOpen && (
        <DoseSheet
          key={doseOpen.log.id}
          t={t}
          course={doseOpen.course}
          drug={doseOpen.drug}
          logs={doses.filter((l) => l.courseId === doseOpen.course.id)}
          userName={userName}
          log={doseOpen.log}
          onClose={() => setDoseOpen(null)}
        />
      )}

      {previewImage && (
        <div className="fixed inset-0 z-[200] bg-black/85 flex items-center justify-center p-4 animate-in fade-in duration-300">
          <button type="button" aria-label={t('close')} className="absolute inset-0 cursor-default" onClick={() => setPreviewImage(null)} />
          <img src={previewImage} alt="" className="relative max-w-full max-h-full object-contain rounded-lg" />
          <IconButton
            label={t('close')}
            icon={<X />}
            className="!absolute top-[calc(env(safe-area-inset-top)+12px)] right-4 bg-white/15 !text-white hover:bg-white/25"
            onClick={() => setPreviewImage(null)}
          />
        </div>
      )}
    </div>
  );
};
