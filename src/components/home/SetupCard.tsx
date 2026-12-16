import { type SetupStepId, setupProgress, setupSteps } from '@shared/onboarding';
import { type Caregiver, Category, type TranslateFn } from '@shared/types';
import { X } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useLoans } from '../../hooks/useLoans';
import { useRecords } from '../../hooks/useRecords';
import { AREA_TONE, Card, IconButton, ProgressBar } from '../UI';

const KEY = 'ff_setup_hidden';
const read = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

const GO: Record<SetupStepId, { category: Category; type?: string }> = {
  child: { category: Category.Caregivers },
  birthday: { category: Category.Caregivers },
  school: { category: Category.Education, type: 'school' },
  subjects: { category: Category.Education, type: 'school' },
  carLoan: { category: Category.Loans },
  documents: { category: Category.Documents },
  goal: { category: Category.Goals },
};

/** "Set up your family": the next few things to add, ticked off by themselves as they appear. Goes away when all are done, or when hidden. */
export const SetupCard: React.FC<{ caregivers: Caregiver[]; t: TranslateFn; onNavigate: (category: Category, id?: string, type?: string) => void }> = ({
  caregivers,
  t,
  onNavigate,
}) => {
  const [hidden, setHidden] = useState(read);
  const records = useRecords(['schoolProfile', 'subject', 'document', 'goal'], undefined, !hidden);
  const loans = useLoans(!hidden);
  const model = useMemo(() => {
    const r = records.data;
    const steps = setupSteps({
      caregivers,
      schools: r?.schoolProfile?.length ?? 0,
      subjects: r?.subject?.length ?? 0,
      loans: loans.data?.loans ?? [],
      documents: r?.document?.length ?? 0,
      goals: r?.goal?.length ?? 0,
    });
    return { ...setupProgress(steps), ready: !!r && !!loans.data };
  }, [caregivers, records.data, loans.data]);

  if (hidden || !model.ready || model.todo.length === 0) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* hidden until the page closes */
    }
  };
  return (
    <Card
      tone={AREA_TONE.family}
      title={t('setupTitle')}
      subtitle={t('setupSubtitle')}
      action={<IconButton label={t('setupHide')} icon={<X />} size="sm" onClick={hide} />}
    >
      <ProgressBar value={model.percent} striped={false} label={t('setupTitle')} />
      <ul className="mt-3 space-y-1.5">
        {model.todo.slice(0, 3).map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onNavigate(GO[s.id].category, undefined, GO[s.id].type)}
              className="min-h-11 w-full rounded-2xl bg-white/70 px-4 text-left text-body font-medium text-ink active:scale-[0.99] dark:bg-white/10 dark:text-white"
            >
              {t(`setupStep_${s.id}`)}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
};
