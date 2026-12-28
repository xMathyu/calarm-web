// Cloudflare Worker entry: the site Astro builds (dist/_worker.js), plus what Vercel did on its
// own: byte ranges for the video, the redirect to the trailing slash, a minute of shared cache
// for the invitations, and HSTS. Static pages and files don't come through here, they get their
// headers from public/_headers.
import site from '../dist/_worker.js/index.js';
import { fileWithRange } from './file-with-range.mjs';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const response = await respond(request, env, ctx, url);
    // The test address stays out of search engines.
    if (url.hostname.endsWith('.workers.dev')) response.headers.set('X-Robots-Tag', 'noindex');
    return response;
  },
};

/** The answer, always with headers that can still be changed. */
async function respond(request, env, ctx, url) {
  if (url.pathname.startsWith('/video/')) return withHeaders(await fileWithRange(request, env.ASSETS));

  // Assets would redirect it to `/pitch-deck/`, where its relative links break.
  if (url.pathname === '/pitch-deck.html') {
    return withHeaders(await env.ASSETS.fetch(new Request(new URL('/pitch-deck/', url), request)));
  }

  // Every page lives at its trailing-slash address (`trailingSlash: 'always'`).
  if (/\/[^/.]+$/.test(url.pathname)) {
    url.pathname += '/';
    return withHeaders(new Response(null, { status: 308, headers: { Location: url.pathname + url.search } }));
  }

  // Only what says so itself (`s-maxage`, `immutable`) is kept: a page of an old JSON link
  // counts days, so it's drawn every time.
  const cacheable = request.method === 'GET';
  const kept = cacheable ? await caches.default.match(request) : undefined;
  if (kept) return new Response(kept.body, kept);

  const response = withHeaders(await site.fetch(request, env, ctx));
  if (cacheable && /s-maxage|immutable/.test(response.headers.get('Cache-Control'))) {
    ctx.waitUntil(caches.default.put(request, response.clone()));
  }
  return response;
}

function withHeaders(response) {
  const out = new Response(response.body, response);
  out.headers.set('Strict-Transport-Security', 'max-age=63072000');
  if (!out.headers.has('Cache-Control')) out.headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
  return out;
}
