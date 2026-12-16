import type { TranslateFn } from '@shared/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUp, Camera, Check, Mic, Sparkles, Square, Trash2, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { BOOTSTRAP_KEY } from '../../hooks';
import { canRecord, useVoiceRecorder, type VoiceClip, type VoiceProblem } from '../../hooks/useVoiceRecorder';
import { ApiError, askFamily, fetchAskInfo } from '../../services/api';
import { MAX_VOICE_SECONDS } from '../../services/audioWav';
import { processImageUpload } from '../../services/imageUpload';
import { Modal } from '../UI';

interface Message {
  id: number;
  role: 'user' | 'bot';
  text: string;
  /** The reply is an error message, not something the AI said. */
  failed?: boolean;
  /** The AI recorded something while answering. */
  saved?: boolean;
  /** How many photos, and how many seconds of voice note, went with a question (what they showed is not kept). */
  photos?: number;
  voice?: number;
}

/** A picked photo (a JPEG data URL) with an id of its own, so it can be listed and removed. */
interface Photo {
  id: number;
  url: string;
}

const KEY = 'familyflow:ask';
const SUGGESTIONS = ['askSuggest1', 'askSuggest2', 'askSuggest3', 'askSuggest4'] as const;
const MAX_PHOTOS = 3;
/** Vercel refuses a request over 4.5 MB; what the AI gets is kept well inside that. */
const MAX_SEND_CHARS = 4_000_000;

const load = (): Message[] => {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.slice(-40) : [];
  } catch {
    return [];
  }
};
const store = (messages: Message[]) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(messages.slice(-40)));
  } catch {
    /* the chat still works for as long as it stays open */
  }
};

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** Why a question was not answered, in words the family can act on. */
const problem = (e: unknown, t: TranslateFn): string => {
  if (e instanceof ApiError) {
    if (e.code === 'no_ai') return t('askNoAi');
    if (e.code === 'ai_busy') return t('askBusy');
    if (e.code === 'ai_unavailable') return t('askUnavailable');
    if (e.code === 'ai_refused') return t('askRefused');
    if (e.code === 'rate_limited') return t('askRateLimited');
    if (e.code === 'offline') return t('askOffline');
    if (e.code === 'voice_needs_gemini') return t('askVoiceNeedsGemini');
    if (e.code === 'too_large') return t('askTooBig');
    if (e.code === 'bad_media') return t('askBadMedia');
  }
  return t('askError');
};

/** The earlier lines of the chat that go with a question; a photo or a voice note with no words is named so a follow-up makes sense. */
const lineOf = (m: Message): string => [m.text, m.photos ? '[photo]' : '', m.voice ? '[voice message]' : ''].filter(Boolean).join(' ');

/**
 * Ask FamilyFlow: the Telegram bot's assistant, in the app. It answers questions about the family's records and records what it is
 * told, from words, photos (a receipt, a bank notification, a bill) and a voice note (Khmer or English, when the AI can listen).
 * The conversation is kept for this tab only (so closing the sheet does not lose it), and the last few lines go with each question
 * so a follow-up like "make that $15" works. Parents only.
 */
export const AskSheet: React.FC<{ t: TranslateFn; onClose: () => void }> = ({ t, onClose }) => {
  const qc = useQueryClient();
  const info = useQuery({ queryKey: ['ask-info'], queryFn: fetchAskInfo, staleTime: 5 * 60_000, retry: false });
  const [messages, setMessages] = useState<Message[]>(load);
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [clip, setClip] = useState<VoiceClip | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** The pictures sent in this visit, for showing them again; they are not kept in the stored chat. */
  const previews = useRef(new Map<number, Photo[]>());
  const photoId = useRef(1);
  const nextId = useRef(messages.reduce((n, m) => Math.max(n, m.id), 0) + 1);

  const recorder = useVoiceRecorder(setClip, (why: VoiceProblem) => setNotice(why === 'denied' ? t('askMicDenied') : t('askMicFailed')));
  const recording = recorder.seconds !== null;
  const canTalk = canRecord() && info.data?.voice === true;

  useEffect(() => {
    field.current?.focus();
  }, []);
  useEffect(() => {
    store(messages);
    end.current?.scrollIntoView({ block: 'end', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [messages]);

  const attach = async (files: FileList | null) => {
    const picked = [...(files ?? [])];
    if (picker.current) picker.current.value = '';
    if (!picked.length) return;
    setNotice(null);
    if (photos.length + picked.length > MAX_PHOTOS) setNotice(t('askMaxPhotos'));
    for (const file of picked.slice(0, MAX_PHOTOS - photos.length)) {
      try {
        // A receipt stays readable at this size, and a few of them stay far under what a request may carry.
        const url = await processImageUpload(file, { maxDimension: 1600, quality: 0.72 });
        setPhotos((all) => (all.length < MAX_PHOTOS ? [...all, { id: photoId.current++, url }] : all));
      } catch (e) {
        setNotice(e instanceof Error ? e.message : t('askBadMedia'));
      }
    }
  };

  const send = async (question: string) => {
    const q = question.trim();
    if (waiting || recording || (!q && !photos.length && !clip)) return;
    const sending = { photos, clip };
    const size = photos.reduce((n, p) => n + p.url.length, 0) + (clip?.data.length ?? 0);
    if (size > MAX_SEND_CHARS) return setNotice(t('askTooBig'));
    const id = nextId.current++;
    const history = messages.filter((m) => !m.failed).slice(-8);
    if (photos.length) previews.current.set(id, photos);
    setMessages((all) => [...all, { id, role: 'user', text: q, photos: photos.length || undefined, voice: clip ? Math.round(clip.seconds) : undefined }]);
    setText('');
    setPhotos([]);
    setClip(null);
    setNotice(null);
    setWaiting(true);
    try {
      const answer = await askFamily({
        text: q,
        recent: history.map((m) => ({ role: m.role, text: lineOf(m) })),
        images: sending.photos.map(({ url }) => ({ mediaType: 'image/jpeg' as const, data: url.slice(url.indexOf(',') + 1) })),
        audio: sending.clip ? { mediaType: 'audio/wav' as const, data: sending.clip.data } : undefined,
      });
      setMessages((all) => [...all, { id: nextId.current++, role: 'bot', text: answer.reply, saved: answer.saved.length > 0 }]);
      // Whatever it recorded is now in the app's lists.
      if (answer.saved.length) qc.invalidateQueries({ queryKey: BOOTSTRAP_KEY });
    } catch (e) {
      setMessages((all) => [...all, { id: nextId.current++, role: 'bot', text: problem(e, t), failed: true }]);
      // Nothing they gave is lost: the words, the photos and the voice note are back, ready to send again.
      setText(q);
      setPhotos(sending.photos);
      setClip(sending.clip);
    } finally {
      setWaiting(false);
      field.current?.focus();
    }
  };

  const clear = () => {
    setMessages([]);
    previews.current.clear();
    field.current?.focus();
  };

  const hasContent = !!text.trim() || photos.length > 0 || !!clip;
  const round = 'inline-flex size-12 shrink-0 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-40';

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t('askTitle')}
      size="lg"
      footer={
        <div>
          {(photos.length > 0 || clip) && (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {photos.map((photo) => (
                <span key={photo.id} className="relative">
                  <img src={photo.url} alt="" className="size-14 rounded-xl object-cover" />
                  <button
                    type="button"
                    aria-label={t('askRemove')}
                    onClick={() => setPhotos((all) => all.filter((p) => p.id !== photo.id))}
                    className="absolute -right-1.5 -top-1.5 flex size-6 items-center justify-center rounded-full bg-ink/80 text-white"
                  >
                    <X size={14} />
                  </button>
                </span>
              ))}
              {clip && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 py-1.5 pl-3 pr-1.5 text-footnote font-semibold text-primary">
                  <Mic size={14} aria-hidden="true" /> {t('askVoiceNote')} {clock(clip.seconds)}
                  <button
                    type="button"
                    aria-label={t('askRemove')}
                    onClick={() => setClip(null)}
                    className="flex size-6 items-center justify-center rounded-full bg-primary/15"
                  >
                    <X size={14} />
                  </button>
                </span>
              )}
            </div>
          )}
          {notice && (
            <p role="alert" className="mb-2 text-footnote font-medium text-rose-700 dark:text-rose-400">
              {notice}
            </p>
          )}
          {recording ? (
            <div className="flex items-center gap-2">
              <div
                className="flex min-h-[48px] flex-1 items-center gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 dark:border-rose-500/40 dark:bg-rose-500/10"
                role="status"
              >
                <span className="size-2.5 animate-pulse rounded-full bg-rose-500" aria-hidden="true" />
                <span className="flex-1 text-body tabular-nums text-rose-800 dark:text-rose-200">
                  {t('askRecording')} {clock(recorder.seconds ?? 0)} / {clock(MAX_VOICE_SECONDS)}
                </span>
              </div>
              <button
                type="button"
                aria-label={t('askCancelRecording')}
                onClick={recorder.cancel}
                className={`${round} bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200`}
              >
                <Trash2 size={20} />
              </button>
              <button type="button" aria-label={t('askStopRecording')} onClick={recorder.stop} className={`${round} bg-primary text-white`}>
                <Square size={18} fill="currentColor" />
              </button>
            </div>
          ) : (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send(text);
              }}
            >
              <input ref={picker} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void attach(e.target.files)} />
              <button
                type="button"
                aria-label={t('askAddPhoto')}
                disabled={waiting || photos.length >= MAX_PHOTOS}
                onClick={() => picker.current?.click()}
                className={`${round} bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200`}
              >
                <Camera size={20} />
              </button>
              <textarea
                ref={field}
                value={text}
                rows={1}
                maxLength={2000}
                enterKeyHint="send"
                placeholder={t('askPlaceholder')}
                aria-label={t('askPlaceholder')}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send(text);
                  }
                }}
                className="max-h-32 min-h-[48px] min-w-0 flex-1 resize-none rounded-2xl border border-edge bg-white px-4 py-3 text-base text-slate-900 placeholder:text-slate-500 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15 dark:border-edge-dark dark:bg-white/[0.07] dark:text-white"
              />
              {!hasContent && canTalk ? (
                <button
                  type="button"
                  aria-label={t('askRecord')}
                  disabled={waiting}
                  onClick={() => void recorder.start()}
                  className={`${round} bg-primary text-white`}
                >
                  <Mic size={22} />
                </button>
              ) : (
                <button type="submit" aria-label={t('askSend')} disabled={!hasContent || waiting} className={`${round} bg-primary text-white`}>
                  <ArrowUp size={22} />
                </button>
              )}
            </form>
          )}
          <p className="mt-2 text-caption text-slate-500 dark:text-slate-400">{t('askDisclaimer')}</p>
        </div>
      }
    >
      <div role="log" aria-live="polite" aria-label={t('askTitle')} className="space-y-3">
        {messages.length === 0 && (
          <div className="py-4 text-center">
            <span className="mx-auto mb-3 inline-flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Sparkles size={26} />
            </span>
            <p className="mx-auto max-w-xs text-footnote text-slate-500 dark:text-slate-400">{t('askIntro')}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => void send(t(key))}
                  className="rounded-full border border-edge bg-white px-3.5 py-2 text-footnote text-slate-700 transition active:scale-95 dark:border-edge-dark dark:bg-white/[0.07] dark:text-slate-200"
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div
              className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-body ${
                m.role === 'user'
                  ? 'rounded-br-md bg-primary text-white'
                  : m.failed
                    ? 'rounded-bl-md bg-rose-50 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200'
                    : 'rounded-bl-md bg-slate-100 text-slate-900 dark:bg-white/10 dark:text-white'
              }`}
            >
              {(m.photos || m.voice) && (
                <span className={`flex flex-wrap items-center gap-1.5 ${m.text ? 'mb-1.5' : ''}`}>
                  {previews.current.get(m.id)?.map((photo) => (
                    <img key={photo.id} src={photo.url} alt="" className="size-16 rounded-lg object-cover" />
                  ))}
                  {m.photos && !previews.current.has(m.id) ? (
                    <span className="inline-flex items-center gap-1 text-footnote font-semibold opacity-90">
                      <Camera size={14} aria-hidden="true" /> {m.photos}
                    </span>
                  ) : null}
                  {m.voice ? (
                    <span className="inline-flex items-center gap-1 text-footnote font-semibold opacity-90">
                      <Mic size={14} aria-hidden="true" /> {clock(m.voice)}
                    </span>
                  ) : null}
                </span>
              )}
              {m.text}
              {m.saved && (
                <span className="mt-1.5 flex items-center gap-1 text-caption font-semibold text-emerald-600 dark:text-emerald-400">
                  <Check size={14} aria-hidden="true" /> {t('askSaved')}
                </span>
              )}
            </div>
          </div>
        ))}
        {waiting && (
          <div className="flex justify-start">
            <div
              className="flex items-center gap-1.5 rounded-2xl rounded-bl-md bg-slate-100 px-4 py-3.5 dark:bg-white/10"
              role="status"
              aria-label={t('askThinking')}
            >
              {[0, 150, 300].map((delay) => (
                <span key={delay} className="size-2 animate-pulse rounded-full bg-slate-400 dark:bg-slate-300" style={{ animationDelay: `${delay}ms` }} />
              ))}
            </div>
          </div>
        )}
        {messages.length > 0 && !waiting && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={clear}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-caption text-slate-500 active:opacity-60 dark:text-slate-400"
            >
              <Trash2 size={14} aria-hidden="true" /> {t('askClear')}
            </button>
          </div>
        )}
        <div ref={end} />
      </div>
    </Modal>
  );
};
