import { isRealDate } from '@shared/dates';
import { countdownTo, type DateKind, DEFAULT_REMIND_DAYS, type FamilyDate, type Occurrence, REMIND_CHOICES } from '@shared/familyDates';
import type { Caregiver, TranslateFn } from '@shared/types';
import { Cake, CalendarHeart, Gem, Plus, Settings2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useFamilyDateActions, useFamilyDates, useOccurrences } from '../../hooks/useFamilyDates';
import { useNow } from '../../hooks/useNow';
import { newId } from '../../services/id';
import { Countdown } from '../Countdown';
import { ask } from '../Dialog';
import {
  AddButton,
  Button,
  Card,
  Chip,
  DatePicker,
  EmptyState,
  IconTile,
  Input,
  List,
  ListRow,
  Modal,
  PageHero,
  RadioGroup,
  Section,
  Switch,
  type Tone,
  uiLocale,
} from '../UI';

interface Props {
  caregivers: Caregiver[];
  t: TranslateFn;
  onNavigate: (category: any) => void;
}

const fill = (template: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), template);

const ICON: Record<DateKind, React.ReactNode> = { birthday: <Cake />, wedding: <Gem />, anniversary: <CalendarHeart />, other: <CalendarHeart /> };
const TONE: Record<DateKind, Tone> = { birthday: 'pink', wedding: 'purple', anniversary: 'red', other: 'blue' };
/** Short names for the picker (the full ones are too long for two columns on a phone). */
const SHORT_KEY: Record<DateKind, string> = { birthday: 'birthday', wedding: 'kindWeddingShort', anniversary: 'kindAnniversary', other: 'kindOther' };
const REMIND_KEY: Record<number, string> = { 0: 'remindDay0', 1: 'remindDay1', 3: 'remindDay3', 7: 'remindDay7', 14: 'remindDay14', 30: 'remindDay30' };

/** "in 7 days", "tomorrow", "today". */
const whenText = (t: TranslateFn, days: number) => (days === 0 ? t('datesToday') : days === 1 ? t('datesTomorrow') : fill(t('datesInDays'), { n: days }));

/** What the number means: "Turns 36" for a birthday, "8 years" for an anniversary. */
const countText = (t: TranslateFn, o: Pick<Occurrence, 'kind' | 'years'>) =>
  !o.years ? '' : o.kind === 'birthday' ? fill(t('datesTurns'), { n: o.years }) : o.years === 1 ? t('datesYearOne') : fill(t('datesYears'), { n: o.years });

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'long' });

const remindSummary = (t: TranslateFn, days: number[]) =>
  days.length ? fill(t('datesRemindSummary'), { list: days.map((d) => t(REMIND_KEY[d] ?? 'remindDay0')).join(' · ') }) : t('datesNoReminder');

/** Which of the standard lead times are chosen. Odd values (set elsewhere) are kept as they are. */
const RemindChips: React.FC<{ value: number[]; onChange: (days: number[]) => void; t: TranslateFn }> = ({ value, onChange, t }) => (
  <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
    <legend className="sr-only">{t('dateRemind')}</legend>
    {REMIND_CHOICES.map((d) => {
      const on = value.includes(d);
      return (
        <Chip key={d} selected={on} onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d].sort((a, b) => b - a))}>
          {t(REMIND_KEY[d])}
        </Chip>
      );
    })}
  </fieldset>
);

/** The next date with a live countdown. The ticking digits are hidden from screen readers, which get one plain sentence instead. */
const NextUp: React.FC<{ o: Occurrence; t: TranslateFn; now: number }> = ({ o, t, now }) => {
  const c = countdownTo(o.date, now);
  return (
    <Card tone="lavender" className="!rounded-3xl p-5">
      <p className="text-footnote font-semibold text-ink/70 dark:text-slate-300">{t('datesNextUp')}</p>
      <div className="mt-2 flex items-center gap-3">
        <IconTile icon={ICON[o.kind]} tone={TONE[o.kind]} size="lg" />
        <div className="min-w-0">
          <h2 className="text-title text-ink dark:text-white truncate">{o.title}</h2>
          <p className="text-footnote text-ink/70 dark:text-slate-300">{[dayLabel(o.date), countText(t, o)].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      {c.isToday ? (
        <p className="mt-4 text-headline text-ink dark:text-white">{t('datesCelebrate')}</p>
      ) : (
        <Countdown className="mt-4" date={o.date} now={now} t={t} spoken={whenText(t, o.days)} />
      )}
    </Card>
  );
};

interface Draft {
  id: string;
  kind: DateKind;
  title: string;
  date: string;
  yearly: boolean;
  remindDays: number[];
  note: string;
  isNew: boolean;
}

const blank = (kind: DateKind = 'wedding', title = ''): Draft => ({
  id: newId(),
  kind,
  title,
  date: '',
  yearly: true,
  remindDays: [...DEFAULT_REMIND_DAYS[kind]],
  note: '',
  isNew: true,
});

export const FamilyDatesView: React.FC<Props> = ({ caregivers, t, onNavigate }) => {
  const { data } = useFamilyDates();
  const actions = useFamilyDateActions();
  const now = useNow(1000);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [touched, setTouched] = useState(false);
  const [showBirthdaySettings, setShowBirthdaySettings] = useState(false);

  const dates = data?.dates ?? [];
  const birthdayRemindDays = data?.birthdayRemindDays ?? DEFAULT_REMIND_DAYS.birthday;
  const upcoming = useOccurrences(caregivers);
  const [next, ...rest] = upcoming;
  const hasWedding = dates.some((d) => d.kind === 'wedding');

  const open = (o: Occurrence) => {
    if (o.source === 'member') return onNavigate('Caregivers');
    const d = dates.find((x) => x.id === o.id);
    if (d) {
      setTouched(false);
      setDraft({ ...d, note: d.note ?? '', isNew: false });
    }
  };
  const start = (kind: DateKind = 'wedding') => {
    setTouched(false);
    setDraft(blank(kind, kind === 'wedding' ? t('kindWedding') : ''));
  };

  const titleError = touched && !draft?.title.trim() ? t('fieldRequired') : undefined;
  const dateError = touched && draft && !isRealDate(draft.date) ? t('fieldRequired') : undefined;
  const save = () => {
    if (!draft) return;
    setTouched(true);
    if (!draft.title.trim() || !isRealDate(draft.date)) return;
    const { isNew: _isNew, note, ...rest } = draft;
    const date: FamilyDate = { ...rest, title: draft.title.trim(), note: note.trim() || undefined, yearly: draft.kind === 'other' ? draft.yearly : true };
    actions.save.mutate(date);
    setDraft(null);
  };
  const remove = async () => {
    if (!draft || !(await ask({ title: t('deleteTitle'), message: draft.title, confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' }))) return;
    actions.remove.mutate(draft.id);
    setDraft(null);
  };

  return (
    <div className="space-y-5">
      <PageHero
        title={t('familyDates')}
        subtitle={t('familyDatesDesc')}
        action={
          <AddButton text={t('add')} label={hasWedding ? t('addAnniversary') : t('addWedding')} onClick={() => start(hasWedding ? 'anniversary' : 'wedding')} />
        }
      />

      {next && <NextUp o={next} t={t} now={now} />}

      {!hasWedding && (
        <Card>
          <div className="flex items-center gap-3">
            <IconTile icon={<Gem />} tone="purple" />
            <p className="flex-1 text-body text-slate-700 dark:text-slate-200">{t('datesEmptyMsg')}</p>
          </div>
          <Button className="mt-3" variant="secondary" size="sm" icon={<Plus />} onClick={() => start('wedding')}>
            {t('addWedding')}
          </Button>
        </Card>
      )}

      {upcoming.length === 0 ? (
        <EmptyState icon={<CalendarHeart />} title={t('datesEmptyTitle')} message={t('datesEmptyMsg')} />
      ) : (
        <Section title={t('datesComingUp')}>
          <List>
            {(rest.length ? rest : []).map((o) => (
              <ListRow
                key={o.id + o.date}
                leading={<IconTile icon={ICON[o.kind]} tone={TONE[o.kind]} size="sm" />}
                title={o.title}
                subtitle={[dayLabel(o.date), countText(t, o)].filter(Boolean).join(' · ')}
                trailing={<span className="text-footnote font-semibold text-slate-700 dark:text-slate-200 tabular-nums">{whenText(t, o.days)}</span>}
                onClick={() => open(o)}
              />
            ))}
            {rest.length === 0 && <ListRow title={t('datesNothingYear')} />}
          </List>
        </Section>
      )}

      {dates.length > 0 && (
        <Section title={t('datesSeeAll')}>
          <List>
            {dates.map((d) => (
              <ListRow
                key={d.id}
                leading={<IconTile icon={ICON[d.kind]} tone={TONE[d.kind]} size="sm" />}
                title={d.title}
                subtitle={`${d.date}${d.yearly ? '' : ` · ${t('datesOnce')}`} · ${remindSummary(t, d.remindDays)}`}
                onClick={() => {
                  setTouched(false);
                  setDraft({ ...d, note: d.note ?? '', isNew: false });
                }}
              />
            ))}
          </List>
        </Section>
      )}

      <Card>
        <p className="text-footnote text-slate-600 dark:text-slate-300">{t('datesFromProfiles')}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => onNavigate('Caregivers')}>
            {t('openFamily')}
          </Button>
          <Button size="sm" variant="outline" icon={<Settings2 />} onClick={() => setShowBirthdaySettings(true)}>
            {t('birthdayReminders')}
          </Button>
        </div>
      </Card>

      <Modal
        isOpen={!!draft}
        onClose={() => setDraft(null)}
        title={draft?.isNew ? t('addDate') : t('editDate')}
        footer={
          <div className="flex gap-2">
            {draft && !draft.isNew && (
              <Button variant="danger" onClick={remove}>
                {t('delete')}
              </Button>
            )}
            <Button className="flex-1" onClick={save}>
              {t('save')}
            </Button>
          </div>
        }
      >
        {draft && (
          <div>
            <RadioGroup
              label={t('dateKind')}
              gridCols={2}
              value={draft.kind}
              onChange={(kind: DateKind) =>
                setDraft({
                  ...draft,
                  kind,
                  // A new date follows the kind's usual lead times and name; an existing one keeps what the family chose.
                  ...(draft.isNew
                    ? {
                        remindDays: [...DEFAULT_REMIND_DAYS[kind]],
                        title: draft.title === '' || draft.title === t('kindWedding') ? (kind === 'wedding' ? t('kindWedding') : '') : draft.title,
                      }
                    : {}),
                })
              }
              options={(['wedding', 'anniversary', 'birthday', 'other'] as DateKind[]).map((k) => ({ value: k, label: t(SHORT_KEY[k]), icon: ICON[k] }))}
            />
            {draft.kind === 'birthday' && <p className="-mt-2 mb-4 text-footnote text-slate-600 dark:text-slate-300">{t('kindBirthdayHelp')}</p>}
            <Input
              label={t('dateName')}
              value={draft.title}
              maxLength={120}
              error={titleError}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
            <DatePicker label={t('dateOriginal')} value={draft.date} error={dateError} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
            <p className="-mt-2 mb-4 text-footnote text-slate-600 dark:text-slate-300">{t('dateOriginalHelp')}</p>
            {draft.kind === 'other' && (
              <div className="mb-4 flex items-center justify-between gap-3">
                <span className="text-body text-slate-800 dark:text-slate-100">{t('dateYearly')}</span>
                <Switch checked={draft.yearly} onChange={(yearly) => setDraft({ ...draft, yearly })} label={t('dateYearly')} />
              </div>
            )}
            <p className="mb-2 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('dateRemind')}</p>
            <RemindChips value={draft.remindDays} onChange={(remindDays) => setDraft({ ...draft, remindDays })} t={t} />
            <div className="mt-4">
              <Input label={t('dateNote')} value={draft.note} maxLength={1000} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={showBirthdaySettings} onClose={() => setShowBirthdaySettings(false)} title={t('birthdayReminders')}>
        <p className="mb-3 text-footnote text-slate-600 dark:text-slate-300">{t('birthdayRemindersDesc')}</p>
        <RemindChips value={birthdayRemindDays} onChange={(days) => actions.setBirthdayReminders.mutate(days)} t={t} />
      </Modal>
    </div>
  );
};
