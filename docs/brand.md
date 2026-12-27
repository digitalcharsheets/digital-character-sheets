---
title: "Brand and icons"
description: "The product mark, the game mark family, how every icon size is built, and the rules for using the logo"
---

# Brand and icons

One mark, built once and rendered into every size the product needs. The tab
icon, the header mark, the home screen icon and the link preview are the same
drawing at different optical densities — not four separate artworks.

## The mark

A character sheet with a portrait on it: the product promises exactly that, and
the portrait silhouette survives at 16 px where three text lines do not.

- grid - 32×32, the same as every plugin master;
- tile - rounded square, `rx 7`, filled with `--primary` (`#4F60C9`);
- page - `#F8F3E6` (the app paper), with the top-right corner cut;
- stack - a second sheet `#E6DEC6` behind the page, shifted 0.55 units up and
  right: into the same corner as the cut, so the two quirks read as one
  gesture and the mark looks like a pad of sheets rather than a single card;
- portrait - the tile colour, inset 1.2 units from the page edges. The inset
  is why the bust never ends exactly on the bottom edge: two coincident
  edges (clip and fill) leave a half-transparent pixel row, which at 16-32 px
  reads as a stray light strip under the portrait;
- game marks - the same frame and page, and instead of the portrait the game's
  own sign (d20 for D&D 5e, `I` and `II` for the Dark Heresy editions, a flask
  for Sandbox). The tile colour comes from the plugin manifest, so a game keeps
  its identity in the tab and in the header.

The frame is the family: the product differs by what sits inside it, not by a
different silhouette. `public/brand/icon.svg` is the core master;
`src/games/<id>/assets/favicon.svg` is the same frame per game.

## Sizes and why there are several masters

| Master                                                  | Renders                                                                                  | Why a separate file                                                                                                                      |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `assets/brand/icon.svg`                                 | `favicon.ico` 32/48/64/128/256, `public/favicon-default.png` 32, `public/brand-mark.svg` | the normal drawing, 24-512 px; the 256 frame is what a Windows desktop shortcut uses instead of an upscaled 48                           |
| `assets/brand/icon-16.svg`                              | frame 16 of `favicon.ico`                                                                | at 16 px a halved 32 px master turns into a smear: the micro master drops the corner cut, enlarges the portrait and thickens every shape |
| `assets/brand/icon-app.svg`                             | `app/apple-icon.png` 180, `public/icons/icon-192.png`, `icon-512.png`                    | installation needs an opaque full-bleed square: the launcher rounds it, and a file that ships its own rounded corners shows a border     |
| `assets/brand/icon-maskable.svg`                        | `public/icons/maskable-512.png`                                                          | Android crops to a circle; the mark stays inside the 80 % safe circle so nothing important is lost                                       |
| `assets/brand/og.svg`                                   | `app/opengraph-image.png` (1200×630)                                                     | link previews; no text, because the title and description come from metadata and are shown next to the image                             |
| `assets/brand/icon-mono.svg`                            | `public/icons/monochrome-512.png`, `public/brand/mask-icon.svg`                          | Android 13+ tints themed icons itself, Safari masks a pinned tab; both need one silhouette with a transparent background                 |
| `assets/brand/shortcut-new.svg`, `shortcut-archive.svg` | `public/icons/shortcut-*-96.png`                                                         | the long-press menu on the app icon; 96 px is what Android asks for                                                                      |
| `assets/brand/mark-paper.svg`                           | `public/splash/<w>x<h>.png` (12 sizes)                                                   | iOS launch screens: the mark centered on the tile colour, generated per device size                                                      |
| `assets/brand/lockup.svg`, `lockup-inverse.svg`         | `public/brand/lockup*.svg`                                                               | mark plus the name for README, docs and emails; text stays text (`font-family` falls back to `system-ui`), so it copies as is            |

Every generated file is committed: a clone builds without rendering anything,
and `npm run icons:check` (a step of `verify`) fails when a raster lags behind
its master. The script is `scripts/icons/build.mjs`; rendering uses `sharp` from
`devDependencies`.

The micro, app, maskable and lockup masters are optional. A missing one falls
back to the core master, so a fresh plugin fixture or a trimmed checkout still
builds — it just renders a slightly softer icon.

## Installation and link previews

- `app/manifest.ts` is the PWA manifest: `short_name` is `DCS` (the full name
  is truncated under the icon), `theme_color` matches the tile, and the icon
  list points at the generated files. Next emits `<link rel="manifest">` and
  serves `/manifest.webmanifest`.
- `app/apple-icon.png` is picked up by the file convention and becomes
  `<link rel="apple-touch-icon">`; iOS ignores the manifest.
- `public/og.png` is the link preview, declared in `generateMetadata` together
  with `og:type`, `og:site_name` and `og:image:alt`. It used to be the
  `app/opengraph-image.png` file convention, but the alt text had to follow
  the instance name, and the file convention takes it from a static `.txt`
  next to the image.
- `manifest.shortcuts` are the two long-press actions, `New sheet` and
  `Archive`. The labels are English like the rest of the manifest: it is built
  once and does not know the reader's language.
- `app/splash.generated.json` lists the iOS launch screens (URL plus the
  `media` query for the device size). The layout renders them as
  `apple-touch-startup-image` links and React moves them into `<head>`.
- `viewport.themeColor` colours the browser bar. It is set once in
  `src/app/layout.tsx`.
- `metadataBase` comes from `instance.publicUrl`, falling back to the
  `DCS_PUBLIC_URL` environment variable (`generateMetadata` in the root
  layout) — the same canonical address the mail links use, so an operator has
  one switch for both. Without either value Next derives the absolute
  `og:image` URL from the request `Host`, which behind a reverse proxy becomes
  an internal `localhost:PORT`; messengers then fetch the image from their own
  localhost and show a preview without one.

## What the instance is called

One chain, in this order: the site title from `/admin` (stored in the data
directory), then `instance.publicName` from `dcs.config.json`, then the product
name. `src/lib/site-name.ts` owns it, and the header, `<title>`,
`applicationName` and the preview alt text all read it. The admin override
comes first on purpose: it is the fine-grained runtime knob, and `publicName`
is almost always set, so the reverse order would make the field useless.

`manifest.name` is the exception: the manifest is prerendered, so it takes
`instance.publicName` at build time. An admin override renames the header and
the tab immediately, but the home-screen label only after the next build;
`short_name` stays `DCS` either way.

## Usage rules

- The mark is never redrawn by hand for a new surface. Add a master, extend
  `APP_ICONS` in the build script, run `npm run icons:build`.
- Keep clear space equal to the corner radius (7/32 of the side) around the
  tile; the launcher crop already assumes it.
- Do not recolour the page or the portrait: the contrast between `#F8F3E6` and
  `#4F60C9` is what makes the silhouette work at 16 px.
- Do not render the mark smaller than 16 px, and never scale the 32 px master
  down for a 16 px slot — use `icon-16.svg`.
- Launch screens are generated, never hand-painted: change `SPLASH_SCREENS` in
  the build script and rerun `npm run icons:build`.
- On a dark background use the mark as is: the tile carries its own contrast.
  The lockup has an `-inverse` variant for that.
- The game tile colour is part of the game's identity; it is set in the plugin
  manifest and mirrored in the master. Change both or neither.

## Checks

`npm run icons:build` rewrites the rasters, the registry, the splash set and
the brand copies;
`npm run icons:check` re-renders in memory and compares bytes. A changed
master without a rebuilt raster fails `verify`, which is the gate that keeps
the committed PNGs honest.
