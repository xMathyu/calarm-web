/**
 * Invitation links — the shared contract between the iOS app and this site.
 *
 * The link's data segment (`/i/<data>/`, `/c/<data>/`) comes in two shapes:
 * - The CloudKit share token (app 1.0.18+), e.g. `/c/07628shg9cGxsh2Moi-46rp9A/`.
 *   The invitation itself is read from CloudKit, see `cloudkit.ts`.
 * - JSON (older links, and the app's fallback): the whole invitation as
 *   base64url JSON, decoded here by `decodeInvite`. Links already sent use it,
 *   so it must keep decoding forever.
 *
 * Either way nothing is stored on this site. Keep both in sync with
 * `InviteLink.swift` in the iOS app — it is the same contract, written twice.
 *
 * Invitations made since app 1.1 (iOS and Android) live at `/s/<token>/`
 * instead, read from Firestore (`firestore.ts`). They land in the same
 * `InvitePayload` so the page and the card draw them the same way.
 */

/** Version of the JSON links. Bumped only on a breaking change. */
export const INVITE_VERSION = 1;

/** `v` of an invitation read from CloudKit through a share-token link. */
export const SHARE_LINK_VERSION = 2;

/** `v` of an invitation read from Firestore (`/s/<token>/`, app 1.1+). */
export const FIRESTORE_LINK_VERSION = 3;

/** Only CloudKit share links may be carried, see `decodeInvite`. */
const SHARE_URL_PREFIX = 'https://www.icloud.com/share/';

/**
 * A CloudKit share token, as share-token links carry it (same rule as the app).
 * A JSON segment is never this short, so the length tells the shapes apart.
 */
const SHARE_TOKEN = /^[A-Za-z0-9_-]{10,64}$/;

/** True when a link's data segment is a share token rather than JSON. */
export function isShareToken(segment: string | undefined): segment is string {
  return segment !== undefined && SHARE_TOKEN.test(segment);
}

/** The share URL a token stands for. Its alphabet can't leave iCloud's prefix. */
export function shareURLForToken(token: string): string {
  return SHARE_URL_PREFIX + token;
}

export interface InvitePayload {
  /** Wire format version. */
  v: number;
  /** Alarm title, shown as the preview's headline. */
  t: string;
  /** The moment it rings, as an ISO-8601 instant. */
  d: string;
  /** IANA zone the alarm was set in, so the card shows the sender's time. */
  tz?: string;
  /** Sender's app language, picks the card's wording. */
  l?: 'es' | 'en' | 'pt';
  /** Category tint as `#rrggbb`, colors the card. */
  c?: string;
  /** The emoji the sender picked as the alarm's icon, when they picked one. */
  e?: string;
  /** Otherwise the SF Symbol name of its icon; `icons.ts` draws a look-alike. */
  y?: string;
  /**
   * The CloudKit share URL the app needs in order to accept the invite. Always
   * there in `/i/` and `/c/` links; absent in a Firestore invitation (`/s/`),
   * whose token is all the app needs.
   */
  s?: string;
  /** `'c'` for a countdown (its links live under `/c/`); absent for an alarm. */
  k?: 'c';
  /** Countdowns only: whether `d` carries a time of day worth showing. */
  h?: boolean;
}

/** Decodes base64url (no padding) into a UTF-8 string. */
function fromBase64Url(value: string): string {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64').toString('utf8');
}

/** Encodes a UTF-8 string as base64url without padding. */
function toBase64Url(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url');
}

/** Builds the `/i/<data>/` path segment for a payload. Used by tests/tooling. */
export function encodeInvite(payload: InvitePayload): string {
  return toBase64Url(JSON.stringify(payload));
}

/**
 * Parses a link's data segment, returning `null` for anything malformed.
 *
 * This is the trust boundary: the segment is attacker-controlled, so a failure
 * here must render the "invitación no válida" page rather than throw. The
 * `s` field is checked against iCloud's prefix specifically — without that, a
 * crafted link could use this page to dress an arbitrary URL in Calarm's
 * branding.
 */
export function decodeInvite(data: string | undefined): InvitePayload | null {
  if (!data) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fromBase64Url(data));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;

  const p = parsed as Partial<InvitePayload>;
  if (p.v !== INVITE_VERSION) return null;
  return cleanInvite(p);
}

/**
 * Checks and trims an invitation, wherever it came from (a JSON link or
 * CloudKit): both are written by whoever sent the link, so neither is trusted.
 */
export function cleanInvite(p: Partial<InvitePayload>): InvitePayload | null {
  if (typeof p.s !== 'string' || !p.s.startsWith(SHARE_URL_PREFIX)) return null;
  const fields = cleanFields(p);
  return fields && { ...fields, s: p.s };
}

/**
 * Checks and trims everything but the share URL. A Firestore invitation has
 * none; it goes through this directly.
 */
export function cleanFields(p: Partial<InvitePayload>): InvitePayload | null {
  if (typeof p.v !== 'number') return null;
  if (typeof p.t !== 'string' || p.t.trim() === '') return null;
  if (typeof p.d !== 'string' || Number.isNaN(Date.parse(p.d))) return null;

  return {
    v: p.v,
    // Titles are rendered as text by Astro (escaped) but cap the length so a
    // huge string can't blow up the card or the OG tags.
    t: p.t.slice(0, 120),
    d: p.d,
    tz: isValidTimeZone(p.tz) ? p.tz : undefined,
    l: p.l === 'en' || p.l === 'pt' ? p.l : 'es',
    c: /^#[0-9a-fA-F]{6}$/.test(p.c ?? '') ? p.c : undefined,
    // A couple of code points is all an emoji ever needs; anything longer is
    // someone trying to push text into the card.
    e: typeof p.e === 'string' && p.e.length > 0 && p.e.length <= 8 ? p.e : undefined,
    // SF Symbol names are lowercase words joined by dots, nothing else.
    y: typeof p.y === 'string' && /^[a-z0-9.]{1,48}$/.test(p.y) ? p.y : undefined,
    k: p.k === 'c' ? 'c' : undefined,
    h: p.h === true ? true : p.h === false ? false : undefined,
  };
}

/**
 * ISO-8601 without milliseconds — the only shape the app's `JSONDecoder`
 * (`.iso8601`) accepts, see `appSegment`.
 */
export function isoInstant(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * The segment to hand to the app itself (the "I already have Calarmi" button
 * and the Smart App Banner). Versions before 1.0.18 only read JSON links, so an
 * invitation read from CloudKit goes back as JSON; a JSON link goes through
 * untouched.
 */
export function appSegment(payload: InvitePayload, data: string): string {
  if (payload.v === INVITE_VERSION) return data;
  return encodeInvite({
    v: INVITE_VERSION,
    t: payload.t,
    d: payload.d,
    tz: payload.tz,
    l: payload.l,
    c: payload.c,
    e: payload.e,
    y: payload.y,
    s: payload.s,
    k: payload.k,
    h: payload.h,
  });
}

/** The query parameter that carries the alarm's photo, see `decodePhoto`. */
export const PHOTO_PARAM = 'f';

/** base64url characters. The app sends at most 1,800 bytes, ~2,400 characters. */
const MAX_PHOTO_CHARS = 4096;

/**
 * The alarm's photo icon, when the link carries one: a tiny square JPEG
 * (64 px, made by `InvitePhoto.swift`), base64url in the `f` query parameter.
 * It lives outside the payload so a bad photo can never break the invitation,
 * and so it isn't base64-encoded twice.
 *
 * Attacker-controlled like the rest of the link: only something bounded and
 * shaped like a JPEG gets through, and its consumers (the card, with a pixel
 * limit, and the browser) treat it as an untrusted image.
 */
export function decodePhoto(value: string | null | undefined): Buffer | undefined {
  if (!value || value.length > MAX_PHOTO_CHARS || !/^[A-Za-z0-9_-]+$/.test(value)) return undefined;
  const bytes = Buffer.from(value, 'base64url');
  // JPEG's start-of-image marker, followed by the next marker.
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return undefined;
  return bytes;
}

/** True when `tz` is a zone this runtime actually knows. */
export function isValidTimeZone(tz: string | undefined): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Everything is formatted in the alarm's own zone — one set for 9:30 in Madrid
 * reads "9:30" to everyone, which is what the sender meant.
 */
function format(payload: InvitePayload, options: Intl.DateTimeFormatOptions): string {
  const locale = payload.l === 'en' ? 'en-US' : payload.l === 'pt' ? 'pt-BR' : 'es-ES';
  const text = new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: payload.tz ?? 'UTC',
  }).format(new Date(payload.d));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "Martes, 22 de septiembre" — the day, for the card's own layout. */
export function formatDay(payload: InvitePayload): string {
  return format(payload, { weekday: 'long', day: 'numeric', month: 'long' });
}

/** "9:30" — set apart from the day so the card can give it real weight. */
export function formatTime(payload: InvitePayload): string {
  return format(payload, { hour: 'numeric', minute: '2-digit' });
}

/** Day and time on one line, for the link preview's description. */
export function formatWhen(payload: InvitePayload): string {
  return `${formatDay(payload)}, ${formatTime(payload)}`;
}

/**
 * Calendar days from today to the countdown's day, both taken in the sender's
 * zone — the same count the app shows ("faltan 23 días"), not 24-hour blocks.
 * Negative once the day has passed.
 */
export function daysUntil(payload: InvitePayload, now: Date = new Date()): number {
  const zone = payload.tz ?? 'UTC';
  const day = (date: Date): number => {
    // en-CA formats as YYYY-MM-DD, easy to split.
    const [y, m, d] = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .format(date)
      .split('-')
      .map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((day(new Date(payload.d)) - day(now)) / 86_400_000);
}

/** "Sábado, 26 de noviembre de 2026" (and the time, if the event has one). */
export function formatCountdownDay(payload: InvitePayload): string {
  const day = format(payload, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return payload.h ? `${day} · ${formatTime(payload)}` : day;
}
