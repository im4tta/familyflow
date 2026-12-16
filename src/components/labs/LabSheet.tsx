import { todayISO } from '@shared/dates';
import { isLabTest, judgeItem, LAB_GROUPS, LAB_TEST_KEYS, LAB_TESTS, type LabItem, type LabResult, labResultSchema, OTHER_TEST } from '@shared/labs';
import type { MedicalCard } from '@shared/records';
import type { Caregiver, TranslateFn } from '@shared/types';
import { Camera, Loader2, Plus, X } from 'lucide-react';
import type React from 'react';
import { useRef, useState } from 'react';
import { useRecordActions } from '../../hooks/useRecords';
import { ApiError, scanLabPhoto } from '../../services/api';
import { newId } from '../../services/id';
import { processImageUpload } from '../../services/imageUpload';
import { fill } from '../medicine/format';
import { deleteWithUndo } from '../safety';
import { Avatar } from '../shell/Avatar';
import { toast } from '../Toast';
import { Button, Chip, Input, Modal, TextArea } from '../UI';
import { labLevelKey, labTone, TONE_SOFT } from '../vitals/tone';

/** A line of the form: what is typed, kept as text until saved. */
interface Line {
  key: string;
  test: string;
  value: string;
  unit: string;
  name: string;
  range: string;
  flag: 'low' | 'high' | null;
}

const blank = (test: string = LAB_TEST_KEYS[0]): Line => ({
  key: newId(),
  test,
  value: '',
  unit: isLabTest(test) ? LAB_TESTS[test].unit : '',
  name: '',
  range: '',
  flag: null,
});
const lineOf = (i: LabItem): Line => ({
  key: newId(),
  test: i.test,
  value: String(i.value),
  unit: i.unit,
  name: i.name ?? '',
  range: i.range ?? '',
  flag: i.flag ?? null,
});
const numberOf = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
/** A line as saved, or null while it is not complete. */
const itemOf = (l: Line): LabItem | null => {
  const value = numberOf(l.value);
  if (value == null || !Number.isFinite(value) || value < 0) return null;
  if (isLabTest(l.test)) return l.unit in LAB_TESTS[l.test].units ? { test: l.test, value, unit: l.unit, name: null, range: null, flag: null } : null;
  if (!l.name.trim()) return null;
  return { test: OTHER_TEST, name: l.name.trim(), value, unit: l.unit.trim(), range: l.range.trim() || null, flag: l.flag };
};
const FIELD =
  'block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-body text-slate-900 dark:border-white/10 dark:bg-white/[0.06] dark:text-white';

interface Props {
  t: TranslateFn;
  members: Caregiver[];
  cards: MedicalCard[];
  userName: string;
  editing?: LabResult | null;
  start?: { memberId?: string | null };
  onClose: () => void;
}

/**
 * A lab sheet: take a photo and the results are filled in to check, or type them; each line says at once how it compares with the
 * usual range. Known tests are picked from the list (grouped: sugar, fats, kidneys, liver, blood); anything else is kept as printed.
 */
export const LabSheet: React.FC<Props> = ({ t, members, cards, userName, editing, start, onClose }) => {
  const actions = useRecordActions();
  const [who, setWho] = useState(
    editing?.memberId ?? (start?.memberId && members.some((m) => m.id === start.memberId) ? start.memberId : members[0]?.id) ?? '',
  );
  const [date, setDate] = useState(editing?.date ?? todayISO());
  const [lab, setLab] = useState(editing?.lab ?? '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [lines, setLines] = useState<Line[]>(() => (editing ? editing.items.map(lineOf) : [blank('hba1c'), blank('glucose')]));
  const [scanning, setScanning] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [tried, setTried] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const sex = cards.find((c) => c.memberId === who)?.sex;
  const person = members.find((m) => m.id === who);

  const setLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  // An empty line is left out when saving; a line half filled in is not.
  const filled = lines.filter((l) => l.value.trim() !== '' || (l.test === OTHER_TEST && l.name.trim() !== ''));
  const items = filled.map(itemOf);
  const incomplete = items.some((i) => i === null);
  const badDate = !date || date > todayISO();
  const canSave = !!who && items.length > 0 && !incomplete && !badDate;

  const scan = async (f: File) => {
    setScanning(true);
    setMessage(null);
    try {
      const result = await scanLabPhoto(await processImageUpload(f, { maxDimension: 2000, quality: 0.85 }));
      if (result.kind === 'unreadable') return void setMessage({ tone: 'error', text: t('labScanUnreadable') });
      if (result.date) setDate(result.date);
      if (result.lab) setLab(result.lab);
      // The photo's lines replace the empty ones the form starts with, and are added to any typed in.
      setLines((ls) => [...ls.filter((l) => l.value.trim() !== ''), ...result.items.map(lineOf)]);
      setMessage({ tone: 'ok', text: t('labScanDone') });
    } catch (e) {
      const text =
        e instanceof ApiError && e.code === 'no_ai'
          ? t('wbScanNoAi')
          : e instanceof ApiError && e.code === 'busy'
            ? t('wbScanBusy')
            : e instanceof ApiError && e.code === 'ai_unavailable'
              ? t('wbScanUnavailable')
              : e instanceof ApiError && e.code === 'offline'
                ? e.message
                : t('wbScanFailed');
      setMessage({ tone: 'error', text });
    } finally {
      setScanning(false);
    }
  };

  const save = () => {
    setTried(true);
    if (!canSave) return;
    const result: LabResult = {
      id: editing?.id ?? newId(),
      memberId: who,
      date,
      lab: lab.trim() || null,
      items: items as LabItem[],
      note: note.trim() || null,
      by: editing?.by ?? userName,
    };
    const parsed = labResultSchema.safeParse(result);
    if (!parsed.success) return void toast(parsed.error.issues[0]?.message ?? t('serverError'), 'error');
    actions.save('labResult', parsed.data);
    toast(fill(t('labSaved'), { name: person?.name ?? '' }));
    onClose();
  };

  const remove = async () => {
    if (!editing) return;
    const gone = editing;
    const done = await deleteWithUndo(
      t,
      `${t('labTab')} ${gone.date}`,
      () => actions.remove('labResult', gone.id),
      () => actions.save('labResult', gone),
    );
    if (done) onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={editing ? t('labEdit') : t('labAdd')}
      footer={
        <div className="flex gap-2">
          {editing && (
            <Button variant="danger" size="lg" onClick={remove}>
              {t('delete')}
            </Button>
          )}
          <Button className="flex-1" size="lg" disabled={scanning} onClick={save}>
            {t('save')}
          </Button>
        </div>
      }
    >
      {members.length > 1 && !editing && (
        <div className="mb-4 flex gap-2 overflow-x-auto -mx-1 px-1 pb-0.5">
          {members.map((m) => (
            <Chip key={m.id} selected={who === m.id} onClick={() => setWho(m.id)} leading={<Avatar name={m.name} src={m.photoUrl} size={28} />}>
              {m.name}
            </Chip>
          ))}
        </div>
      )}

      <input
        ref={file}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void scan(f);
        }}
      />
      <Button
        variant="secondary"
        className="mb-2 w-full"
        icon={scanning ? <Loader2 className="animate-spin" /> : <Camera />}
        disabled={scanning}
        onClick={() => file.current?.click()}
      >
        {scanning ? t('labScanning') : t('labScan')}
      </Button>
      {message && (
        <p role="status" className={`mb-3 text-footnote ${message.tone === 'ok' ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
          {message.text}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Input
          label={t('labDate')}
          type="date"
          value={date}
          max={todayISO()}
          error={tried && badDate ? t('tempFuture') : undefined}
          onChange={(e) => setDate(e.target.value)}
        />
        <Input label={t('labLab')} value={lab} maxLength={80} placeholder={t('labLabHint')} onChange={(e) => setLab(e.target.value)} />
      </div>

      <p className="mb-2 text-headline text-slate-900 dark:text-white">{t('labResults')}</p>
      <ul className="space-y-2">
        {lines.map((l) => {
          const item = itemOf(l);
          const judgement = item ? judgeItem(item, sex) : null;
          const half = tried && !item && (l.value.trim() !== '' || (l.test === OTHER_TEST && l.name.trim() !== ''));
          const known = isLabTest(l.test) ? l.test : null;
          return (
            <li key={l.key} className={`rounded-2xl border p-3 ${half ? 'border-red-300 dark:border-red-500/50' : 'border-slate-200 dark:border-white/10'}`}>
              <div className="flex items-center gap-2">
                <select
                  aria-label={t('labTest')}
                  value={l.test}
                  onChange={(e) => {
                    const test = e.target.value;
                    setLine(l.key, { test, unit: isLabTest(test) ? LAB_TESTS[test].unit : '' });
                  }}
                  className={`${FIELD} min-w-0 flex-1`}
                >
                  {LAB_GROUPS.map((g) => (
                    <optgroup key={g} label={t(`labGroup_${g}`)}>
                      {LAB_TEST_KEYS.filter((k) => LAB_TESTS[k].group === g).map((k) => (
                        <option key={k} value={k}>
                          {t(`labTest_${k}`)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                  <option value={OTHER_TEST}>{t('labOther')}</option>
                </select>
                <button
                  type="button"
                  aria-label={t('labRemoveLine')}
                  onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                  className="flex size-10 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
              {l.test === OTHER_TEST && (
                <input
                  aria-label={t('labOtherName')}
                  placeholder={t('labOtherName')}
                  value={l.name}
                  maxLength={60}
                  onChange={(e) => setLine(l.key, { name: e.target.value })}
                  className={`${FIELD} mt-2`}
                />
              )}
              <div className="mt-2 flex items-center gap-2">
                <input
                  aria-label={`${t('labValue')}: ${known ? t(`labTest_${known}`) : l.name || t('labOther')}`}
                  inputMode="decimal"
                  placeholder={t('labValue')}
                  value={l.value}
                  onChange={(e) => setLine(l.key, { value: e.target.value.replace(/[^\d.,]/g, '').slice(0, 9) })}
                  className={`${FIELD} w-28 text-right tabular-nums font-semibold`}
                />
                {known ? (
                  <select aria-label={t('labUnit')} value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })} className={`${FIELD} w-auto`}>
                    {Object.keys(LAB_TESTS[known].units).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    aria-label={t('labUnit')}
                    placeholder={t('labUnit')}
                    value={l.unit}
                    maxLength={24}
                    onChange={(e) => setLine(l.key, { unit: e.target.value })}
                    className={`${FIELD} w-28`}
                  />
                )}
                {judgement && (
                  <span
                    className={`ml-auto inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-caption font-semibold ${TONE_SOFT[labTone(judgement)]}`}
                  >
                    {t(labLevelKey(judgement))}
                  </span>
                )}
              </div>
              {known ? (
                <p className="mt-1.5 text-caption text-slate-500 dark:text-slate-400">
                  {fill(t('labUsual'), { range: `${LAB_TESTS[known].range(sex)} ${LAB_TESTS[known].unit}` })}
                </p>
              ) : (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    aria-label={t('labRange')}
                    placeholder={t('labRange')}
                    value={l.range}
                    maxLength={40}
                    onChange={(e) => setLine(l.key, { range: e.target.value })}
                    className={`${FIELD} w-40`}
                  />
                  <span className="text-caption text-slate-500 dark:text-slate-400">{t('labMarked')}</span>
                  {(['low', 'high'] as const).map((f) => (
                    <Chip key={f} selected={l.flag === f} onClick={() => setLine(l.key, { flag: l.flag === f ? null : f })}>
                      {t(`labLevel_out_${f}`)}
                    </Chip>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Button variant="ghost" className="mt-2 w-full" icon={<Plus size={18} />} onClick={() => setLines((ls) => [...ls, blank()])}>
        {t('labAddLine')}
      </Button>
      {tried && (items.length === 0 || incomplete) && (
        <p role="alert" className="mt-2 text-footnote text-red-600 dark:text-red-400">
          {items.length === 0 ? t('labNeedLine') : t('labBadLine')}
        </p>
      )}

      <div className="mt-4">
        <TextArea label={t('vitComments')} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <p className="text-caption text-slate-500 dark:text-slate-400">{t('labDisclaimer')}</p>
    </Modal>
  );
};
