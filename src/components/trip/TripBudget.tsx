import { ASSUMPTION_DEFAULTS, type Assumptions, type BudgetLine, type Estimate, type Extra, type TripPlan } from '@shared/tripPlan';
import type { TranslateFn } from '@shared/types';
import { Calculator, Plus } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { newId } from '../../services/id';
import { ask } from '../Dialog';
import { Button, Card, Input, List, ListRow, Modal, Section } from '../UI';
import { ASSUMPTION_FIELDS, eur, fill, usd } from './format';
import { NumberField } from './NumberField';

interface Props {
  plan: TripPlan;
  est: Estimate;
  t: TranslateFn;
  change: (next: TripPlan) => void;
  /** Opens the Plan tab (cities and room rates live there). */
  onOpenPlan: () => void;
}

const unitText = (unit: string, value: number) =>
  unit === 'eur' ? `€${value}` : unit === 'usd' ? `$${value}` : unit === 'pct' ? `${value}%` : unit === 'days' ? `${value}` : String(value);

/** Edits some of the assumptions in one sheet, each with its starting value and a Reset. Nothing is saved until Save. */
const AssumptionsSheet: React.FC<{
  fields: (keyof Assumptions)[];
  assumptions: Assumptions;
  t: TranslateFn;
  onSave: (next: Assumptions) => void;
  onClose: () => void;
  title: string;
}> = ({ fields, assumptions, t, onSave, onClose, title }) => {
  const [draft, setDraft] = useState(assumptions);
  const shown = ASSUMPTION_FIELDS.filter((f) => fields.includes(f.key));
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      footer={
        <Button
          className="w-full"
          onClick={() => {
            onSave(draft);
            onClose();
          }}
        >
          {t('save')}
        </Button>
      }
    >
      <p className="mb-4 text-footnote text-slate-600 dark:text-slate-300">{t('tripAssumptionsHelp')}</p>
      {shown.map((f) => (
        <NumberField
          key={f.key}
          label={t(f.label)}
          value={draft[f.key]}
          step={f.step}
          min={f.key === 'usdPerEur' ? 0.1 : f.key === 'visaApplyDaysBefore' ? 15 : 0}
          max={f.key === 'usdPerEur' ? 10 : f.key === 'visaApplyDaysBefore' ? 183 : f.unit === 'pct' ? 1000 : 1_000_000}
          integer={f.unit === 'count' || f.unit === 'days'}
          onCommit={(v) => setDraft({ ...draft, [f.key]: v })}
          initial={{
            value: ASSUMPTION_DEFAULTS[f.key],
            hint: fill(t('tripDefaultIs'), { value: unitText(f.unit, ASSUMPTION_DEFAULTS[f.key]) }),
            resetLabel: t('tripReset'),
          }}
        />
      ))}
    </Modal>
  );
};

/** Every cost line from the assumptions, and the family's own extra costs. Tap a line to change the numbers behind it. */
export const TripBudget: React.FC<Props> = ({ plan, est, t, change, onOpenPlan }) => {
  const [sheet, setSheet] = useState<{ title: string; fields: (keyof Assumptions)[] } | null>(null);
  const [extra, setExtra] = useState<(Extra & { isNew: boolean }) | null>(null);
  const adults = est.travellers.filter((x) => !x.child).length;
  const kids = est.travellers.length - adults;

  const openLine = (line: BudgetLine) => (line.fields.length ? setSheet({ title: t(line.label), fields: line.fields }) : onOpenPlan());
  const saveExtra = () => {
    if (!extra?.label.trim()) return;
    const { isNew, ...value } = extra;
    change({
      ...plan,
      extras: isNew
        ? [...plan.extras, { ...value, label: value.label.trim() }]
        : plan.extras.map((e) => (e.id === value.id ? { ...value, label: value.label.trim() } : e)),
    });
    setExtra(null);
  };
  const removeExtra = async () => {
    if (!extra || !(await ask({ title: t('deleteTitle'), message: extra.label, confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' }))) return;
    change({ ...plan, extras: plan.extras.filter((e) => e.id !== extra.id) });
    setExtra(null);
  };

  return (
    <div className="space-y-5">
      <Section title={`${adults} ${t(adults === 1 ? 'tripAdult' : 'tripAdults')} + ${kids} ${t(kids === 1 ? 'tripKid' : 'tripKids')}`}>
        <List>
          {est.lines.map((l) => (
            <ListRow
              key={l.key}
              title={t(l.label)}
              subtitle={l.eur > 0 ? eur(l.eur) : undefined}
              trailing={<span className="font-semibold tabular-nums text-slate-900 dark:text-white">{usd(l.totalUsd)}</span>}
              onClick={() => openLine(l)}
            />
          ))}
        </List>
      </Section>

      <Section
        title={t('tripExtras')}
        action={
          <Button size="sm" variant="ghost" icon={<Plus />} onClick={() => setExtra({ id: newId(), label: '', amountUsd: 0, isNew: true })}>
            {t('tripAddExtra')}
          </Button>
        }
      >
        {plan.extras.length > 0 && (
          <List>
            {plan.extras.map((e) => (
              <ListRow
                key={e.id}
                title={e.label}
                trailing={<span className="font-semibold tabular-nums text-slate-900 dark:text-white">{usd(e.amountUsd)}</span>}
                onClick={() => setExtra({ ...e, isNew: false })}
              />
            ))}
          </List>
        )}
      </Section>

      <Card>
        <dl className="px-4 py-4 space-y-2 text-body">
          <div className="flex justify-between gap-3">
            <dt className="text-slate-700 dark:text-slate-200">{t('tripSubtotal')}</dt>
            <dd className="tabular-nums text-slate-900 dark:text-white">{usd(est.subtotalUsd)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-slate-700 dark:text-slate-200">{fill(t('tripContingency'), { pct: plan.assumptions.contingencyPct })}</dt>
            <dd className="tabular-nums text-slate-900 dark:text-white">{usd(est.contingencyUsd)}</dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-slate-200 dark:border-white/10 pt-2 text-headline">
            <dt className="text-slate-900 dark:text-white">{t('tripTotal')}</dt>
            <dd className="tabular-nums text-slate-900 dark:text-white">{usd(est.totalUsd)}</dd>
          </div>
        </dl>
      </Card>

      <Button
        variant="secondary"
        icon={<Calculator />}
        onClick={() => setSheet({ title: t('tripAssumptionsTitle'), fields: ASSUMPTION_FIELDS.map((f) => f.key) })}
      >
        {t('tripEditAssumptions')}
      </Button>

      {sheet && (
        <AssumptionsSheet
          title={sheet.title}
          fields={sheet.fields}
          assumptions={plan.assumptions}
          t={t}
          onSave={(assumptions) => change({ ...plan, assumptions })}
          onClose={() => setSheet(null)}
        />
      )}

      <Modal
        isOpen={!!extra}
        onClose={() => setExtra(null)}
        title={t('tripExtras')}
        footer={
          <div className="flex gap-2">
            {extra && !extra.isNew && (
              <Button variant="danger" onClick={removeExtra}>
                {t('delete')}
              </Button>
            )}
            <Button className="flex-1" onClick={saveExtra} disabled={!extra?.label.trim()}>
              {t('save')}
            </Button>
          </div>
        }
      >
        {extra && (
          <div>
            <Input label={t('tripExtraName')} value={extra.label} maxLength={120} onChange={(e) => setExtra({ ...extra, label: e.target.value })} />
            <NumberField
              label={t('tripExtraAmount')}
              value={extra.amountUsd}
              onCommit={(amountUsd) => setExtra((cur) => (cur ? { ...cur, amountUsd } : cur))}
              step={10}
            />
          </div>
        )}
      </Modal>
    </div>
  );
};
