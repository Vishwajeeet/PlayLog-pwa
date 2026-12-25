/* Playlog Trial UI/UX Helpers — lightweight, modular, easy to toggle/remove */
(function (window, document) {
  'use strict';

  var VT_ENTRY_KEY = 'pl-vt-entry';
  var VT_PL_KEY = 'pl-vt-pl';

  function safeSession(action, key, val) {
    try {
      if (action === 'set') sessionStorage.setItem(key, val);
      else if (action === 'get') return sessionStorage.getItem(key);
      else if (action === 'del') sessionStorage.removeItem(key);
    } catch (e) {}
    return null;
  }

  function markVT(el, className, key, val) {
    document.querySelectorAll('.' + className).forEach(function (n) { n.classList.remove(className); });
    if (el) el.classList.add(className);
    if (key && val != null) safeSession('set', key, String(val));
  }

  // #4: Shared-element page transition hooks
  function prepEntryTransition(el, entryId) {
    markVT(el, 'vt-hero-poster', VT_ENTRY_KEY, entryId);
  }
  function prepPlaylistTransition(el, playlistId) {
    markVT(el, 'vt-hero-playlist', VT_PL_KEY, playlistId);
  }
  function consumeEntryTransition(targetEl, currentEntryId) {
    var saved = safeSession('get', VT_ENTRY_KEY);
    if (saved && targetEl && String(saved) === String(currentEntryId)) {
      targetEl.classList.add('vt-hero-poster');
    }
    safeSession('del', VT_ENTRY_KEY);
  }
  function consumePlaylistTransition(targetEl, currentPlaylistId) {
    var saved = safeSession('get', VT_PL_KEY);
    if (saved && targetEl && String(saved) === String(currentPlaylistId)) {
      targetEl.classList.add('vt-hero-playlist');
    }
    safeSession('del', VT_PL_KEY);
  }

  // #20: Lightweight poster decode bloom (NO MutationObserver — zero runtime thrash!)
  function markImgBloom(img) {
    if (!img || img.dataset.bloomBound) return;
    img.dataset.bloomBound = '1';
    if (img.complete && img.naturalWidth > 0) return;
    img.classList.add('poster-bloom');
    var done = function () { img.classList.add('is-loaded'); };
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', done, { once: true });
    setTimeout(done, 900);
  }
  function scanBloom(root) {
    (root || document).querySelectorAll('img.poster-img, .recent-item img, .bk-cov img, .detail-poster').forEach(markImgBloom);
  }
  function startBloomObserver() {
    scanBloom(document);
  }

  // #5: Magnetic color wash on entry.html without overwriting custom --accent
  function applyEntryWash(imgEl) {
    if (!imgEl || !window.AppWrapped || !AppWrapped.extractAccent) return;
    var run = function () {
      try {
        var hex = AppWrapped.extractAccent(imgEl, null);
        if (hex && /^#[0-9a-f]{6}$/i.test(hex)) {
          document.documentElement.style.setProperty('--entry-wash', hex);
          document.body.classList.add('has-entry-wash');
        }
      } catch (e) {}
    };
    if (imgEl.complete && imgEl.naturalWidth > 0) run();
    else imgEl.addEventListener('load', run, { once: true });
  }

  // #10: Tactile rating scrub-dial synced directly to existing rating button row
  function attachRatingDial(rowEl, opts) {
    if (!rowEl || !rowEl.parentNode) return null;
    var existing = rowEl.parentNode.querySelector('.tx-dial-wrap[data-for="' + (rowEl.id || '') + '"]');
    if (existing) existing.remove();
    opts = opts || {};
    var max = opts.max || 10;
    var isEmoji = !!opts.isEmoji;
    var val = Number(opts.value) || 0;
    var wrap = document.createElement('div');
    wrap.className = 'tx-dial-wrap';
    wrap.dataset.for = rowEl.id || '';
    var formatVal = function (v) {
      if (!v) return '—';
      if (isEmoji && window.AppUtils) return AppUtils.ratingToEmoji(v) + ' ' + v + '/5';
      return v + '/' + max;
    };
    var ticks = [];
    for (var i = 1; i <= max; i++) {
      if (max === 10 && i % 2 === 0 && i !== 10 && i !== 2) ticks.push('<span>' + i + '</span>');
      else if (max === 5 || i === 1 || i === max) ticks.push('<span>' + (isEmoji && window.AppUtils ? AppUtils.ratingToEmoji(i) : i) + '</span>');
    }
    wrap.innerHTML =
      '<div class="tx-dial-head"><span>Slide to rate</span><span class="tx-dial-readout">' + formatVal(val) + '</span></div>' +
      '<input type="range" class="tx-dial-range" min="1" max="' + max + '" step="1" value="' + (val || (isEmoji ? 3 : 7)) + '" aria-label="Slide to rate">' +
      '<div class="tx-dial-ticks">' + ticks.join('') + '</div>';
    var range = wrap.querySelector('.tx-dial-range');
    var readout = wrap.querySelector('.tx-dial-readout');
    var paintPct = function (v) {
      var pct = ((v - 1) / Math.max(1, max - 1)) * 100;
      range.style.setProperty('--dial-pct', pct + '%');
    };
    paintPct(Number(range.value));
    var lastTick = val;
    range.addEventListener('input', function () {
      var v = Number(range.value);
      paintPct(v);
      readout.textContent = formatVal(v);
      if (v !== lastTick) {
        lastTick = v;
        if (window.AppUtils && AppUtils.hapticRating) AppUtils.hapticRating();
        if (typeof opts.onChange === 'function') opts.onChange(v);
        var btns = rowEl.querySelectorAll('button');
        if (btns[v - 1]) btns[v - 1].click();
      }
    });
    // Sync dial if user taps button directly
    rowEl.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var idx = Array.prototype.indexOf.call(rowEl.querySelectorAll('button'), b);
      if (idx >= 0) {
        var v = idx + 1;
        lastTick = v;
        range.value = String(v);
        paintPct(v);
        readout.textContent = formatVal(v);
      }
    });
    rowEl.parentNode.insertBefore(wrap, rowEl);
    return wrap;
  }

  // #6: Pull-to-shuffle shelf fan on home.html touch pull-down at top of page
  function bindPullToShuffle() {
    var startY = null, active = false;
    window.addEventListener('touchstart', function (e) {
      if (window.scrollY > 4 || e.touches.length !== 1) { startY = null; return; }
      if (!document.querySelector('#recent-row .recent-item')) { startY = null; return; }
      startY = e.touches[0].clientY;
      active = false;
    }, { passive: true });
    window.addEventListener('touchmove', function (e) {
      if (startY === null || e.touches.length !== 1) return;
      var dy = e.touches[0].clientY - startY;
      if (dy <= 6 || window.scrollY > 4) return;
      active = true;
      var p = Math.min(1, dy / 110);
      var items = document.querySelectorAll('#recent-row .recent-item');
      var mid = (Math.min(items.length, 5) - 1) * 0.5;
      for (var i = 0; i < items.length; i++) {
        var off = i - mid;
        items[i].classList.remove('is-settling');
        items[i].classList.add('is-fanning');
        items[i].style.transform = 'translateY(' + Math.round(p * 18 + Math.abs(off) * p * 5) + 'px) rotate(' + (off * p * 4.2).toFixed(1) + 'deg)';
      }
    }, { passive: true });
    var release = function () {
      if (!active) { startY = null; return; }
      startY = null; active = false;
      var items = document.querySelectorAll('#recent-row .recent-item');
      for (var i = 0; i < items.length; i++) {
        items[i].classList.remove('is-fanning');
        items[i].classList.add('is-settling');
        items[i].style.transform = '';
      }
      setTimeout(function () {
        document.querySelectorAll('#recent-row .recent-item.is-settling').forEach(function (n) { n.classList.remove('is-settling'); });
      }, 460);
    };
    window.addEventListener('touchend', release, { passive: true });
    window.addEventListener('touchcancel', release, { passive: true });
  }

  // #13: Inject live animated mini-stages inside Settings theme picker buttons
  function enhanceThemePreviews() {
    var wrap = document.getElementById('pref-visual-theme');
    if (!wrap) return;
    wrap.querySelectorAll('.theme-swatch[data-vt]').forEach(function (btn) {
      if (btn.querySelector('.tx-mini-stage')) return;
      var vt = btn.dataset.vt;
      var dots = btn.querySelector('.theme-preview-dots');
      var stage = document.createElement('span');
      stage.className = 'tx-mini-stage is-' + vt;
      stage.setAttribute('aria-hidden', 'true');
      var count = (vt === 'library' || vt === 'glass') ? 1 : 3;
      var html = '';
      for (var i = 0; i < count; i++) {
        var left = (i * 21 + 8) % 92;
        var delay = (i * 0.48).toFixed(2);
        var dur = (vt === 'kyoto' ? 0.9 + (i % 3) * 0.25 : 2.1 + (i % 3) * 0.55).toFixed(2);
        html += '<i style="left:' + left + '%;animation-delay:' + delay + 's;animation-duration:' + dur + 's"></i>';
      }
      stage.innerHTML = html;
      if (dots) dots.replaceWith(stage);
      else btn.prepend(stage);
    });
  }

  // #11: Deterministic spine hue from title so bookshelf feels curated
  function spineColor(title, isDark) {
    var palette = isDark
      ? ['#2d4059', '#5a2d3c', '#2e4c3f', '#4e3c5c', '#5c462d', '#2b474d', '#4c322e', '#3a4654']
      : ['#3c5a7a', '#7c4052', '#3f6b56', '#67507a', '#7d5f3e', '#38626b', '#6e4740', '#4f5f70'];
    var h = 0, s = String(title || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return palette[Math.abs(h) % palette.length];
  }

  window.PlaylogTrialUX = {
    prepEntryTransition: prepEntryTransition,
    prepPlaylistTransition: prepPlaylistTransition,
    consumeEntryTransition: consumeEntryTransition,
    consumePlaylistTransition: consumePlaylistTransition,
    applyEntryWash: applyEntryWash,
    attachRatingDial: attachRatingDial,
    bindPullToShuffle: bindPullToShuffle,
    enhanceThemePreviews: enhanceThemePreviews,
    spineColor: spineColor,
    scanBloom: scanBloom
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startBloomObserver, { once: true });
  } else {
    startBloomObserver();
  }
})(window, document);
