/* overlay.js — small behaviour fixes that sit on top of the vendor bundle.
 *
 *  1. Turns Chrome's silent "nothing happens" into a readable message when
 *     macOS refuses to let the browser open the keyboard (Input Monitoring).
 *  2. Optional diagnostics: open the panel with ?diag=1 and the page beacons
 *     what WebHID is doing to /__diag, which shows up in the server log.
 */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var DIAG = params.has('diag');

  function beacon(msg) {
    try {
      navigator.sendBeacon('/__diag?m=' + encodeURIComponent(String(msg).slice(0, 1700)));
    } catch (e) { /* nothing useful to do */ }
  }
  window.__lbdiag = beacon;

  /* ------------------------------------------------------------- banner --- */

  var bannerShown = false;
  function showBlockedBanner(detail) {
    if (bannerShown) return;
    bannerShown = true;

    var css = document.createElement('style');
    css.textContent = [
      '#lb-block{position:fixed;inset:auto 0 22px 0;margin:0 auto;max-width:640px;z-index:2147483600;',
      'background:#1b1f27;border:1px solid #3a4250;border-radius:18px;padding:22px 24px;',
      'font:15px/1.55 -apple-system,BlinkMacSystemFont,"SF Pro Text",Helvetica,Arial,sans-serif;color:#eef1f6;',
      'box-shadow:0 24px 60px rgba(0,0,0,.55)}',
      '#lb-block h3{margin:0 0 6px;font-size:18px;font-weight:700}',
      '#lb-block p{margin:0 0 10px;color:#c4cddb}',
      '#lb-block ol{margin:0 0 14px;padding-left:20px;color:#c4cddb}#lb-block li{margin:4px 0}',
      '#lb-block code{background:#10131a;border:1px solid #2a3140;border-radius:6px;padding:1px 6px;color:#fff}',
      '#lb-block .row{display:flex;gap:10px;margin-top:4px}',
      '#lb-block button{cursor:pointer;border:0;border-radius:10px;padding:11px 18px;font:600 15px inherit;font-family:inherit}',
      '#lb-block button.primary{background:#ff5b1f;color:#180a04}',
      '#lb-block button.ghost{background:#10131a;color:#c4cddb}',
      '#lb-block small{display:block;margin-top:10px;color:#7d8797}',
    ].join('');
    document.head.appendChild(css);

    var el = document.createElement('div');
    el.id = 'lb-block';
    el.innerHTML = [
      '<h3>macOS blocked Chrome from opening the keyboard</h3>',
      '<p>Chrome was allowed to see the keyboard, but your Mac refused to let it open it.',
      ' That is a macOS permission, not a fault in the keyboard.</p>',
      '<ol>',
      '<li>Open <b>System Settings → Privacy &amp; Security → Input Monitoring</b>.</li>',
      '<li>Switch <b>Google Chrome</b> on (enter your password if asked).</li>',
      '<li>Quit Chrome with <code>⌘Q</code>, open it again, and press <b>Connect Device</b>.</li>',
      '</ol>',
      '<div class="row">',
      '<button class="primary" id="lb-retry">Reload &amp; try again</button>',
      '<button class="ghost" id="lb-close">Close</button>',
      '</div>',
      detail ? '<small>Chrome said: ' + String(detail).replace(/[<>&]/g, '') + '</small>' : '',
    ].join('');
    document.body.appendChild(el);
    el.querySelector('#lb-retry').addEventListener('click', function () { location.reload(); });
    el.querySelector('#lb-close').addEventListener('click', function () { el.remove(); });
    beacon('BANNER shown: ' + (detail || ''));
  }
  window.__lbShowBlockedBanner = showBlockedBanner;

  /* ------------------------------------------------------- WebHID wrapper -- */

  function desc(d) {
    try {
      var cols = (d.collections || []).map(function (c) {
        return c.usagePage + '/' + c.usage;
      }).join('|');
      return JSON.stringify({
        name: d.productName, vid: d.vendorId, pid: d.productId,
        opened: d.opened, cols: cols,
      });
    } catch (e) { return String(e); }
  }

  if (window.HIDDevice && HIDDevice.prototype && !HIDDevice.prototype.__lbWrapped) {
    var proto = HIDDevice.prototype;
    proto.__lbWrapped = true;
    ['open', 'sendReport', 'sendFeatureReport', 'receiveFeatureReport'].forEach(function (name) {
      var orig = proto[name];
      if (!orig) return;
      proto[name] = function () {
        var self = this, args = arguments, r;
        try {
          r = orig.apply(self, args);
        } catch (e) {
          if (DIAG) beacon('HID.' + name + ' THROW ' + e);
          throw e;
        }
        if (r && typeof r.then === 'function') {
          return r.then(function (v) {
            if (DIAG) beacon('HID.' + name + ' ok ' + desc(self));
            return v;
          }, function (e) {
            if (DIAG) beacon('HID.' + name + ' FAIL ' + e.name + ' ' + e.message + ' ' + desc(self));
            if (name === 'open' && e && e.name === 'NotAllowedError') {
              showBlockedBanner(e.message);
            }
            throw e;
          });
        }
        if (DIAG) beacon('HID.' + name + ' void ' + desc(self));
        return r;
      };
    });
  }

  if (DIAG) {
    window.addEventListener('error', function (e) {
      beacon('ERR ' + (e.message || '') + ' @' + String(e.filename || '').split('/').pop() +
             ':' + e.lineno + ':' + e.colno);
    });
    window.addEventListener('unhandledrejection', function (e) {
      var r = e.reason;
      beacon('REJ ' + (r && (r.stack || r.message) ? (r.stack || r.message) : String(r)));
    });
    ['log', 'error', 'warn'].forEach(function (k) {
      var o = console[k].bind(console);
      console[k] = function () {
        var a = Array.prototype.slice.call(arguments);
        beacon('C.' + k + ' ' + a.map(function (x) {
          if (typeof x === 'string') return x;
          if (x && x.stack) return x.stack;
          if (x && x.message) return x.message;
          try { return JSON.stringify(x); } catch (_) { return String(x); }
        }).join(' ').slice(0, 600));
        return o.apply(console, a);
      };
    });
    if (navigator.hid) {
      var h = navigator.hid;
      var rd = h.requestDevice.bind(h), gd = h.getDevices.bind(h);
      h.requestDevice = function (o) {
        beacon('requestDevice called filters=' + JSON.stringify(o && o.filters));
        return rd(o).then(function (res) {
          beacon('requestDevice -> ' + res.length + ' : ' + res.map(desc).join(' ; '));
          return res;
        }, function (e) {
          beacon('requestDevice REJECT ' + e.name + ' ' + e.message);
          throw e;
        });
      };
      h.getDevices = function () {
        return gd().then(function (res) {
          beacon('getDevices -> ' + res.length + ' : ' + res.map(desc).join(' ; '));
          return res;
        }, function (e) {
          beacon('getDevices ERR ' + e);
          throw e;
        });
      };
    }
    beacon('DIAG_INSTALLED ' + location.href + ' hid=' + !!navigator.hid +
           ' secure=' + window.isSecureContext);
  }
})();


/* ---------------------------------------------------------------------------
 * Side lights & top light bar
 *
 * The vendor's web hub has no UI for the K98's side light strips or its top
 * light bar, although the SDK it has already loaded exposes both:
 *   sdk.getSideLight() / sdk.setSideLight({mode,red,green,blue,colorMode,brightness,speed})
 *   sdk.getLightBox()  / sdk.setLightBox({ ...same fields... })
 * This panel reads the live values from the keyboard and lets you change them.
 * ------------------------------------------------------------------------- */
(function () {
  'use strict';

  var sdk = null, built = false, state = { sl: null, lb: null };
  var timer = null;

  function injectCss() {
    if (document.getElementById('lb-bars-css')) return;
    var css = document.createElement('style');
    css.id = 'lb-bars-css';
    css.textContent = [
      '#lb-bars{position:fixed;right:18px;bottom:18px;width:330px;z-index:2147483000;',
      'background:#161920;border:1px solid #272d38;border-radius:16px;padding:12px 14px 14px;',
      'font:13px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text",Helvetica,Arial,sans-serif;color:#eef1f6;',
      'box-shadow:0 18px 44px rgba(0,0,0,.5)}',
      '#lb-bars .t{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;margin-bottom:8px}',
      '#lb-bars .t button{margin-left:auto;background:#10131a;border:1px solid #2a3140;border-radius:8px;color:#c4cddb;font:inherit;padding:3px 9px;cursor:pointer}',
      '#lb-bars .g{border-top:1px solid #232833;padding:9px 0 3px}',
      '#lb-bars .g:first-of-type{border-top:0;padding-top:0}',
      '#lb-bars .h{display:flex;align-items:center;gap:6px;margin-bottom:5px}',
      '#lb-bars .h strong{font-size:13.5px}',
      '#lb-bars .st{color:#9aa5b4;font-size:11.5px;margin-left:auto;text-align:right;line-height:1.2}',
      '#lb-bars .h button{cursor:pointer;border:1px solid #2a3140;border-radius:8px;background:#10131a;color:#c4cddb;font:600 12px inherit;padding:3px 8px}',
      '#lb-bars .h button.on{background:#23b45c;color:#04130a;border-color:transparent}',
      '#lb-bars .h button.off{background:#e5484d;color:#fff;border-color:transparent}',
      '#lb-bars label{display:flex;align-items:center;gap:8px;margin:5px 0;color:#c4cddb;font-size:12px}',
      '#lb-bars label span{width:70px;flex:none}',
      '#lb-bars input[type=range]{flex:1;height:18px;accent-color:#ff5b1f}',
      '#lb-bars input[type=number]{width:52px;background:#10131a;border:1px solid #2a3140;border-radius:7px;color:#fff;font:inherit;padding:2px 6px}',
      '#lb-bars input[type=color]{width:40px;height:22px;background:#10131a;border:1px solid #2a3140;border-radius:6px;padding:1px}',
      '#lb-bars b{width:18px;text-align:right;color:#fff}',
      '#lb-bars .msg{color:#9aa5b4;font-size:11px;margin-top:6px;min-height:14px}',
      '#lb-chip{position:fixed;right:18px;bottom:18px;z-index:2147483000;background:#161920;border:1px solid #2a3140;border-radius:999px;padding:7px 14px;color:#c4cddb;font:12px/1.3 -apple-system,BlinkMacSystemFont,"SF Pro Text",Helvetica,Arial,sans-serif;max-width:420px;box-shadow:0 10px 26px rgba(0,0,0,.45);cursor:pointer;user-select:none}',
    ].join('');
    document.head.appendChild(css);
  }

  function utilsUrl() {
    var res = performance.getEntriesByType('resource');
    for (var i = 0; i < res.length; i++) {
      var m = /\/assets\/utils-[A-Za-z0-9_\-]+\.js/.exec(res[i].name || '');
      if (m) return m[0];
    }
    return null;
  }

  function findSdk() {
    if (sdk && sdk.device && sdk.device.opened) return sdk;
    sdk = null;
    var url = utilsUrl();
    if (!url) return null;
    // utils exports the live SDK instance as `o` (and `f` for one code path)
    var ns = window.__lbUtils;
    if (!ns) return null;
    var cands = [ns.o, ns.f];
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      if (c && c.device && c.device.opened && typeof c.getSideLight === 'function') {
        sdk = c;
        return c;
      }
    }
    return null;
  }

  function hex(r, g, b) {
    function p(n) { n = Math.max(0, Math.min(255, n | 0)).toString(16); return n.length < 2 ? '0' + n : n; }
    return '#' + p(r) + p(g) + p(b);
  }
  function rgb(h) {
    var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h || '');
    return m ? { red: parseInt(m[1], 16), green: parseInt(m[2], 16), blue: parseInt(m[3], 16) } : null;
  }

  var GROUPS = [
    { k: 'sl', label: 'Side lights', read: 'getSideLight', write: 'setSideLight' },
    { k: 'lb', label: 'Top light bar', read: 'getLightBox', write: 'setLightBox' },
  ];

  function build() {
    if (built) return;
    built = true;
    injectCss();
    var el = document.createElement('div');
    el.id = 'lb-bars';
    var html = '<div class="t"><span>Side &amp; top lights</span><button data-act="reread" title="Read again from the keyboard">Refresh</button><button data-act="collapse" title="Hide this panel">–</button></div>';
    GROUPS.forEach(function (g) {
      html += '<div class="g" data-k="' + g.k + '">' +
        '<div class="h"><strong>' + g.label + '</strong>' +
        '<button data-act="on">On</button><button data-act="off">Off</button>' +
        '<span class="st">reading…</span></div>' +
        '<label><span>Brightness</span><input type="range" min="0" max="10" step="1" data-f="brightness"><b data-v="brightness">–</b></label>' +
        '<label><span>Speed</span><input type="range" min="0" max="10" step="1" data-f="speed"><b data-v="speed">–</b></label>' +
        '<label><span>Colour</span><input type="color" data-f="color"><span style="color:#9aa5b4" data-v="rgb"></span></label>' +
        '<label><span>Mode</span><input type="number" min="0" max="20" step="1" data-f="mode"><span style="color:#9aa5b4">0 = off</span></label>' +
        '</div>';
    });
    html += '<div class="msg"></div>';
    el.innerHTML = html;
    document.body.appendChild(el);
    panelEl = el;
    el.addEventListener('change', onInput);
    el.addEventListener('click', onClick);
  }

  var panelEl = null;
  function msg(text) {
    var m = panelEl && panelEl.querySelector('.msg');
    if (m) m.textContent = text || '';
  }

  function payload(st) {
    return {
      mode: st.mode | 0, red: st.red | 0, green: st.green | 0, blue: st.blue | 0,
      colorMode: st.colorMode | 0, brightness: st.brightness | 0, speed: st.speed | 0,
    };
  }

  function paint() {
    GROUPS.forEach(function (g) {
      var box = panelEl.querySelector('.g[data-k="' + g.k + '"]');
      var st = state[g.k];
      if (!box) return;
      var stEl = box.querySelector('.st');
      var onBtn = box.querySelector('[data-act="on"]');
      var offBtn = box.querySelector('[data-act="off"]');
      if (!st) { stEl.textContent = 'not available'; return; }
      var on = (st.mode | 0) > 0 && (st.brightness | 0) > 0;
      stEl.textContent = (on ? 'on' : 'off') + ' · mode ' + (st.mode | 0) + ' · bright ' + (st.brightness | 0) + ' · speed ' + (st.speed | 0);
      onBtn.classList.toggle('on', on);
      offBtn.classList.toggle('off', !on);
      box.querySelector('[data-f="brightness"]').value = st.brightness | 0;
      box.querySelector('[data-v="brightness"]').textContent = st.brightness | 0;
      box.querySelector('[data-f="speed"]').value = st.speed | 0;
      box.querySelector('[data-v="speed"]').textContent = st.speed | 0;
      box.querySelector('[data-f="mode"]').value = st.mode | 0;
      box.querySelector('[data-f="color"]').value = hex(st.red, st.green, st.blue);
      var t = box.querySelector('[data-v="rgb"]');
      if (t) t.textContent = st.red + ',' + st.green + ',' + st.blue;
    });
  }

  async function readAll() {
    if (!sdk) return;
    for (var i = 0; i < GROUPS.length; i++) {
      var g = GROUPS[i];
      try {
        var v = await sdk[g.read]();
        state[g.k] = v && typeof v === 'object' ? v : null;
      } catch (e) { state[g.k] = null; }
    }
    paint();
    msg('');
  }

  async function write(k) {
    var g = GROUPS.filter(function (x) { return x.k === k; })[0];
    var st = state[k];
    if (!sdk || !g || !st) return;
    try {
      await sdk[g.write](payload(st));
      msg('applied');
      setTimeout(function () { readAll(); }, 250);
    } catch (e) {
      msg('write failed: ' + (e && e.message ? e.message : e));
    }
  }

  function onInput(ev) {
    var t = ev.target, box = t.closest ? t.closest('.g') : null;
    if (!box) return;
    var k = box.getAttribute('data-k'), st = state[k];
    if (!st) return;
    var f = t.getAttribute('data-f');
    if (f === 'color') { var c = rgb(t.value); if (c) Object.assign(st, c); }
    else if (f) { st[f] = parseInt(t.value, 10) || 0; }
    paint();
    write(k);
  }

  function onClick(ev) {
    var b = ev.target.closest ? ev.target.closest('button') : null;
    if (!b) return;
    if (b.getAttribute('data-act') === 'reread') { readAll(); return; }
    if (b.getAttribute('data-act') === 'collapse') {
      panelEl.style.display = 'none';
      var chip = document.getElementById('lb-chip');
      if (chip) { chip.style.display = ''; chip.textContent = 'Side & top lights ▾'; }
      return;
    }
    var box = b.closest('.g');
    if (!box) return;
    var k = box.getAttribute('data-k'), st = state[k];
    if (!st) return;
    var act = b.getAttribute('data-act');
    if (act === 'on') {
      if (!(st.mode | 0)) st.mode = 1;
      if (!(st.brightness | 0)) st.brightness = 6;
    } else if (act === 'off') {
      st.mode = 0;
    }
    paint();
    write(k);
  }

  // Poll until the app has a connected SDK instance, then show the panel.
  function desc(x) {
    if (!x) return 'null';
    if (!x.device) return 'noDev';
    return x.device.opened ? 'open' : 'closed';
  }
  function ensureChip() {
    var c = document.getElementById('lb-chip');
    if (c) return c;
    injectCss();
    c = document.createElement('div');
    c.id = 'lb-chip';
    c.textContent = 'Side lights — starting';
    c.addEventListener('click', function () {
      if (built && panelEl) { panelEl.style.display = ''; c.style.display = 'none'; readAll(); }
    });
    document.body.appendChild(c);
    return c;
  }
  function chipText(t) {
    var c = ensureChip();
    c.textContent = t;
  }
  window.addEventListener('error', function (e) {
    try { chipText('Side lights — ERROR ' + (e && e.message ? e.message : e)); } catch (x) {}
  });

  async function tick() {
    if (built) return;
    var ns = window.__lbUtils;
    if (!ns) {
      var url = utilsUrl();
      if (url) {
        try { ns = window.__lbUtils = await import(url); } catch (e) { chipText('Side lights — import failed: ' + e); return; }
      } else {
        chipText('Side lights — no utils resource yet');
        return;
      }
    }
    if (findSdk()) {
      build();
      var chip = document.getElementById('lb-chip');
      if (chip) chip.style.display = 'none';
      if (panelEl && !panelEl.__read) { panelEl.__read = true; readAll(); }
      clearInterval(timer); timer = null;
      return;
    }
    chipText('Side lights — waiting · o=' + desc(ns.o) + ' f=' + desc(ns.f) +
             ' · keys=' + Object.keys(ns).length + ' · hid=' + (navigator.hid ? 'y' : 'n'));
  }

  timer = setInterval(tick, 1200);
  tick();
})();
