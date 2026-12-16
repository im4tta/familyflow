import {
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  Quote,
  Search,
  Share2,
  Shield,
  ShieldAlert,
  Smartphone,
  Smile,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { toast } from '../Toast';
import { Button, Card, IconTile, Modal, Section, type Tone } from '../UI';
import type { BoardTabProps } from '../views/Board';
import { ACTION_CHECKLIST, BOOK_CREDIT, MASTERCLASSES, type Masterclass, PARENTING_INSIGHTS, WISDOM_QUOTES } from './content';
import { pickText } from './parts';

const ICONS: Record<string, React.ReactNode> = {
  Sparkles: <Sparkles />,
  Calendar: <Calendar />,
  Search: <Search />,
  Smartphone: <Smartphone />,
  Shield: <Shield />,
  Smile: <Smile />,
  Trophy: <Trophy />,
  ShieldAlert: <ShieldAlert />,
};
const TONES: Tone[] = ['purple', 'blue', 'teal', 'indigo', 'orange', 'pink', 'amber', 'green'];

const LEARNED_KEY = 'board_learned';
const readLearned = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(LEARNED_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

export const BoardLearn: React.FC<BoardTabProps> = ({ t, lang, today }) => {
  const [quote, setQuote] = useState(0);
  const [open, setOpen] = useState<Masterclass | null>(null);
  // Which lessons this parent has read: a personal reading list, kept on this phone.
  const [learned, setLearned] = useState<string[]>(readLearned);
  const tip = PARENTING_INSIGHTS[Number(today.replaceAll('-', '')) % PARENTING_INSIGHTS.length];

  useEffect(() => {
    const timer = setInterval(() => setQuote((q) => (q + 1) % WISDOM_QUOTES.length), 12_000);
    return () => clearInterval(timer);
  }, []);

  const toggleLearned = (id: string) => {
    const next = learned.includes(id) ? learned.filter((x) => x !== id) : [...learned, id];
    setLearned(next);
    try {
      localStorage.setItem(LEARNED_KEY, JSON.stringify(next));
    } catch {
      // not remembered in private mode
    }
  };

  const share = async (mc: Masterclass) => {
    const title = pickText(lang, mc.titleKh, mc.titleEn);
    const text = `${title}\n\n${pickText(lang, mc.contentKh, mc.contentEn)}`;
    try {
      if (navigator.share) await navigator.share({ title, text });
      else {
        await navigator.clipboard.writeText(text);
        toast(t('boardCopied'));
      }
    } catch {
      // the share sheet was dismissed
    }
  };

  const q = WISDOM_QUOTES[quote];
  const step = (d: number) => setQuote((i) => (i + d + WISDOM_QUOTES.length) % WISDOM_QUOTES.length);

  return (
    <div className="space-y-5">
      <Card tone="mint" className="!rounded-3xl">
        <Quote size={28} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <p key={q.id} className="mt-2 text-headline text-ink dark:text-white view-enter min-h-[4.5em]">
          {pickText(lang, q.textKh, q.textEn)}
        </p>
        <div className="mt-3 flex items-center gap-2">
          <p className="flex-1 text-footnote font-semibold text-ink/70 dark:text-slate-300">— {pickText(lang, q.authorKh, q.authorEn)}</p>
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label={t('boardPrevious')}
            className="pop-sm size-11 rounded-full bg-raised text-ink dark:text-white flex items-center justify-center"
          >
            <ChevronLeft size={20} />
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            aria-label={t('boardNext')}
            className="pop-sm size-11 rounded-full bg-raised text-ink dark:text-white flex items-center justify-center"
          >
            <ChevronRight size={20} />
          </button>
        </div>
      </Card>

      <Card className="!rounded-3xl">
        <div className="flex items-start gap-3">
          <IconTile icon={<Lightbulb />} tone="amber" />
          <div className="min-w-0">
            <p className="text-footnote font-semibold text-slate-500 dark:text-slate-400">{t('boardDailyTip')}</p>
            <p className="mt-0.5 text-body text-slate-900 dark:text-white">{pickText(lang, tip.kh, tip.en)}</p>
          </div>
        </div>
      </Card>

      <Section
        title={t('boardMasterclasses')}
        action={
          <span className="text-footnote text-slate-500 dark:text-slate-400 tabular-nums">
            {learned.filter((id) => MASTERCLASSES.some((m) => m.id === id)).length}/{MASTERCLASSES.length}
          </span>
        }
      >
        <div className="glass-panel rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
          {MASTERCLASSES.map((mc, i) => {
            const done = learned.includes(mc.id);
            return (
              <button
                key={mc.id}
                type="button"
                onClick={() => setOpen(mc)}
                className="w-full flex items-start gap-3 px-4 py-3.5 min-h-[72px] text-left active:bg-slate-100 dark:active:bg-white/5"
              >
                <IconTile icon={ICONS[mc.iconName] ?? <BookOpen />} tone={TONES[i % TONES.length]} />
                <span className="min-w-0 flex-1">
                  <span className="block text-caption font-semibold text-slate-500 dark:text-slate-400">
                    {t('boardModule').replace('{n}', String(i + 1))} · {pickText(lang, mc.durationKh, mc.durationEn)}
                  </span>
                  <span className="block mt-0.5 text-body font-medium text-slate-900 dark:text-white line-clamp-3">
                    {pickText(lang, mc.titleKh, mc.titleEn)}
                  </span>
                </span>
                {done ? (
                  <CheckCircle2 size={22} className="shrink-0 mt-1 text-emerald-500" aria-label={t('boardLearned')} />
                ) : (
                  <ChevronRight size={18} className="shrink-0 mt-1.5 text-slate-300 dark:text-slate-600" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      </Section>

      <Card tone="lavender" className="!rounded-3xl">
        <div className="flex items-start gap-3">
          <IconTile icon={<BookOpen />} tone="purple" />
          <div className="min-w-0">
            <p className="text-footnote font-semibold text-ink/70 dark:text-slate-300">{t('boardInspiredBy')}</p>
            <p className="mt-0.5 text-headline text-ink dark:text-white">{BOOK_CREDIT.titleKh}</p>
            <p className="text-footnote text-ink/80 dark:text-slate-200">
              “{BOOK_CREDIT.titleEn}” · {BOOK_CREDIT.authorKh} ({BOOK_CREDIT.authorEn})
            </p>
          </div>
        </div>
      </Card>

      <Modal
        isOpen={!!open}
        onClose={() => setOpen(null)}
        size="lg"
        title={open ? t('boardModule').replace('{n}', String(MASTERCLASSES.indexOf(open) + 1)) : ''}
      >
        {open && (
          <article>
            <p className="text-footnote font-semibold text-primary">{pickText(lang, open.durationKh, open.durationEn)}</p>
            <h2 className="mt-1 text-title text-slate-900 dark:text-white">{pickText(lang, open.titleKh, open.titleEn)}</h2>
            <p className="mt-2 text-callout text-slate-600 dark:text-slate-300">{pickText(lang, open.descriptionKh, open.descriptionEn)}</p>
            <div className="mt-4 rounded-2xl bg-slate-50 dark:bg-white/[0.04] p-4 text-body text-slate-800 dark:text-slate-100 whitespace-pre-line">
              {pickText(lang, open.contentKh, open.contentEn)}
            </div>
            <div className="mt-4 rounded-2xl bg-tint-sky p-4">
              <p className="text-headline text-ink dark:text-white">{t('boardChecklist')}</p>
              <ol className="mt-2 space-y-2">
                {ACTION_CHECKLIST.map((item, i) => (
                  <li key={item.en} className="flex items-start gap-2.5 text-body text-ink dark:text-slate-100">
                    <span className="shrink-0 size-6 rounded-full bg-raised text-caption font-bold flex items-center justify-center mt-px">{i + 1}</span>
                    <span>{pickText(lang, item.kh, item.en)}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <Button variant="outline" size="lg" icon={<Share2 />} onClick={() => share(open)}>
                {t('boardShare')}
              </Button>
              <Button size="lg" icon={learned.includes(open.id) ? <CheckCircle2 /> : <Check />} onClick={() => toggleLearned(open.id)}>
                {learned.includes(open.id) ? t('boardLearned') : t('boardMarkLearned')}
              </Button>
            </div>
          </article>
        )}
      </Modal>
    </div>
  );
};
