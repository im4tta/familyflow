import type { TranslateFn } from '@shared/types';
import { Copy, FileDown, Loader2, Send, Share2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { ApiError, fetchIllnessPdf, sendIllnessPdfToTelegram } from '../../services/api';
import { downloadBlob } from '../../services/exportService';
import { inMiniApp } from '../../services/tma';
import { toast } from '../Toast';
import { Button, Modal, uiLocale } from '../UI';

const problem = (e: unknown, t: TranslateFn): string => {
  if (e instanceof ApiError && e.code === 'rate_limited') return t('reportTooMany');
  if (e instanceof ApiError && e.code === 'offline') return t('askOffline');
  if (e instanceof ApiError && e.code === 'no_chat') return t('docNoTelegram');
  return t('reportFailed');
};

interface Props {
  t: TranslateFn;
  illnessId: string;
  /** The file's name, without ".pdf". */
  fileName: string;
  title: string;
  /** The summary as text (shared/illnessReport.ts). */
  text: string;
  onClose: () => void;
}

/**
 * The summary of an illness for the doctor: shown as it will be read, then sent as a message (the phone's share sheet), copied, or
 * made into a PDF to show or print at the clinic. Inside Telegram, where a file cannot be saved, the bot sends the PDF to the chat.
 */
export const DoctorSheet: React.FC<Props> = ({ t, illnessId, fileName, title, text, onClose }) => {
  const [busy, setBusy] = useState(false);
  const telegram = inMiniApp();
  const lang = uiLocale()?.startsWith('km') ? 'km' : 'en';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast(t('illCopied'));
    } catch {
      toast(t('serverError'), 'error');
    }
  };
  const shareText = async () => {
    try {
      if (navigator.share) return void (await navigator.share({ title, text }));
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
    await copy();
  };
  const pdf = async () => {
    setBusy(true);
    try {
      if (telegram) {
        await sendIllnessPdfToTelegram(illnessId, lang);
        return void toast(t('docPdfSent'));
      }
      const blob = await fetchIllnessPdf(illnessId, lang);
      const file = new File([blob], `${fileName}.pdf`, { type: 'application/pdf' });
      // The share sheet where there is one (send it to the doctor, save it to Files); otherwise the browser saves it.
      if (navigator.canShare?.({ files: [file] })) {
        try {
          return void (await navigator.share({ files: [file], title }));
        } catch (e) {
          if ((e as Error).name === 'AbortError') return;
        }
      }
      downloadBlob(blob, file.name);
      toast(t('reportReady'));
    } catch (e) {
      toast(problem(e, t), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      size="lg"
      onClose={onClose}
      title={t('illForDoctor')}
      footer={
        <div className="grid grid-cols-[auto_1fr_1fr] gap-2">
          <Button variant="secondary" icon={<Copy />} aria-label={t('docCopy')} onClick={copy}>
            <span className="sr-only sm:not-sr-only">{t('docCopy')}</span>
          </Button>
          <Button variant="secondary" icon={<Share2 />} onClick={shareText}>
            {t('docText')}
          </Button>
          <Button icon={busy ? <Loader2 className="animate-spin" /> : telegram ? <Send /> : <FileDown />} disabled={busy} onClick={() => void pdf()}>
            PDF
          </Button>
        </div>
      }
    >
      <p className="mb-3 text-footnote text-slate-500 dark:text-slate-400">{telegram ? t('docHintTelegram') : t('docHint')}</p>
      <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words rounded-2xl bg-slate-50 p-4 font-sans text-footnote leading-relaxed text-slate-800 dark:bg-white/[0.04] dark:text-slate-200">
        {text}
      </pre>
    </Modal>
  );
};
