import type { TranslateFn } from '@shared/types';
import {
  Activity,
  ClipboardList,
  DollarSign,
  Droplet,
  Dumbbell,
  FileText,
  FlaskConical,
  GraduationCap,
  Heart,
  HeartPulse,
  Landmark,
  Map as MapIcon,
  Pill,
  Target,
  Thermometer,
} from 'lucide-react';
import type React from 'react';
import { IconTile, List, ListRow, Modal, type Tone } from '../UI';
import type { FamilyQuickAddType } from './familyQuickAddType';
import type { QuickAddType } from './QuickAdd';

/** Everything the Add sheet can start. `give`, `check`, `glucose`, `vitals` and `labs` open their own screens; the rest a quick-add form. */
type AddChoice = 'give' | 'check' | 'glucose' | 'vitals' | 'labs' | QuickAddType | FamilyQuickAddType;

/**
 * The one place to add something, opened by the ➕ in the middle of the tab bar: the four things written down most as big tiles,
 * then everything else as a list. It replaces the floating button, the ➕ in the Home header and the Home quick-add menu.
 */
export const AddSheet: React.FC<{ t: TranslateFn; open: boolean; onClose: () => void; onPick: (choice: AddChoice) => void }> = ({
  t,
  open,
  onClose,
  onPick,
}) => {
  const pick = (c: AddChoice) => {
    onClose();
    onPick(c);
  };
  const tile = (c: AddChoice, icon: React.ReactNode, label: string, tone: string) => (
    <button
      key={c}
      type="button"
      onClick={() => pick(c)}
      className={`flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-3xl px-2 text-center text-body font-semibold active:scale-[0.97] ${tone}`}
    >
      <span className="[&_svg]:size-7" aria-hidden="true">
        {icon}
      </span>
      {label}
    </button>
  );
  const more: { c: AddChoice; label: string; icon: React.ReactNode; tone: Tone }[] = [
    { c: 'Health', label: t('addRecord'), icon: <Heart />, tone: 'red' },
    { c: 'vitals', label: t('vitAddLong'), icon: <HeartPulse />, tone: 'red' },
    { c: 'labs', label: t('labAdd'), icon: <FlaskConical />, tone: 'red' },
    { c: 'Trip', label: t('newTrip'), icon: <MapIcon />, tone: 'indigo' },
    { c: 'Milestone', label: t('addMilestone'), icon: <Activity />, tone: 'amber' },
    { c: 'Homework', label: t('eduAddHomework'), icon: <ClipboardList />, tone: 'blue' },
    { c: 'Grade', label: t('eduAddGrade'), icon: <GraduationCap />, tone: 'purple' },
    { c: 'Activity', label: t('actAdd'), icon: <Dumbbell />, tone: 'teal' },
    { c: 'Document', label: t('docAdd'), icon: <FileText />, tone: 'gray' },
    { c: 'LoanPayment', label: t('loanRecordPayment'), icon: <Landmark />, tone: 'amber' },
    { c: 'Goal', label: t('goalAdd'), icon: <Target />, tone: 'green' },
  ];
  return (
    <Modal isOpen={open} onClose={onClose} title={t('addTitle')}>
      <div className="space-y-5 pb-2">
        <section aria-labelledby="add-often" className="space-y-2">
          <h3 id="add-often" className="text-footnote font-semibold text-slate-500 dark:text-slate-400">
            {t('addOften')}
          </h3>
          <div className="grid grid-cols-2 gap-3">
            {tile('give', <Pill />, t('qgGiveShort'), 'bg-sky-50 text-sky-800 dark:bg-sky-500/10 dark:text-sky-200')}
            {tile('Expense', <DollarSign />, t('expense'), 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200')}
            {tile('check', <Thermometer />, t('illCheckShort'), 'bg-orange-50 text-orange-800 dark:bg-orange-500/10 dark:text-orange-200')}
            {tile('glucose', <Droplet />, t('gluAddShort'), 'bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-200')}
          </div>
        </section>
        <section aria-labelledby="add-all" className="space-y-2">
          <h3 id="add-all" className="text-footnote font-semibold text-slate-500 dark:text-slate-400">
            {t('addAll')}
          </h3>
          <List className="!bg-slate-50 dark:!bg-white/[0.04] !shadow-none !border-0">
            {more.map((m) => (
              <ListRow key={m.c} onClick={() => pick(m.c)} leading={<IconTile icon={m.icon} tone={m.tone} />} title={m.label} />
            ))}
          </List>
        </section>
      </div>
    </Modal>
  );
};
