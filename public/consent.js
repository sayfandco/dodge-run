window.SAYF_CONSENT={"name": "Dodge Run", "none": 1, "tab": false};
/* Sayf & Co. cookie choice. Nothing optional runs until the visitor accepts it. */
(function (w, d) {
  'use strict';
  if (w.sayfConsent) return;
  var C = w.SAYF_CONSENT || {}, KEY = 'sayf_consent', DAYS = 180, V = '1', granted = false, box = null, back = null;
  var me = d.currentScript, css = me && me.src ? me.src.replace(/consent\.js/, 'consent.css') : '';

  function read(n) { var m = d.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')); return m ? decodeURIComponent(m[1]) : ''; }
  function put(n, v, days, dom) { d.cookie = n + '=' + encodeURIComponent(v) + '; Max-Age=' + Math.round(days * 86400) + '; Path=/; SameSite=Lax' + (dom ? '; Domain=' + dom : '') + (location.protocol === 'https:' ? '; Secure' : ''); }
  function choice() { var p = read(KEY).split('.'); return p[0] === V && (p[1] === 'yes' || p[1] === 'no') ? p[1] : ''; }
  function adChoice() { var p = read(KEY).split('.'); return p[0] === V && (p[2] === 'yes' || p[2] === 'no') ? p[2] : ''; }
  function adBox() { return C.none ? null : d.querySelector('template[data-sayf-ads]'); }
  function parent() { return /(^|\.)sayfandco\.com$/.test(location.hostname) ? '.sayfandco.com' : ''; }

  /* Page code may call gtag(); calls are dropped until statistics are accepted. */
  w.dataLayer = w.dataLayer || [];
  w.gtag = function () { if (granted) w.dataLayer.push(arguments); };

  function start() {
    if (granted) return;
    granted = true;
    if (!C.ga) return;
    w.dataLayer.length = 0;
    w['ga-disable-' + C.ga] = false;
    w.gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
    w.gtag('js', new Date());
    w.gtag('config', C.ga, { cookie_domain: 'none', content_group: C.name });
    if (!d.getElementById('sayf-ga')) {
      var s = d.createElement('script'); s.id = 'sayf-ga'; s.async = true;
      s.src = 'https://www.googletagmanager.com/gtag/js?id=' + C.ga; d.head.appendChild(s);
      if (C.gtm) {
        w.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
        var g = d.createElement('script'); g.async = true; g.src = 'https://www.googletagmanager.com/gtm.js?id=' + C.gtm; d.head.appendChild(g);
      }
    }
  }
  function stop() {
    granted = false;
    if (C.ga) w['ga-disable-' + C.ga] = true;
    d.cookie.split('; ').forEach(function (c) {
      var n = c.split('=')[0]; if (!/^_ga/.test(n)) return;
      ['', '; Domain=' + location.hostname, parent() ? '; Domain=' + parent() : ''].forEach(function (x) { d.cookie = n + '=; Max-Age=0; Path=/' + x; });
    });
  }
  /* Ad tags sit in an inert <template data-sayf-ads> and are started here only after the visitor accepts ads. */
  var adsOn = false;
  function startAds() {
    var t = adBox(); if (!t || adsOn) return; adsOn = true;
    var code = t.getAttribute('data-sayf-ads'), src = t;
    if (code) { src = d.createElement('template'); src.innerHTML = atob(code); }
    Array.prototype.forEach.call(src.content.querySelectorAll('script'), function (o) {
      var n = d.createElement('script');
      Array.prototype.forEach.call(o.attributes, function (a) { n.setAttribute(a.name, a.value); });
      n.text = o.text; d.body.appendChild(n);
    });
  }
  function optOut(off) { var dom = parent(); w.sayfStatsOff = off; if (off) put('sayf_stats', 'off', DAYS, dom); else put('sayf_stats', '', 0, dom); }
  function save(yes, ads) {
    var had = adsOn;
    put(KEY, V + '.' + (yes ? 'yes' : 'no') + (adBox() ? (ads ? '.yes' : '.no') : ''), DAYS);
    optOut(!yes);
    if (yes) start(); else stop();
    if (ads) startAds();
    close();
    if (had && !ads) location.reload();
  }

  function el(t, cls, txt) { var e = d.createElement(t); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; }
  function btn(cls, txt, fn) { var b = el('button', 'sc-btn ' + cls, txt); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function link(href, txt) { var a = el('a', '', txt); a.href = href; return a; }
  function row(title, text, on, locked) {
    var r = el('div', 'sc-row'), l = el('label'), i = el('input'), t = el('span', 'sc-sw'), h = el('strong', '', title);
    i.type = 'checkbox'; i.checked = on; i.disabled = !!locked; l.appendChild(i); l.appendChild(t); l.appendChild(h);
    if (locked) l.appendChild(el('em', '', 'Always on'));
    r.appendChild(l); r.appendChild(el('p', '', text)); r.input = i; return r;
  }
  function close() { if (box) { box.parentNode.removeChild(box); box = null; } if (back && back.focus) back.focus(); back = null; }

  function open(prefs) {
    if (box) { if (prefs && box.showPrefs) box.showPrefs(); return; }
    var now = choice(), ad = !!adBox();
    box = el('section', 'sc'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', 'sc-t'); box.setAttribute('aria-describedby', 'sc-d');
    var t = el('h2', 'sc-t', 'Your privacy'); t.id = 'sc-t'; t.tabIndex = -1;
    var p = el('p', 'sc-d', C.none
      ? 'We only use essential storage, which this site needs to work. It does not use analytics or advertising cookies. '
      : C.ga
      ? 'We use essential storage to make this site work. With your permission, we also use Google Analytics cookies to see which pages are useful. '
      : 'We use essential storage to make this site work. We also count page visits without cookies to see which pages are useful, and you can switch that off. ');
    if (ad) p.appendChild(d.createTextNode('This site is supported by ads from Monetag, which use cookies and load only if you accept. '));
    p.id = 'sc-d';
    if (C.policy) { p.appendChild(link(C.policy, 'Read our cookie policy')); p.appendChild(d.createTextNode('.')); }
    if (C.none) {
      var ok = el('div', 'sc-bar'); ok.appendChild(btn('sc-main', 'OK', function () { put(KEY, V + '.no', DAYS); close(); }));
      [t, p, ok].forEach(function (x) { box.appendChild(x); });
      d.body.appendChild(box);
      if (prefs) t.focus();
      return;
    }
    var more = el('div', 'sc-more'); more.id = 'sc-more'; more.hidden = true;
    more.appendChild(row('Essential', C.essential || 'Needed for the site to work and to remember this choice.', true, true));
    var st = row('Statistics', C.ga
      ? 'Google Analytics cookies. Rejecting also stops our own visit counter, which uses no cookies.'
      : 'Our own visit counter. It uses no cookies and does not store who you are.', C.ga ? now === 'yes' : !w.sayfStatsOff); more.appendChild(st);
    var av = ad ? row('Advertising', 'Ads from Monetag, an advertising network. It and its partners use cookies to show and measure ads.', adChoice() === 'yes') : null; if (av) more.appendChild(av);
    var bar = el('div', 'sc-bar'), sv = btn('sc-line', 'Save my choice', function () { save(st.input.checked, !!av && av.input.checked); }), pf = btn('sc-line', 'Preferences', function () { box.showPrefs(); st.input.focus(); });
    sv.hidden = true; pf.setAttribute('aria-expanded', 'false'); pf.setAttribute('aria-controls', 'sc-more');
    bar.appendChild(btn('sc-main', 'Accept', function () { save(true, ad); })); bar.appendChild(btn('sc-main', 'Reject', function () { save(false, false); })); bar.appendChild(pf); bar.appendChild(sv);
    box.showPrefs = function () { more.hidden = false; sv.hidden = false; pf.hidden = true; };
    [t, p, more, bar].forEach(function (x) { box.appendChild(x); });
    d.body.insertBefore(box, d.body.firstChild);
    if (prefs) { box.showPrefs(); t.focus(); }
  }

  function footerLink() {
    if (d.querySelector('[data-cookie-settings]')) return;
    var list = d.querySelectorAll('footer a[href*="cookie-policy"], .footer a[href*="cookie-policy"]'), at = list[list.length - 1];
    if (!at) { list = d.querySelectorAll('footer a[href*="privacy"]'); at = list[list.length - 1]; }
    var a = link('#cookie-settings', 'Cookie settings'); a.setAttribute('data-cookie-settings', ''); a.setAttribute('role', 'button');
    if (!at) { if (C.tab !== false) { a.className = 'sc-tab'; d.body.appendChild(a); } return; }
    a.className = at.className;
    var li = at.parentNode;
    if (li.tagName === 'LI') { var n = el('li', li.className); n.appendChild(a); li.parentNode.insertBefore(n, li.nextSibling); }
    else { li.insertBefore(a, at.nextSibling); li.insertBefore(d.createTextNode(' '), a); }
  }

  w.sayfConsent = { open: function () { back = d.activeElement; open(true); }, choice: choice };
  var c = choice();
  w.sayfStatsOff = c === 'no' || read('sayf_stats') === 'off' || (!c && w.navigator.globalPrivacyControl === true);
  if (C.none) w.sayfStatsOff = false;
  if (C.none) { /* nothing optional here */ } else if (c === 'yes') start(); else if (w.sayfStatsOff && read('sayf_stats') !== 'off') optOut(true);

  function ready() {
    if (css) { var l = d.createElement('link'); l.rel = 'stylesheet'; l.href = css; l.onload = l.onerror = go; d.head.appendChild(l); } else go();
    d.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('[data-cookie-settings]'); if (a) { e.preventDefault(); back = a; open(true); } });
  }
  function go() { footerLink(); if (!choice() || (adBox() && !adChoice())) open(false); else if (adChoice() === 'yes') startAds(); }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', ready); else ready();
})(window, document);
