/**
 * The link-preview image (`og:image`) of a Firestore invitation, `/s/<token>/`.
 * Same drawing as the CloudKit links' card (`lib/card.ts`); see
 * `card/[data].ts` for why it's served without an extension.
 */
export const prerender = false;

import type { APIRoute } from 'astro';
import { loadFirestoreInvite } from '../../../lib/loadInvite';
import { renderCard } from '../../../lib/card';

export const GET: APIRoute = async ({ params, url }) => {
  // An unreadable token still returns a valid image: a broken preview looks
  // worse to the recipient than a generic one.
  const loaded = await loadFirestoreInvite(params.token);
  const png = await renderCard(loaded.invite, loaded.photo);

  // The page adds the invitation's update time (`?v=`), so that URL never
  // changes; without it the card may. While Firestore is down it's a placeholder.
  const cacheControl = loaded.unavailable
    ? 'no-store'
    : loaded.invite && url.searchParams.has('v')
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=0, s-maxage=60';

  return new Response(new Uint8Array(png), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': cacheControl },
  });
};
