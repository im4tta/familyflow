import { childName } from '@shared/children';
import type { Caregiver, TranslateFn } from '@shared/types';
import type React from 'react';
import { Avatar } from './shell/Avatar';
import { Chip } from './UI';

/** Chooses which child a screen shows. With one child there is nothing to choose, so it shows only their name. */
export const ChildSwitcher: React.FC<{
  kids: readonly Caregiver[];
  active?: Caregiver;
  onSelect: (id: string) => void;
  t: TranslateFn;
}> = ({ kids, active, onSelect, t }) => {
  if (kids.length < 2) return null;
  return (
    <fieldset className="-mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
      <legend className="sr-only">{t('childSwitcher')}</legend>
      {kids.map((c) => (
        <Chip key={c.id} selected={c.id === active?.id} onClick={() => onSelect(c.id)} leading={<Avatar name={c.name} src={c.photoUrl} size={28} />}>
          {childName(c)}
        </Chip>
      ))}
    </fieldset>
  );
};
