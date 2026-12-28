/**
 * Reads a Firestore invitation, for the links the apps make since 1.1 (iOS and
 * Android): `/s/<token>/`, where the token is the id of `invites/{token}`.
 *
 * The rules let anyone with the token `get` that one document (nobody can list
 * them), so the REST API hands it over with no account and no key. The app
 * writes, besides `kind` and `revoked`, a `preview` made for this page
 * (`FirestoreMapping.previewMap` on iOS): title, date, the sender's zone and
 * language, and the icon and color the way the app draws them. It also writes
 * `photo`, a JPEG thumbnail of at most 60 KB. The owner's edits rewrite
 * `preview`, so links already sent show the countdown as it is now. In a
 * trusted-people invitation (`delegation`) the title is the sender's name.
 *
 * Field names here are a contract with the apps (calarmi-firebase/DESIGN.md ›
 * Enlaces). Nothing is stored on this site.
 */
import { nextAnniversary } from './cloudkit';
import { cleanFields, FIRESTORE_LINK_VERSION, isoInstant, isValidTimeZone, type InvitePayload } from './invite';
import { shrinkPhoto } from './photo';

const PROJECT = 'calarmi';
const DOCUMENTS_URL = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

/** Only the fields the page draws: the owner's and the share's ids stay put. */
const FIELD_MASK = ['kind', 'revoked', 'preview', 'photo']
  .map((field) => `mask.fieldPaths=${field}`)
  .join('&');

/** 22 random `[A-Za-z0-9]`, as the apps make it and the rules demand. */
const INVITE_TOKEN = /^[A-Za-z0-9]{22}$/;

/** Link-preview crawlers give up after a few seconds; better a generic page. */
const TIMEOUT_MS = 3500;

/** How long a lookup is reused inside one Worker instance. */
const CACHE_MS = 60_000;
const CACHE_ENTRIES = 500;

export type InviteKind = 'alarm' | 'countdown' | 'delegation';

export type FirestoreLookup =
  /** `tag` changes whenever the invitation does: it versions the card's URL. */
  | {
      status: 'found';
      kind: InviteKind;
      invite: InvitePayload;
      photo?: Buffer;
      tag: string;
    }
  /** No such invitation, or the owner withdrew it. */
  | { status: 'gone' }
  /** Firestore didn't answer in time or refused us: try again later. */
  | { status: 'unavailable' };

/** True when a link's segment has the shape of a Firestore invitation token. */
export function isInviteToken(segment: string | undefined): segment is string {
  return segment !== undefined && INVITE_TOKEN.test(segment);
}

const cache = new Map<string, { at: number; result: FirestoreLookup }>();

/** The invitation behind a token. Never throws. */
export async function lookupInvite(token: string): Promise<FirestoreLookup> {
  if (!isInviteToken(token)) return { status: 'gone' };

  const hit = cache.get(token);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;

  const result = await fetchInvite(token);
  // A failure is not remembered: the next request tries again.
  if (result.status !== 'unavailable') {
    cache.delete(token);
    cache.set(token, { at: Date.now(), result });
    if (cache.size > CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
  }
  return result;
}

async function fetchInvite(token: string): Promise<FirestoreLookup> {
  let body: any;
  try {
    const response = await fetch(`${DOCUMENTS_URL}/invites/${token}?${FIELD_MASK}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404) return { status: 'gone' };
    body = await response.json();
    if (!response.ok) {
      // 403 would mean the rules stopped letting the page read invitations:
      // every link would look withdrawn, so it's reported, not believed.
      console.error(`[firestore] invites answered ${response.status}: ${body?.error?.status}`);
      return { status: 'unavailable' };
    }
  } catch (error) {
    console.error('[firestore] invites failed:', error);
    return { status: 'unavailable' };
  }
  return inviteFromDocument(body);
}

/**
 * The invitation in a REST document (`{ fields, updateTime }`). Exported for
 * tests: everything in the document was written by whoever sent the link, so
 * it's checked here like a JSON link is.
 */
export async function inviteFromDocument(document: any): Promise<FirestoreLookup> {
  const data = decodeFields(document?.fields);
  if (data.revoked !== false) return { status: 'gone' };
  const kind = data.kind;
  if (kind !== 'alarm' && kind !== 'countdown' && kind !== 'delegation') return { status: 'gone' };

  const preview = isMap(data.preview) ? data.preview : {};
  const invite = previewInvite(preview, kind);
  if (!invite) return { status: 'gone' };

  const photo = typeof data.photo === 'string' ? await shrinkPhoto(data.photo) : undefined;
  return { status: 'found', kind, invite, photo, tag: String(document?.updateTime ?? '') };
}

/** `previewMap` as the app writes it, in the shape the page draws. */
function previewInvite(preview: Record<string, unknown>, kind: InviteKind): InvitePayload | null {
  const date = typeof preview.date === 'string' ? Date.parse(preview.date) : NaN;
  if (Number.isNaN(date)) return null;
  const zone = typeof preview.timeZone === 'string' && isValidTimeZone(preview.timeZone) ? preview.timeZone : undefined;
  const hasTime = preview.hasTime === true;
  // A yearly countdown (a birthday), or an alarm whose time repeats every year:
  // the page shows the next time, the way the app counts it.
  const target = preview.repeatsYearly === true ? nextAnniversary(date, hasTime, zone ?? 'UTC') : date;
  const language = preview.language === 'en' || preview.language === 'pt' ? preview.language : 'es';
  return cleanFields({
    v: FIRESTORE_LINK_VERSION,
    t: typeof preview.title === 'string' ? preview.title : undefined,
    d: isoInstant(target),
    tz: zone,
    l: language,
    c: typeof preview.tintHex === 'string' ? preview.tintHex : undefined,
    e: typeof preview.emoji === 'string' ? preview.emoji : undefined,
    y: typeof preview.symbol === 'string' ? preview.symbol : undefined,
    k: kind === 'countdown' ? 'c' : undefined,
    h: kind === 'countdown' ? hasTime : undefined,
  });
}

function isMap(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A REST `fields` object as plain values (timestamps as ISO strings, bytes as base64). */
function decodeFields(fields: unknown): Record<string, unknown> {
  if (!isMap(fields)) return {};
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

function decodeValue(value: any): unknown {
  if (!isMap(value)) return undefined;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('bytesValue' in value) return value.bytesValue;
  if ('mapValue' in value) return decodeFields((value.mapValue as any)?.fields);
  if ('arrayValue' in value) {
    const values = (value.arrayValue as any)?.values;
    return Array.isArray(values) ? values.map(decodeValue) : [];
  }
  return undefined;
}
