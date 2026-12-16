import { todayISO } from '@shared/dates';
import { loanState } from '@shared/loans';
import { type Caregiver, Category, type TranslateFn } from '@shared/types';
import { Landmark } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useActiveChild } from '../../hooks/useActiveChild';
import { useEducation } from '../../hooks/useEducation';
import { useLoans } from '../../hooks/useLoans';
import { useSavings } from '../../hooks/useSavings';
import { ActivitySheet, blankActivity } from '../children/ActivitySheet';
import { blankDocument, DocumentSheet } from '../documents/DocumentSheet';
import { AssessmentSheet, AssignmentSheet, blankAssessment, blankAssignment } from '../education/Sheets';
import { blankGoal, GoalSheet } from '../goals/GoalSheet';
import { fmtDate, fmtMoney } from '../loans/format';
import { PaymentSheet } from '../loans/PaymentSheet';
import { toast } from '../Toast';
import { IconTile, List, ListRow, Modal } from '../UI';

import type { FamilyQuickAddType } from './familyQuickAddType';

/** The "add something quickly" sheets for school, activities, documents, loan payments and goals; the same sheets the screens use, opened from anywhere. */
export const FamilyQuickAdd: React.FC<{
  type: FamilyQuickAddType;
  caregivers: Caregiver[];
  lang: string;
  t: TranslateFn;
  onNavigate: (category: Category, id?: string, type?: string) => void;
  onClose: () => void;
}> = ({ type, caregivers, lang, t, onNavigate, onClose }) => {
  const today = todayISO();
  const { child } = useActiveChild(caregivers);
  const needsChild = type === 'Homework' || type === 'Grade' || type === 'Activity';
  const edu = useEducation(needsChild ? child?.id : undefined);
  const loans = useLoans(type === 'LoanPayment' || type === 'Goal');
  const savings = useSavings(type === 'Goal');
  const [loanId, setLoanId] = useState<string | null>(null);

  const missingChild = needsChild && !child;
  const missingSchool = type === 'Grade' && !!child && !edu.loading && (!edu.profile || edu.subjects.length === 0);
  const openLoans = (loans.data?.loans ?? []).filter((l) => !loanState(l, loans.data?.payments ?? [], today).closed);
  const noLoans = type === 'LoanPayment' && !loans.isPending && openLoans.length === 0;

  // Something is missing that has to be set up first: say so and take them there.
  useEffect(() => {
    if (missingChild) {
      toast(t('childrenNone'), 'info');
      onNavigate(Category.Caregivers);
      onClose();
    } else if (missingSchool) {
      toast(t('eduNeedSchool'), 'info');
      onNavigate(Category.Education, undefined, 'school');
      onClose();
    } else if (noLoans) {
      toast(t('loansNone'), 'info');
      onNavigate(Category.Loans);
      onClose();
    }
  }, [missingChild, missingSchool, noLoans, onClose, onNavigate, t]);

  if (missingChild || missingSchool || noLoans) return null;
  const common = { t, onClose };

  switch (type) {
    case 'Homework':
      return child && !edu.loading ? (
        <AssignmentSheet {...common} lang={lang} childId={child.id} initial={blankAssignment(child.id, today)} isNew edu={edu} />
      ) : null;
    case 'Grade':
      return child && !edu.loading && edu.profile ? (
        <AssessmentSheet {...common} lang={lang} childId={child.id} initial={blankAssessment(child.id, edu, today)} isNew edu={edu} />
      ) : null;
    case 'Activity':
      return child ? <ActivitySheet {...common} childId={child.id} initial={blankActivity(child.id, today)} isNew /> : null;
    case 'Document':
      return <DocumentSheet {...common} initial={blankDocument()} isNew members={caregivers} live={undefined} />;
    case 'Goal':
      return <GoalSheet {...common} initial={blankGoal()} isNew caregivers={caregivers} savings={savings.data?.goals ?? []} loans={loans.data?.loans ?? []} />;
    case 'LoanPayment': {
      const chosen = openLoans.length === 1 ? openLoans[0] : openLoans.find((l) => l.id === loanId);
      if (chosen && loans.data) {
        const next = loanState(chosen, loans.data.payments, today).next;
        return <PaymentSheet loan={chosen} payments={loans.data.payments} target={{ installmentNo: next?.n ?? null }} today={today} t={t} onClose={onClose} />;
      }
      if (!openLoans.length) return null;
      return (
        <Modal isOpen onClose={onClose} title={t('loanChoose')}>
          <List>
            {openLoans.map((l) => {
              const s = loanState(l, loans.data?.payments ?? [], today);
              return (
                <ListRow
                  key={l.id}
                  leading={<IconTile icon={<Landmark />} tone="amber" size="sm" />}
                  title={l.name}
                  subtitle={s.next ? `${fmtMoney(s.next.payment, l.currency)} · ${fmtDate(s.next.date)}` : undefined}
                  onClick={() => setLoanId(l.id)}
                />
              );
            })}
          </List>
        </Modal>
      );
    }
    default:
      return null;
  }
};
