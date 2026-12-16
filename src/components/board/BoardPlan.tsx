import { PiggyBank, ShieldCheck } from 'lucide-react';
import type React from 'react';
import { navigate, useRoute } from '../../router';
import { Segmented } from '../UI';
import type { BoardTabProps } from '../views/Board';
import { BoardInsurance } from './BoardInsurance';
import { BoardSavings } from './BoardSavings';

type PlanView = 'insurance' | 'savings';

/**
 * Family Board → Plan: the family's money for the child's future, in two parts. Insurance (an education plan and the
 * like) and Savings (pay yourself first, emergency fund, education, sinking funds). The part shown is in the address
 * (?view=savings), so a reminder can open the right one.
 */
export const BoardPlan: React.FC<BoardTabProps> = (props) => {
  const { route } = useRoute();
  const view: PlanView = route.params.get('view') === 'savings' ? 'savings' : 'insurance';
  const change = (next: PlanView) => navigate(next === 'savings' ? '/board?tab=plan&view=savings' : '/board?tab=plan', { replace: true });

  return (
    <div className="space-y-5">
      <Segmented
        value={view}
        onChange={change}
        options={[
          { value: 'insurance', label: props.t('planViewInsurance'), icon: <ShieldCheck /> },
          { value: 'savings', label: props.t('planViewSavings'), icon: <PiggyBank /> },
        ]}
      />
      {view === 'savings' ? <BoardSavings {...props} /> : <BoardInsurance {...props} />}
    </div>
  );
};
