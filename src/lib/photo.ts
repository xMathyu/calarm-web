/**
 * The photo of a shared alarm or countdown, square and small, as a JPEG both
 * the page and the card can use. It's someone else's image: its size is read
 * from the file before anything decodes it, and one that isn't a readable JPEG
 * is dropped (the icon is drawn instead).
 */

/** The photo is shrunk to this square before anything else draws it. */
const PHOTO_SIZE = 256;
/** Pixels a record's photo may have: the app sends up to 1080². */
const MAX_PHOTO_PIXELS = 4096 * 4096;

export async function shrinkPhoto(value: unknown): Promise<Buffer | undefined> {
  if (typeof value !== 'string' || value === '') return undefined;
  const bytes = Buffer.from(value, 'base64');
  const size = jpegSize(bytes);
  if (!size || size.width * size.height > MAX_PHOTO_PIXELS) return undefined;
  try {
    // Cloudflare Images, turned upright on the way (EXIF). `astro dev` runs in
    // Node, without the binding: there the icon stands in for the photo.
    const { env } = await import('cloudflare:workers');
    const shrunk = await env.IMAGES.input(new Blob([new Uint8Array(bytes)]).stream())
      .transform({ width: PHOTO_SIZE, height: PHOTO_SIZE, fit: 'cover' })
      .output({ format: 'image/jpeg', quality: 80 });
    return Buffer.from(await shrunk.response().arrayBuffer());
  } catch (error) {
    console.error('[photo] could not be shrunk:', error);
    return undefined;
  }
}

/** Width and height as a JPEG's frame header states them, or `undefined` for anything else. */
export function jpegSize(bytes: Buffer): { width: number; height: number } | undefined {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  let at = 2;
  while (at + 9 <= bytes.length) {
    if (bytes[at] !== 0xff) return undefined;
    const marker = bytes[at + 1];
    // Padding between segments.
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // SOF0 to SOF15; C4, C8 and CC are other kinds of segment.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = bytes.readUInt16BE(at + 5);
      const width = bytes.readUInt16BE(at + 7);
      return width > 0 && height > 0 ? { width, height } : undefined;
    }
    // The picture itself (or its end) before any frame header.
    if (marker === 0xda || marker === 0xd9) return undefined;
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return undefined;
}
