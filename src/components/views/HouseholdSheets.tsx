import {
  type Address,
  BLANK_ADDRESS,
  formatCoordinates,
  type HouseholdContact,
  type HouseholdLocation,
  type HouseholdShare,
  hasAddress,
  hasPin,
  outsideCambodia,
  parseCoordinates,
  riderNote,
  shareExpiresIn,
  shareUrl,
} from '@shared/household';
import type { TranslateFn } from '@shared/types';
import { Copy, Download, Link2, MapPin, Send, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useHouseholdActions } from '../../hooks/useHousehold';
import { newId } from '../../services/id';
import { copyText, nativeShare, qrPngBlob } from '../../services/share';
import { ask } from '../Dialog';
import { PlacePicker } from '../PlacePicker';
import { QrCode } from '../QrCode';
import { toast } from '../Toast';
import { Button, Chip, Input, Modal, RadioGroup, Switch } from '../UI';

const fill = (template: string, n: number) => template.replace('{n}', String(n));

// ---------- a place ----------

type Draft = HouseholdLocation & { isNew: boolean };

export const blankPlace = (primary: boolean, label = ''): Draft => ({
  id: newId(),
  label,
  primary,
  km: { ...BLANK_ADDRESS },
  en: { ...BLANK_ADDRESS },
  isNew: true,
});

const ADDRESS_FIELDS: { key: keyof Address; label: string }[] = [
  { key: 'houseNo', label: 'hhHouseNo' },
  { key: 'street', label: 'hhStreet' },
  { key: 'village', label: 'hhVillage' },
  { key: 'commune', label: 'hhCommune' },
  { key: 'district', label: 'hhDistrict' },
  { key: 'province', label: 'hhProvince' },
  { key: 'landmark', label: 'hhLandmark' },
];

const trimAddress = (a: Address): Address => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v.trim()])) as unknown as Address;

/**
 * Add or change a place: its name, the address in Khmer and in English (one language at a time, with a live preview of the note a
 * rider will read), the map pin, who riders can call, and the Wi-Fi for guests.
 */
export const PlaceSheet: React.FC<{
  place: HouseholdLocation | null;
  isNew: boolean;
  /** The only place, or the first one: it has to be the main one. */
  onlyPlace: boolean;
  onClose: () => void;
  t: TranslateFn;
}> = ({ place, isNew, onlyPlace, onClose, t }) => {
  const actions = useHouseholdActions();
  const [draft, setDraft] = useState<Draft | null>(place ? { ...place, isNew } : null);
  const [tab, setTab] = useState<'km' | 'en'>('km');
  const [touched, setTouched] = useState(false);
  const [pinName, setPinName] = useState('');
  const [paste, setPaste] = useState('');
  const [pasteBad, setPasteBad] = useState(false);

  if (!draft) return null;
  const set = (patch: Partial<HouseholdLocation>) => setDraft({ ...draft, ...patch });
  const setAddress = (lang: 'km' | 'en', key: keyof Address, value: string) => set({ [lang]: { ...draft[lang], [key]: value } });

  const labelError = touched && !draft.label.trim() ? t('fieldRequired') : undefined;
  const addressError = touched && !hasAddress(draft.km) && !hasAddress(draft.en) ? t('fieldRequired') : undefined;

  const save = () => {
    setTouched(true);
    if (!draft.label.trim() || (!hasAddress(draft.km) && !hasAddress(draft.en))) return;
    const { isNew: _isNew, ...rest } = draft;
    const clean = (v?: string) => v?.trim() || undefined;
    actions.saveLocation.mutate({
      ...rest,
      label: draft.label.trim(),
      primary: onlyPlace || draft.primary,
      km: trimAddress(draft.km),
      en: trimAddress(draft.en),
      phone: clean(draft.phone),
      contactName: clean(draft.contactName),
      noteKm: clean(draft.noteKm),
      noteEn: clean(draft.noteEn),
      wifiName: clean(draft.wifiName),
      wifiPassword: draft.wifiPassword || undefined,
    });
    onClose();
  };
  const remove = async () => {
    if (!(await ask({ title: t('hhDeletePlace'), message: draft.label, confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' }))) return;
    actions.removeLocation.mutate(draft.id);
    onClose();
  };

  const pasted = (text: string) => {
    setPaste(text);
    if (!text.trim()) return setPasteBad(false);
    const found = parseCoordinates(text);
    setPasteBad(!found);
    if (found) {
      set({ lat: found.lat, lng: found.lng });
      setPinName(t('hhHasPin'));
    }
  };
  const pin = hasPin(draft);
  const far = pin && outsideCambodia(draft.lat, draft.lng);

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={isNew ? t('hhAddPlace') : t('hhEditPlace')}
      footer={
        <div className="flex gap-2">
          {!isNew && (
            <Button variant="danger" onClick={remove}>
              {t('delete')}
            </Button>
          )}
          <Button className="flex-1" onClick={save}>
            {t('save')}
          </Button>
        </div>
      }
    >
      <Input label={t('hhPlaceName')} value={draft.label} maxLength={80} error={labelError} onChange={(e) => set({ label: e.target.value })} />
      {!onlyPlace && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <span className="text-body text-slate-800 dark:text-slate-100">{t('hhMakeMain')}</span>
          <Switch checked={draft.primary} onChange={(primary) => set({ primary })} label={t('hhMakeMain')} />
        </div>
      )}

      <fieldset className="m-0 mb-3 flex min-w-0 gap-2 border-0 p-0">
        <legend className="sr-only">
          {t('hhKhmer')} / {t('hhEnglish')}
        </legend>
        {(['km', 'en'] as const).map((lang) => (
          <Chip key={lang} selected={tab === lang} onClick={() => setTab(lang)}>
            {t(lang === 'km' ? 'hhKhmer' : 'hhEnglish')}
            {hasAddress(draft[lang]) ? ' ✓' : ''}
          </Chip>
        ))}
      </fieldset>
      {ADDRESS_FIELDS.map((f) => (
        <Input
          key={`${tab}-${f.key}`}
          label={t(f.label)}
          lang={tab}
          value={draft[tab][f.key]}
          maxLength={f.key === 'landmark' ? 300 : 120}
          error={f.key === 'houseNo' ? addressError : undefined}
          onChange={(e) => setAddress(tab, f.key, e.target.value)}
        />
      ))}

      <div className="mb-4 rounded-2xl bg-slate-100 p-3.5 dark:bg-white/[0.06]">
        <p className="mb-1.5 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('hhPreview')}</p>
        <p className="whitespace-pre-wrap break-words text-footnote text-slate-900 dark:text-white" lang="km">
          {riderNote({ ...draft, label: draft.label.trim() || '…' })}
        </p>
      </div>

      <p className="mb-1 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('hhPinTitle')}</p>
      <p className="mb-2 text-footnote text-slate-600 dark:text-slate-300">{t('hhPinHelp')}</p>
      <PlacePicker
        label=""
        value={{ location: pinName, lat: pin ? draft.lat : undefined, lng: pin ? draft.lng : undefined }}
        onChange={(v) => {
          setPinName(v.location);
          set({ lat: v.lat, lng: v.lng });
          setPaste('');
          setPasteBad(false);
        }}
        recent={[]}
        t={t}
      />
      <Input label={t('hhPaste')} value={paste} inputMode="text" error={pasteBad ? t('hhPasteBad') : undefined} onChange={(e) => pasted(e.target.value)} />
      {pin && (
        <p
          className={`-mt-2 mb-4 flex items-center gap-1.5 text-footnote ${far ? 'font-semibold text-amber-800 dark:text-amber-300' : 'text-slate-600 dark:text-slate-300'}`}
        >
          <MapPin size={14} aria-hidden="true" />
          {formatCoordinates(draft.lat, draft.lng)}
          {far ? ` · ${t('hhPinOutside')}` : ''}
        </p>
      )}

      <Input label={t('hhPhone')} value={draft.phone ?? ''} inputMode="tel" maxLength={40} onChange={(e) => set({ phone: e.target.value })} />
      <Input label={t('hhContactPerson')} value={draft.contactName ?? ''} maxLength={80} onChange={(e) => set({ contactName: e.target.value })} />
      <Input label={t('hhNoteKm')} lang="km" value={draft.noteKm ?? ''} maxLength={500} onChange={(e) => set({ noteKm: e.target.value })} />
      <Input label={t('hhNoteEn')} value={draft.noteEn ?? ''} maxLength={500} onChange={(e) => set({ noteEn: e.target.value })} />

      <p className="mb-2 mt-2 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('hhWifi')}</p>
      <Input label={t('hhWifiName')} value={draft.wifiName ?? ''} maxLength={80} autoCapitalize="none" onChange={(e) => set({ wifiName: e.target.value })} />
      <Input
        label={t('hhWifiPassword')}
        value={draft.wifiPassword ?? ''}
        maxLength={120}
        autoCapitalize="none"
        autoComplete="off"
        onChange={(e) => set({ wifiPassword: e.target.value })}
      />
    </Modal>
  );
};

// ---------- a contact ----------

type ContactDraft = HouseholdContact & { isNew: boolean };
const KINDS = ['family', 'doctor', 'neighbour', 'school', 'other'] as const;
const KIND_KEY: Record<(typeof KINDS)[number], string> = {
  family: 'hhKindFamily',
  doctor: 'hhKindDoctor',
  neighbour: 'hhKindNeighbour',
  school: 'hhKindSchool',
  other: 'hhKindOther',
};

export const blankContact = (): ContactDraft => ({ id: newId(), name: '', kind: 'family', phone: '', isNew: true });

export const ContactSheet: React.FC<{ contact: HouseholdContact | null; isNew: boolean; onClose: () => void; t: TranslateFn }> = ({
  contact,
  isNew,
  onClose,
  t,
}) => {
  const actions = useHouseholdActions();
  const [draft, setDraft] = useState<ContactDraft | null>(contact ? { ...contact, isNew } : null);
  const [touched, setTouched] = useState(false);
  if (!draft) return null;
  const set = (patch: Partial<HouseholdContact>) => setDraft({ ...draft, ...patch });
  const save = () => {
    setTouched(true);
    if (!draft.name.trim() || !draft.phone.trim()) return;
    const { isNew: _isNew, ...rest } = draft;
    actions.saveContact.mutate({
      ...rest,
      name: draft.name.trim(),
      nameKm: draft.nameKm?.trim() || undefined,
      phone: draft.phone.trim(),
      note: draft.note?.trim() || undefined,
    });
    onClose();
  };
  const remove = async () => {
    if (!(await ask({ title: t('deleteTitle'), message: draft.name, confirm: t('delete'), cancel: t('cancel'), tone: 'destructive' }))) return;
    actions.removeContact.mutate(draft.id);
    onClose();
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={isNew ? t('hhAddContact') : t('hhEditContact')}
      footer={
        <div className="flex gap-2">
          {!isNew && (
            <Button variant="danger" onClick={remove}>
              {t('delete')}
            </Button>
          )}
          <Button className="flex-1" onClick={save}>
            {t('save')}
          </Button>
        </div>
      }
    >
      <RadioGroup
        label={t('hhContactKind')}
        value={draft.kind}
        onChange={(kind) => set({ kind })}
        options={KINDS.map((k) => ({ value: k, label: t(KIND_KEY[k]) }))}
      />
      <Input
        label={t('hhContactName')}
        value={draft.name}
        maxLength={80}
        error={touched && !draft.name.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => set({ name: e.target.value })}
      />
      <Input label={t('hhContactNameKm')} lang="km" value={draft.nameKm ?? ''} maxLength={80} onChange={(e) => set({ nameKm: e.target.value })} />
      <Input
        label={t('hhContactPhone')}
        value={draft.phone}
        inputMode="tel"
        maxLength={40}
        error={touched && !draft.phone.trim() ? t('fieldRequired') : undefined}
        onChange={(e) => set({ phone: e.target.value })}
      />
      <Input label={t('hhContactNote')} value={draft.note ?? ''} maxLength={300} onChange={(e) => set({ note: e.target.value })} />
    </Modal>
  );
};

// ---------- sharing a place ----------

const expiryText = (t: TranslateFn, s: HouseholdShare) => {
  if (!s.expiresAt) return t('hhUntilStopped');
  const left = shareExpiresIn(s.expiresAt);
  if (!left) return t('hhUntilStopped');
  return left.hours >= 48 ? fill(t('hhEndsInDays'), Math.ceil(left.hours / 24)) : fill(t('hhEndsInHours'), left.hours);
};

/**
 * A link to one place for someone without an account (a delivery rider, a guest): it expires by itself, can be stopped, and
 * comes with a QR code to show on a screen or print. The Wi-Fi password never goes on it.
 */
export const ShareSheet: React.FC<{ place: HouseholdLocation | null; shares: HouseholdShare[]; onClose: () => void; t: TranslateFn }> = ({
  place,
  shares,
  onClose,
  t,
}) => {
  const actions = useHouseholdActions();
  const [ttl, setTtl] = useState<'24' | '168' | 'null'>('24');
  const [includePhone, setIncludePhone] = useState(true);
  // The link just made is shown with its QR code; links made earlier are listed below it.
  const [justMade, setJustMade] = useState<string | null>(null);
  if (!place) return null;

  const urlOf = (token: string) => shareUrl(window.location.origin, token);
  const mine = shares.filter((s) => s.locationId === place.id);
  const create = () =>
    actions.createShare.mutate(
      { locationId: place.id, ttlHours: ttl === 'null' ? null : (Number(ttl) as 24 | 168), includePhone },
      { onSuccess: ({ share }) => setJustMade(share.token) },
    );
  const copy = async (text: string) => {
    const ok = await copyText(text);
    toast(t(ok ? 'hhCopied' : 'hhCopyFailed'), ok ? 'info' : 'error');
  };
  const send = async (url: string) => {
    if (!(await nativeShare({ title: place.label, url }))) await copy(url);
  };
  const saveQr = async (url: string) => {
    const blob = await qrPngBlob(url);
    if (!blob) return;
    const file = new File([blob], 'address-qr.png', { type: 'image/png' });
    if (await nativeShare({ files: [file], title: place.label })) return;
    // No share sheet (a desktop): download the picture instead.
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };
  const stop = async (s: HouseholdShare) => {
    if (!(await ask({ title: t('hhStopTitle'), message: expiryText(t, s), confirm: t('hhStop'), cancel: t('cancel'), tone: 'destructive' }))) return;
    actions.stopShare.mutate(s.token);
    if (s.token === justMade) setJustMade(null);
  };

  const made = justMade ? mine.find((s) => s.token === justMade) : undefined;
  const url = made && urlOf(made.token);

  return (
    <Modal isOpen onClose={onClose} title={t('hhShareTitle')}>
      <RadioGroup
        label={t('hhShareFor')}
        value={ttl}
        onChange={setTtl}
        options={[
          { value: '24', label: t('hhShare24h') },
          { value: '168', label: t('hhShare7d') },
          { value: 'null', label: t('hhShareForever') },
        ]}
      />
      <div className="mb-4 flex items-center justify-between gap-3">
        <span className="text-body text-slate-800 dark:text-slate-100">{t('hhIncludePhone')}</span>
        <Switch checked={includePhone} onChange={setIncludePhone} label={t('hhIncludePhone')} />
      </div>
      <Button className="w-full" icon={<Link2 />} onClick={create} disabled={actions.createShare.isPending}>
        {t('hhCreateLink')}
      </Button>
      <p className="mt-3 text-footnote text-slate-600 dark:text-slate-300">{t('hhLinkPrivacy')}</p>

      {url && (
        <div className="mt-5 flex flex-col items-center gap-3 rounded-2xl bg-slate-100 p-4 dark:bg-white/[0.06]">
          <p className="text-footnote font-semibold text-slate-700 dark:text-slate-200">{t('hhLinkReady')}</p>
          <QrCode text={url} label={t('hhQrLabel')} size={200} />
          <p className="break-all text-center text-footnote text-slate-800 dark:text-slate-100">{url}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" variant="secondary" icon={<Copy />} onClick={() => copy(url)}>
              {t('hhCopyLink')}
            </Button>
            <Button size="sm" variant="secondary" icon={<Send />} onClick={() => send(url)}>
              {t('hhSendLink')}
            </Button>
            <Button size="sm" variant="secondary" icon={<Download />} onClick={() => saveQr(url)}>
              {t('hhSaveQr')}
            </Button>
          </div>
        </div>
      )}

      {mine.length > 0 && (
        <div className="mt-5">
          <p className="mb-2 text-footnote font-medium text-slate-600 dark:text-slate-300">{t('hhActiveLinks')}</p>
          <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {mine.map((s) => (
              <li key={s.token} className="flex items-center gap-2 py-2">
                <button type="button" onClick={() => setJustMade(s.token)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-body font-medium text-slate-900 dark:text-white">…/s/{s.token}</span>
                  <span className="block text-footnote text-slate-600 dark:text-slate-300">{expiryText(t, s)}</span>
                </button>
                <Button size="sm" variant="danger" icon={<X />} onClick={() => stop(s)}>
                  {t('hhStop')}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
};
