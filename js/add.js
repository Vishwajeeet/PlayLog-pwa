// Add entry flow — movies, series, games
var state = {
  type: 'movie',
  selectedResult: null,
  selectedSeason: null,
  playlistId: null,
  playlistName: null,
  markWatchedEntryId: new URLSearchParams(window.location.search).get('markWatchedEntryId'),
  markWatchedEntry: null,
  uid: null,
  selectedMonth: null,
  selectedYear: null,
  selectedRating: null,
  selectedGameRating: null,
  selectedStatus: null,
  selectedCategory: null,
  searchToken: 0,
  lastQuery: ''
};

state.playlistId = new URLSearchParams(window.location.search).get('playlistId');
var forcedTypeParam = new URLSearchParams(window.location.search).get('type');
if (!state.playlistId && !forcedTypeParam) window.location.href = '/home.html';

AppAuth.requireAuth(function (user) {
  state.uid = user.uid;
  state.existingEntries = [];
  Promise.all([AppDB.getAllEntries(user.uid), AppDB.getPlaylists(user.uid)]).then(function (results) {
    state.existingEntries = results[0];
    state.existingPlaylists = results[1];
    initPage();
  }).catch(function (err) {
    console.error('Could not load existing entries for duplicate checks.', err);
    AppUtils.showToast('Could not load your existing entries.');
  });
});

function findDuplicate(r, seasonNum) {
  return state.existingEntries.filter(function (e) {
    if (r.type === 'game') {
      var title = String(r.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (e.type !== 'game') return false;
      if (r.igdbId && e.igdbId != null) return e.igdbId === r.igdbId;
      if (r.rawgId && e.rawgId != null) return e.rawgId === r.rawgId;
      return !!title &&
        String(e.title || '').toLowerCase().replace(/[^a-z0-9]/g, '') === title;
    }
    if (r.type === 'series') return e.type === 'series' && e.tmdbId === r.tmdbId && e.season === seasonNum;
    return e.type === 'movie' && e.tmdbId === r.tmdbId;
  })[0] || null;
}

function duplicatePlaylistName(entry) {
  var playlist = (state.existingPlaylists || []).filter(function (p) { return p.id === entry.playlistId; })[0];
  return playlist ? playlist.name : 'a playlist';
}

function handleDuplicate(entry, title) {
  if (!entry) return false;
  if (entry.type === 'game') {
    AppUtils.showToast('Already added in ' + duplicatePlaylistName(entry) + '.');
    return true;
  }
  if (entry.completionStatus === 'wishlist') {
    AppUtils.showToast('Already in your Watchlist — open it to mark as watched.');
    return true;
  }
  AppFlow.rewatch(title, entry.yearWatched).then(function (answer) {
    if (answer !== 'yes') return;
    AppDB.updateEntry(state.uid, entry.id, { rewatchCount: (Number(entry.rewatchCount) || 0) + 1 }).then(function () {
      sessionStorage.setItem('pl-back', '/home.html');
      window.location.replace('/playlist.html?id=' + encodeURIComponent(entry.playlistId));
    }).catch(function (err) {
      console.error('Could not update rewatch count.', err);
      AppUtils.showToast('Failed. Try again.');
    });
  });
  return true;
}

function initPage() {
  var forcedType = new URLSearchParams(window.location.search).get('type');

  // Apply the tab visibility synchronously (no promise/microtask delay) when
  // we already know the type from the URL, so there's no flash of the wrong
  // (Movie) tab before switching to Game.
  if (forcedType) {
    document.querySelectorAll('.media-tab').forEach(function (btn) {
      var isGameTab = btn.dataset.type === 'game';
      btn.style.display = (forcedType === 'game') === isGameTab ? '' : 'none';
    });
    var tabsWrapSync = document.querySelector('.media-type-tabs');
    if (tabsWrapSync) tabsWrapSync.style.display = forcedType === 'game' ? 'none' : 'flex';
  }

  var typePromise = forcedType
    ? Promise.resolve(forcedType)
    : db.collection('users').doc(state.uid)
      .collection('playlists').doc(state.playlistId)
      .get().then(function (doc) { return (doc.exists && doc.data().type) || 'media'; });

  typePromise.then(function (playlistType) {
    state.type = playlistType === 'game' ? 'game' : 'movie';
    document.getElementById('step1-heading').textContent = state.type === 'game' ? 'What did you play?' : 'What did you watch?';

    document.querySelectorAll('.media-tab').forEach(function (btn) {
      var isGameTab = btn.dataset.type === 'game';
      btn.style.display = (playlistType === 'game') === isGameTab ? '' : 'none';
      btn.classList.toggle('active', btn.dataset.type === state.type);
    });

    // Games only ever offer one tab (Game) — no point showing a tab bar
    // to switch between options that don't exist. Hide it entirely.
    var tabsWrap = document.querySelector('.media-type-tabs');
    if (tabsWrap) tabsWrap.style.display = playlistType === 'game' ? 'none' : 'flex';
    setupPlaylistChip();
    if (window.setupMediaImport) window.setupMediaImport(state);
    if (state.markWatchedEntryId) loadMarkWatchedEntry();
  });

  buildYearSelect('year-select', 'selectedYear');
  buildYearSelect('game-year-select', 'gameYear');
  buildMonthChips('month-chips', 'selectedMonth', 'selectedYear');
  buildMonthChips('game-month-chips', 'gameMonth', 'gameYear');
  buildEmojiRow();
  buildNumberRatingRow();
  setupSearch();
  setupMediaTabs();
  setupBackButtons();
  setupCompletionButtons();
}

function setupPlaylistChip() {
  if (state.type === 'game') return;
  var chip = document.getElementById('pl-chip'), pls = [];
  function label() {
    var p = pls.filter(function (x) { return x.id === state.playlistId; })[0];
    state.playlistName = p ? p.name : null;
    chip.textContent = (p ? 'Adding to: ' + p.name : 'Choose a playlist') + ' ▾';
    updateMediaWishlistFields();
  }
  function pick(id) {
    state.playlistId = id;
    if (id) try { localStorage.setItem('pl-last-playlist', id); } catch (e) { }
    label(); checkCanAdd();
  }
  AppDB.getPlaylists(state.uid).then(function (all) {
    pls = all.filter(function (p) {
      return (p.type || 'media') !== 'game' &&
        (!state.markWatchedEntryId || p.name !== 'Watchlist');
    });
    if (!pls.some(function (x) { return x.id === state.playlistId; })) {
      var last = localStorage.getItem('pl-last-playlist');
      var f = pls.filter(function (x) { return x.id === last; })[0] || pls[0];
      state.playlistId = f ? f.id : null;
    }
    if (state.markWatchedEntryId) {
      var picker = document.getElementById('mark-watched-playlist-wrap');
      picker.appendChild(chip);
      picker.style.display = 'block';
      document.getElementById('btn-import-media').style.display = 'none';
    }
    chip.style.display = 'inline-flex'; label();
  }).catch(function (err) {
    console.error(err);
    AppUtils.showToast('Could not load playlists. Try again.');
  });
  chip.onclick = function () {
    var ov = document.createElement('div');
    ov.className = 'modal-overlay open';
    ov.innerHTML = '<div class="modal-box"><p class="modal-title">Add to playlist</p><div id="pk-list" style="max-height:280px;overflow-y:auto"></div>' +
      '<div style="display:flex;gap:8px;margin-top:12px"><input id="pk-new" class="input-field" placeholder="New playlist name" maxlength="40">' +
      '<button class="btn btn-primary" id="pk-mk" style="width:auto;white-space:nowrap">+ Create</button></div></div>';
    var list = ov.querySelector('#pk-list');
    pls.forEach(function (p) {
      var b = document.createElement('button');
      b.className = 'playlist-list-item';
      b.textContent = (p.id === state.playlistId ? '✓ ' : '') + p.name;
      b.onclick = function () { pick(p.id); ov.remove(); };
      list.appendChild(b);
    });
    ov.querySelector('#pk-mk').onclick = function () {
      var n = ov.querySelector('#pk-new').value.trim();
      if (!n) return;
      this.disabled = true;
      AppDB.createPlaylist(state.uid, n, 'media').then(function (r) {
        pls.push({ id: r.id, name: n }); pick(r.id); ov.remove();
      }).catch(function () { AppUtils.showToast('Failed. Try again.'); });
    };
    ov.addEventListener('click', function (e) { if (e.target === ov) ov.remove(); });
    document.body.appendChild(ov);
  };
}

function setupMediaTabs() {
  document.querySelectorAll('.media-tab').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.media-tab').forEach(function (b) {
        b.classList.remove('active');
      });
      btn.classList.add('active');
      state.type = btn.dataset.type;
      var heading = document.getElementById('step1-heading');
      heading.textContent = state.type === 'game' ? 'What did you play?' : 'What did you watch?';
      clearSearch();
    });
  });
}

function showStep(n) {
  document.querySelectorAll('.step').forEach(function (s) {
    s.classList.remove('active');
  });
  document.getElementById('step-' + n).classList.add('active');
}

function buildYearSelect(elId, stateKey) {
  var select = document.getElementById(elId);
  if (!select) return;
  select.innerHTML = '';
  var currentYear = new Date().getFullYear();
  for (var y = currentYear; y >= 1950; y--) {
    var opt = document.createElement('option');
    opt.value = y;
    opt.textContent = y;
    select.appendChild(opt);
  }
  state[stateKey] = currentYear;
  select.value = currentYear;
  select.addEventListener('change', function () {
    state[stateKey] = parseInt(this.value);
    if (elId === 'year-select') {
      state.selectedMonth = null;
      buildMonthChips('month-chips', 'selectedMonth', 'selectedYear');
    }
    if (elId === 'game-year-select') {
      state.gameMonth = null;
      buildMonthChips('game-month-chips', 'gameMonth', 'gameYear');
    }
    checkCanAdd();
  });
}

function buildMonthChips(containerId, monthKey, yearKey) {
  var container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = '';
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var now = new Date();
  var currentMonth = now.getMonth() + 1;
  var currentYear = now.getFullYear();

  months.forEach(function (m, i) {
    var btn = document.createElement('button');
    var monthNum = i + 1;
    btn.className = 'month-chip';
    btn.textContent = m;
    btn.dataset.month = monthNum;
    var isFuture = state[yearKey] === currentYear && monthNum > currentMonth;
    if (isFuture) {
      btn.classList.add('chip-disabled');
    } else {
      btn.addEventListener('click', function () {
        container.querySelectorAll('.month-chip').forEach(function (c) {
          c.classList.remove('selected');
        });
        btn.classList.add('selected');
        state[monthKey] = monthNum;
        checkCanAdd();
      });
    }
    container.appendChild(btn);
  });
}

function buildEmojiRow() {
  var row = document.getElementById('emoji-row');
  row.innerHTML = '';
  var emojis = ['😭', '🙁', '😐', '😊', '🤩'];
  emojis.forEach(function (emoji, i) {
    var btn = document.createElement('button');
    btn.className = 'emoji-btn';
    btn.textContent = emoji;
    btn.addEventListener('click', function () {
      AppUtils.hapticRating();
      row.querySelectorAll('.emoji-btn').forEach(function (b) { b.classList.remove('selected'); });
      btn.classList.add('selected');
      state.selectedRating = i + 1;
      checkCanAdd();
    });
    row.appendChild(btn);
  });
  if (window.PlaylogTrialUX) {
    PlaylogTrialUX.attachRatingDial(row, { max: 5, isEmoji: true, value: state.selectedRating, onChange: function (v) { state.selectedRating = v; checkCanAdd(); } });
  }
}

function buildNumberRatingRow() {
  var row = document.getElementById('number-rating-row');
  row.innerHTML = '';
  for (var i = 1; i <= 10; i++) {
    (function (num) {
      var btn = document.createElement('button');
      btn.className = 'num-rating-btn';
      btn.textContent = num;
      btn.addEventListener('click', function () {
        AppUtils.hapticRating();
        row.querySelectorAll('.num-rating-btn').forEach(function (b) { b.classList.remove('selected'); });
        btn.classList.add('selected');
        state.selectedGameRating = num;
        checkCanAdd();
      });
      row.appendChild(btn);
    })(i);
  }
  if (window.PlaylogTrialUX) {
    PlaylogTrialUX.attachRatingDial(row, { max: 10, isEmoji: false, value: state.selectedGameRating, onChange: function (v) { state.selectedGameRating = v; checkCanAdd(); } });
  }
}


function setupCompletionButtons() {
  document.querySelectorAll('.completion-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.completion-btn').forEach(function (b) { b.classList.remove('selected'); });
      btn.classList.add('selected');
      state.selectedStatus = btn.dataset.status;
      applyStatusFields();
      checkCanAdd();
    });
  });
}

function applyStatusFields() {
  var status = state.selectedStatus;
  var extra = document.getElementById('game-extra-fields');
  var ratingRow = document.getElementById('number-rating-row');
  var ratingDial = document.querySelector('.tx-dial-wrap[data-for="number-rating-row"]');
  var ratingLabel = (ratingDial || ratingRow).previousElementSibling;
  var reasonLabel = document.getElementById('reason-label');
  var reasonInput = document.getElementById('reason-input');

  extra.style.display = status === 'wishlist' ? 'none' : 'block';
  reasonLabel.style.display = status === 'dropped' ? 'block' : 'none';
  reasonInput.style.display = status === 'dropped' ? 'block' : 'none';
  if (status === 'wishlist') return;

  var hideRating = status === 'playing';
  ratingRow.style.display = hideRating ? 'none' : 'grid';
  if (ratingDial) ratingDial.style.display = hideRating ? 'none' : 'grid';
  if (ratingLabel) ratingLabel.style.display = hideRating ? 'none' : 'block';

  if (status === 'playing') {
    var now = new Date();
    state.gameYear = now.getFullYear();
    document.getElementById('game-year-select').value = state.gameYear;
    buildMonthChips('game-month-chips', 'gameMonth', 'gameYear');
    state.gameMonth = now.getMonth() + 1;
    var chip = document.querySelector('#game-month-chips .month-chip[data-month="' + state.gameMonth + '"]');
    if (chip) chip.classList.add('selected');
  }
}

function checkCanAdd() {
  var canAdd = false;
  if (state.type === 'game') {
    canAdd = !!state.selectedStatus && (state.selectedStatus === 'wishlist' || state.selectedStatus === 'playing' || !!state.gameMonth);
  } else if (state.playlistName === 'Watchlist') {
    canAdd = !!state.playlistId;
  } else {
    canAdd = !!(state.selectedMonth && state.selectedRating && state.playlistId);
  }
  document.getElementById('btn-add').disabled = !canAdd;
}

function updateMediaWishlistFields() {
  var isWatchlist = state.type !== 'game' && state.playlistName === 'Watchlist';
  var fields = document.getElementById('movie-series-fields');
  if (fields) fields.style.display = state.type === 'game' || isWatchlist ? 'none' : 'block';
  var btn = document.getElementById('btn-add');
  if (btn && btn.textContent !== 'Saving...') {
    btn.textContent = isWatchlist ? 'Add to Watchlist' : 'Add to Collection';
  }
  checkCanAdd();
}

function setupSearch() {
  var input = document.getElementById('search-input');
  var debouncedSearch = AppUtils.debounce(function (query) { doSearch(query); }, 300);
  input.addEventListener('input', function () {
    var query = this.value.trim();
    clearTimeout(state.searchTimer);
    state.searchToken++;
    document.getElementById('manual-game-option').style.display = 'none';
    if (query.length < 2) {
      state.lastQuery = '';
      document.getElementById('search-results').innerHTML = '';
      document.getElementById('search-status').textContent = '';
      return;
    }
    if (query === state.lastQuery) return;
    state.lastQuery = query;
    document.getElementById('search-results').innerHTML = '';
    document.getElementById('search-status').textContent = 'Searching...';
    debouncedSearch(query);
  });
}

function doSearch(query) {
  clearTimeout(state.searchTimer);
  var token = ++state.searchToken;
  var fn;
  if (state.type === 'movie') fn = AppTMDB.searchMovies.bind(AppTMDB);
  else if (state.type === 'series') fn = AppTMDB.searchSeries.bind(AppTMDB);
  else fn = AppIGDB.searchGames.bind(AppIGDB);

  if (state.type === 'game') {
    state.searchTimer = setTimeout(function () {
      if (token !== state.searchToken) return;
      document.getElementById('search-status').textContent = 'Game search is taking longer than 20 seconds.';
      showManualGameOption(query);
    }, 20000);
  }

  fn(query).then(function (results) {
    if (token !== state.searchToken) return;
    clearTimeout(state.searchTimer);
    document.getElementById('manual-game-option').style.display = 'none';
    document.getElementById('search-status').textContent = '';
    renderResults(results);
  }).catch(function (err) {
    if (token !== state.searchToken) return;
    clearTimeout(state.searchTimer);
    console.error(err);
    document.getElementById('search-status').textContent = 'Search failed. Check connection.';
    document.getElementById('search-results').innerHTML = '';
    if (state.type === 'game') showManualGameOption(query);
  });
}

function showManualGameOption(query) {
  var container = document.getElementById('manual-game-option');
  container.innerHTML = '';
  var note = document.createElement('p');
  note.className = 'text-sm text-muted';
  note.style.marginBottom = '8px';
  note.textContent = 'You can add this game manually. We’ll retry the game catalog and refresh its details when available.';
  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn btn-ghost';
  button.textContent = 'Add game manually';
  button.addEventListener('click', function () { openManualGameEntry(query); });
  container.appendChild(note);
  container.appendChild(button);
  container.style.display = 'block';
}

function readManualPoster(file) {
  return new Promise(function (resolve, reject) {
    if (!file) return resolve(null);
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      return reject(new Error('Choose a JPG, PNG, or WebP image.'));
    }
    if (file.size > 10 * 1024 * 1024) {
      return reject(new Error('Choose an image smaller than 10 MB.'));
    }
    var reader = new FileReader();
    reader.onerror = function () { reject(new Error('Could not read the selected image.')); };
    reader.onload = function () {
      var image = new Image();
      image.onerror = function () { reject(new Error('Could not open the selected image.')); };
      image.onload = function () {
        var scale = Math.min(1, 500 / image.width, 750 / image.height);
        var canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        var context = canvas.getContext('2d');
        if (!context) return reject(new Error('Image processing is not available.'));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        var quality = 0.8, poster;
        do {
          poster = canvas.toDataURL('image/jpeg', quality);
          quality -= 0.1;
        } while (poster.length > 900000 && quality >= 0.4);
        if (poster.length > 900000) return reject(new Error('This image could not be compressed enough. Choose a smaller image.'));
        resolve(poster);
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function openManualGameEntry(query) {
  var overlay = document.createElement('div');
  overlay.className = 'modal-overlay open';
  overlay.innerHTML = '<div class="modal-box" style="max-height:90vh;overflow-y:auto">' +
    '<p class="modal-title">Add game manually</p>' +
    '<label class="label" for="manual-game-title">Game name *</label>' +
    '<input id="manual-game-title" class="input-field" maxlength="120" value="' + AppUtils.esc(query) + '" style="margin-bottom:16px">' +
    '<label class="label" for="manual-game-poster">Custom poster (optional)</label>' +
    '<input id="manual-game-poster" class="input-field" type="file" accept="image/jpeg,image/png,image/webp" style="margin-bottom:12px">' +
    '<img id="manual-game-preview" alt="Poster preview" style="display:none;width:96px;height:144px;object-fit:cover;border-radius:8px;margin-bottom:16px">' +
    '<div class="modal-actions"><button class="btn btn-ghost" id="manual-game-cancel">Cancel</button>' +
    '<button class="btn btn-primary" id="manual-game-continue">Continue</button></div></div>';
  var titleInput = overlay.querySelector('#manual-game-title');
  var fileInput = overlay.querySelector('#manual-game-poster');
  var preview = overlay.querySelector('#manual-game-preview');
  var cancel = function () { overlay.remove(); };
  fileInput.addEventListener('change', function () {
    var file = fileInput.files && fileInput.files[0];
    if (!file) {
      preview.style.display = 'none';
      return;
    }
    if (preview._url) URL.revokeObjectURL(preview._url);
    preview._url = URL.createObjectURL(file);
    preview.src = preview._url;
    preview.style.display = 'block';
  });
  overlay.querySelector('#manual-game-cancel').onclick = cancel;
  overlay.addEventListener('click', function (event) { if (event.target === overlay) cancel(); });
  overlay.querySelector('#manual-game-continue').onclick = function () {
    var title = titleInput.value.trim();
    if (!title) {
      titleInput.focus();
      return AppUtils.showToast('Enter a game name.');
    }
    var button = this;
    button.disabled = true;
    readManualPoster(fileInput.files && fileInput.files[0]).then(function (poster) {
      if (preview._url) URL.revokeObjectURL(preview._url);
      overlay.remove();
      state.selectedResult = {
        type: 'game',
        title: title,
        poster: poster,
        releaseYear: '',
        genres: [],
        igdbId: null,
        igdbPending: true
      };
      state.selectedSeason = null;
      showStep3();
    }).catch(function (err) {
      button.disabled = false;
      console.error(err);
      AppUtils.showToast(err.message);
    });
  };
  document.body.appendChild(overlay);
  titleInput.focus();
}

function renderResults(results) {
  var container = document.getElementById('search-results');
  container.innerHTML = '';
  if (!results || results.length === 0) {
    container.innerHTML = '<p class="text-sm text-muted" style="padding:12px 0">No results found.</p>';
    return;
  }
  results.forEach(function (r) {
    var item = document.createElement('div');
    item.className = 'result-item';
    var posterUrl = AppUtils.getPosterUrl(r.poster);
    var typeLabel = r.type === 'movie' ? 'Movie' : r.type === 'series' ? 'Series' : 'Game';
    var duplicate = r.type !== 'series' && findDuplicate(r);
    item.innerHTML = (
      '<img class="result-thumb" src="' + (posterUrl || '') + '" alt="' + AppUtils.esc(r.title) + '" onerror="this.style.background=\'#2a2a2a\'">' +
      '<div class="result-info">' +
      '<p class="result-title">' + AppUtils.esc(r.title) + '</p>' +
      '<p class="result-meta">' + (r.releaseYear || '—') + ' · ' + typeLabel +
      (duplicate ? ' · <span style="color:var(--accent)">✓ Already added in ' + AppUtils.esc(duplicatePlaylistName(duplicate)) + '</span>' : '') + '</p>' +
      '</div>'
    );
    item.addEventListener('click', function () {
      if (duplicate && handleDuplicate(duplicate, r.title)) return;
      state.selectedResult = r;
      state.selectedSeason = null;
      state.selectedMonth = null;
      state.selectedRating = null;
      state.selectedGameRating = null;
      state.selectedStatus = null;
      state.selectedCategory = null;
      if (r.type === 'series') {
        loadSeasons(r.tmdbId);
      } else {
        showStep3();
      }
    });
    container.appendChild(item);
  });
}

function loadSeasons(tmdbId) {
  showStep(2);
  var list = document.getElementById('seasons-list');
  list.innerHTML = '<p class="text-muted text-sm" style="padding:16px 0">Loading seasons...</p>';
  AppTMDB.getSeriesSeasons(tmdbId).then(function (seasons) {
    list.innerHTML = '';
    if (!seasons || seasons.length === 0) {
      list.innerHTML = '<p class="text-muted">No seasons found.</p>';
      return;
    }
    seasons.forEach(function (s) {
      var item = document.createElement('div');
      item.className = 'result-item';
      var posterUrl = AppUtils.getPosterUrl(s.poster, 154);
      var duplicate = findDuplicate(state.selectedResult, s.seasonNumber);
      item.innerHTML = (
        '<img class="result-thumb" src="' + (posterUrl || '') + '" alt="' + AppUtils.esc(s.seasonName) + '" onerror="this.style.background=\'#2a2a2a\'">' +
        '<div class="result-info">' +
        '<p class="result-title">' + AppUtils.esc(s.seasonName) + '</p>' +
        '<p class="result-meta">' + s.episodeCount + ' episodes' + (s.airYear ? ' · ' + s.airYear : '') +
        (duplicate ? ' · <span style="color:var(--accent)">✓ Already added in ' + AppUtils.esc(duplicatePlaylistName(duplicate)) + '</span>' : '') + '</p>' +
        '</div>'
      );
      item.addEventListener('click', function () {
        if (duplicate && handleDuplicate(duplicate, state.selectedResult.title + ' · ' + s.seasonName)) return;
        state.selectedSeason = s;
        showStep3();
      });
      list.appendChild(item);
    });
  }).catch(function (err) {
    console.error(err);
    list.innerHTML = '<p class="text-muted">Failed to load seasons.</p>';
  });
}

function prefetchDetails() {
  var r = state.selectedResult, s = state.selectedSeason;
  state.pre = null;
  if (!r) return;
  if (state.markWatchedEntry) {
    state.pre = Promise.resolve([
      state.markWatchedEntry.runtime || 0,
      state.markWatchedEntry.genres || []
    ]);
  }
  else if (r.type === 'game' && r.igdbId) state.pre = AppIGDB.getGameDetails(r.igdbId).then(function (d) { return [0, d.genres, d]; });
  else if (r.type === 'movie') state.pre = AppTMDB.getMovieDetails(r.tmdbId).then(function (d) { return [d.runtime, d.genres, d]; });
  else if (s) state.pre = Promise.all([AppTMDB.getSeasonRuntime(r.tmdbId, s.seasonNumber), AppTMDB.getSeriesDetails(r.tmdbId)]).then(function (x) { return [x[0] * (s.episodeCount || 1), x[1].genres, x[1]]; });
  if (state.pre) state.pre.catch(function () { });
}

function loadMarkWatchedEntry() {
  db.collection('users').doc(state.uid).collection('entries').doc(state.markWatchedEntryId).get()
    .then(function (doc) {
      if (!doc.exists) {
        AppUtils.showToast('Watchlist entry not found.');
        window.location.replace('/home.html');
        return;
      }
      var entry = Object.assign({ id: doc.id }, doc.data());
      if (entry.type === 'game' || entry.completionStatus !== 'wishlist') {
        AppUtils.showToast('This entry is not in the Watchlist.');
        window.location.replace('/entry.html?id=' + encodeURIComponent(entry.id));
        return;
      }
      state.markWatchedEntry = entry;
      state.type = entry.type;
      state.selectedResult = {
        type: entry.type,
        tmdbId: entry.tmdbId,
        title: entry.title,
        poster: entry.poster,
        releaseYear: entry.releaseYear,
        genres: entry.genres || []
      };
      state.selectedSeason = entry.type === 'series' ? {
        seasonNumber: entry.season,
        seasonName: entry.seasonName,
        poster: entry.poster,
        airYear: entry.releaseYear
      } : null;
      showStep3();
    })
    .catch(function (err) {
      console.error(err);
      AppUtils.showToast('Failed to load Watchlist entry.');
    });
}

function showStep3() {
  prefetchDetails();
  var r = state.selectedResult;
  var s = state.selectedSeason;
  var isGame = r.type === 'game';
  document.getElementById('step-3').classList.toggle('game-entry-active', isGame);
  document.querySelector('.preview-row').classList.toggle('is-game', isGame);
  var posterUrl = AppUtils.getPosterUrl(s ? s.poster : r.poster);
  var previewPoster = document.getElementById('preview-poster');
  if (posterUrl) {
    previewPoster.src = posterUrl;
    previewPoster.style.display = 'block';
  } else {
    previewPoster.style.display = 'none';
  }
  AppUtils.setAmbient(s ? (s.poster || r.poster) : r.poster);
  document.getElementById('preview-title').textContent = r.title;
  document.getElementById('preview-sub').textContent =
    r.type === 'series' ? (s ? s.seasonName : '') : r.type === 'game' ? ' Game · ' + (r.releaseYear || '') : '🎬 Movie · ' + (r.releaseYear || '');

  // Reset
  state.selectedMonth = null;
  state.selectedRating = null;
  state.selectedGameRating = null;
  state.selectedStatus = null;
  state.gameMonth = null;
  document.querySelectorAll('.month-chip').forEach(function (c) { c.classList.remove('selected'); });
  document.querySelectorAll('.emoji-btn').forEach(function (b) { b.classList.remove('selected'); });
  document.querySelectorAll('.num-rating-btn').forEach(function (b) { b.classList.remove('selected'); });
  document.querySelectorAll('.completion-btn').forEach(function (b) { b.classList.remove('selected'); });
  document.getElementById('game-extra-fields').style.display = 'block';
  document.getElementById('playtime-input').value = '';
  document.getElementById('review-input').value = '';
  var ri = document.getElementById('reason-input'), rl = document.getElementById('reason-label');
  if (ri) { ri.value = ''; ri.style.display = 'none'; }
  if (rl) rl.style.display = 'none';
  document.getElementById('btn-add').disabled = true;

  // Show right fields
  document.getElementById('movie-series-fields').style.display = isGame ? 'none' : 'block';
  var tw = document.getElementById('theatre-wrap'), ti = document.getElementById('theatre-input');
  if (tw) { tw.style.display = r.type === 'movie' ? 'flex' : 'none'; ti.checked = false; }
  document.getElementById('game-fields').style.display = isGame ? 'block' : 'none';
  updateMediaWishlistFields();

  showStep(3);
}

function setupBackButtons() {
  document.getElementById('btn-back-s1').addEventListener('click', function () {
    var pp = new URLSearchParams(window.location.search).get('playlistId');
    window.location.href = pp ? '/playlist.html?id=' + pp : (state.type === 'game' ? '/home.html?tab=games' : '/home.html');
  });
  document.getElementById('btn-back-s2').addEventListener('click', function () { showStep(1); });
  document.getElementById('btn-back-s3').addEventListener('click', function () {
    if (state.markWatchedEntryId) {
      window.location.href = '/entry.html?id=' + encodeURIComponent(state.markWatchedEntryId);
      return;
    }
    if (state.type === 'series') showStep(2);
    else showStep(1);
  });
}

function clearSearch() {
  clearTimeout(state.searchTimer);
  state.searchToken++;
  state.lastQuery = '';
  document.getElementById('search-input').value = '';
  document.getElementById('search-results').innerHTML = '';
  document.getElementById('search-status').textContent = '';
  document.getElementById('manual-game-option').style.display = 'none';
}

document.getElementById('btn-add').addEventListener('click', function () {
  var btn = document.getElementById('btn-add');
  btn.disabled = true;
  btn.textContent = 'Saving...';
  var r = state.selectedResult;
  var s = state.selectedSeason;

  function saveEntry(runtime, genres) {
    var isGame = r.type === 'game';
    var entry = {
      playlistId: state.playlistId,
      title: r.title,
      type: r.type,
      poster: s ? (s.poster || r.poster) : r.poster,
      releaseYear: s ? parseInt(s.airYear || 0) : parseInt(r.releaseYear || 0),
      genres: genres,
      addedAt: null
    };

    if (isGame) {
      entry.igdbId = r.igdbId || null;
      if (r.igdbPending) entry.igdbPending = true;
      var gameCompanies = (saveEntry._meta && Array.isArray(saveEntry._meta.companies) && saveEntry._meta.companies.length)
        ? saveEntry._meta.companies
        : (Array.isArray(r.companies) ? r.companies : []);
      if (gameCompanies.length) {
        entry.companies = gameCompanies;
        entry.developer = (saveEntry._meta && saveEntry._meta.developer) || r.developer || gameCompanies[0];
      }
      entry.tmdbId = null;
      entry.season = null;
      entry.seasonName = null;
      entry.completionStatus = state.selectedStatus;
      entry.gameRating = state.selectedGameRating || null;
      var ptVal = parseFloat(document.getElementById('playtime-input').value);
      entry.playtime = isNaN(ptVal) || ptVal <= 0 ? null : Math.round(ptVal * 10) / 10;
      entry.category = (genres && genres[0]) || (r.genres && r.genres[0]) || null;
      entry.review = document.getElementById('review-input').value.trim() || null;
      entry.dropReason = state.selectedStatus === 'dropped'
        ? (document.getElementById('reason-input').value.trim() || null) : null;
      entry.monthWatched = state.selectedStatus === 'wishlist' ? null : (state.gameMonth || null);
      entry.yearWatched = state.selectedStatus === 'wishlist' ? null : state.gameYear;
      entry.rating = null;
      entry.runtime = 0;
    } else {
      entry.tmdbId = r.tmdbId || null;
      entry.rawgId = null;
      entry.season = s ? s.seasonNumber : null;
      entry.seasonName = s ? s.seasonName : null;
      entry.runtime = runtime;
      var isWatchlist = state.playlistName === 'Watchlist';
      entry.monthWatched = isWatchlist ? null : state.selectedMonth;
      entry.yearWatched = isWatchlist ? null : state.selectedYear;
      entry.rating = isWatchlist ? null : state.selectedRating;
      entry.completionStatus = isWatchlist ? 'wishlist' : null;
      entry.gameRating = null;
      entry.playtime = null;
      entry.category = null;
      entry.review = state.markWatchedEntry ? (state.markWatchedEntry.review || null) : null;
      if (r.type === 'movie' && !isWatchlist && document.getElementById('theatre-input').checked) entry.theatre = true;
      if (r.backdrop) entry.backdrop = r.backdrop;
      if (saveEntry._meta) {
        if (saveEntry._meta.backdrop) entry.backdrop = saveEntry._meta.backdrop;
        if (saveEntry._meta.director) entry.director = saveEntry._meta.director;
        if (saveEntry._meta.collection) entry.collection = saveEntry._meta.collection;
        if (saveEntry._meta.collectionId) entry.collectionId = saveEntry._meta.collectionId;
        if (Array.isArray(saveEntry._meta.countries) && saveEntry._meta.countries.length) entry.countries = saveEntry._meta.countries;
      }
    }

    var targetName = isGame ? ({
      completed: 'Completed Games',
      playing: 'Currently Playing',
      dropped: 'Dropped Games',
      wishlist: 'Wishlist'
    })[state.selectedStatus] : null;

    var playlistPromise = targetName
      ? AppDB.getOrCreatePlaylist(state.uid, targetName, 'game')
      : Promise.resolve(state.playlistId);

    playlistPromise.then(function (pid) {
      entry.playlistId = pid;
      if (!isGame) try { localStorage.setItem('pl-last-playlist', pid); } catch (e) { }
      if (state.markWatchedEntryId) {
        entry.addedAt = firebase.firestore.FieldValue.serverTimestamp();
        return AppDB.updateEntry(state.uid, state.markWatchedEntryId, entry).then(function () { return pid; });
      }
      return AppDB.addEntry(state.uid, entry).then(function () { return pid; });
    })
      .then(function (pid) {
        sessionStorage.setItem('pl-back', state.type === 'game' ? '/home.html?tab=games' : '/home.html');
        window.location.replace('/playlist.html?id=' + pid);
      })
      .catch(function (err) {
        console.error(err);
        updateMediaWishlistFields();
        AppUtils.showToast('Failed to save. Try again.');
      });
  }

  if (state.pre) {
    state.pre.then(function (x) { saveEntry._meta = x[2] || null; saveEntry(x[0], x[1]); })
      .catch(function () { saveEntry(r.type === 'game' ? 0 : r.type === 'movie' ? 90 : 30 * ((s && s.episodeCount) || 1), r.genres || []); });
  } else if (r.type === 'game' && r.igdbId) {
    AppIGDB.getGameDetails(r.igdbId)
      .then(function (details) { saveEntry._meta = details; saveEntry(0, details.genres); })
      .catch(function () { saveEntry(0, r.genres || []); });
  } else if (r.type === 'game') {
    saveEntry(0, r.genres || []);
  } else if (r.type === 'movie') {
    AppTMDB.getMovieDetails(r.tmdbId)
      .then(function (details) { saveEntry._meta = details; saveEntry(details.runtime, details.genres); })
      .catch(function () { saveEntry(90, []); });
  } else {
    var epCount = s.episodeCount || 1;
    Promise.all([
      AppTMDB.getSeasonRuntime(r.tmdbId, s.seasonNumber),
      AppTMDB.getSeriesDetails(r.tmdbId)
    ]).then(function (results) {
      saveEntry._meta = results[1];
      saveEntry(results[0] * epCount, results[1].genres);
    }).catch(function () {
      saveEntry(30 * epCount, []);
    });
  }
});