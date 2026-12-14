# Fixture share posters, link previews and short links (research, 2026-12-13)

Owner request: a share option for fixtures, designed with Impeccable. It has Open Graph tags and a cover image that WhatsApp shows: a poster with a random player from each team, both logos, the match time and a good background. Every page's preview (title, description and cover) can be automated or custom from the dictator dashboard, shared links are short, and the old hard-coded Open Graph code is unified. The backlog items are [SL-128](../../../backlog/items/SL-128.md) and [SL-129](../../../backlog/items/SL-129.md).

## Constraints

- **Workers Free forever** (owner, 2026-12-13: "we will never move to Workers Paid"). A request may use about 10 ms of CPU. Nothing may render images on the server.
- **WhatsApp previews** ([Meta: link previews](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews/), [Meta: images](https://developers.facebook.com/documentation/sharing/webmasters/images)):
  - an absolute `og:image` URL to a PNG or JPEG (no SVG);
  - at least 300 px wide, with an aspect ratio of 4:1 or less;
  - under 600 KB (third-party reports say about 300 KB, e.g. [Wix](https://support.wix.com/en/article/recommended-facebook-share-image-size));
  - WhatsApp caches previews per URL.

  Target: **1200×630 JPEG under 300 KB**, declared with `og:image:width` and `og:image:height`.

## Options weighed

| Option | Verdict |
| --- | --- |
| Satori → resvg-wasm in the Worker ([Cloudflare tutorial](https://developers.cloudflare.com/workers/tutorials/generate-dynamic-og-images-using-workers), [workers-og](https://www.github.com/kvnang/workers-og), [pitfalls](https://dev.to/devoresyah/6-pitfalls-of-dynamic-og-image-generation-on-cloudflare-workers-satori-resvg-wasm-1kle)) | A few hundred ms of CPU per render, 1–2 MB of WASM plus fonts, and only a subset of CSS. Needs Workers Paid. **Rejected.** |
| Cloudflare Browser Rendering ([limits](https://developers.cloudflare.com/browser-rendering/limits/)) | 10 browser-minutes a day on Free, and slow. **Rejected.** |
| Render on every share | Wasted compute, and WhatsApp caches previews anyway. **Rejected** (owner: one fixed image per fixture). |
| **A fixed template pack, layered on a canvas in the browser of the dictator or scorer who creates the fixture, uploaded once** | No server CPU, consistent output, and high quality. **Chosen.** |

## Decision

1. **Template pack, chosen from real references.** Collect a reference board of matchday graphics (links and notes only, no copied artwork). The owner picks a direction, and one original template is made with Impeccable. The pack holds:
   - a 2400×1260 background plate PNG;
   - optional foreground overlay PNGs;
   - the font;
   - a `template.json` of named slots: logos, players, title, stage, time and footer, each with its position, anchor, z-order and text-fitting rules.

   Variants: `fixture`, `result` and `page`, plus a logos-only layout for when there are no portraits. A season can replace the background plate with its own.
2. **Layered drawing on a canvas** (`drawPoster(pack, slots)`), in this order: background plate, logos, the players' 500×500 transparent FUT portraits, the overlay, then text. One player per team is chosen at random when the poster is drawn. Every asset comes from same-origin `/api/media`, so the canvas can be exported.
   - Output 1: a master PNG at 2400×1260.
   - Output 2: a JPEG at 1200×630 under 300 KB, used as the `og:image`.
3. **Drawn when the fixture is created.** "Create fixture" draws and uploads the poster before it reports success. A failed upload keeps the fixture and offers Try again.
   - The database marks the poster stale when:
     - the time, venue, stage or bracket slot changes;
     - a team's name or logo changes;
     - a pictured player leaves the roster or changes their portrait.
   - Missing and stale posters show "Poster needed" and appear in the dashboard's "needs you" list.
   - A dictator, or the scorer assigned to the match, can redraw: "New players" picks another pair, "Refresh" keeps the same players. They can also run "Redraw all stale".
   - The result variant is drawn when the scorer finalises the match.
4. **The Worker only stores.** It checks the type, the dimensions (read from the file header) and the size, then writes `posters/<match>/<hash>.jpg`. The new URL on every version gets past WhatsApp's cache.
5. **One resolver for every preview.** A route table in `frontend/functions/share/routes.js` and one `share_meta` RPC, cached at the edge for about 60 s, replace every hard-coded branch, description map and screenshot PNG in `_middleware.js` and `index.html`.
   - Each scope is Automated or Custom (a custom title, description and 1200×630 cover).
   - Cover precedence: fixture custom cover → fixture poster (result, then fixture) → season cover → division cover → site cover.
6. **Short links.**
   - Public content is shared as `/s/<7 base62>`. Each target and version gets one code, so a new poster version gets a new code and therefore a fresh preview.
   - New team invites use shorter `/j/<16 base62>` tokens, still stored only as a hash. Existing `/join/` links keep working.
   - Both paths serve the app's HTML with the preview tags already in it, with no redirect hop.

## Risks recorded

- **The upload's content is trusted.** The server can't check what a browser drew, so only dictators and assigned scorers may upload, and every upload is audited.
- **Portrait quality limits the poster.** Portraits without transparency are placed as uploaded. No background removal is added unless the owner asks.
- **Drawing quirks in iOS Safari.** One 3 MP canvas is reused, fonts are loaded before drawing, and pixel tests in WebKit allow a small tolerance.
- **Old posters pile up.** Only the current and previous generated versions are kept. Custom covers are never deleted automatically.
