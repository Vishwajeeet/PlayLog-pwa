var TIMER_CAP_MS = 4 * 60 * 60 * 1000;
var TIMER_MIN_SESSION_MS = 30 * 1000;
var TIMER_ACTIVE_KEY = 'pl-timers-active';
var timerState = {
  uid: null,
  entries: [],
  libraryEntries: [],
  timers: {},
  selectedId: null,
  query: '',
  filter: 'active',
  refresh: null,
  cappedPainted: {},
  showAllSessions: {},
  wakeLock: null,
  undoTimer: null
};
var timerCompleting = {};
var timerParams = new URLSearchParams(window.location.search);

function timerEntry(id) {
  return timerState.entries.filter(function (entry) { return entry.id === id; })[0] || null;
}

function timerRef(id) {
  return db.collection('users').doc(timerState.uid).collection('timers').doc(id);
}

function timerData(data, entry) {
  data = data || {};
  return {
    title: data.title || (entry && entry.title) || 'Untitled game',
    poster: data.poster || (entry && entry.poster) || null,
    startedAt: typeof data.startedAt === 'number' ? data.startedAt : null,
    completed: !!data.completed,
    archivedAt: data.archivedAt || null,
    sessions: Array.isArray(data.sessions) ? data.sessions.slice() : []
  };
}

function timerIsRunning(data, now) {
  return !!(data && !data.completed && data.startedAt != null && (now || Date.now()) - data.startedAt < TIMER_CAP_MS);
}

function timerElapsed(data, now) {
  var total = (data.sessions || []).reduce(function (sum, session) {
    return sum + Math.max(0, Number(session.e) - Number(session.s));
  }, 0);
  if (!data.completed && data.startedAt != null) {
    total += Math.min(Math.max(0, (now || Date.now()) - data.startedAt), TIMER_CAP_MS);
  }
  return total;
}

function timerFormat(ms) {
  var seconds = Math.floor(Math.max(0, ms) / 1000);
  var hours = Math.floor(seconds / 3600);
  var minutes = Math.floor(seconds % 3600 / 60);
  var remainder = seconds % 60;
  return (hours < 10 ? '0' : '') + hours + ':' +
    (minutes < 10 ? '0' : '') + minutes + ':' +
    (remainder < 10 ? '0' : '') + remainder;
}

function timerPrettyDuration(ms) {
  var minutes = Math.floor(Math.max(0, ms) / 60000);
  if (minutes < 1) return Math.max(1, Math.round(ms / 1000)) + ' sec';
  var hours = Math.floor(minutes / 60);
  var rest = minutes % 60;
  if (!hours) return rest + 'm';
  return hours + 'h' + (rest ? ' ' + rest + 'm' : '');
}

function timerRelativeDay(ms) {
  var d = new Date(ms), now = new Date();
  var dayStart = function (x) { return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
  var diffDays = Math.round((dayStart(now) - dayStart(d)) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7 && diffDays > 1) return diffDays + 'd ago';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
}

function timerTimeOfDay(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function timerLocalInput(ms) {
  var d = new Date(ms), pad = function (n) { return n < 10 ? '0' + n : String(n); };
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function timerLocalDateStr(d) {
  d = d || new Date();
  var pad = function (n) { return n < 10 ? '0' + n : String(n); };
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function timerFinalizeIfExpired(uid, id) {
  var ref = db.collection('users').doc(uid).collection('timers').doc(id);
  return db.runTransaction(function (tx) {
    return tx.get(ref).then(function (snap) {
      if (!snap.exists) return null;
      var data = timerData(snap.data(), timerEntry(id));
      var now = Date.now();
      if (!data.completed && data.startedAt != null && now - data.startedAt >= TIMER_CAP_MS) {
        data.sessions.push({ s: data.startedAt, e: data.startedAt + TIMER_CAP_MS, auto: true, adj: false });
        data.startedAt = null;
        tx.set(ref, data, { merge: false });
      }
      return data;
    });
  });
}

function timerSaveActiveSummary(uid, timers) {
  var now = Date.now(), active = [];
  Object.keys(timers).forEach(function (id) {
    var data = timers[id];
    if (timerIsRunning(data, now)) {
      active.push({ id: id, title: data.title, startedAt: data.startedAt });
    }
  });
  try { localStorage.setItem(TIMER_ACTIVE_KEY, JSON.stringify({ uid: uid, timers: active })); } catch (e) {}
  if (window.AppDB && AppDB.savePrefs) {
    return AppDB.savePrefs(uid, { timersActive: active });
  }
  return db.collection('users').doc(uid).collection('settings').doc('prefs').set({ timersActive: active }, { merge: true });
}

function timerRefresh(force) {
  if (timerState.refresh) {
    if (!force) return timerState.refresh;
    return timerState.refresh.then(function () { return timerRefresh(); }, function () { return timerRefresh(); });
  }
  var uid = timerState.uid;
  var embedded = !!document.getElementById('entry-timer-widget');
  var loadPromise = embedded && timerState.selectedId
    ? timerRef(timerState.selectedId).get().then(function (doc) { return doc.exists ? [doc] : []; })
    : db.collection('users').doc(uid).collection('timers').get().then(function (snap) { return snap.docs; });

  timerState.refresh = loadPromise.then(function (docs) {
    return Promise.all(docs.map(function (doc) {
      var raw = doc.data();
      if (raw.completed || raw.startedAt == null || typeof raw.startedAt !== 'number' || Date.now() - raw.startedAt < TIMER_CAP_MS) {
        return Promise.resolve([doc.id, timerData(raw, timerEntry(doc.id))]);
      }
      return timerFinalizeIfExpired(uid, doc.id).then(function (data) {
        return data ? [doc.id, data] : null;
      });
    }));
  }).then(function (pairs) {
    var timers = embedded ? Object.assign({}, timerState.timers) : {};
    pairs.forEach(function (pair) { if (pair) timers[pair[0]] = pair[1]; });
    timerState.timers = timers;
    timerState.cappedPainted = {};
    renderTimerHero();
    renderTimerList();
    renderTimerDetail();
    timerTick();
    return embedded ? Promise.resolve() : timerSaveActiveSummary(uid, timers).catch(function () {});
  }).then(function (value) {
    timerState.refresh = null;
    return value;
  }, function (err) {
    timerState.refresh = null;
    console.error('Could not load timers.', err);
    AppUtils.showToast('Could not load timers. Check your connection.');
    throw err;
  });
  return timerState.refresh;
}

// Patch local state & sync only active summary — avoids redundant full-collection reads!
function timerAfterWrite(id, data) {
  if (data) timerState.timers[id] = data;
  else delete timerState.timers[id];
  renderTimerHero();
  renderTimerList();
  renderTimerDetail();
  timerTick();
  return timerSaveActiveSummary(timerState.uid, timerState.timers).catch(function () {
    AppUtils.showToast('Timer saved, but Home summary could not sync.');
  });
}

function timerActiveIds(excludeId) {
  var now = Date.now();
  return Object.keys(timerState.timers).filter(function (id) {
    return id !== excludeId && timerIsRunning(timerState.timers[id], now);
  });
}

function timerStart(entry) {
  var now = Date.now(), ref = timerRef(entry.id);
  return db.runTransaction(function (tx) {
    return tx.get(ref).then(function (snap) {
      var data = timerData(snap.exists ? snap.data() : null, entry);
      if (timerIsRunning(data, now)) return { changed: false, data: data };
      if (!data.completed && data.startedAt != null && now - data.startedAt >= TIMER_CAP_MS) {
        data.sessions.push({ s: data.startedAt, e: data.startedAt + TIMER_CAP_MS, auto: true, adj: false });
      }
      data.completed = false;
      data.archivedAt = null;
      data.title = entry.title;
      data.poster = entry.poster || null;
      data.startedAt = now;
      tx.set(ref, data, { merge: false });
      return { changed: true, data: data };
    });
  }).then(function (result) {
    if (result.changed) AppUtils.haptic(24);
    else AppUtils.showToast('This timer is already running.');
    return timerAfterWrite(entry.id, result.data);
  });
}

function timerStartFlow(entry) {
  var proceed = function () {
    var others = timerActiveIds(entry.id);
    if (!others.length) return timerStart(entry);
    var otherEntry = timerEntry(others[0]);
    var otherName = (otherEntry && otherEntry.title) || (timerState.timers[others[0]] && timerState.timers[others[0]].title) || 'another game';
    return new Promise(function (resolve) {
      var ov = timerShowDialog(
        'Timer already running',
        '<p class="text-sm text-muted" style="margin-bottom:16px"><strong>' + AppUtils.esc(otherName) + '</strong> is currently running. Stop it before starting ' + AppUtils.esc(entry.title) + '?</p>' +
        '<button type="button" class="btn btn-ghost" data-both style="width:100%;margin-bottom:8px">Keep both running</button>',
        'Stop & switch',
        function () {
          var stops = others.map(function (oid) {
            var oe = timerEntry(oid) || { id: oid, title: timerState.timers[oid].title, poster: timerState.timers[oid].poster };
            return timerStop(oe, true);
          });
          return Promise.all(stops).then(function () { return timerStart(entry); }).then(resolve);
        }
      );
      var bothBtn = ov.querySelector('[data-both]');
      if (bothBtn) bothBtn.onclick = function () { ov.remove(); timerStart(entry).then(resolve); };
    });
  };

  if (entry.completionStatus !== 'wishlist' && entry.completionStatus !== 'dropped') return proceed();
  timerShowDialog('Start tracking?', '<p class="text-sm text-muted" style="margin-bottom:18px">' + AppUtils.esc(entry.title) + ' will move to Currently Playing and start tracking.</p>', 'Move & start', function () {
    var now = new Date();
    return AppDB.getOrCreatePlaylist(timerState.uid, 'Currently Playing', 'game').then(function (playlistId) {
      var update = { playlistId: playlistId, completionStatus: 'playing', monthWatched: now.getMonth() + 1, yearWatched: now.getFullYear() };
      return AppDB.updateEntry(timerState.uid, entry.id, update).then(function () {
        Object.assign(entry, update);
        return proceed();
      });
    });
  });
  return Promise.resolve();
}

function timerStop(entry, quiet) {
  var now = Date.now(), ref = timerRef(entry.id);
  return db.runTransaction(function (tx) {
    return tx.get(ref).then(function (snap) {
      if (!snap.exists) return { changed: false };
      var data = timerData(snap.data(), entry);
      if (data.startedAt == null) return { changed: false, data: data };
      var elapsed = now - data.startedAt;
      if (elapsed >= TIMER_CAP_MS) {
        data.sessions.push({ s: data.startedAt, e: data.startedAt + TIMER_CAP_MS, auto: true, adj: false });
      } else if (elapsed >= TIMER_MIN_SESSION_MS) {
        data.sessions.push({ s: data.startedAt, e: now, auto: false, adj: false });
      }
      data.startedAt = null;
      tx.set(ref, data, { merge: false });
      return { changed: true, data: data };
    });
  }).then(function (result) {
    if (result.changed) {
      AppUtils.haptic(20);
      if (!quiet) AppUtils.showToast('Session saved ✓');
    } else if (!quiet) {
      AppUtils.showToast('This timer is not running.');
    }
    return timerAfterWrite(entry.id, result.data);
  });
}

function timerMutateSessions(entry, mutate) {
  var ref = timerRef(entry.id);
  return db.runTransaction(function (tx) {
    return tx.get(ref).then(function (snap) {
      var data = timerData(snap.exists ? snap.data() : null, entry);
      if (!data.completed && data.startedAt != null && Date.now() - data.startedAt >= TIMER_CAP_MS) {
        data.sessions.push({ s: data.startedAt, e: data.startedAt + TIMER_CAP_MS, auto: true, adj: false });
        data.startedAt = null;
      }
      data.sessions = mutate(data.sessions.slice(), data);
      data.title = entry.title;
      data.poster = entry.poster || null;
      tx.set(ref, data, { merge: false });
      return data;
    });
  }).then(function (data) { return timerAfterWrite(entry.id, data); });
}

function timerQuickAdjust(entry, deltaMinutes) {
  if (deltaMinutes > 0) {
    var end = Date.now();
    var start = end - deltaMinutes * 60000;
    return timerMutateSessions(entry, function (sessions) {
      sessions.push({ s: start, e: end, auto: false, adj: false });
      return sessions;
    }).then(function () {
      AppUtils.showToast('Added ' + deltaMinutes + 'm ✓');
    }).catch(timerOperationError);
  }
  var removeMs = Math.abs(deltaMinutes) * 60000;
  var backup = null;
  return timerMutateSessions(entry, function (sessions) {
    if (!sessions.length) return sessions;
    backup = sessions.slice();
    sessions.sort(function (a, b) { return Number(a.s) - Number(b.s); });
    var rem = removeMs;
    while (rem > 0 && sessions.length) {
      var last = sessions[sessions.length - 1];
      var dur = Math.max(0, Number(last.e) - Number(last.s));
      if (dur <= rem) { rem -= dur; sessions.pop(); }
      else { sessions[sessions.length - 1] = { s: Number(last.s), e: Number(last.e) - rem, auto: !!last.auto, adj: true }; rem = 0; }
    }
    return sessions;
  }).then(function () {
    if (!backup) { AppUtils.showToast('No saved sessions to subtract from.'); return; }
    var oldBar = document.querySelector('.timer-undo-bar');
    if (oldBar) oldBar.remove();
    var bar = document.createElement('div');
    bar.className = 'undo-bar timer-undo-bar';
    bar.innerHTML = '<span>Subtracted ' + Math.abs(deltaMinutes) + 'm</span><button type="button" id="t-undo-btn">Undo</button>';
    document.body.appendChild(bar);
    var t = setTimeout(function () { bar.remove(); }, 5000);
    bar.querySelector('#t-undo-btn').onclick = function () {
      clearTimeout(t);
      bar.remove();
      timerMutateSessions(entry, function () { return backup; })
        .then(function () { AppUtils.showToast('Time restored ✓'); })
        .catch(timerOperationError);
    };
  }).catch(timerOperationError);
}

function timerRemoveFromTracker(entry) {
  var existing = timerState.timers[entry.id];
  var backup = existing ? JSON.parse(JSON.stringify(existing)) : null;
  var ref = timerRef(entry.id);
  ref.delete().then(function () {
    delete timerState.timers[entry.id];
    timerState.selectedId = null;
    return timerSaveActiveSummary(timerState.uid, timerState.timers);
  }).then(function () {
    renderTimerHero();
    renderTimerList();
    renderTimerDetail();
    var oldBar = document.querySelector('.timer-undo-bar');
    if (oldBar) oldBar.remove();
    var bar = document.createElement('div');
    bar.className = 'undo-bar timer-undo-bar';
    bar.innerHTML = '<span>Removed from tracker</span>' + (backup ? '<button type="button" id="t-undo-btn">Undo</button>' : '');
    document.body.appendChild(bar);
    var t = setTimeout(function () { bar.remove(); }, 5000);
    var u = bar.querySelector('#t-undo-btn');
    if (u) u.onclick = function () {
      clearTimeout(t);
      bar.remove();
      ref.set(backup, { merge: false }).then(function () {
        timerAfterWrite(entry.id, backup);
        AppUtils.showToast('Restored to tracker ✓');
      }).catch(timerOperationError);
    };
  }).catch(timerOperationError);
}

function renderTimerHero() {
  var hero = document.getElementById('timer-hero');
  if (!hero) return;
  var now = Date.now();
  var runningIds = Object.keys(timerState.timers).filter(function (id) {
    return timerIsRunning(timerState.timers[id], now) && !!timerEntry(id);
  });

  if (!runningIds.length) {
    var suggestion = timerState.entries.filter(function (e) { return e.completionStatus === 'playing'; })[0];
    hero.className = 'timer-hero is-idle';
    if (suggestion) {
      hero.innerHTML =
        '<div class="timer-hero-idle-copy"><b>Ready to play?</b><span>Pick up ' + AppUtils.esc(suggestion.title) + ' — sessions auto-archive when completed.</span></div>' +
        '<button type="button" class="btn btn-primary" style="width:auto;min-height:42px;padding:0 16px;font-size:13px" id="hero-quick-start">▶ Start</button>';
      hero.querySelector('#hero-quick-start').onclick = function () {
        timerState.selectedId = suggestion.id;
        timerStartFlow(suggestion).catch(timerOperationError);
      };
    } else {
      hero.innerHTML =
        '<div class="timer-hero-idle-copy"><b>No active session</b><span>Search a game below to start tracking your playtime.</span></div>';
    }
    return;
  }

  var activeId = runningIds.indexOf(timerState.selectedId) !== -1 ? timerState.selectedId : runningIds[0];
  var entry = timerEntry(activeId);
  var data = timerState.timers[activeId];
  var sessionMs = Math.min(Math.max(0, now - data.startedAt), TIMER_CAP_MS);
  var totalMs = timerElapsed(data, now);
  var poster = AppUtils.getPosterUrl(entry.poster);

  hero.className = 'timer-hero';
  hero.innerHTML =
    '<div class="timer-hero-active">' +
      '<div class="timer-hero-top">' +
        (poster ? '<img class="timer-hero-poster" src="' + AppUtils.esc(poster) + '" alt="">' : '<div class="timer-hero-poster"></div>') +
        '<div class="timer-hero-meta">' +
          '<span class="timer-hero-eyebrow"><span class="timer-live-dot"></span> Now Playing' + (runningIds.length > 1 ? ' (+' + (runningIds.length - 1) + ' more)' : '') + '</span>' +
          '<div class="timer-hero-title">' + AppUtils.esc(entry.title) + '</div>' +
          '<div class="timer-hero-sub" id="hero-sub">Total ' + timerPrettyDuration(totalMs) + ' · Auto-stops at 4h</div>' +
        '</div>' +
      '</div>' +
      '<div class="timer-hero-clock-row">' +
        '<div class="timer-hero-clock" id="hero-clock">' + timerFormat(sessionMs) + '</div>' +
        '<div class="timer-hero-actions">' +
          '<button type="button" class="btn btn-danger" id="hero-stop">■ Stop &amp; save</button>' +
          '<button type="button" class="btn btn-ghost" id="hero-open">Sessions</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  hero.querySelector('#hero-stop').onclick = function () {
    this.disabled = true;
    timerStop(entry).catch(timerOperationError);
  };
  hero.querySelector('#hero-open').onclick = function () {
    timerState.selectedId = entry.id;
    renderTimerList();
    renderTimerDetail();
  };
}

function renderTimerList() {
  if (document.getElementById('entry-timer-widget')) return;
  var list = document.getElementById('timer-list');
  var empty = document.getElementById('timer-empty');
  var search = String(timerState.query || '').toLowerCase().trim();
  var now = Date.now();

  var games = timerState.entries.filter(function (entry) {
    if (entry.type !== 'game' || entry.completionStatus === 'completed') return false;
    if (search) return String(entry.title || '').toLowerCase().indexOf(search) !== -1;
    if (timerState.filter === 'tracked') return timerIsTracked(entry);
    if (timerState.filter === 'all') return true;
    // Default 'active': show Currently Playing + any live running timer (hide dropped games!)
    return entry.completionStatus === 'playing' || timerIsRunning(timerState.timers[entry.id], now);
  }).sort(function (a, b) {
    var at = timerState.timers[a.id], bt = timerState.timers[b.id];
    var ar = timerIsRunning(at, now) ? 0 : (a.completionStatus === 'playing' ? 1 : 2);
    var br = timerIsRunning(bt, now) ? 0 : (b.completionStatus === 'playing' ? 1 : 2);
    return ar - br || String(a.title).localeCompare(String(b.title));
  });

  list.innerHTML = '';
  games.forEach(function (entry) {
    var data = timerState.timers[entry.id] || timerData(null, entry);
    var running = timerIsRunning(data, now);
    var lastSess = data.sessions.length ? data.sessions.reduce(function (m, s) { return Math.max(m, Number(s.e) || 0); }, 0) : 0;
    var card = document.createElement('div');
    card.className = 'timer-list-card' + (running ? ' running' : '') + (entry.id === timerState.selectedId ? ' selected' : '');
    card.dataset.id = entry.id;
    card.setAttribute('role', 'button');
    card.tabIndex = 0;

    var poster = AppUtils.getPosterUrl(entry.poster, 154);
    var statusTag = entry.completionStatus && entry.completionStatus !== 'playing'
      ? '<span class="timer-status-tag">' + AppUtils.esc(entry.completionStatus) + '</span>' : '';
    var lastText = running ? '<span class="timer-live-dot"></span> Live' : (lastSess ? 'Last ' + timerRelativeDay(lastSess) : (data.sessions.length ? '' : 'Not started'));

    card.innerHTML =
      '<div class="timer-list-art">' + (poster ? '<img src="' + AppUtils.esc(poster) + '" alt="" loading="lazy">' : '🎮') + '</div>' +
      '<div class="timer-list-info">' +
        '<div class="timer-list-title-row"><span class="timer-list-title">' + AppUtils.esc(entry.title) + '</span>' + statusTag + '</div>' +
        '<div class="timer-list-meta">' +
          '<span class="timer-list-time" data-id="' + AppUtils.esc(entry.id) + '">' + timerFormat(timerElapsed(data, now)) + '</span>' +
          (lastText ? '<span>· ' + lastText + '</span>' : '') +
        '</div>' +
      '</div>' +
      '<button type="button" class="timer-quick-btn' + (running ? ' is-running' : '') + '" data-quick="' + AppUtils.esc(entry.id) + '" aria-label="' + (running ? 'Stop timer for ' : 'Start timer for ') + AppUtils.esc(entry.title) + '">' + (running ? '■' : '▶') + '</button>';

    card.addEventListener('click', function (ev) {
      if (ev.target.closest('[data-quick]')) return;
      timerState.selectedId = entry.id;
      renderTimerList();
      renderTimerDetail();
    });
    card.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        if (ev.target.closest('[data-quick]')) return;
        ev.preventDefault();
        timerState.selectedId = entry.id;
        renderTimerList();
        renderTimerDetail();
      }
    });
    card.querySelector('[data-quick]').addEventListener('click', function (ev) {
      ev.stopPropagation();
      timerState.selectedId = entry.id;
      if (running) timerStop(entry).catch(timerOperationError);
      else timerStartFlow(entry).catch(timerOperationError);
    });
    list.appendChild(card);
  });

  var hasAny = timerState.entries.some(function (entry) { return entry.type === 'game' && entry.completionStatus !== 'completed'; });
  empty.hidden = games.length > 0;
  empty.textContent = !hasAny
    ? 'No active games yet. Search below to add a game from IGDB and start tracking.'
    : (search ? 'No matching games in your backlog. Search IGDB below to add one.' : 'No games in this view yet. Try "All backlog" or search above.');
  renderIGDBOffer(search, games.length);
}

function renderIGDBOffer(query, count) {
  var box = document.getElementById('timer-igdb');
  if (!box) return;
  if (!query || count) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  box.innerHTML = '<button type="button" class="btn btn-ghost" id="timer-igdb-search">Search IGDB for “' + AppUtils.esc(query) + '”</button>';
  box.querySelector('#timer-igdb-search').onclick = function () { timerSearchIGDB(query); };
}

function setBackdrop(open) {
  var bd = document.getElementById('timer-backdrop');
  if (!bd) return;
  var isMobile = window.matchMedia('(max-width:899px)').matches;
  bd.hidden = !(open && isMobile);
}

function renderTimerDetail() {
  var embedded = document.getElementById('entry-timer-widget');
  var panel = embedded || document.getElementById('timer-detail');
  var content = document.getElementById('timer-detail-content');
  var entry = timerEntry(timerState.selectedId);
  if (!entry) {
    if (embedded) panel.hidden = true;
    content.innerHTML = '<div class="timer-empty">Select a game to track time or adjust sessions.</div>';
    panel.classList.remove('is-open');
    setBackdrop(false);
    return;
  }
  var data = timerState.timers[entry.id] || timerData(null, entry);
  var now = Date.now();
  var running = timerIsRunning(data, now);
  if (embedded) {
    var hasTimer = data.startedAt != null || data.sessions.length > 0;
    panel.hidden = !hasTimer;
    var openTimerLink = document.getElementById('btn-open-timer');
    if (openTimerLink) openTimerLink.hidden = hasTimer;
    if (!hasTimer) {
      panel.classList.remove('is-open');
      return;
    }
  }
  if (embedded) panel.hidden = false;
  var total = timerElapsed(data, now);
  var sessionMs = running ? Math.min(Math.max(0, now - data.startedAt), TIMER_CAP_MS) : 0;
  var pct = Math.min(1, sessionMs / TIMER_CAP_MS);
  var poster = AppUtils.getPosterUrl(entry.poster);
  var status = entry.completionStatus || 'Playing';

  // Group sessions by day — show only latest 4 by default so page stays compact!
  var sorted = data.sessions.map(function (session, index) { return { session: session, index: index }; })
    .sort(function (a, b) { return Number(b.session.s) - Number(a.session.s); });
  var expanded = !!timerState.showAllSessions[entry.id];
  var visible = expanded ? sorted : sorted.slice(0, 4);
  var hiddenCount = Math.max(0, sorted.length - visible.length);

  var groups = [];
  var groupMap = {};
  visible.forEach(function (rec) {
    var dayKey = timerLocalDateStr(new Date(Number(rec.session.s)));
    if (!groupMap[dayKey]) {
      groupMap[dayKey] = { label: timerRelativeDay(Number(rec.session.s)), total: 0, items: [] };
      groups.push(groupMap[dayKey]);
    }
    groupMap[dayKey].total += Math.max(0, Number(rec.session.e) - Number(rec.session.s));
    groupMap[dayKey].items.push(rec);
  });

  var sessionsListHTML = groups.length ? groups.map(function (g) {
    return '<div class="timer-day-group">' +
      '<div class="timer-day-heading"><span>' + AppUtils.esc(g.label) + '</span><span>' + timerPrettyDuration(g.total) + '</span></div>' +
      '<div class="timer-sessions">' + g.items.map(function (rec) {
        var s = rec.session;
        var badges = (s.auto ? '<span class="timer-badge">Auto-stopped 4h</span>' : '') +
          (s.adj ? '<span class="timer-badge">Adjusted</span>' : '');
        return '<div class="timer-session"><div class="timer-session-copy">' +
          '<span class="timer-session-date">' + AppUtils.esc(timerTimeOfDay(Number(s.s)) + ' – ' + timerTimeOfDay(Number(s.e))) + '</span>' +
          '<span class="timer-session-duration">' + AppUtils.esc(timerPrettyDuration(Number(s.e) - Number(s.s))) + '</span>' +
          (badges ? '<span class="timer-session-badges">' + badges + '</span>' : '') +
          '</div><div class="timer-session-actions">' +
          '<button type="button" data-edit="' + rec.index + '" aria-label="Edit session">Edit</button>' +
          '<button type="button" data-delete="' + rec.index + '" aria-label="Delete session">×</button>' +
          '</div></div>';
      }).join('') + '</div></div>';
  }).join('') : '<p class="text-sm text-muted">No saved sessions yet.</p>';

  var sessionsHTML = (expanded ? '<div class="timer-sessions-scroll">' + sessionsListHTML + '</div>' : sessionsListHTML) +
    (hiddenCount > 0 ? '<button type="button" class="timer-sessions-toggle" id="timer-toggle-sessions">Show ' + hiddenCount + ' older session' + (hiddenCount === 1 ? '' : 's') + '</button>' :
      (expanded && sorted.length > 4 ? '<button type="button" class="timer-sessions-toggle" id="timer-toggle-sessions">Show fewer</button>' : ''));

  var ringSub = running ? 'Session ' + timerFormat(sessionMs) + ' · Auto-stops at 4h' : 'Timer stopped';

  var html =
    '<div class="timer-game-head">' +
      (poster ? '<img class="timer-detail-poster" src="' + AppUtils.esc(poster) + '" alt="">' : '<div class="timer-detail-poster">🎮</div>') +
      '<div><h2 class="timer-game-name">' + AppUtils.esc(entry.title) + '</h2><p class="timer-game-status">' + AppUtils.esc(status) + '</p></div>' +
    '</div>' +
    '<div class="timer-clock-card">' +
      '<svg class="timer-ring" viewBox="0 0 100 100" aria-hidden="true"><circle class="ring-track" cx="50" cy="50" r="44"></circle><circle class="ring-value" cx="50" cy="50" r="44" style="stroke-dashoffset:' + (276.46 * (1 - pct)) + '"></circle></svg>' +
      '<div class="timer-clock-copy">' +
        '<span class="timer-clock" data-clock="' + AppUtils.esc(entry.id) + '">' + timerFormat(total) + '</span>' +
        '<span class="timer-clock-label">Total tracked</span>' +
        '<span class="timer-clock-sub" data-sub>' + ringSub + '</span>' +
      '</div>' +
    '</div>';

  if (entry.completionStatus === 'wishlist' || entry.completionStatus === 'dropped') {
    html += '<p class="timer-hint">Starting the timer moves this game to Currently Playing.</p>' +
      '<div class="timer-game-actions">' +
        '<button type="button" class="btn btn-primary" id="timer-start">▶ Start timer</button>' +
        '<button type="button" class="btn btn-ghost" id="timer-complete">✓ Complete</button>' +
      '</div>';
  } else {
    html += '<div class="timer-game-actions">' +
      (running
        ? '<button type="button" class="btn btn-danger" id="timer-stop">■ Stop &amp; save</button>'
        : '<button type="button" class="btn btn-primary" id="timer-start">▶ Start timer</button>') +
      '<button type="button" class="btn btn-ghost" id="timer-complete">✓ Complete</button>' +
      '</div>';
  }

  var hasStoredTimer = !!timerState.timers[entry.id] && (data.startedAt != null || data.sessions.length > 0);
  html +=
    '<div class="timer-quick-add-row"><span>Adjust:</span>' +
      '<button type="button" data-qadd="15">+15m</button>' +
      '<button type="button" data-qadd="30">+30m</button>' +
      '<button type="button" class="is-minus" data-qadd="-15">-15m</button>' +
      '<button type="button" class="is-minus" data-qadd="-30">-30m</button>' +
    '</div>' +
    '<div class="timer-detail-tools">' +
      '<button type="button" id="timer-add-time">Log past session</button>' +
      '<button type="button" id="timer-set-total">Adjust total</button>' +
    '</div>' +
    '<h3 class="timer-section-title">Recent Sessions (' + data.sessions.length + ')</h3>' +
    sessionsHTML +
    (!embedded && hasStoredTimer ? '<button type="button" class="timer-remove-btn" id="timer-remove-game">Remove from tracker</button>' : '');

  content.innerHTML = html;
  panel.classList.add('is-open');
  if (!embedded) setBackdrop(true);

  var startButton = content.querySelector('#timer-start');
  if (startButton) startButton.onclick = function () {
    var needsMove = entry.completionStatus === 'wishlist' || entry.completionStatus === 'dropped';
    if (!needsMove) startButton.disabled = true;
    timerStartFlow(entry).catch(timerOperationError);
  };
  var stopButton = content.querySelector('#timer-stop');
  if (stopButton) stopButton.onclick = function () { stopButton.disabled = true; timerStop(entry).catch(timerOperationError); };
  var completeButton = content.querySelector('#timer-complete');
  if (completeButton) completeButton.onclick = function () { completeButton.disabled = true; timerComplete(entry); };
  content.querySelectorAll('[data-qadd]').forEach(function (btn) {
    btn.onclick = function () { timerQuickAdjust(entry, Number(btn.dataset.qadd)); };
  });
  var toggleBtn = content.querySelector('#timer-toggle-sessions');
  if (toggleBtn) toggleBtn.onclick = function () {
    timerState.showAllSessions[entry.id] = !timerState.showAllSessions[entry.id];
    renderTimerDetail();
  };
  var removeBtn = content.querySelector('#timer-remove-game');
  if (removeBtn) removeBtn.onclick = function () { timerRemoveFromTracker(entry); };
  content.querySelectorAll('[data-edit]').forEach(function (button) {
    button.onclick = function () { timerEditSession(entry, Number(button.dataset.edit)); };
  });
  content.querySelectorAll('[data-delete]').forEach(function (button) {
    button.onclick = function () { timerDeleteSession(entry, Number(button.dataset.delete)); };
  });
  content.querySelector('#timer-add-time').onclick = function () { timerAddSession(entry); };
  content.querySelector('#timer-set-total').onclick = function () { timerSetTotal(entry); };
}

function timerTick() {
  if (document.hidden) return;
  var embedded = !!document.getElementById('entry-timer-widget');
  var now = Date.now();
  var active = timerState.entries.filter(function (entry) {
    return timerIsRunning(timerState.timers[entry.id], now);
  });
  var newlyCapped = false;
  var listNodes = document.querySelectorAll('.timer-list-time');
  var timeMap = {};
  for (var i = 0; i < listNodes.length; i++) timeMap[listNodes[i].dataset.id] = listNodes[i];

  timerState.entries.forEach(function (entry) {
    var data = timerState.timers[entry.id];
    if (data && !data.completed && data.startedAt != null && now - data.startedAt >= TIMER_CAP_MS && !timerState.cappedPainted[entry.id]) {
      timerState.cappedPainted[entry.id] = true;
      newlyCapped = true;
    }
    var node = timeMap[entry.id];
    if (node && data && timerIsRunning(data, now)) {
      node.textContent = timerFormat(timerElapsed(data, now));
    }
  });
  if (newlyCapped) {
    renderTimerHero();
    renderTimerList();
    renderTimerDetail();
  }
  var current = timerEntry(timerState.selectedId);
  if (current) {
    var clock = document.querySelector('[data-clock="' + current.id + '"]');
    if (clock) {
      var data = timerState.timers[current.id] || timerData(null, current);
      var live = timerIsRunning(data, now);
      if (live) {
        var sMs = now - data.startedAt;
        clock.textContent = timerFormat(timerElapsed(data, now));
        var ring = document.querySelector('.timer-ring .ring-value');
        if (ring) ring.style.strokeDashoffset = String(276.46 * (1 - Math.min(1, sMs / TIMER_CAP_MS)));
        var sub = document.querySelector('[data-sub]');
        if (sub) sub.textContent = 'Session ' + timerFormat(sMs) + ' · Auto-stops at 4h';
      }
    }
  }
  if (!embedded && active.length) {
    var heroClock = document.getElementById('hero-clock');
    var heroSub = document.getElementById('hero-sub');
    var activeEntry = (current && timerIsRunning(timerState.timers[current.id], now)) ? current : active[0];
    var ad = timerState.timers[activeEntry.id];
    var asMs = Math.min(Math.max(0, now - ad.startedAt), TIMER_CAP_MS);
    if (heroClock) heroClock.textContent = timerFormat(asMs);
    if (heroSub) heroSub.textContent = 'Total ' + timerPrettyDuration(timerElapsed(ad, now)) + ' · Auto-stops at 4h';
    document.title = timerFormat(asMs) + ' — ' + activeEntry.title + ' · Playlog';
  } else if (!embedded) {
    document.title = 'Playtime Tracker — Playlog';
  }
}

function timerOperationError(err) {
  console.error('Timer operation failed.', err);
  AppUtils.showToast('Could not save timer. Check your connection.');
  renderTimerHero();
  renderTimerDetail();
}

function timerShowDialog(title, body, saveText, onSave) {
  var overlay = document.createElement('div');
  overlay.className = 'modal-overlay open timer-dialog';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.innerHTML = '<div class="modal-box"><p class="modal-title">' + AppUtils.esc(title) + '</p>' + body +
    '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button><button type="button" class="btn btn-primary" data-save>' + AppUtils.esc(saveText) + '</button></div></div>';
  document.body.appendChild(overlay);
  var close = function () { document.removeEventListener('keydown', onEsc); overlay.remove(); };
  var onEsc = function (e) { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onEsc);
  overlay.querySelector('[data-cancel]').onclick = close;
  overlay.addEventListener('click', function (event) { if (event.target === overlay) close(); });

  var pv = overlay.querySelector('[data-preview]'), pin = overlay.querySelector('#timer-manual-minutes, #timer-total-minutes');
  if (pv && pin) {
    var showPv = function () {
      var m = timerParseMinutes(pin.value);
      pv.textContent = isFinite(m) ? '= ' + timerPrettyDuration(Math.round(m) * 60000) : 'Try 100m, 1h 40m, 1.5h or 1:40';
    };
    pin.addEventListener('input', showPv);
    showPv();
  }
  overlay.querySelector('[data-save]').onclick = function () {
    var button = this;
    var result = onSave(overlay);
    if (result === false) return;
    if (result && typeof result.then === 'function') {
      button.disabled = true;
      result.then(close).catch(function (err) {
        button.disabled = false;
        if (err && err.message === 'Total cannot be less than the time on the running timer.') AppUtils.showToast(err.message);
        else timerOperationError(err);
      });
    } else close();
  };
  return overlay;
}

function timerEditSession(entry, index) {
  var current = (timerState.timers[entry.id] || timerData(null, entry)).sessions[index];
  if (!current) return;
  var body = '<label class="label" for="timer-edit-start">Start</label><input class="input-field" id="timer-edit-start" type="datetime-local" value="' + timerLocalInput(Number(current.s)) + '">' +
    '<label class="label" for="timer-edit-end">End</label><input class="input-field" id="timer-edit-end" type="datetime-local" value="' + timerLocalInput(Number(current.e)) + '">' +
    '<p class="timer-dialog-note">Must be at least 30 seconds and not in the future.</p>';
  timerShowDialog('Edit session', body, 'Save session', function (overlay) {
    var start = new Date(overlay.querySelector('#timer-edit-start').value).getTime();
    var end = new Date(overlay.querySelector('#timer-edit-end').value).getTime();
    if (!isFinite(start) || !isFinite(end) || end - start < TIMER_MIN_SESSION_MS || end > Date.now()) {
      AppUtils.showToast('Choose a valid past time range (30s minimum).');
      return false;
    }
    return timerMutateSessions(entry, function (sessions) {
      if (!sessions[index] || sessions[index].s !== current.s || sessions[index].e !== current.e) throw new Error('Session changed on another device.');
      sessions[index] = { s: start, e: end, auto: !!current.auto, adj: true };
      return sessions;
    });
  });
}

function timerDeleteSession(entry, index) {
  var data = timerState.timers[entry.id] || timerData(null, entry);
  var current = data.sessions[index];
  if (!current) return;
  var removed = Object.assign({}, current);
  timerMutateSessions(entry, function (sessions) {
    if (!sessions[index] || sessions[index].s !== removed.s || sessions[index].e !== removed.e) return sessions;
    sessions.splice(index, 1);
    return sessions;
  }).then(function () {
    var oldBar = document.querySelector('.timer-undo-bar');
    if (oldBar) oldBar.remove();
    var bar = document.createElement('div');
    bar.className = 'undo-bar timer-undo-bar';
    bar.innerHTML = '<span>Session deleted</span><button type="button" id="t-undo-btn">Undo</button>';
    document.body.appendChild(bar);
    var t = setTimeout(function () { bar.remove(); }, 5000);
    bar.querySelector('#t-undo-btn').onclick = function () {
      clearTimeout(t);
      bar.remove();
      timerMutateSessions(entry, function (sessions) {
        sessions.push(removed);
        return sessions;
      }).then(function () { AppUtils.showToast('Session restored ✓'); }).catch(timerOperationError);
    };
  }).catch(timerOperationError);
}

function timerParseMinutes(text) {
  var s = String(text || '').toLowerCase().trim().replace(/,/g, '.');
  if (!s) return NaN;
  var m = /^(\d+):(\d{1,2})$/.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  m = /^(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours))?\s*(?:(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)?)?$/.exec(s);
  if (!m || (m[1] == null && m[2] == null)) return NaN;
  return (m[1] ? Number(m[1]) * 60 : 0) + (m[2] ? Number(m[2]) : 0);
}

function timerIsTracked(entry) {
  var data = timerState.timers[entry.id];
  return !!(data && !data.completed && (data.startedAt != null || data.sessions.length));
}

function timerAddSession(entry) {
  var today = timerLocalDateStr(new Date());
  var yesterday = timerLocalDateStr(new Date(Date.now() - 86400000));
  var body =
    '<div class="timer-chip-row">' +
      '<button type="button" data-pday="' + today + '">Today</button>' +
      '<button type="button" data-pday="' + yesterday + '">Yesterday</button>' +
    '</div>' +
    '<label class="label" for="timer-manual-date">Date</label><input class="input-field" id="timer-manual-date" type="date" max="' + today + '" value="' + today + '">' +
    '<label class="label" for="timer-manual-minutes">How long?</label><input class="input-field" id="timer-manual-minutes" type="text" autocomplete="off" placeholder="e.g. 45m, 1h 30m, 1:40" value="1h">' +
    '<div class="timer-chip-row">' +
      '<button type="button" data-pdur="30m">30m</button>' +
      '<button type="button" data-pdur="1h">1h</button>' +
      '<button type="button" data-pdur="1h 30m">1.5h</button>' +
      '<button type="button" data-pdur="2h">2h</button>' +
    '</div>' +
    '<p class="timer-dialog-note" data-preview></p>';

  var ov = timerShowDialog('Log past session', body, 'Add session', function (overlay) {
    var date = overlay.querySelector('#timer-manual-date').value;
    var minutes = Math.round(timerParseMinutes(overlay.querySelector('#timer-manual-minutes').value));
    var end = date === today ? Date.now() : new Date(date + 'T21:00:00').getTime();
    var start = end - minutes * 60000;
    if (!date || !isFinite(end) || !isFinite(minutes) || minutes < 1 || start >= end || end > Date.now()) {
      AppUtils.showToast('Choose a past date and a positive duration.');
      return false;
    }
    return timerMutateSessions(entry, function (sessions) {
      sessions.push({ s: start, e: end, auto: false, adj: false });
      return sessions;
    });
  });
  ov.querySelectorAll('[data-pday]').forEach(function (b) {
    b.onclick = function () { ov.querySelector('#timer-manual-date').value = b.dataset.pday; };
  });
  ov.querySelectorAll('[data-pdur]').forEach(function (b) {
    b.onclick = function () {
      var inp = ov.querySelector('#timer-manual-minutes');
      inp.value = b.dataset.pdur;
      inp.dispatchEvent(new Event('input'));
    };
  });
}

function timerSetTotal(entry) {
  var current = timerState.timers[entry.id] || timerData(null, entry);
  var total = timerElapsed(current, Date.now());
  var body = '<label class="label" for="timer-total-minutes">Total time</label><input class="input-field" id="timer-total-minutes" type="text" autocomplete="off" placeholder="e.g. 100m, 1h 40m, 1:40" value="' + Math.floor(total / 60000) + 'm"><p class="timer-dialog-note" data-preview></p>' +
    '<p class="timer-dialog-note">Adjusts saved sessions to match while keeping any live timer running.</p>';
  timerShowDialog('Set total tracked time', body, 'Set total', function (overlay) {
    var minutes = Math.round(timerParseMinutes(overlay.querySelector('#timer-total-minutes').value));
    if (!isFinite(minutes) || minutes < 0) {
      AppUtils.showToast('Enter a time like 100m or 1h 40m.');
      return false;
    }
    return timerMutateSessions(entry, function (sessions, latest) {
      var now = Date.now();
      var runningMs = timerIsRunning(latest, now) ? Math.min(Math.max(0, now - latest.startedAt), TIMER_CAP_MS) : 0;
      var target = minutes * 60000 - runningMs;
      if (target < 0) throw new Error('Total cannot be less than the time on the running timer.');
      var totalSaved = sessions.reduce(function (sum, session) { return sum + Math.max(0, session.e - session.s); }, 0);
      var remaining = target, adjusted = [], cut = target < totalSaved;
      sessions.sort(function (a, b) { return a.s - b.s; }).some(function (session) {
        var duration = Math.max(0, session.e - session.s);
        if (remaining <= 0) return true;
        if (duration <= remaining) { adjusted.push(session); remaining -= duration; return false; }
        adjusted.push({ s: session.s, e: session.s + remaining, auto: !!session.auto, adj: true });
        remaining = 0;
        return true;
      });
      if (remaining > 0) {
        var end = Date.now();
        adjusted.push({ s: end - remaining, e: end, auto: false, adj: true });
      } else if (cut && adjusted.length) {
        adjusted[adjusted.length - 1].adj = true;
      }
      return adjusted;
    });
  });
}

// Archives sessions instead of deleting — preserves real session history & decimal hours!
function timerComplete(entry) {
  if (timerCompleting[entry.id]) return;
  timerCompleting[entry.id] = true;
  var entrySaved = false;
  timerStop(entry, true).then(function () {
    var current = timerState.timers[entry.id] || timerData(null, entry);
    var totalHours = (timerElapsed(current, Date.now()) / 3600000) + (Number(entry.playtime) || 0);
    var roundedHours = Math.round(totalHours * 10) / 10;
    return AppFlow.ask(Object.assign({}, entry, { playtime: roundedHours || null }), 'completed');
  }).then(function (details) {
    if (!details) { timerCompleting[entry.id] = false; renderTimerDetail(); return; }
    return AppDB.getOrCreatePlaylist(timerState.uid, 'Completed Games', 'game').then(function (playlistId) {
      var update = Object.assign({}, details, { playlistId: playlistId });
      return AppDB.updateEntry(timerState.uid, entry.id, update).then(function () {
        entrySaved = true;
        var updatedEntry = Object.assign({}, entry, update);
        var idx = -1;
        timerState.libraryEntries.some(function (item, i) { if (item.id === entry.id) { idx = i; return true; } return false; });
        if (idx >= 0) timerState.libraryEntries[idx] = updatedEntry;
        else timerState.libraryEntries.push(updatedEntry);
        timerState.entries = timerState.entries.filter(function (item) { return item.id !== entry.id; });
        timerState.selectedId = window.matchMedia('(min-width:900px)').matches && timerState.entries.length ? timerState.entries[0].id : null;
      });
    }).then(function () {
      var existing = timerState.timers[entry.id];
      if (!existing || (!existing.sessions.length && existing.startedAt == null)) return;
      var archived = Object.assign({}, existing, { completed: true, archivedAt: Date.now(), startedAt: null });
      return timerRef(entry.id).set(archived, { merge: false }).then(function () {
        timerState.timers[entry.id] = archived;
      });
    }).then(function () {
      return timerSaveActiveSummary(timerState.uid, timerState.timers);
    }).then(function () {
      renderTimerHero();
      renderTimerList();
      renderTimerDetail();
      AppUtils.showToast('Game completed & sessions archived ✓');
      timerCompleting[entry.id] = false;
    });
  }).catch(function (err) {
    timerCompleting[entry.id] = false;
    console.error('Could not complete game.', err);
    AppUtils.showToast(entrySaved ? 'Game completed, but session archive failed.' : 'Could not complete this game. Your timer is saved.');
    renderTimerHero();
    renderTimerDetail();
  });
}

function timerNormalize(title) {
  return String(title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function timerDuplicate(result) {
  var normalized = timerNormalize(result.title);
  var matches = timerState.libraryEntries.filter(function (entry) {
    return entry.type === 'game' &&
      ((result.igdbId && entry.igdbId && String(result.igdbId) === String(entry.igdbId)) ||
        (normalized && timerNormalize(entry.title) === normalized));
  });
  return matches.filter(function (entry) { return entry.completionStatus === 'completed'; })[0] || matches[0] || null;
}

function timerHandleResult(result) {
  var duplicate = timerDuplicate(result);
  if (duplicate) {
    if (duplicate.completionStatus === 'completed') { AppUtils.showToast(duplicate.title + ' is already completed.'); return; }
    timerState.selectedId = duplicate.id;
    renderTimerList();
    renderTimerDetail();
    if (duplicate.completionStatus === 'playing') timerStartFlow(duplicate).catch(timerOperationError);
    else AppUtils.showToast('Already in your library. Tap ▶ to move to Currently Playing.');
    return;
  }
  var now = new Date();
  AppDB.getOrCreatePlaylist(timerState.uid, 'Currently Playing', 'game').then(function (playlistId) {
    var genres = Array.isArray(result.genres) ? result.genres : [];
    var entry = {
      playlistId: playlistId,
      title: result.title,
      type: 'game',
      poster: result.poster || null,
      releaseYear: parseInt(result.releaseYear || 0, 10) || null,
      genres: genres,
      addedAt: null,
      igdbId: result.igdbId || null,
      igdbPending: !!result.igdbPending,
      tmdbId: null,
      season: null,
      seasonName: null,
      completionStatus: 'playing',
      gameRating: null,
      playtime: null,
      category: genres[0] || null,
      review: null,
      dropReason: null,
      monthWatched: now.getMonth() + 1,
      yearWatched: now.getFullYear(),
      rating: null,
      runtime: 0
    };
    return AppDB.addEntry(timerState.uid, entry).then(function (ref) {
      entry.id = ref.id;
      timerState.entries.push(entry);
      timerState.libraryEntries.push(entry);
      timerState.selectedId = entry.id;
      return timerStartFlow(entry).catch(function () {
        AppUtils.showToast('Game added, but timer could not start.');
        renderTimerList();
        renderTimerDetail();
      });
    });
  }).catch(function () {
    AppUtils.showToast('Could not add this game. Check your connection.');
  });
}

function timerSearchIGDB(query) {
  var box = document.getElementById('timer-igdb');
  box.innerHTML = '<p class="text-sm text-muted">Searching IGDB…</p>';
  box.hidden = false;
  AppIGDB.searchGames(query).then(function (results) {
    box.innerHTML = '';
    if (!results.length) box.innerHTML = '<p class="text-sm text-muted">No IGDB results. Add it manually instead.</p>';
    results.forEach(function (result) {
      var button = document.createElement('button');
      var poster = AppUtils.getPosterUrl(result.poster, 154);
      button.innerHTML = (poster ? '<img src="' + AppUtils.esc(poster) + '" alt="">' : '<span class="timer-list-art">🎮</span>') +
        '<span><b>' + AppUtils.esc(result.title) + '</b>' + (result.releaseYear ? '<br><span class="text-sm text-muted">' + AppUtils.esc(result.releaseYear) + '</span>' : '') + '</span>';
      button.onclick = function () { timerHandleResult(result); };
      box.appendChild(button);
    });
    var manual = document.createElement('button');
    manual.className = 'btn btn-ghost';
    manual.textContent = 'Add manually instead';
    manual.onclick = timerManualAdd;
    box.appendChild(manual);
  }).catch(function (err) {
    AppUtils.showToast(err.message || 'IGDB search failed.');
    box.innerHTML = '<button type="button" class="btn btn-ghost" id="timer-manual-fallback">Add manually</button>';
    box.querySelector('#timer-manual-fallback').onclick = timerManualAdd;
  });
}

function timerManualAdd() {
  var body = '<label class="label" for="timer-manual-title">Game title</label><input class="input-field" id="timer-manual-title" type="text" maxlength="120" autocomplete="off">' +
    '<p class="timer-dialog-note">Adds to Currently Playing and starts tracking.</p>';
  var overlay = timerShowDialog('Add game manually', body, 'Add and start', function (dialog) {
    var title = dialog.querySelector('#timer-manual-title').value.trim();
    if (!title) { AppUtils.showToast('Enter a game name.'); dialog.querySelector('#timer-manual-title').focus(); return false; }
    timerHandleResult({ type: 'game', title: title, poster: null, releaseYear: '', genres: [], igdbId: null, igdbPending: true });
    return true;
  });
  overlay.querySelector('#timer-manual-title').focus();
}

function setupWakeLock() {
  var btn = document.getElementById('timer-wake');
  if (!btn || !('wakeLock' in navigator)) return;
  btn.hidden = false;
  btn.onclick = function () {
    if (timerState.wakeLock) {
      timerState.wakeLock.release().catch(function () {});
      timerState.wakeLock = null;
      btn.setAttribute('aria-pressed', 'false');
      AppUtils.showToast('Screen wake lock off');
      return;
    }
    navigator.wakeLock.request('screen').then(function (lock) {
      timerState.wakeLock = lock;
      btn.setAttribute('aria-pressed', 'true');
      AppUtils.showToast('Keeping screen awake ✓');
      lock.addEventListener('release', function () {
        timerState.wakeLock = null;
        btn.setAttribute('aria-pressed', 'false');
      });
    }).catch(function () {
      AppUtils.showToast('Screen wake lock unavailable.');
    });
  };
}

function timerInit(user) {
  timerState.uid = user.uid;
  if (document.getElementById('entry-timer-widget')) {
    var entryId = timerParams.get('id');
    window.addEventListener('playlog:entry-rendered', renderTimerDetail);
    AppDB.getAllEntries(user.uid).then(function (entries) {
      var entry = entries.filter(function (item) { return item.id === entryId && item.type === 'game'; })[0];
      if (!entry) return;
      timerState.libraryEntries = [entry];
      timerState.entries = [entry];
      timerState.selectedId = entry.id;
      return timerRefresh();
    }).catch(function () {
      AppUtils.showToast('Could not load this game timer.');
    });
    setInterval(timerTick, 1000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) timerRefresh().catch(function () {}); });
    window.addEventListener('pageshow', function () { timerRefresh().catch(function () {}); });
    return;
  }

  document.getElementById('brand-bar').onclick = function () { window.location.href = '/home.html'; };
  document.getElementById('timer-back').onclick = function () {
    if (document.referrer && document.referrer.indexOf(window.location.origin) === 0 && window.history.length > 1) window.history.back();
    else window.location.href = '/account.html';
  };
  var closeSheet = function () {
    timerState.selectedId = null;
    renderTimerList();
    renderTimerDetail();
  };
  document.getElementById('timer-detail-close').onclick = closeSheet;
  document.getElementById('timer-backdrop').onclick = closeSheet;

  document.getElementById('timer-search').addEventListener('input', function () {
    timerState.query = this.value;
    renderTimerList();
  });
  document.getElementById('timer-filter-pills').addEventListener('click', function (ev) {
    var b = ev.target.closest('.chip'); if (!b) return;
    this.querySelectorAll('.chip').forEach(function (x) { x.classList.remove('selected'); });
    b.classList.add('selected');
    timerState.filter = b.dataset.tf;
    renderTimerList();
  });
  document.addEventListener('keydown', function (ev) {
    var tag = (ev.target && ev.target.tagName) || '';
    if (ev.key === 'Escape' && !document.querySelector('.modal-overlay.open')) {
      if (window.matchMedia('(max-width:899px)').matches && timerState.selectedId) closeSheet();
      return;
    }
    if (ev.code === 'Space' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(tag) && !document.querySelector('.modal-overlay.open')) {
      var target = timerEntry(timerState.selectedId);
      if (target) {
        ev.preventDefault();
        if (timerIsRunning(timerState.timers[target.id], Date.now())) timerStop(target).catch(timerOperationError);
        else timerStartFlow(target).catch(timerOperationError);
      }
    }
  });
  setupWakeLock();

  Promise.all([AppDB.getAllEntries(user.uid), timerRefresh()]).then(function (results) {
    timerState.libraryEntries = results[0].filter(function (entry) { return entry.type === 'game'; });
    timerState.entries = timerState.libraryEntries.filter(function (entry) { return entry.completionStatus !== 'completed'; });
    var requested = timerParams.get('game');
    var runningFirst = timerState.entries.filter(function (entry) { return timerIsRunning(timerState.timers[entry.id], Date.now()); })[0];
    timerState.selectedId = (requested && timerEntry(requested)) ? requested :
      (runningFirst ? runningFirst.id : (window.matchMedia('(min-width:900px)').matches && timerState.entries[0] ? timerState.entries[0].id : null));
    renderTimerHero();
    renderTimerList();
    renderTimerDetail();
    if (requested && history.replaceState) history.replaceState(null, '', '/timer.html');
    if (requested && timerParams.get('start') === '1') {
      var entry = timerEntry(requested);
      if (entry && entry.completionStatus === 'playing') timerStartFlow(entry).catch(timerOperationError);
    }
  }).catch(function () {
    AppUtils.showToast('Could not load games. Check your connection.');
  });
  setInterval(timerTick, 1000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      timerRefresh().catch(function () {});
    }
  });
  window.addEventListener('pageshow', function () { timerRefresh().catch(function () {}); });
}

AppAuth.requireAuth(timerInit);
