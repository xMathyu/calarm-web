/** The Cloudflare Images binding, as far as `lib/photo.ts` uses it (see `wrangler.jsonc`). */
interface ImagesBinding {
  input(stream: ReadableStream): {
    transform(options: { width: number; height: number; fit: 'cover' }): {
      output(options: { format: 'image/jpeg'; quality: number }): Promise<{ response(): Response }>;
    };
  };
}

declare module 'cloudflare:workers' {
  export const env: { IMAGES: ImagesBinding };
}

declare module '*.wasm' {
  const module: WebAssembly.Module;
  export default module;
}
