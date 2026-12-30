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
