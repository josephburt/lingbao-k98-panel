# Lingbao K98 — English control panel

**Live: <https://lingbao.burtlabs.org>**

A self-hosted, English-first control panel for the **LINGBAO K98** (凌豹 K98)
tri-mode mechanical keyboard: lighting, key remapping, macros, performance and
firmware — in a browser, on macOS, without the vendor's Windows-only installer.

It is the vendor's own WebHID engine (`hub.lingbaoes.com`) mirrored at build
time, patched to be English-only with auto-reconnect, and wrapped with a
readability theme and a plain-English guide. The site is rebuilt and published
by GitHub Actions on every push to `main` (GitHub Pages, custom domain
`lingbao.burtlabs.org`).

---

## Why this exists

- The vendor's web hub is **Chinese-first**. A complete English message table
  ships inside the bundle, but the app defaults to `zh` on every load — and a
  long tail of strings is hard-coded in Chinese outside that table.
- The vendor's downloadable driver is **Windows only**.
- On a 1080p screen the vendor UI is a scaled 1920×1080 canvas with very small
  type and a chevron-segmented slider that is hard to read.
- Chrome's WebHID needs a **secure origin** — a plain `http://` address on a
  LAN can't see `navigator.hid` at all. GitHub Pages is HTTPS, so the hosted
  panel just works.
- On macOS the browser also needs **Input Monitoring** permission before the
  OS will let it open a USB keyboard. Without it Chrome throws
  `NotAllowedError: Failed to open the device.` and the vendor page silently
  bounces back to the welcome screen. `overlay.js` detects that and explains it.

## What the build does

`scripts/build_site.py` (run in CI and in the Docker build):

1. Mirrors `https://hub.lingbaoes.com/` — the SPA and every asset it references
   (`__vite__mapDeps` chunks, `new URL(...)` gifs/images) — into `site/assets/`.
   Nothing from the vendor is stored in this repo.
2. Patches the entry bundle:
   - default language `zh` → `en` (store default **and** the loader);
   - deletes the Chinese message table, aliases the `zh` locale to English and
     removes the 简体中文 option from every language menu;
   - the machine-translated tab labels (`LightingSet`, `KeyRemapping`,
     `PerfSet`, …) and page titles → plain English;
   - the home page calls `navigator.hid.getDevices()` on load and jumps straight
     into the keyboard when exactly one device is already granted (the vendor
     only did this in its Electron build) — so the panel reconnects by itself.
3. Translates the **hard-coded Chinese literals** the vendor never put through
   its i18n table (`scripts/english_strings.py`, ~290 replacements): the
   Function/Config toggle and Onboard profile labels, mouse button names, switch
   names, performance labels, release notes, network error toasts, the TFT
   image-editor labels and the SDK's console messages. The boot script also
   migrates profile labels already saved in `localStorage`. What is left in CJK
   is never displayed: the Chinese-numeral map, phrase-parser regexes and the
   Japanese `変換`/`無変換` key legends.
4. Strips the vendor's **凌豹 wordmark** (an SVG path in the bundle) and paints a
   plain `LINGBAO K98` wordmark in its place via `theme.css`, and fixes the
   dangling version label on the Firmware page: it rendered
   `Keyboard Firmware Version V` with nothing after the V when the board reports
   no version; it now reads `— (not reported)` / `— (unavailable)`.
5. Fixes the colour reset on reload: the hub's `getLEDEffect()` read the key
   colour from the *Static* effect's palette (slot 1) instead of the palette of
   the effect that is actually running, so the page always believed the colour
   was red and its colour-picker sync wrote that red back on every load. It now
   reads the active effect's palette (with a safe fallback for special modes).
6. Wraps the app with `site/theme.css` (17.8/16 base scale, SF system font,
   quiet cards, clean rounded sliders, compact Firmware/Performance cards),
   `site/overlay.js` (macOS-permission banner + optional `?diag=1` logging to
   `/__diag`), the "? How do I use this?" link and `site/howto.html`.

The build is strict on purpose: if LINGBAO ships a new hub build and a patched
string is missing, the build **fails** and names the string instead of serving a
half-patched page. GitHub Pages caches files for about ten minutes and patched
chunks keep the vendor's hashed filenames, so hard-reload (`⌘⇧R`) if a browser
is showing an older build. (The nginx config bundled for self-hosting serves
the assets `no-cache` with ETag revalidation instead.)

## Deploying

- **GitHub Pages (what runs in production):** `.github/workflows/pages.yml`
  runs `build_site.py` on every push to `main`, uploads `site/` as the Pages
  artifact and deploys it. `site/CNAME` pins the custom domain. Repo settings:
  Pages → Source = GitHub Actions, custom domain = `lingbao.burtlabs.org`,
  Enforce HTTPS on. DNS needs `CNAME lingbao → <user>.github.io` (DNS only, not
  proxied).
- **Local preview:** `python3 scripts/build_site.py`, then serve `site/` on
  `http://localhost:8788` — localhost counts as a secure origin, so WebHID
  works there too.
- **Self-hosting in Docker:** `docker compose up -d --build` serves the same
  built site on `:8788` behind nginx. If it runs on another machine, reach it
  through an SSH local forward so the browser sees `http://localhost:8788`
  (a LAN IP over plain HTTP is not a secure origin and WebHID is disabled).

## Using the panel

1. Plug the keyboard into the computer with the **USB‑C cable** (or the 2.4 GHz
   dongle). The driver does not work over Bluetooth.
2. Open **<https://lingbao.burtlabs.org>** in Chrome or Edge on that computer
   (Safari and Firefox have no WebHID).
3. Click **Connect Device** at the bottom of the page, pick **Gaming Keyboard**,
   click **Connect**. After the first time it reconnects by itself.

### First time on a Mac: "nothing happens" after Connect

macOS blocks a browser from opening a USB keyboard until you allow it:

1. **System Settings → Privacy & Security → Input Monitoring**
2. switch **Google Chrome** on (password / Touch ID)
3. **⌘Q** Chrome, reopen it, press **Connect Device** again.

Proof it is this and nothing else:

```bash
log show --last 10m --predicate 'process == "Google Chrome"' | grep -i 'TCC deny IOHIDDeviceOpen'
```

### Tabs

| Tab | What it does |
|---|---|
| Lighting | effect, colour, brightness, speed — keys and the side light bars |
| Remap Keys | any key → another key, media, system, macro, etc. |
| Macros | record a key sequence and play it from one key |
| Advanced Keys | per-key extras (leave alone if unsure) |
| Performance | light sleep timer, response options |
| Firmware | version, manual, factory reset |

### No-software fallback (onboard FN combos)

| Press | Result |
|---|---|
| `Fn` + `\` | next light effect |
| `Fn` + `Tab` | next colour |
| `Fn` + `↑` / `↓` | brighter / dimmer |
| `Fn` + `←` / `→` | slower / faster |
| `Fn` + right `Shift` | side bars: next effect |
| `Fn` + right `Ctrl` | side bars: brightness |
| `Fn` + `/` | side bars: next colour |
| `Fn` + `.` | side bars: faster / slower |

## Notes and limits

- **USB‑C cable or the 2.4 GHz dongle only.** No vendor driver works over
  Bluetooth.
- **The side light strips and the top light bar have no software control.** The
  K98's HID protocol in the vendor hub exposes only the key backlight — the
  side-light / light-box commands exist only in a different keyboard family's
  protocol class, which the K98 doesn't use. Those zones follow the keyboard's
  own FN combos (Fn + Right Shift / Ctrl, Fn + `/`, Fn + `.`) or the
  *Side Light …* / *Front Light …* functions you can bind to a key in
  **Remap Keys → Action Key**.
- **Music-rhythm lighting is Windows-only** — it needs a helper plugin that
  talks to `127.0.0.1:9191`. Everything else works on macOS.
- No QMK/VIA on this board; remapping only through the driver, stored in the
  keyboard's onboard memory.
- Unrelated boards share the `K98` name (KZZI, Thunderobot) — never point their
  software at `258A:010C` (the hardware ID this panel targets).
- The vendor hub is a moving target. Pushes re-run the build; if a patch anchor
  moved, the Action fails and says which one.

## Repo layout

```
.github/workflows/pages.yml   build + deploy to GitHub Pages
scripts/build_site.py         mirror + patch + wrap (the only build logic)
scripts/english_strings.py    Chinese → English literal table
site/theme.css                readability & polish theme over the vendor CSS
site/overlay.js               macOS-permission banner + optional ?diag=1 logging
site/howto.html               plain-English guide (linked from the panel)
site/CNAME                    custom domain for GitHub Pages
Dockerfile, docker-compose.yml, nginx.conf   optional self-hosting
```

## Troubleshooting

- **Page loads but Connect Device does nothing** → Chrome/Edge on an `https://`
  or `http://localhost` address (a LAN IP is not a secure origin).
- **Chooser appears, then nothing** → Input Monitoring (above); the panel also
  shows a banner explaining this.
- **Debugging** → append `?diag=1` to the URL; the page beacons WebHID activity
  to `/__diag` (visible in the server/container log).
- **Wrong-looking page after an update** → hard-reload (`⌘⇧R`).

## Credits

- HID engine, protocol and message tables: LINGBAO (`hub.lingbaoes.com`),
  mirrored at build time and not redistributed here.
- English labels, theme, wrapper, guide: this repo, MIT (see `LICENSE`).
  Not affiliated with LINGBAO; trademarks belong to their owner.
