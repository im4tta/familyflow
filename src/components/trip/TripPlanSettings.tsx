import { type City, defaultPlan, type TripPlan } from '@shared/tripPlan';
import type { Caregiver, TranslateFn } from '@shared/types';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { Button, Card, IconButton, Input, Section, Select, Switch, TextArea } from '../UI';
import { monthName } from './format';
import { NumberField } from './NumberField';

interface Props {
  plan: TripPlan;
  caregivers: Caregiver[];
  today: string;
  t: TranslateFn;
  change: (next: TripPlan) => void;
  onNavigate: (category: any) => void;
}

/** A text box that keeps what is being typed and saves when it is left, so each letter is not a save. */
const TextField: React.FC<{ label: string; value: string; max: number; onCommit: (v: string) => void; required?: boolean }> = ({
  label,
  value,
  max,
  onCommit,
  required,
}) => {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <Input
      label={label}
      value={text}
      maxLength={max}
      error={required && !text.trim() ? '·' : undefined}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => (required && !text.trim() ? setText(value) : text !== value && onCommit(text))}
    />
  );
};

/** The trip's basics: its name, the month and the child's age, the cities and room rates, and who is travelling. All editable; starting values come back with Reset. */
export const TripPlanSettings: React.FC<Props> = ({ plan, caregivers, today, t, change, onNavigate }) => {
  const setCity = (id: string, patch: Partial<City>) => change({ ...plan, cities: plan.cities.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const removeCity = async (c: City) => {
    if (plan.cities.length < 2) return;
    if (await ask({ title: t('deleteTitle'), message: c.name, confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' }))
      change({ ...plan, cities: plan.cities.filter((x) => x.id !== c.id) });
  };
  const resetAll = async () => {
    if (!(await ask({ title: t('tripResetAll'), message: t('tripResetAllConfirm'), confirm: t('tripReset'), cancel: t('cancel'), tone: 'warning' }))) return;
    change({ ...defaultPlan({ people: caregivers, today, newId }), savingsGoalId: plan.savingsGoalId });
  };

  return (
    <div className="space-y-5">
      <Section title={t('tripDetails')}>
        <Card>
          <div className="px-4 pt-4">
            <TextField label={t('tripTitleLabel')} value={plan.title} max={120} onCommit={(title) => change({ ...plan, title })} />
            <Select
              label={t('tripStartMonth')}
              value={String(plan.startMonth)}
              onChange={(e) => change({ ...plan, startMonth: Number(e.target.value) })}
              options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: monthName(t, i + 1) }))}
            />
            <Select
              label={t('tripChildLabel')}
              value={plan.childId ?? ''}
              onChange={(e) => change({ ...plan, childId: e.target.value || undefined })}
              options={plan.travellers.map((x) => ({ value: x.id, label: x.name }))}
            />
            <NumberField
              label={t('tripScenarioAge')}
              value={plan.scenarioAge}
              integer
              min={0}
              max={30}
              onCommit={(scenarioAge) => change({ ...plan, scenarioAge })}
            />
          </div>
        </Card>
      </Section>

      <Section
        title={t('tripCities')}
        action={
          <Button
            size="sm"
            variant="ghost"
            icon={<Plus />}
            onClick={() => change({ ...plan, cities: [...plan.cities, { id: newId(), name: '', nights: 2, nightlyEur: 160 }] })}
          >
            {t('tripAddCity')}
          </Button>
        }
      >
        <div className="space-y-3">
          {plan.cities.map((c) => (
            <Card key={c.id}>
              <div className="px-4 pt-4">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <TextField label={t('tripCityName')} value={c.name} max={80} required onCommit={(name) => setCity(c.id, { name })} />
                  </div>
                  {plan.cities.length > 1 && <IconButton className="mt-6" label={t('delete')} icon={<Trash2 />} onClick={() => removeCity(c)} />}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <NumberField label={t('tripNights')} value={c.nights} integer min={0} max={60} onCommit={(nights) => setCity(c.id, { nights })} />
                  <NumberField label={t('tripNightly')} value={c.nightlyEur} step={5} onCommit={(nightlyEur) => setCity(c.id, { nightlyEur })} />
                </div>
              </div>
            </Card>
          ))}
        </div>
      </Section>

      <Section title={t('tripTravellers')}>
        <div className="space-y-3">
          {plan.travellers.map((x) => (
            <Card key={x.id}>
              <div className="px-4 pt-4">
                <TextField
                  label={t('dateName')}
                  value={x.name}
                  max={80}
                  required
                  onCommit={(name) => change({ ...plan, travellers: plan.travellers.map((y) => (y.id === x.id ? { ...y, name } : y)) })}
                />
                <TextField
                  label={t('tripNationality')}
                  value={x.nationality}
                  max={60}
                  onCommit={(nationality) => change({ ...plan, travellers: plan.travellers.map((y) => (y.id === x.id ? { ...y, nationality } : y)) })}
                />
                <div className="mb-4 flex items-center justify-between gap-3">
                  <span className="text-body text-slate-800 dark:text-slate-100">{t('tripVisaNeeded')}</span>
                  <Switch
                    checked={x.visaNeeded}
                    label={`${t('tripVisaNeeded')}: ${x.name}`}
                    onChange={(visaNeeded) => change({ ...plan, travellers: plan.travellers.map((y) => (y.id === x.id ? { ...y, visaNeeded } : y)) })}
                  />
                </div>
              </div>
            </Card>
          ))}
          <Button size="sm" variant="outline" onClick={() => onNavigate('Caregivers')}>
            {t('tripOpenFamily')}
          </Button>
        </div>
      </Section>

      <Card>
        <div className="px-4 pt-4">
          <TextArea
            label={t('tripNoteLabel')}
            defaultValue={plan.note ?? ''}
            maxLength={2000}
            onBlur={(e) => e.target.value !== (plan.note ?? '') && change({ ...plan, note: e.target.value })}
          />
        </div>
      </Card>

      <Button variant="danger" icon={<RotateCcw />} onClick={resetAll}>
        {t('tripResetAll')}
      </Button>
    </div>
  );
};
