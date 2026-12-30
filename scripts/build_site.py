#!/usr/bin/env python3
"""Build the site directory: mirror the vendor's WebHID hub, patch it to be
English-first and auto-reconnecting, then wrap it with our theme/help files.

Usage:  python3 scripts/build_site.py [--hub https://hub.lingbaoes.com/]

The script is intentionally brittle: if LINGBAO ships a new hub build and one
of the expected strings is gone, it exits non-zero and says what changed
instead of silently producing a half-patched panel.
"""
from __future__ import annotations

import argparse
import os
import hashlib
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
ASSETS = SITE / "assets"
sys.path.insert(0, str(ROOT / "scripts"))
from english_strings import CJK_UI  # noqa: E402
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124 Safari/537.36")

# Files the hub loads with `new URL("name-hash.ext", import.meta.url)`, which
# the generic crawler cannot see because the names are not plain strings.
EXTRA_FILES = [
    "bootAnimation-DGAYkJIB.gif",
    "machineAnimation-0sNrJ-P9.gif",
    "axle-Pk_wq9mW.png",
    "axle-md-DZlcoZNX.png",
    "axle-top-COkNCOiy.png",
    "checkBg-DJJ_ZgQN.png",
    "k68bg-BGxRpbM7.png",
    "k98ProBg-CgJ80foT.png",
    "k98bg-tHa8srKg.png",
    "keyboardBg-DGUx8dI1.png",
]

# ---------------------------------------------------------------- i18n / patch

# The vendor hub ships a complete English message table but defaults to
# Chinese in the Pinia store and in the language loader.
PATCH_KZ = (
    "function kZ(){try{let e=localStorage.getItem(`lingbao-store`);"
    "return e&&JSON.parse(e)?.language||`zh`}catch(e){return console.error("
    "`解析本地存储语言失败:`,e),`zh`}}",
    "function kZ(){return `en`}",
)

PATCH_STATE = ("state:()=>({language:`zh`", "state:()=>({language:`en`")

PATCH_LABELS = (
    "text1:`LightingSet`,text2:`TriggerSet`,text3:`KeyRemapping`,"
    "text4:`MacroSet`,text5:`AdvancedKeys`,text6:`PerfSet`,"
    "text7:`VersionConfig`,text8:`TFT Screen`,text9:`DpiSet`",
    "text1:`Lighting`,text2:`Trigger Keys`,text3:`Remap Keys`,"
    "text4:`Macros`,text5:`Advanced Keys`,text6:`Performance`,"
    "text7:`Firmware`,text8:`Screen`,text9:`DPI`",
)

PATCH_TITLES = {
    "title:`首页`": "title:`Keyboard`",
    "title:`设置`": "title:`Settings`",
    "title:`键盘设置`": "title:`Keyboard`",
    "title:`鼠标设置`": "title:`Mouse`",
}

# Browser builds never call getDevices(), so a previously granted keyboard is
# only found after re-picking it in the chooser each time. Make the home page
# look for granted devices on mount and jump straight in when there is exactly
# one — the Electron app already did this.
PATCH_HOME = (
    "async function w(){try{S(await navigator.hid.getDevices())}catch(e){"
    "console.error(`自动发现设备失败:`,e)}}t(()=>{m&&w()});",
    "async function w(){try{S(await navigator.hid.getDevices());"
    "if(f.deviceList.length===1)T(f.deviceList[0])}catch(e){"
    "console.error(`自动发现设备失败:`,e)}}t(()=>{w()});",
)

BOOT_SCRIPT = (
    "<script>document.documentElement.lang='en';"
    "try{"
    "var s=JSON.parse(localStorage.getItem('lingbao-store')||'{}');"
    "s.language='en';"
    # migrate profile labels saved by an earlier build (Chinese -> English);
    # written as \u escapes so no CJK literal lives in this repo
    "var M={'\\u677f\\u8f7d\\u914d\\u7f6e':'Onboard profile','\\u65b0\\u5efa\\u914d\\u7f6e':'New profile'};"
    "if(s.configAry&&typeof s.configAry==='object'){for(var k in s.configAry){"
    "(s.configAry[k]||[]).forEach(function(p){if(p&&typeof p.label==='string'&&M[p.label])p.label=M[p.label];});}}"
    "localStorage.setItem('lingbao-store',JSON.stringify(s));"
    "}catch(e){}"
    "</script>"
)

HELP_LINK = (
    '<a href="/howto.html" id="lp-help-link" title="Plain-English guide">'
    "? How do I use this?</a>"
)

# -------------------------------------------------------------------- fetching


def fetch(hub: str, path: str) -> bytes | None:
    url = hub + path.lstrip("./")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read()
    except Exception as exc:  # noqa: BLE001 - report and continue
        print(f"  ! could not fetch {path}: {exc}")
        return None


REF_RE = re.compile(
    r"(?:\./|assets/|/assets/)([A-Za-z0-9_\-./]+\.[A-Za-z0-9]{2,5})"
)


def mirror(hub: str) -> str:
    """Download the SPA and every asset it references. Returns index.html."""
    # always start from a clean slate: the patches are not idempotent
    if ASSETS.exists():
        import shutil

        shutil.rmtree(ASSETS)
    ASSETS.mkdir(parents=True, exist_ok=True)
    queue, seen = ["index.html"], set()
    index_html = None
    while queue:
        path = queue.pop()
        if path in seen:
            continue
        seen.add(path)

        dest = SITE / path.lstrip("/")
        if path != "index.html" and dest.exists() and dest.stat().st_size > 0:
            data = dest.read_bytes()
        else:
            # index.html is always re-fetched so a re-run never re-decorates
            # a previous build's output
            data = fetch(hub, path)
            if data is None:
                continue
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)

        if path == "index.html":
            index_html = data.decode("utf-8")

        if path.endswith((".js", ".css", ".html")):
            for m in REF_RE.findall(data.decode("utf-8", "ignore")):
                m = m.lstrip("/")
                if not m.startswith("assets/"):
                    m = "assets/" + m
                if m not in seen and not m.startswith("http"):
                    queue.append(m)

    for name in EXTRA_FILES:
        dest = ASSETS / name
        if dest.exists() and dest.stat().st_size > 0:
            continue
        data = fetch(hub, "assets/" + name)
        if data is not None:
            dest.write_bytes(data)

    if index_html is None:
        sys.exit("FATAL: could not download the hub index.html")
    return index_html


# --------------------------------------------------------------------- patches


def apply(text: str, old: str, new: str, *, what: str, count: int = 1) -> str:
    found = text.count(old)
    if found != count:
        sys.exit(
            f"FATAL: vendor bundle changed — expected {count} occurrence(s) of"
            f" {what}, found {found}. Re-check the hub and update"
            f" scripts/build_site.py."
        )
    return text.replace(old, new)


def patch_bundles() -> None:
    entries = sorted(ASSETS.glob("index-*.js"))
    if not entries:
        sys.exit("FATAL: no index-*.js entry bundle in assets/")
    entry = entries[0]

    t = entry.read_text(encoding="utf-8")
    t = apply(t, *PATCH_KZ, what="language loader kZ()")
    t = apply(t, *PATCH_STATE, what="store default language")
    t = apply(t, *PATCH_LABELS, what="router tab labels")
    for old, new in PATCH_TITLES.items():
        t = apply(t, old, new, what=f"page title {old}")

    # Drop the Chinese message table entirely and make the `zh` locale an alias
    # of English, so no code path — including the language menu — can render
    # Chinese from i18n.
    z0 = t.find("DZ={")
    z1 = t.find(",OZ={", z0 if z0 != -1 else 0)
    if z0 == -1 or z1 == -1 or (z1 - z0) > 9000:
        sys.exit("FATAL: vendor bundle changed — could not locate the zh message table")
    t = t[:z0] + "DZ={}" + t[z1:]
    t = apply(t, "messages:{zh:DZ,en:OZ}", "messages:{zh:OZ,en:OZ}",
              what="zh locale alias")
    # and remove the 简体中文 option from every language menu
    n_opt = t.count("{value:`zh`,label:`简体中文`},")
    t = t.replace("{value:`zh`,label:`简体中文`},", "")
    entry.write_text(t, encoding="utf-8")
    print(f"  patched {entry.name}: English default, labels, titles, zh table removed"
          f" ({n_opt} language option)")

    homes = sorted(ASSETS.glob("home-*.js"))
    if not homes:
        sys.exit("FATAL: no home-*.js chunk in assets/")
    h = homes[0]
    t = h.read_text(encoding="utf-8")
    t = apply(t, *PATCH_HOME, what="home auto-discover hook")
    t = t.replace("{value:`zh`,label:`简体中文`},", "")
    h.write_text(t, encoding="utf-8")
    print(f"  patched {h.name}: auto-discover granted keyboard")

    tb = sorted(ASSETS.glob("toolbar-*.js"))
    for f in tb:
        t = f.read_text(encoding="utf-8")
        if "{value:`zh`,label:`简体中文`}," in t:
            f.write_text(t.replace("{value:`zh`,label:`简体中文`},", ""), encoding="utf-8")


def localise_strings() -> None:
    """Replace hard-coded Chinese literals with English (see english_strings.py)."""
    swapped = 0
    for js in sorted(ASSETS.glob("*.js")):
        text = js.read_text(encoding="utf-8")
        before = text
        for zh, en in CJK_UI.items():
            for quote in ("`", '"'):
                needle = f"{quote}{zh}{quote}"
                if needle in text:
                    swapped += text.count(needle)
                    text = text.replace(needle, f"{quote}{en}{quote}")
        if text != before:
            js.write_text(text, encoding="utf-8")
    print(f"  translated {swapped} hard-coded Chinese literals")

    # Report what CJK is left so a vendor update that adds new strings is visible.
    cjk = re.compile(r"[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]")
    left = {}
    for js in sorted(ASSETS.glob("*.js")):
        text = js.read_text(encoding="utf-8")
        for m in re.finditer(r"`[^`]{0,120}`|\"[^\"]{0,120}\"", text):
            if cjk.search(m.group(0)):
                left.setdefault(m.group(0), 0)
                left[m.group(0)] += 1
    if left:
        print(f"  note: {len(left)} CJK literals remain (expected: numeral map / parser"
              f" regexes / key legends): " + ", ".join(sorted(left)[:12]))


def polish_firmware_page() -> None:
    """The K98 firmware page renders `Version V` + value; when the keyboard
    reports no version that leaves a dangling V. Show a dash-worded value."""
    vers = sorted(ASSETS.glob("version-*.js"))
    if not vers:
        sys.exit("FATAL: no version-*.js chunk in assets/")
    done = False
    for v in vers:
        t = v.read_text(encoding="utf-8")
        if "` V`+n(u(_).version)" not in t:
            continue  # a different model's small version page
        t = apply(
            t,
            "` V`+n(u(_).version)+` `",
            "` `+n(u(_).version?`V${u(_).version}`:`— (not reported)`)+` `",
            what="firmware version display",
        )
        t = apply(
            t,
            "` V`+n(u(p).nowDevice.newestVersion)",
            "` `+n(u(p).nowDevice.newestVersion?`V${u(p).nowDevice.newestVersion}`:`— (unavailable)`)",
            what="latest version display",
        )
        v.write_text(t, encoding="utf-8")
        print(f"  patched {v.name}: firmware/latest version no longer render a bare 'V'")
        done = True
    if not done:
        sys.exit("FATAL: firmware version anchors not found in any version-*.js chunk")


LOGO_RE = re.compile(r'<symbol[^>]*id="icon-logoLb"[^>]*>.*?</symbol>', re.S)


def strip_vendor_logo() -> None:
    """The vendor wordmark is an SVG path of the 凌豹 (Mandarin) characters.
    Blank the symbol so no Chinese glyph art ships, and let theme.css paint a
    plain Latin wordmark in its place."""
    entry = sorted(ASSETS.glob("index-*.js"))[0]
    t = entry.read_text(encoding="utf-8")
    new, n = LOGO_RE.subn('<symbol viewBox="0 0 86.22 40.025" id="icon-logoLb"></symbol>', t)
    if n != 1:
        sys.exit(f"FATAL: expected 1 icon-logoLb symbol in {entry.name}, found {n}")
    entry.write_text(new, encoding="utf-8")
    print(f"  stripped the vendor logo glyph from {entry.name}")


def decorate_index(index_html: str) -> None:
    html = index_html.replace(
        "<title>lingbao-hub</title>",
        "<title>Lingbao K98 Keyboard</title>",
        1,
    )
    if '<title>Lingbao K98 Keyboard</title>' not in html:
        html = re.sub(r"<title>.*?</title>", "<title>Lingbao K98 Keyboard</title>",
                      html, count=1)
    css_v = hashlib.sha1((SITE / "theme.css").read_bytes()).hexdigest()[:8]
    js_v = hashlib.sha1((SITE / "overlay.js").read_bytes()).hexdigest()[:8]
    html = html.replace(
        "<head>",
        "<head>\n" + BOOT_SCRIPT + f'\n<link rel="stylesheet" href="/theme.css?v={css_v}">',
        1,
    )
    html = html.replace("</body>", HELP_LINK + f'\n<script src="/overlay.js?v={js_v}"></script>\n</body>', 1)
    html = html.replace('<html lang="en">', '<html lang="en">', 1)
    (SITE / "index.html").write_text(html, encoding="utf-8")
    print("  wrote site/index.html (English boot, theme.css, overlay.js, help link)")


def fix_light_color_read() -> None:
    """getLEDEffect() reads the light colour from group 1 (Static's palette)
    instead of the palette of the effect that is actually running.  Result:
    the page always believes the colour is red, and its colour picker sync
    writes that red back on every load.  Read the active effect's group."""
    f = ASSETS / "keyboardLayoutRegister-Fr1o6-N-.js"
    t = f.read_text(encoding="utf-8")
    old = ("async getLEDEffect(){let e=await c.getKeyboardLight(),"
           "t=await c.getHubKeyboardLightColor(1);")
    new = ("async getLEDEffect(){let e=await c.getKeyboardLight(),"
           "g=e.mode,"
           "k=[0,275,277].includes(g)||g>22?1:g,"
           "t=await c.getHubKeyboardLightColor(k);")
    if t.count(old) != 1:
        sys.exit("FATAL: getLEDEffect colour lookup anchor not found (vendor bundle changed)")
    f.write_text(t.replace(old, new), encoding="utf-8")
    print("  patched getLEDEffect: colour is read from the active effect's palette")


def heal_zeroed_light_state() -> None:
    """The panel's mount read (dt) occasionally comes back all-zero (device busy,
    or two clients open).  Those zeros then sit in the sliders, so the next mode
    click writes brightness 0 / speed 0 and the board goes dark.  Re-read once,
    and if it is still zero for a running effect, restore the max values."""
    f = ASSETS / "light-Dwn40pXO.js"
    t = f.read_text(encoding="utf-8")
    old = "async function dt(){let e=await T.getLEDEffect();D.value=e.lightMode,"
    new = ("async function dt(){let e=await T.getLEDEffect();"
           "if(!e.brightness&&!e.speed&&e.lightMode){try{e=await T.getLEDEffect()}catch(_){}"
           "if(!e.brightness&&!e.speed&&e.lightMode){"
           "e.brightness=T.brightnessMax||9,e.speed=T.speedMax||4;"
           "try{await T.setLEDEffect({lightMode:e.lightMode,brightness:e.brightness,"
           "speed:e.speed,colorful:e.colorful,reverse:e.reverse,nowColor:e.color,"
           "isChangeColor:0})}catch(_){}}}"
           "D.value=e.lightMode,")
    if t.count(old) != 1:
        sys.exit("FATAL: light page dt() anchor not found (vendor bundle changed)")
    f.write_text(t.replace(old, new), encoding="utf-8")
    print("  patched light dt(): retries / repairs an all-zero light read")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--hub", default=os.environ.get("HUB_URL", "https://hub.lingbaoes.com/"))
    args = ap.parse_args()
    hub = args.hub if args.hub.endswith("/") else args.hub + "/"

    for required in ("howto.html", "theme.css", "overlay.js"):
        if not (SITE / required).exists():
            sys.exit(f"FATAL: site/{required} is missing from the repo")

    print(f"mirroring {hub} -> site/assets/")
    index_html = mirror(hub)
    patch_bundles()
    localise_strings()
    polish_firmware_page()
    strip_vendor_logo()
    fix_light_color_read()
    heal_zeroed_light_state()
    decorate_index(index_html)
    n = len(list(ASSETS.iterdir()))
    print(f"done: {n} files in site/assets")


if __name__ == "__main__":
    main()
