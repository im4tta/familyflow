import { INVITABLE_ROLES, type InvitableRole, type Role } from '@shared/permissions';
import type { TranslateFn } from '@shared/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Baby, Copy, Link2, Plus, ShieldCheck, Trash2, UserRound, Users } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { ApiError } from '../../services/api';
import { addMember, fetchMembers, type Invite, inviteMember, type Member, type MembersDoc, removeMember, updateMember } from '../../services/members';
import { copyText } from '../../services/share';
import { ask } from '../Dialog';
import { QrCode } from '../QrCode';
import { toast } from '../Toast';
import { Badge, Button, IconTile, Input, List, ListRow, Modal, RadioGroup } from '../UI';

const KEY = ['members'] as const;
type Given = InvitableRole;
const GIVEN = INVITABLE_ROLES;
const ROLE_KEY: Record<Role, string> = { Admin: 'roleAdmin', User: 'roleUser', Child: 'roleChild', Guest: 'roleGuest' };
const ROLE_HELP: Record<Given, string> = { User: 'roleUserHelp', Child: 'roleChildHelp', Guest: 'roleGuestHelp' };
const TONE: Record<Role, 'purple' | 'blue' | 'orange' | 'teal'> = { Admin: 'purple', User: 'blue', Child: 'orange', Guest: 'teal' };
const ICON: Record<Role, React.ReactNode> = { Admin: <ShieldCheck />, User: <UserRound />, Child: <Baby />, Guest: <Users /> };

/** The invitation to hand over: a link and a QR code that open the bot and connect that person's Telegram to their account. */
const InviteCard: React.FC<{ name: string; invite: Invite; t: TranslateFn }> = ({ name, invite, t }) => {
  const copy = async () => {
    const ok = await copyText(invite.url);
    toast(t(ok ? 'hhCopied' : 'hhCopyFailed'), ok ? 'info' : 'error');
  };
  return (
    <div className="space-y-3 rounded-2xl bg-slate-100 p-4 dark:bg-white/[0.06]">
      <p className="text-body font-semibold text-slate-900 dark:text-white">{t('mbInviteFor').replace('{name}', name)}</p>
      <p className="text-footnote text-slate-600 dark:text-slate-300">{t('mbInviteHelp').replace('{bot}', `@${invite.bot}`)}</p>
      <div className="flex justify-center">
        <QrCode text={invite.url} label={t('mbInviteQr')} size={168} />
      </div>
      <p className="break-all text-footnote text-slate-700 dark:text-slate-200">{invite.url}</p>
      <Button className="w-full" variant="secondary" icon={<Copy />} onClick={copy}>
        {t('mbCopyInvite')}
      </Button>
    </div>
  );
};

/** Add a person (a child or a guest, or another parent): who they are, what they can do, and the language they will see. */
const AddSheet: React.FC<{ onClose: () => void; onAdded: (doc: MembersDoc) => void; t: TranslateFn; language: 'km' | 'en' }> = ({
  onClose,
  onAdded,
  t,
  language,
}) => {
  const [name, setName] = useState('');
  const [role, setRole] = useState<Given>('Child');
  const [lang, setLang] = useState<'km' | 'en'>(language);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setTouched(true);
    if (!name.trim()) return;
    setBusy(true);
    try {
      onAdded(await addMember({ name: name.trim(), role, language: lang }));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('networkError'), 'error');
      setBusy(false);
    }
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t('mbAdd')}
      footer={
        <Button className="w-full" disabled={busy} onClick={submit}>
          {t('mbAddBtn')}
        </Button>
      }
    >
      <Input
        label={t('mbName')}
        value={name}
        maxLength={80}
        error={touched && !name.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => setName(e.target.value)}
      />
      <RadioGroup label={t('mbRole')} value={role} onChange={setRole} options={GIVEN.map((r) => ({ value: r, label: t(ROLE_KEY[r]) }))} />
      <p className="-mt-2 mb-4 text-footnote text-slate-600 dark:text-slate-300">{t(ROLE_HELP[role])}</p>
      <RadioGroup
        label={t('mbLanguage')}
        value={lang}
        onChange={setLang}
        options={[
          { value: 'km', label: 'ភាសាខ្មែរ' },
          { value: 'en', label: 'English' },
        ]}
      />
    </Modal>
  );
};

/** One person: rename, change what they can do, invite again, or remove them. */
const MemberSheet: React.FC<{
  member: Member;
  invite?: Invite;
  telegram: boolean;
  onDoc: (doc: MembersDoc) => void;
  onInvite: (invite: Invite) => void;
  onClose: () => void;
  t: TranslateFn;
}> = ({ member, invite, telegram, onDoc, onInvite, onClose, t }) => {
  const [name, setName] = useState(member.name);
  const [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<MembersDoc>, after?: (doc: MembersDoc) => void) => {
    setBusy(true);
    try {
      const doc = await job();
      onDoc(doc);
      after?.(doc);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('networkError'), 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (
      !(await ask({
        title: t('mbRemoveTitle'),
        message: t('mbRemoveMsg').replace('{name}', member.name),
        confirm: t('delete'),
        cancel: t('cancel'),
        tone: 'destructive',
      }))
    )
      return;
    await run(() => removeMember(member.username), onClose);
  };
  const changed = name.trim() && name.trim() !== member.name;
  return (
    <Modal isOpen onClose={onClose} title={member.name}>
      <Input label={t('mbName')} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      {changed && (
        <Button className="mb-4 w-full" variant="secondary" disabled={busy} onClick={() => run(() => updateMember(member.username, { name: name.trim() }))}>
          {t('save')}
        </Button>
      )}
      <RadioGroup
        label={t('mbRole')}
        value={member.role}
        onChange={(role: Given) => run(() => updateMember(member.username, { role }))}
        options={GIVEN.map((r) => ({ value: r, label: t(ROLE_KEY[r]) }))}
      />
      <p className="-mt-2 mb-4 text-footnote text-slate-600 dark:text-slate-300">{t(ROLE_HELP[member.role as Given])}</p>
      <RadioGroup
        label={t('mbLanguage')}
        value={member.language}
        onChange={(language: 'km' | 'en') => run(() => updateMember(member.username, { language }))}
        options={[
          { value: 'km', label: 'ភាសាខ្មែរ' },
          { value: 'en', label: 'English' },
        ]}
      />
      {invite ? (
        <InviteCard name={member.name} invite={invite} t={t} />
      ) : (
        <Button
          className="w-full"
          variant="secondary"
          icon={<Link2 />}
          disabled={busy || !telegram}
          onClick={() =>
            run(
              () => inviteMember(member.username),
              (doc) => doc.invite && onInvite(doc.invite),
            )
          }
        >
          {member.chats ? t('mbInviteAnother') : t('mbInviteBtn')}
        </Button>
      )}
      {!telegram && <p className="mt-2 text-footnote text-slate-600 dark:text-slate-300">{t('telegramNotConfigured')}</p>}
      <Button className="mt-4 w-full" variant="danger" icon={<Trash2 />} disabled={busy} onClick={remove}>
        {t('mbRemove')}
      </Button>
    </Modal>
  );
};

/**
 * Settings → Family members and guests (admin only): who can sign in and what they can do. A child or a guest has no password; they
 * connect their Telegram with an invitation and open the app from the bot's menu button.
 */
export const MembersSettings: React.FC<{ t: TranslateFn; language: 'km' | 'en' }> = ({ t, language }) => {
  const qc = useQueryClient();
  const { data } = useQuery<MembersDoc>({ queryKey: KEY, queryFn: fetchMembers, staleTime: 15_000 });
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<{ username: string; invite?: Invite } | null>(null);
  const members = data?.members ?? [];
  const current = open ? members.find((m) => m.username === open.username) : undefined;

  const take = (doc: MembersDoc) => qc.setQueryData(KEY, doc);
  const added = (doc: MembersDoc) => {
    take(doc);
    setAdding(false);
    if (doc.added) setOpen({ username: doc.added, invite: doc.invite });
  };

  return (
    <>
      <List>
        {members.map((m) => (
          <ListRow
            key={m.username}
            leading={<IconTile icon={ICON[m.role]} tone={TONE[m.role]} />}
            title={m.name}
            subtitle={m.role === 'Admin' ? t('mbAdminNote') : m.chats ? t('mbConnected') : t('mbNotConnected')}
            trailing={
              <Badge color={m.role === 'Admin' ? 'purple' : m.role === 'User' ? 'blue' : m.role === 'Child' ? 'orange' : 'gray'}>{t(ROLE_KEY[m.role])}</Badge>
            }
            onClick={m.role === 'Admin' ? undefined : () => setOpen({ username: m.username })}
          />
        ))}
        <ListRow
          onClick={() => setAdding(true)}
          chevron={false}
          leading={<IconTile icon={<Plus />} tone="blue" />}
          title={<span className="text-primary">{t('mbAdd')}</span>}
          subtitle={t('mbAddDesc')}
        />
      </List>
      <p className="mt-2 px-4 text-footnote text-slate-500 dark:text-slate-400">{t('mbDesc')}</p>
      {adding && <AddSheet language={language} onClose={() => setAdding(false)} onAdded={added} t={t} />}
      {current && (
        <MemberSheet
          key={current.username}
          member={current}
          invite={open?.invite}
          telegram={!!data?.telegram}
          onDoc={take}
          onInvite={(invite) => setOpen({ username: current.username, invite })}
          onClose={() => setOpen(null)}
          t={t}
        />
      )}
    </>
  );
};
