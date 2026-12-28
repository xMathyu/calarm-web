# Calarm — Landing (Astro)

Sitio de marketing de **Calarm** migrado a [Astro](https://astro.build) para máximo SEO y rendimiento. Genera HTML 100 % estático, sin JavaScript de framework en el cliente.

## Comandos

Este proyecto usa **pnpm**.

```bash
pnpm install      # instalar dependencias
pnpm dev          # servidor de desarrollo (http://localhost:4321)
pnpm build        # build de producción → ./dist
pnpm preview      # el build en el Worker, en local (http://localhost:8787)
```

> La config de pnpm vive en `pnpm-workspace.yaml` (pnpm 11 ya no la lee de `.npmrc` ni de `package.json`). Ahí se autorizan los scripts de build de `sharp`/`esbuild` (`allowBuilds`), necesarios para la optimización de imágenes.

## Publicación (Cloudflare Workers)

`pnpm build` y `pnpm exec wrangler deploy` (Worker `calarmi-web`, ver `wrangler.jsonc`). Las páginas son archivos estáticos; las invitaciones (`/i/`, `/c/`, `/s/`) y su tarjeta (`/card/`) las dibuja el Worker (`cloudflare/worker.mjs`).

- Cloudflare compila y publica `main` solo, con cada push, en calarmi.mathyusolutions.com.
- Vercel ya no publica este repo (`vercel.json`, `git.deploymentEnabled: false`): este build no sirve las invitaciones ahí. Su proyecto `calarmi` se queda en la última publicación hecha para Vercel (commit 27ad6c3). No borres esa línea ni vuelvas a publicarlo desde Vercel.
- `CLOUDKIT_API_TOKEN` es un secreto del Worker. En local va en `.dev.vars`.
- `calarm-puce.vercel.app` y `calarmi.vercel.app` siguen en Vercel y no se pueden apagar: están en las invitaciones ya enviadas, en las nuevas (`INVITE_ORIGIN`) y en los `applinks:` de la app. Hoy las atiende esa última publicación. [`vercel-enlaces-antiguos/`](vercel-enlaces-antiguos/) es el proyecto mínimo que puede reemplazarla: sirve `/.well-known/` y manda el resto a calarmi.mathyusolutions.com.

## Estructura

```
src/
  pages/
    index.astro          → /              (landing, español — idioma por defecto)
    privacidad.astro     → /privacidad/   (política, español)
    en/index.astro       → /en/           (landing, inglés)
    en/privacy.astro     → /en/privacy/   (política, inglés)
    404.astro            → página de error
  layouts/Layout.astro   → <head> con todo el SEO (meta, OG, canonical, hreflang, JSON-LD)
  components/
    Landing.astro        → contenido de la landing (recibe `lang`)
    Privacy.astro        → contenido de la política (recibe `lang`)
    Nav.astro / Footer.astro / IPhone.astro / LangToggle.astro
  i18n/
    ui.ts                → TODOS los textos en ES y EN
    utils.ts             → traductor `t()` y helpers de rutas localizadas
  styles/global.css      → sistema de diseño compartido
  assets/images/         → imágenes optimizadas en build (WebP/AVIF)
public/                  → archivos servidos tal cual (favicon, og/, robots.txt,
                           pitch-deck.html y sus assets crudos)
```

## i18n

El **español vive en la raíz** (`/`) y el **inglés bajo `/en/`** — cada idioma es una página real e indexable (antes el inglés solo existía en JavaScript). Para editar textos, toca un único archivo: [`src/i18n/ui.ts`](src/i18n/ui.ts). Para añadir una página, crea la ruta en ES y su equivalente bajo `en/`, y registra el slug en `routes` de [`src/i18n/utils.ts`](src/i18n/utils.ts).

## SEO incluido

- Rutas reales por idioma con `hreflang` (es / en / x-default) y `canonical` consistentes.
- `sitemap-index.xml` automático (`@astrojs/sitemap`) + `robots.txt`.
- Open Graph y Twitter Cards por página.
- JSON-LD: `MobileApplication` en la landing y `BreadcrumbList` en la política.
- Imágenes optimizadas automáticamente (las capturas pasaron de ~370 kB PNG a ~25 kB WebP).
- Fallback sin JavaScript para el contenido animado.

## Notas

- El **dominio canónico** está en `astro.config.mjs` (`site`). Cámbialo si cambia el dominio.
- Las **imágenes Open Graph** (`public/og/<idioma>.png`, 1200×630) las dibuja `node scripts/og-images.mjs` con Chrome sin ventana. Vuelve a correrlo si cambia el titular de la portada.
- El **pitch deck** se conserva como archivo estático en `/pitch-deck.html` (excluido del sitemap y del indexado en `robots.txt`).
- Los archivos HTML originales se conservan en [`legacy/`](legacy/) como referencia.
