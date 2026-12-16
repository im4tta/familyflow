import {
  type Address,
  BLANK_ADDRESS,
  type HouseholdContact,
  type HouseholdLocation,
  type HouseholdShare,
  type SharedLocation,
  toShared,
} from '../../shared/household.js';
import { canShareHousehold, isParent } from '../../shared/permissions.js';
import { householdContactSchema, householdLocationSchema, shareInputSchema } from '../../shared/schemas.js';
import type { Db, Row } from './db.js';
import { clientIp, HttpError, type Req, type Res, sendJson } from './http.js';
import { throttle } from './rateLimit.js';
import { requireParent, requireUser, type SessionUser } from './session.js';
import { randomToken } from './token.js';

/**
 * The household's places and who to call: the home address in Khmer and English with a map pin, extra places (grandparents,
 * the office), emergency contacts, and share links that show one place to someone who has no account (a delivery rider, a
 * guest). A share link is a random token in the address; it expires on its own and can be stopped at any time.
 */

const text = (v: unknown): string | undefined => (v == null || v === '' ? undefined : String(v));

const address = (v: unknown): Address => ({ ...BLANK_ADDRESS, ...(v && typeof v === 'object' ? (v as Partial<Address>) : {}) });

const toLocation = (r: Row): HouseholdLocation => ({
  id: r.id,
  label: r.label,
  primary: !!r.is_primary,
  km: address(r.addr_km),
  en: address(r.addr_en),
  lat: r.lat == null ? undefined : Number(r.lat),
  lng: r.lng == null ? undefined : Number(r.lng),
  phone: text(r.phone),
  contactName: text(r.contact_name),
  noteKm: text(r.note_km),
  noteEn: text(r.note_en),
  wifiName: text(r.wifi_name),
  wifiPassword: text(r.wifi_password),
});

const toContact = (r: Row): HouseholdContact => ({
  id: r.id,
  name: r.name,
  nameKm: text(r.name_km),
  kind: r.kind,
  phone: r.phone,
  note: text(r.note),
});

const toShare = (r: Row): HouseholdShare => ({
  token: r.token,
  locationId: r.location_id,
  includePhone: !!r.include_phone,
  expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
  createdAt: new Date(r.created_at).toISOString(),
});

/** Primary place first, then in the order they were added. */
export const loadLocations = async (db: Db): Promise<HouseholdLocation[]> =>
  (await db.query(`SELECT * FROM household_locations ORDER BY is_primary DESC, created_at, id`)).map(toLocation);

export const loadContacts = async (db: Db): Promise<HouseholdContact[]> =>
  (await db.query(`SELECT * FROM household_contacts ORDER BY created_at, id`)).map(toContact);

/** Parents see every live link, a child only the ones they made, a guest none (a link is a key to the address). */
const mayList = (viewer: SessionUser, row: Row) => isParent(viewer.role) || (viewer.role === 'Child' && row.created_by === viewer.username);

const loadHousehold = async (db: Db, viewer: SessionUser) => {
  const [locations, contacts, shares] = await db.batch([
    { text: `SELECT * FROM household_locations ORDER BY is_primary DESC, created_at, id` },
    { text: `SELECT * FROM household_contacts ORDER BY created_at, id` },
    { text: `SELECT * FROM household_shares WHERE expires_at IS NULL OR expires_at > now() ORDER BY created_at DESC` },
  ]);
  return { locations: locations.map(toLocation), contacts: contacts.map(toContact), shares: shares.filter((r) => mayList(viewer, r)).map(toShare) };
};

const send = async (db: Db, res: Res, viewer: SessionUser) => sendJson(res, 200, await loadHousehold(db, viewer));

export const getHousehold = async (db: Db, req: Req, res: Res) => {
  await send(db, res, await requireUser(req));
};

/** There is always one primary place once there is any place at all. */
const ensurePrimary = (db: Db) =>
  db.query(
    `UPDATE household_locations SET is_primary = TRUE
     WHERE id = (SELECT id FROM household_locations ORDER BY created_at, id LIMIT 1)
       AND NOT EXISTS (SELECT 1 FROM household_locations WHERE is_primary)`,
  );

const clip = (a: Address): Address => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, String(v).trim()])) as unknown as Address;

export const putLocation = async (db: Db, req: Req, res: Res, id: string) => {
  const viewer = await requireParent(req);
  const l = householdLocationSchema.parse(req.body);
  if (l.id !== id) throw new HttpError(400, 'Record id does not match the URL');
  if ((l.lat == null) !== (l.lng == null)) throw new HttpError(400, 'A map pin needs both a latitude and a longitude', 'invalid');
  await db.batch([
    // The primary place is unique: choosing this one unsets the old one in the same transaction.
    ...(l.primary ? [{ text: `UPDATE household_locations SET is_primary = FALSE WHERE id <> $1`, params: [l.id] }] : []),
    {
      text: `INSERT INTO household_locations (id, label, is_primary, addr_km, addr_en, lat, lng, phone, contact_name, note_km, note_en, wifi_name, wifi_password)
             VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13)
             ON CONFLICT (id) DO UPDATE SET label=EXCLUDED.label, is_primary=EXCLUDED.is_primary, addr_km=EXCLUDED.addr_km, addr_en=EXCLUDED.addr_en,
               lat=EXCLUDED.lat, lng=EXCLUDED.lng, phone=EXCLUDED.phone, contact_name=EXCLUDED.contact_name, note_km=EXCLUDED.note_km,
               note_en=EXCLUDED.note_en, wifi_name=EXCLUDED.wifi_name, wifi_password=EXCLUDED.wifi_password, updated_at=now()`,
      params: [
        l.id,
        l.label.trim(),
        l.primary,
        JSON.stringify(clip(l.km)),
        JSON.stringify(clip(l.en)),
        l.lat ?? null,
        l.lng ?? null,
        l.phone?.trim() || null,
        l.contactName?.trim() || null,
        l.noteKm?.trim() || null,
        l.noteEn?.trim() || null,
        l.wifiName?.trim() || null,
        l.wifiPassword || null,
      ],
    },
  ]);
  await ensurePrimary(db);
  await send(db, res, viewer);
};

export const deleteLocation = async (db: Db, req: Req, res: Res, id: string) => {
  const viewer = await requireParent(req);
  await db.query(`DELETE FROM household_locations WHERE id = $1`, [id]);
  await ensurePrimary(db);
  await send(db, res, viewer);
};

export const putContact = async (db: Db, req: Req, res: Res, id: string) => {
  const viewer = await requireParent(req);
  const c = householdContactSchema.parse(req.body);
  if (c.id !== id) throw new HttpError(400, 'Record id does not match the URL');
  await db.query(
    `INSERT INTO household_contacts (id, name, name_km, kind, phone, note) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, name_km=EXCLUDED.name_km, kind=EXCLUDED.kind, phone=EXCLUDED.phone, note=EXCLUDED.note`,
    [c.id, c.name.trim(), c.nameKm?.trim() || null, c.kind, c.phone.trim(), c.note?.trim() || null],
  );
  await send(db, res, viewer);
};

export const deleteContact = async (db: Db, req: Req, res: Res, id: string) => {
  const viewer = await requireParent(req);
  await db.query(`DELETE FROM household_contacts WHERE id = $1`, [id]);
  await send(db, res, viewer);
};

// ---------- share links ----------

/** A new share link for a place: used by the app and by the bot. */
export const createShare = async (
  db: Db,
  locationId: string,
  by: string,
  opts: { ttlHours: 24 | 168 | null; includePhone: boolean },
): Promise<HouseholdShare> => {
  if (!(await db.query(`SELECT 1 FROM household_locations WHERE id = $1`, [locationId])).length) throw new HttpError(404, 'Unknown place', 'unknown_location');
  await throttle(db, `share-create|${by}`, { max: 30, windowMinutes: 60, message: 'Too many share links were made. Try again later.' });
  const [row] = await db.query(
    `INSERT INTO household_shares (token, location_id, include_phone, expires_at, created_by)
     VALUES ($1, $2, $3, CASE WHEN $4::int IS NULL THEN NULL ELSE now() + ($4::int || ' hours')::interval END, $5) RETURNING *`,
    [randomToken(), locationId, opts.includePhone, opts.ttlHours, by],
  );
  return toShare(row);
};

export const postShare = async (db: Db, req: Req, res: Res, locationId: string) => {
  const user = await requireUser(req);
  if (!canShareHousehold(user.role)) throw new HttpError(403, 'This account cannot share the address', 'forbidden');
  const input = shareInputSchema.parse(req.body);
  const share = await createShare(db, locationId, user.username, input);
  sendJson(res, 200, { share, ...(await loadHousehold(db, user)) });
};

export const deleteShare = async (db: Db, req: Req, res: Res, token: string) => {
  const user = await requireUser(req);
  // A child can only stop the links they made.
  await db.query(`DELETE FROM household_shares WHERE token = $1 AND ($2::boolean OR created_by = $3)`, [token, isParent(user.role), user.username]);
  await send(db, res, user);
};

/**
 * GET /api/share/<token>: what a share link shows. No sign-in: the token is the key. Only the place itself leaves (never the Wi-Fi
 * password, and the phone only if the link was made with it), and guessing is slowed down by a per-address limit.
 */
export const getSharedPlace = async (db: Db, req: Req, res: Res, token: string) => {
  await throttle(db, `share-view|${clientIp(req)}`, { max: 120, windowMinutes: 15, message: 'Too many tries. Please wait a few minutes.' });
  const [row] = await db.query(
    `SELECT s.include_phone, s.expires_at, s.expires_at IS NOT NULL AND s.expires_at <= now() AS expired, l.*
     FROM household_shares s JOIN household_locations l ON l.id = s.location_id WHERE s.token = $1`,
    [token],
  );
  if (!row) throw new HttpError(404, 'This link does not exist', 'not_found');
  if (row.expired) throw new HttpError(410, 'This link has expired', 'expired');
  const place: SharedLocation = toShared(toLocation(row), !!row.include_phone);
  sendJson(res, 200, { location: place, expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null });
};

/** Removes links that ended more than a week ago (the daily job). */
export const pruneShares = (db: Db) => db.query(`DELETE FROM household_shares WHERE expires_at IS NOT NULL AND expires_at < now() - interval '7 days'`);
