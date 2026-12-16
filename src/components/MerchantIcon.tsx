import type { ExpenseCategory } from '@shared/types';
import type React from 'react';
import { CATEGORY_META } from '../expenseCategories';
import { merchantMark } from '../merchants';

/**
 * The round icon in front of a payment: the merchant's mark when it is a known brand (Netflix, Grab, Lucky…), else
 * the category's icon on its tint.
 */
export const MerchantIcon: React.FC<{ title: string; category: ExpenseCategory | string; size?: 'sm' | 'md' }> = ({ title, category, size = 'md' }) => {
  const box = size === 'sm' ? 'size-9 text-[15px] [&_svg]:size-4' : 'size-11 text-[17px] [&_svg]:size-5';
  const mark = merchantMark(title);
  if (mark)
    return (
      <span
        aria-hidden="true"
        className={`${box} shrink-0 inline-flex items-center justify-center rounded-full font-black leading-none tracking-tight select-none`}
        style={{ background: mark.bg ?? '#111113', color: mark.color }}
      >
        {mark.glyph}
      </span>
    );
  const meta = CATEGORY_META[category as ExpenseCategory] ?? CATEGORY_META.Other;
  const Icon = meta.icon;
  return (
    <span
      aria-hidden="true"
      className={`${box} shrink-0 inline-flex items-center justify-center rounded-full`}
      style={{ backgroundColor: `${meta.color}1F`, color: meta.color }}
    >
      <Icon />
    </span>
  );
};
