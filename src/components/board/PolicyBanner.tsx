import { formatUsd } from '@shared/policy';
import type { TranslateFn } from '@shared/types';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import type React from 'react';
import { usePolicyAlerts } from '../../hooks/usePolicies';
import { IconTile, List, ListRow } from '../UI';
import { whenLabel } from './policyText';

/**
 * A premium that is due within 30 days (when the reminders begin) or late, as a tappable row (the same list as "Needs attention") that opens the Plan.
 * Nothing is shown when no payment needs attention.
 */
export const PolicyBanner: React.FC<{ t: TranslateFn; onOpen: () => void; enabled?: boolean }> = ({ t, onOpen, enabled = true }) => {
  const alerts = usePolicyAlerts(enabled);
  if (!alerts.length) return null;
  return (
    <List>
      {alerts.slice(0, 2).map(({ policy, status }) => {
        const late = status.state === 'overdue';
        const amount = formatUsd(policy.premium * (late ? status.overdue.length : 1));
        return (
          <ListRow
            key={policy.id}
            leading={<IconTile icon={late ? <ShieldAlert /> : <ShieldCheck />} tone={late ? 'red' : 'amber'} size="sm" />}
            wrap
            onClick={onOpen}
            title={
              late
                ? t('planBannerOverdue').replace('{title}', policy.title).replace('{amount}', amount)
                : t('planBannerDue')
                    .replace('{title}', policy.title)
                    .replace('{amount}', amount)
                    .replace('{when}', whenLabel(t, status.focusDays ?? 0))
            }
          />
        );
      })}
    </List>
  );
};
