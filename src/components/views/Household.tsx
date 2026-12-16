import {
  addressLineFor,
  englishNote,
  formatPhone,
  type HouseholdContact,
  type HouseholdLocation,
  hasPin,
  landmarkFor,
  mapLinks,
  NATIONAL_EMERGENCY,
  riderNote,
  wifiQrText,
} from '@shared/household';
import { canEditHousehold, canShareHousehold, type Role } from '@shared/permissions';
import { type Caregiver, Category, type TranslateFn } from '@shared/types';
import { Copy, Eye, EyeOff, Home as HomeIcon, MapPin, Pencil, Phone, Plus, Share2, Siren, Stethoscope, UserRound, Wifi } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useHousehold } from '../../hooks/useHousehold';
import { copyText } from '../../services/share';
import { QrCode } from '../QrCode';
import { toast } from '../Toast';
import { AddButton, Badge, Button, Card, EmptyState, IconTile, List, ListRow, PageHero, Section } from '../UI';
import { blankContact, blankPlace, ContactSheet, PlaceSheet, ShareSheet } from './HouseholdSheets';

interface Props {
  caregivers: Caregiver[];
  t: TranslateFn;
  lang: 'en' | 'km';
  /** What the signed-in person may do here: parents edit, a child can share the address, a guest only reads. */
  role?: Role;
  /** Opens another screen (the medical cards, for parents). */
  onNavigate?: (category: Category) => void;
}

/** A link that looks like a small button (opens a maps app, or dials). */
const linkClass =
  'pop inline-flex h-11 items-center justify-center gap-2 rounded-full bg-raised px-4 text-body font-semibold text-ink transition active:scale-[0.97] dark:text-white [&_svg]:size-[18px]';

const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

/** What a contact is called in the app's language (the Khmer name when the app is in Khmer and there is one). */
const nameOf = (c: HouseholdContact, lang: 'en' | 'km') => (lang === 'km' && c.nameKm) || c.name;

const PlaceCard: React.FC<{
  place: HouseholdLocation;
  lang: 'en' | 'km';
  t: TranslateFn;
  onEdit?: () => void;
  onShare?: () => void;
}> = ({ place, lang, t, onEdit, onShare }) => {
  const copy = async (text: string) => {
    const ok = await copyText(text);
    toast(t(ok ? 'hhCopied' : 'hhCopyFailed'), ok ? 'info' : 'error');
  };
  const links = mapLinks(place);
  const line = addressLineFor(place, lang);
  const other = addressLineFor(place, lang === 'km' ? 'en' : 'km');
  const landmark = landmarkFor(place, lang);
  return (
    <Card tone={place.primary ? 'lavender' : undefined} className="!rounded-3xl p-5">
      <div className="flex items-start gap-3">
        <IconTile icon={<HomeIcon />} tone="purple" size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-title text-ink dark:text-white">{place.label}</h2>
            {place.primary && <Badge color="purple">{t('hhMain')}</Badge>}
          </div>
          <p className="mt-1 break-words text-body text-ink dark:text-white" lang={lang}>
            {line || t('hhNoAddress')}
          </p>
          {other && other !== line && (
            <p className="mt-0.5 break-words text-footnote text-ink/70 dark:text-slate-300" lang={lang === 'km' ? 'en' : 'km'}>
              {other}
            </p>
          )}
          {landmark && <p className="mt-1 text-footnote text-ink/70 dark:text-slate-300">{landmark}</p>}
          <p
            className={`mt-2 flex items-center gap-1.5 text-footnote ${hasPin(place) ? 'text-emerald-800 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300'}`}
          >
            <MapPin size={14} aria-hidden="true" />
            {t(hasPin(place) ? 'hhHasPin' : 'hhNoPin')}
          </p>
          {place.phone && (
            <p className="mt-1 text-footnote text-ink/70 dark:text-slate-300">📞 {[formatPhone(place.phone), place.contactName].filter(Boolean).join(' · ')}</p>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button icon={<Copy />} onClick={() => copy(riderNote(place))}>
          {t('hhCopyRider')}
        </Button>
        <Button variant="secondary" icon={<Copy />} onClick={() => copy(englishNote(place))}>
          {t('hhCopyEnglish')}
        </Button>
        <a className={linkClass} href={links.google} target="_blank" rel="noopener noreferrer">
          <MapPin aria-hidden="true" />
          {t('hhGoogle')}
        </a>
        <a className={linkClass} href={links.apple} target="_blank" rel="noopener noreferrer">
          <MapPin aria-hidden="true" />
          {t('hhApple')}
        </a>
        {onShare && (
          <Button variant="secondary" icon={<Share2 />} onClick={onShare}>
            {t('hhShare')}
          </Button>
        )}
        {onEdit && (
          <Button variant="outline" icon={<Pencil />} onClick={onEdit}>
            {t('hhEditPlace')}
          </Button>
        )}
      </div>
    </Card>
  );
};

/** Wi-Fi for guests, with a QR code that joins the network when scanned. */
const WifiCard: React.FC<{ place: HouseholdLocation; t: TranslateFn }> = ({ place, t }) => {
  const [shown, setShown] = useState(false);
  if (!place.wifiName) return null;
  const password = place.wifiPassword ?? '';
  return (
    <Card title={t('hhWifi')} icon={<Wifi />}>
      <div className="flex flex-col items-center gap-3 px-4 pb-4 sm:flex-row sm:items-start">
        <QrCode text={wifiQrText(place.wifiName, password)} label={t('hhWifiQrLabel')} size={148} />
        <div className="w-full min-w-0 space-y-2">
          <p className="text-footnote text-slate-600 dark:text-slate-300">{t('hhWifiName')}</p>
          <p className="break-all text-body font-semibold text-slate-900 dark:text-white">{place.wifiName}</p>
          {password && (
            <>
              <p className="text-footnote text-slate-600 dark:text-slate-300">{t('hhWifiPassword')}</p>
              <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 break-all text-body font-semibold text-slate-900 dark:text-white">
                  {shown ? password : '•'.repeat(Math.min(password.length, 12))}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  icon={shown ? <EyeOff /> : <Eye />}
                  onClick={() => setShown(!shown)}
                  aria-label={shown ? t('hhHide') : t('hhShow')}
                />
              </div>
            </>
          )}
          <p className="text-footnote text-slate-600 dark:text-slate-300">{t('hhWifiJoin')}</p>
        </div>
      </div>
    </Card>
  );
};

/**
 * Home & Address: the family's address written once in Khmer and English, and every way of sending it (a note a delivery rider
 * can read, map links, a link with a QR code), plus the emergency numbers and the people to call.
 */
export const HouseholdView: React.FC<Props> = ({ caregivers, t, lang, role = 'User', onNavigate }) => {
  const edit = canEditHousehold(role);
  const share = canShareHousehold(role);
  const { data } = useHousehold();
  const locations = data?.locations ?? [];
  const contacts = data?.contacts ?? [];
  const shares = data?.shares ?? [];

  const [editing, setEditing] = useState<{ place: HouseholdLocation; isNew: boolean } | null>(null);
  const [sharing, setSharing] = useState<HouseholdLocation | null>(null);
  const [contact, setContact] = useState<{ contact: HouseholdContact; isNew: boolean } | null>(null);

  const addPlace = () => setEditing({ place: blankPlace(locations.length === 0, locations.length === 0 ? t('hhMain') : ''), isNew: true });
  const main = locations.find((l) => l.primary) ?? locations[0];

  // People in the family profiles with a phone number, unless the same number is already saved as a contact.
  const saved = new Set(contacts.map((c) => formatPhone(c.phone).replace(/\D/g, '')));
  const family = caregivers.filter((c) => c.role !== 'Child' && c.phone.trim() && !saved.has(formatPhone(c.phone).replace(/\D/g, '')));

  return (
    <div className="space-y-5">
      <PageHero
        title={t('household')}
        subtitle={t('householdDesc')}
        action={edit ? <AddButton text={t('add')} label={t('hhAddPlace')} onClick={addPlace} /> : undefined}
      />

      {locations.length === 0 ? (
        <EmptyState
          icon={<HomeIcon />}
          title={t('hhEmptyTitle')}
          message={t('hhEmptyMsg')}
          action={
            edit ? (
              <Button icon={<Plus />} onClick={addPlace}>
                {t('hhAddPlace')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        locations.map((l) => (
          <PlaceCard
            key={l.id}
            place={l}
            lang={lang}
            t={t}
            onEdit={edit ? () => setEditing({ place: l, isNew: false }) : undefined}
            onShare={share ? () => setSharing(l) : undefined}
          />
        ))
      )}

      {main && <WifiCard place={main} t={t} />}

      <Section
        title={t('hhEmergency')}
        action={
          edit ? (
            <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => setContact({ contact: blankContact(), isNew: true })}>
              {t('hhAddContact')}
            </Button>
          ) : undefined
        }
      >
        <List>
          {NATIONAL_EMERGENCY.map((n) => (
            <ListRow
              key={n.id}
              leading={<IconTile icon={<Siren />} tone="red" size="sm" />}
              title={n[lang]}
              subtitle={t('hhNational')}
              trailing={
                <a className={`${linkClass} !h-9 !px-3.5 text-footnote`} href={`tel:${n.phone}`} aria-label={`${t('hhCall')} ${n[lang]} ${n.phone}`}>
                  <Phone aria-hidden="true" />
                  {n.phone}
                </a>
              }
            />
          ))}
          {edit && onNavigate && (
            <ListRow
              leading={<IconTile icon={<Stethoscope />} tone="red" size="sm" />}
              title={t('medicalcard')}
              subtitle={t('medSubtitle')}
              onClick={() => onNavigate(Category.MedicalCard)}
            />
          )}
          {contacts.map((c) => (
            <ListRow
              key={c.id}
              leading={<IconTile icon={c.kind === 'doctor' ? <Stethoscope /> : <UserRound />} tone={c.kind === 'doctor' ? 'teal' : 'blue'} size="sm" />}
              title={nameOf(c, lang)}
              subtitle={[t(`hhKind${c.kind[0].toUpperCase()}${c.kind.slice(1)}`), c.note].filter(Boolean).join(' · ')}
              onClick={edit ? () => setContact({ contact: c, isNew: false }) : undefined}
              trailing={
                <a className={`${linkClass} !h-9 !px-3.5 text-footnote`} href={telHref(c.phone)} aria-label={`${t('hhCall')} ${nameOf(c, lang)}`}>
                  <Phone aria-hidden="true" />
                  {formatPhone(c.phone)}
                </a>
              }
            />
          ))}
        </List>
      </Section>

      {edit && family.length > 0 && (
        <Section title={t('hhFromFamily')}>
          <List>
            {family.map((c) => (
              <ListRow
                key={c.id}
                leading={<IconTile icon={<UserRound />} tone="orange" size="sm" />}
                title={c.name}
                subtitle={c.role}
                trailing={
                  <a className={`${linkClass} !h-9 !px-3.5 text-footnote`} href={telHref(c.phone)} aria-label={`${t('hhCall')} ${c.name}`}>
                    <Phone aria-hidden="true" />
                    {formatPhone(c.phone)}
                  </a>
                }
              />
            ))}
          </List>
        </Section>
      )}

      {editing && (
        <PlaceSheet
          key={editing.place.id}
          place={editing.place}
          isNew={editing.isNew}
          onlyPlace={locations.length === 0 || (locations.length === 1 && locations[0].id === editing.place.id)}
          onClose={() => setEditing(null)}
          t={t}
        />
      )}
      {sharing && <ShareSheet key={sharing.id} place={sharing} shares={shares} onClose={() => setSharing(null)} t={t} />}
      {contact && <ContactSheet key={contact.contact.id} contact={contact.contact} isNew={contact.isNew} onClose={() => setContact(null)} t={t} />}
    </div>
  );
};
