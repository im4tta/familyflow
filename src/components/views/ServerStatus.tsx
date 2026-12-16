import type { TranslateFn } from '@shared/types';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, DatabaseZap, RefreshCw } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { refreshAll } from '../../hooks';
import { ApiError, type CopyStep, checkServer, copyOldDatabase, fetchCopyStatus, type ServerHealth } from '../../services/api';
import { toast } from '../Toast';
import { Badge, Button, IconTile, Input, List, ListRow, Modal } from '../UI';

/** Friendly names for the regions a family in Cambodia is likely to see. */
const REGION_NAMES: Record<string, string> = {
  sin1: 'Singapore',
  'ap-southeast-1': 'Singapore',
  hkg1: 'Hong Kong',
  'ap-east-1': 'Hong Kong',
  hnd1: 'Tokyo',
  'ap-northeast-1': 'Tokyo',
  syd1: 'Sydney',
  'ap-southeast-2': 'Sydney',
  bom1: 'Mumbai',
  'ap-south-1': 'Mumbai',
  iad1: 'US East',
  'us-east-1': 'US East',
  'us-east-2': 'US East (Ohio)',
  pdx1: 'US West',
  'us-west-2': 'US West',
  fra1: 'Frankfurt',
  'eu-central-1': 'Frankfurt',
};

const place = (code: string | null) => (code ? `${REGION_NAMES[code] ?? code} (${code})` : '—');
const area = (code: string | null) => (code ? (REGION_NAMES[code] ?? code).split(' ')[0] : null);

export const ServerStatus: React.FC<{ isAdmin: boolean; t: TranslateFn }> = ({ isAdmin, t }) => {
  const qc = useQueryClient();
  const [state, setState] = useState<'idle' | 'checking' | 'ok' | 'error'>('idle');
  const [info, setInfo] = useState<ServerHealth | null>(null);
  const [copy, setCopy] = useState<{ from: string | null; to: string | null } | null>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    fetchCopyStatus()
      .then((s) => setCopy(s.available ? { from: s.from, to: s.to } : null))
      .catch(() => setCopy(null));
  }, [isAdmin]);

  const check = async () => {
    setState('checking');
    try {
      setInfo(await checkServer());
      setState('ok');
    } catch {
      setState('error');
    }
  };

  const runCopy = async () => {
    setProgress(0);
    try {
      let step: CopyStep = await copyOldDatabase({ password });
      while (!step.done && step.next) {
        setProgress(step.progress);
        step = await copyOldDatabase({ cursor: step.next });
      }
      setProgress(100);
      await refreshAll(qc);
      toast(t('copyDone'), 'info');
      setOpen(false);
      setPassword('');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('networkError'), 'error');
    } finally {
      setProgress(null);
    }
  };

  const split = info?.serverRegion && info.databaseRegion && area(info.serverRegion) !== area(info.databaseRegion);

  return (
    <>
      <List>
        <ListRow
          onClick={state === 'checking' ? undefined : check}
          chevron={false}
          leading={<IconTile icon={<RefreshCw className={state === 'checking' ? 'animate-spin' : ''} />} tone="blue" />}
          title={t('testConnection')}
          trailing={
            state === 'ok' ? <Badge color="green">{t('serverOk')}</Badge> : state === 'error' ? <Badge color="red">{t('networkError')}</Badge> : undefined
          }
        />
        {info && (
          <>
            <ListRow title={t('serverRegion')} trailing={<span className="text-slate-500 dark:text-slate-400">{place(info.serverRegion)}</span>} />
            <ListRow title={t('databaseRegion')} trailing={<span className="text-slate-500 dark:text-slate-400">{place(info.databaseRegion)}</span>} />
            <ListRow
              title={t('databaseSpeed')}
              trailing={<Badge color={info.databaseMs < 80 ? 'green' : info.databaseMs < 250 ? 'yellow' : 'red'}>{info.databaseMs} ms</Badge>}
            />
          </>
        )}
        {split && (
          <p className="flex gap-2.5 px-4 py-3 text-footnote text-amber-700 dark:text-amber-300">
            <AlertCircle size={16} className="shrink-0 mt-0.5" /> {t('regionMismatch')}
          </p>
        )}
        {copy && (
          <ListRow
            onClick={() => setOpen(true)}
            leading={<IconTile icon={<DatabaseZap />} tone="primary" />}
            title={t('copyOldTitle')}
            subtitle={`${place(copy.from)} → ${place(copy.to)}`}
          />
        )}
      </List>

      <Modal
        isOpen={open}
        onClose={() => progress === null && setOpen(false)}
        title={t('copyOldTitle')}
        footer={
          progress === null ? (
            <Button size="lg" className="w-full" icon={<DatabaseZap />} disabled={!password} onClick={runCopy}>
              {t('copyOldAction')}
            </Button>
          ) : undefined
        }
      >
        <p className="mb-4 text-body text-slate-600 dark:text-slate-300">
          {place(copy?.from ?? null)} → {place(copy?.to ?? null)}. {t('copyOldDesc')}
        </p>
        {progress === null ? (
          <Input label={t('confirmPassword')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        ) : (
          <div className="space-y-2" role="status">
            <div className="h-2 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden">
              <div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${progress}%` }} />
            </div>
            <p className="text-footnote text-slate-500 dark:text-slate-400 tabular-nums">
              {t('copying')} {progress}%
            </p>
          </div>
        )}
      </Modal>
    </>
  );
};
