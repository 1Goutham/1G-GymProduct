# Man of Steel — logo

**The idea:** a barbell bent into an M. Bending a steel bar is the classic strongman feat, so the mark says
"man of steel" and "gym" in one shape, and the M stands for the name.

![Concepts that were considered](concepts.png)

## Files

| Folder | What's in it |
|---|---|
| `svg/` | Masters. `symbol`, `symbol-small`, `horizontal`, `stacked`, `wordmark` — each in `gold`, `black`, `white` — plus `symbol-gold-on-black` and `stacked-gold-on-black` |
| `web/` | `favicon.ico`, `favicon.svg`, PNG favicons, `apple-touch-icon.png`, `icon-192/512.png`, `maskable-512.png`, `site.webmanifest` |
| `build.py` | Draws everything. Edit the geometry here, then run `python3 design/logo/build.py` (it also refreshes `public/brand/`) |

The app uses `public/brand/man-of-steel-*.svg`, `app/icon.png` and `app/apple-icon.png`
(copied from `web/icon-512.png` and `web/apple-touch-icon.png`), and draws the symbol inline in
`components/brand/logo.tsx`.

## Colours

| | HEX | RGB | Use |
|---|---|---|---|
| Gold | `#D8AD51` | 216 173 81 | The mark, on black |
| Black | `#090909` | 9 9 9 | Backgrounds, one-colour print |
| White | `#FFFFFF` | 255 255 255 | The mark on photos or dark colours other than black |

Gold on black is the main look. On white or light backgrounds use the **black** version — gold on white is too weak
to read. For print, ask the printer to match `#D8AD51` (close to Pantone 7562 C; check a printed proof).

## Lettering

"MAN OF STEEL" is custom lettering drawn in the same rounded, even stroke as the bar — no font is used, so there is
nothing to license. For other text (posters, the website) use a plain bold sans-serif such as Inter or Montserrat.

## Using it

- **Clear space:** keep empty space around the logo at least the width of one big weight plate.
- **Minimum size:** full lockup 120 px wide (30 mm in print); symbol alone 24 px. Below 32 px use `symbol-small`
  (one plate a side, heavier bar) — the favicon already does.
- **Which version:** `stacked` for square spaces (signs, social posts, T-shirt fronts), `horizontal` for wide
  spaces (website header, letterheads, receipts), the symbol alone for icons, stamps and embroidery.
- **Don't:** stretch or squash it, change the colours, add shadows, bevels or gradients, put gold on white or busy
  photos, re-type the name in another font, or rotate it.

## Before printing signs

Get a trademark search done. "Man of Steel" is closely associated with Superman, so the design deliberately avoids
shields, diamonds and the letter S as a crest — keep it that way in anything built on this logo.
