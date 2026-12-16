import { addMonths, parseISODate, todayISO, toISODate } from '@shared/dates';
import type { TranslateFn } from '@shared/types';
import { Download, FileText, Loader2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { ApiError, fetchMonthlyReport } from '../../services/api';
import { downloadBlob } from '../../services/exportService';
import { toast } from '../Toast';
import { Button, Card, IconTile, Select, uiLocale } from '../UI';

/** This month and the eleven before it, newest first ("2026-10", "2026-09", ...). */
const monthsBack = (today: string): string[] =>
  Array.from({ length: 12 }, (_, i) => toISODate(addMonths(parseISODate(`${today.slice(0, 7)}-01`), -i)).slice(0, 7));

const problem = (e: unknown, t: TranslateFn): string => {
  if (e instanceof ApiError && e.code === 'rate_limited') return t('reportTooMany');
  if (e instanceof ApiError && e.code === 'offline') return t('askOffline');
  return t('reportFailed');
};

/** Finance → Overview: the family's month as a PDF to keep or share (money, subscriptions, health, what is coming up). Parents only. */
export const MonthlyReportCard: React.FC<{ t: TranslateFn }> = ({ t }) => {
  const today = todayISO();
  const months = monthsBack(today);
  // Last month by default: a month that is over, with its final numbers.
  const [month, setMonth] = useState(months[1]);
  const [busy, setBusy] = useState(false);
  const name = (m: string) => parseISODate(`${m}-01`).toLocaleDateString(uiLocale(), { month: 'long', year: 'numeric' });

  const download = async () => {
    setBusy(true);
    try {
      const pdf = await fetchMonthlyReport(month, uiLocale()?.startsWith('en') ? 'en' : 'km');
      downloadBlob(pdf, `FamilyFlow-${month}.pdf`);
      toast(t('reportReady'));
    } catch (e) {
      toast(problem(e, t), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div className="flex items-start gap-3">
        <IconTile icon={<FileText />} tone="purple" size="sm" />
        <div className="min-w-0">
          <h2 className="text-headline text-slate-900 dark:text-white">{t('reportTitle')}</h2>
          <p className="text-footnote text-slate-500 dark:text-slate-400">{t('monthlyReportHint')}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-[1fr_auto] items-end gap-3">
        <Select
          label={t('reportMonth')}
          options={months.map((m, i) => ({ value: m, label: i === 0 ? t('reportSoFar').replace('{month}', name(m)) : name(m) }))}
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
        <Button className="mb-4" icon={busy ? <Loader2 className="animate-spin" /> : <Download />} disabled={busy} onClick={() => void download()}>
          {t('reportDownload')}
        </Button>
      </div>
    </Card>
  );
};
