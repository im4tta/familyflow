import type { TranslateFn } from '@shared/types';
import { Download, HardDriveDownload, Send } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { ApiError } from '../../services/api';
import { type BackupStatus, buildFullBackup, fetchBackupStatus, saveFile, sendBackupToTelegram } from '../../services/backup';
import { toast } from '../Toast';
import { IconTile, List, ListRow, uiLocale } from '../UI';

const megabytes = (n: number) => `${(n / 1_000_000).toFixed(1)} MB`;

/**
 * Settings → Backup & export (admin): the family's data is theirs to keep. Download everything as one ZIP of plain JSON and the original
 * files, or send the same file to your Telegram; a copy also goes to each admin's Telegram on the first of every month.
 */
export const BackupSettings: React.FC<{ t: TranslateFn }> = ({ t }) => {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [busy, setBusy] = useState<'telegram' | 'download' | null>(null);
  const [progress, setProgress] = useState<[number, number] | null>(null);

  useEffect(() => {
    fetchBackupStatus().then(setStatus, () => setStatus(null));
  }, []);

  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : t('networkError'), 'error');

  const sendNow = async () => {
    setBusy('telegram');
    try {
      setStatus(await sendBackupToTelegram());
      toast(t('bkSent'));
    } catch (e) {
      fail(e);
      fetchBackupStatus().then(setStatus, () => {});
    } finally {
      setBusy(null);
    }
  };

  const download = async () => {
    setBusy('download');
    setProgress([0, 1]);
    try {
      const { bytes, fileName } = await buildFullBackup((done, total) => setProgress([done, total]));
      saveFile(bytes, fileName);
      toast(t('bkDownloaded'));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const when = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { year: 'numeric', month: 'short', day: 'numeric' });
  const last = status?.last;
  const lastText = !last
    ? t('bkNone')
    : last.ok
      ? t('bkLast').replace('{date}', when(last.at)).replace('{size}', megabytes(last.bytes))
      : `${t('bkFailed')}${last.error ? `: ${last.error}` : ''}`;
  const canSend = !!status?.telegram && (status?.chats ?? 0) > 0;

  return (
    <>
      <List>
        <ListRow
          chevron={false}
          leading={<IconTile icon={<HardDriveDownload />} tone={last && !last.ok ? 'amber' : 'green'} />}
          title={t('bkTitle')}
          subtitle={lastText}
        />
        <ListRow
          onClick={busy ? undefined : download}
          chevron={false}
          leading={<IconTile icon={<Download className={busy === 'download' ? 'animate-pulse' : ''} />} tone="blue" />}
          title={<span className="text-primary">{t('bkDownload')}</span>}
          subtitle={progress ? t('bkDownloading').replace('{done}', String(progress[0])).replace('{total}', String(progress[1])) : t('bkDownloadDesc')}
        />
        <ListRow
          onClick={busy || !canSend ? undefined : sendNow}
          chevron={false}
          leading={<IconTile icon={<Send className={busy === 'telegram' ? 'animate-pulse' : ''} />} tone="purple" />}
          title={<span className={canSend ? 'text-primary' : ''}>{t('bkSend')}</span>}
          subtitle={canSend ? t('bkSendDesc') : t('bkNoTelegram')}
        />
      </List>
      {last && last.omittedFiles > 0 && (
        <p className="mx-4 mt-2 text-footnote text-amber-800 dark:text-amber-300">{t('bkFilesLeft').replace('{n}', String(last.omittedFiles))}</p>
      )}
      <p className="mt-2 px-4 text-footnote text-slate-500 dark:text-slate-400">{t('bkDesc')}</p>
    </>
  );
};
