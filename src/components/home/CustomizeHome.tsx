import type { TranslateFn } from '@shared/types';
import { ArrowDown, ArrowUp, Eye, EyeOff } from 'lucide-react';
import type React from 'react';
import { Button, Modal } from '../UI';
import { DEFAULT_LAYOUT, type HomeCard, type HomeLayout, moveCard, toggleMore } from './homeLayout';

/** Home's cards in order, each with up and down, and "show on Home" or "keep under More". */
export const CustomizeHome: React.FC<{ t: TranslateFn; layout: HomeLayout; onChange: (l: HomeLayout) => void; onClose: () => void }> = ({
  t,
  layout,
  onChange,
  onClose,
}) => (
  <Modal
    isOpen
    onClose={onClose}
    title={t('homeCustomize')}
    footer={
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => onChange(DEFAULT_LAYOUT)}>
          {t('homeReset')}
        </Button>
        <Button onClick={onClose}>{t('done')}</Button>
      </div>
    }
  >
    <p className="mb-3 text-footnote text-slate-500 dark:text-slate-400">{t('homeCustomizeHint')}</p>
    <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
      {layout.order.map((card: HomeCard, i) => {
        const shown = !layout.more.includes(card);
        return (
          <li key={card} className="flex items-center gap-2 py-2">
            <button
              type="button"
              onClick={() => onChange(toggleMore(layout, card))}
              aria-pressed={shown}
              aria-label={shown ? t('homeHide') : t('homeShow')}
              className={`flex size-11 shrink-0 items-center justify-center rounded-full ${shown ? 'bg-primary-50 text-primary-700 dark:bg-primary-500/15 dark:text-primary-200' : 'bg-slate-100 text-slate-400 dark:bg-white/10'}`}
            >
              {shown ? <Eye size={18} /> : <EyeOff size={18} />}
            </button>
            <span className={`min-w-0 flex-1 text-body ${shown ? 'font-semibold text-ink dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}>
              {t(`homeCard_${card}`)}
              {!shown && <span className="ml-2 text-caption">· {t('homeMore')}</span>}
            </span>
            <button
              type="button"
              disabled={i === 0}
              onClick={() => onChange(moveCard(layout, card, -1))}
              aria-label={t('homeUp')}
              className="flex size-11 items-center justify-center rounded-full text-slate-600 disabled:opacity-30 dark:text-slate-300"
            >
              <ArrowUp size={18} />
            </button>
            <button
              type="button"
              disabled={i === layout.order.length - 1}
              onClick={() => onChange(moveCard(layout, card, 1))}
              aria-label={t('homeDown')}
              className="flex size-11 items-center justify-center rounded-full text-slate-600 disabled:opacity-30 dark:text-slate-300"
            >
              <ArrowDown size={18} />
            </button>
          </li>
        );
      })}
    </ul>
  </Modal>
);
