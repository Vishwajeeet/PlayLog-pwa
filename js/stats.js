// Playlog Stats, Interactive Drill-Down & Story Wrapped Engine
(function () {
  'use strict';

  var ALL_ENTRIES = [];
  var ALL_BOOKS = [];
  var ACTIVE_TAB = 'media';
  var YEAR = 'all';
  var MONTH = 'all';
  var CARD_STYLE = 'minimal';
  var CARD_TONE = 'dark';
  var BOOKS_ON = localStorage.getItem('pl-books') === '1';
  var currentCanvas = null;
  var currentFilename = 'playlog-wrapped.png';
  var GEN_SEQ = 0;
  var DRILL_MAP = {};
  var DRILL_SEQ = 0;

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return AppUtils.esc(s); };
  var fmtH = function (mins) { return AppUtils.formatHours(Math.round(mins || 0)); };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var EMOJIS = { 1: '😭', 2: '🙁', 3: '😐', 4: '😊', 5: '🤩' };

  function regDrill(title, items) {
    var key = 'd' + (++DRILL_SEQ);
    DRILL_MAP[key] = { title: title, items: items };
    return key;
  }

  function mediaMins(e) { return Number(e.totalRuntime || e.runtime) || 0; }
  function baseMins(e) { return Number(e.runtime) || 0; }
  function gameHours(e) { return Number(e.playtime) || 0; }
  function avg(arr) {
    if (!arr.length) return null;
    return arr.reduce(function (s, n) { return s + n; }, 0) / arr.length;
  }
  function periodLabel() {
    var y = YEAR === 'all' ? 'All Time' : String(YEAR);
    if (MONTH === 'all') return y;
    return AppUtils.monthName(Number(MONTH)) + (YEAR === 'all' ? ' (All Years)' : ' ' + YEAR);
  }
  function matchYM(y, m) {
    if (YEAR !== 'all' && Number(y) !== Number(YEAR)) return false;
    if (MONTH !== 'all' && Number(m) !== Number(MONTH)) return false;
    return true;
  }
  function bookYM(b) {
    var y = Number(b.finishYear) || (b.finishDate ? Number(b.finishDate.slice(0, 4)) : 0);
    var m = Number(b.finishMonth) || (b.finishDate ? Number(b.finishDate.slice(5, 7)) : 0);
    return { y: y, m: m };
  }
  function getFiltered() {
    var media = ALL_ENTRIES.filter(function (e) {
      return (e.type === 'movie' || e.type === 'series') && e.completionStatus !== 'wishlist' &&
        (YEAR === 'all' && MONTH === 'all' ? true : matchYM(e.yearWatched, e.monthWatched));
    });
    var gamesAll = ALL_ENTRIES.filter(function (e) { return e.type === 'game'; });
    var games = gamesAll.filter(function (e) {
      if (e.completionStatus === 'wishlist') return false;
      return YEAR === 'all' && MONTH === 'all' ? true : matchYM(e.yearWatched, e.monthWatched);
    });
    var gamesWish = gamesAll.filter(function (e) { return e.completionStatus === 'wishlist'; });
    var booksRead = ALL_BOOKS.filter(function (b) {
      if (b.bookStatus !== 'read') return false;
      var ym = bookYM(b);
      if (YEAR === 'all' && MONTH === 'all') return true;
      return ym.y && matchYM(ym.y, ym.m);
    });
    var booksWant = ALL_BOOKS.filter(function (b) { return b.bookStatus === 'want'; });
    var booksReading = ALL_BOOKS.filter(function (b) { return b.bookStatus === 'reading'; });
    return { media: media, games: games, gamesAll: gamesAll, gamesWish: gamesWish, booksRead: booksRead, booksWant: booksWant, booksReading: booksReading };
  }

  function normGenre(g) {
    var s = String(g || '').trim();
    if (!s) return '';
    if (/^role-?playing\s*\(rpg\)$/i.test(s) || /^role-?playing$/i.test(s)) return 'RPG';
    if (/^hack and slash/i.test(s)) return 'Hack & Slash';
    if (/^turn-based strategy/i.test(s)) return 'Turn-Based';
    return s;
  }

  function genreList(e) {
    var raw = (Array.isArray(e.genres) && e.genres.length)
      ? e.genres
      : (e.category ? [e.category] : []);
    var seen = {}, out = [];
    raw.forEach(function (g) {
      var n = normGenre(g);
      var k = n.toLowerCase();
      if (n && !seen[k]) { seen[k] = 1; out.push(n); }
    });
    return out;
  }

  function topKey(map) {
    var best = null, bv = -1;
    Object.keys(map).forEach(function (k) { if (map[k] > bv) { bv = map[k]; best = k; } });
    return best ? { key: best, count: bv } : null;
  }

  function peakMonthBucket(items, getYM) {
    var counts = {}, labels = {};
    items.forEach(function (it) {
      var ym = getYM(it);
      if (!ym.m) return;
      var k = YEAR === 'all' && ym.y ? (ym.y + '-' + ym.m) : String(ym.m);
      counts[k] = (counts[k] || 0) + 1;
      labels[k] = YEAR === 'all' && ym.y ? (MONTHS[ym.m - 1] + " '" + String(ym.y).slice(-2)) : MONTHS[ym.m - 1];
    });
    var tk = topKey(counts);
    return tk ? { label: labels[tk.key], count: tk.count } : null;
  }

  function computePersonality(data) {
    var mMins = data.media.reduce(function (s, e) { return s + mediaMins(e); }, 0);
    var gMins = data.games.reduce(function (s, e) { return s + gameHours(e) * 60; }, 0);
    var bPages = data.booksRead.reduce(function (s, b) { return s + (Number(b.pages) || 0); }, 0);
    var bMins = bPages * 2;
    var total = mMins + gMins + bMins;
    var thCount = data.media.filter(function (e) { return e.type === 'movie' && e.theatre; }).length;
    var rwCount = data.media.reduce(function (s, e) { return s + (Number(e.rewatchCount) || 0); }, 0);
    var deepGames = data.games.filter(function (e) { return gameHours(e) >= 40; }).length;
    var seriesCount = data.media.filter(function (e) { return e.type === 'series'; }).length;

    if (!data.media.length && !data.games.length && !data.booksRead.length) {
      return { badge: 'Fresh Canvas', title: 'Start Your Story', desc: 'Log movies, games, or books to unlock your taste archetype and charts.', totalMins: 0 };
    }
    if (ACTIVE_TAB === 'media') {
      if (thCount >= 3 && thCount >= data.media.length * 0.25) return { badge: 'Cinema Purist', title: 'Big-Screen Devotee', desc: thCount + ' films caught in theatres — you chase the full cinema experience.', totalMins: mMins };
      if (rwCount >= 3) return { badge: 'Comfort Curator', title: 'Re-watch Royalty', desc: rwCount + ' re-watches logged — you love revisiting stories that hit home.', totalMins: mMins };
      if (seriesCount > data.media.length * 0.45) return { badge: 'Season Binger', title: 'Long-Form Storyteller', desc: 'Nearly half your screen log is TV seasons — committed to the arc.', totalMins: mMins };
      return { badge: 'Film Buff', title: 'Silver Screen Critic', desc: data.media.length + ' titles logged across ' + fmtH(mMins) + ' of screen time.', totalMins: mMins };
    }
    if (ACTIVE_TAB === 'games') {
      if (deepGames >= 2) return { badge: 'World Builder', title: '100-Hour Completionist', desc: deepGames + ' massive 40h+ journeys logged — you sink deep into worlds.', totalMins: gMins };
      return { badge: 'Controller Ready', title: 'Tactical Explorer', desc: data.games.length + ' games logged totaling ' + fmtH(gMins) + ' of playtime.', totalMins: gMins };
    }
    if (ACTIVE_TAB === 'books') {
      var nf = data.booksRead.filter(function (b) { return b.fiction === false; }).length;
      if (nf >= data.booksRead.length * 0.4 && nf >= 2) return { badge: 'Curious Mind', title: 'Non-Fiction Scholar', desc: nf + ' non-fiction books finished — reading to sharpen the mind.', totalMins: bMins };
      if (bPages >= 3000) return { badge: 'Page Turner', title: 'Library Architect', desc: bPages.toLocaleString() + ' pages turned in ' + periodLabel().toLowerCase() + '.', totalMins: bMins };
      return { badge: 'Reader', title: 'Quiet Bibliophile', desc: data.booksRead.length + ' books finished · ' + bPages.toLocaleString() + ' pages.', totalMins: bMins };
    }
    return { badge: 'Film Buff', title: 'Silver Screen Critic', desc: data.media.length + ' titles logged across ' + fmtH(mMins) + ' of screen time.', totalMins: mMins };
  }

  function genreRatingStats(items, ratingFn, limit) {
    var map = {};
    items.forEach(function (e) {
      var gs = genreList(e);
      var r = ratingFn(e);
      gs.forEach(function (g) {
        if (!map[g]) map[g] = { name: g, count: 0, ratings: [], items: [] };
        map[g].count++;
        if (r != null && r > 0) map[g].ratings.push(r);
        map[g].items.push(e);
      });
    });
    var list = Object.keys(map).map(function (k) {
      var row = map[k];
      row.avg = avg(row.ratings);
      return row;
    }).sort(function (a, b) { return b.count - a.count; });
    var fav = list.filter(function (r) { return r.count >= 2 && r.avg != null; })
      .sort(function (a, b) { return b.avg - a.avg; })[0] || null;
    return { rows: list.slice(0, limit || 6), top: list[0] || null, fav: fav };
  }

  function decadeStats(items) {
    var map = {};
    items.forEach(function (e) {
      var y = Number(e.releaseYear);
      if (!y || y < 1920) return;
      var dk = Math.floor(y / 10) * 10 + 's';
      if (!map[dk]) map[dk] = { label: dk, decade: Math.floor(y / 10) * 10, items: [] };
      map[dk].items.push(e);
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return a.decade - b.decade; });
  }

  function renderPosterRow(items, ratingLabelFn, isBook) {
    if (!items.length) return '<p class="text-sm text-muted">Nothing here yet.</p>';
    return '<div class="st-poster-row">' + items.map(function (it) {
      var url = isBook ? it.poster : AppUtils.getPosterUrl(it.poster, 185);
      var href = isBook ? '/books.html' : ('/entry.html?id=' + encodeURIComponent(it.id));
      var badge = ratingLabelFn(it);
      return '<a class="st-poster-item" href="' + href + '">' +
        '<div class="st-p-art">' + (url ? '<img src="' + esc(url) + '" alt="" loading="lazy">' : (isBook ? '📖' : it.type === 'game' ? '🎮' : '🎬')) + (badge ? '<em>' + esc(badge) + '</em>' : '') + '</div>' +
        '<span>' + esc(it.title) + '</span></a>';
    }).join('') + '</div>';
  }

  function renderGenreGrid(gs, totalCount, isBook) {
    if (!gs.rows.length) return '<p class="text-sm text-muted">Not enough genre data yet.</p>';
    var mx = Math.max.apply(null, gs.rows.map(function (r) { return r.count; })) || 1;
    return '<div class="st-genre-grid">' + gs.rows.map(function (r) {
      var items = isBook ? r.items.map(function (b) { return Object.assign({ _isBook: true }, b); }) : r.items;
      var dk = regDrill(r.name + ' (' + r.count + ')', items);
      var share = Math.round((r.count / Math.max(1, totalCount)) * 100);
      var fillW = Math.max(12, Math.round((r.count / mx) * 100));
      return '<button type="button" class="st-genre-tile" data-drill="' + dk + '">' +
        '<span class="st-genre-tile-name">' + esc(r.name) + '</span>' +
        '<span class="st-genre-tile-meta">' +
          '<strong>' + r.count + ' <small style="font-weight:600;opacity:.7">(' + share + '%)</small></strong>' +
          '<span>' + (r.avg != null ? '★ ' + r.avg.toFixed(1) : '—') + '</span>' +
        '</span>' +
        '<span class="st-genre-tile-fill" style="width:' + fillW + '%"></span>' +
      '</button>';
    }).join('') + '</div><p class="st-hint">Tap any genre card to see the titles.</p>';
  }

  function renderBars(rows, unitFn, maxVal) {
    if (!rows.length) return '<p class="text-sm text-muted">Not enough data yet.</p>';
    var mx = maxVal || Math.max.apply(null, rows.map(function (r) { return r.val; })) || 1;
    return '<div class="st-bars">' + rows.map(function (r) {
      var dKey = r.items ? regDrill(r.drillTitle || r.name, r.items) : '';
      return '<button type="button" class="st-bar-btn"' + (dKey ? ' data-drill="' + dKey + '"' : ' disabled') + '>' +
        '<span class="st-bar-name">' + esc(r.name) + '</span>' +
        '<span class="st-bar-track"><span class="st-bar-fill" style="width:' + Math.max(4, Math.round(r.val / mx * 100)) + '%;' + (r.color ? 'background:' + r.color : '') + '"></span></span>' +
        '<span class="st-bar-val">' + esc(unitFn(r)) + '</span>' +
      '</button>';
    }).join('') + '</div>';
  }

  function renderHistogram(bins, maxLabel) {
    var mx = Math.max.apply(null, bins.map(function (b) { return b.count; })) || 1;
    return '<div class="st-cols">' + bins.map(function (b) {
      var pct = b.count ? Math.max(8, Math.round(b.count / mx * 100)) : 2;
      var dk = b.count && b.items ? regDrill(b.title || b.label, b.items) : '';
      return '<button type="button" class="st-col"' + (dk ? ' data-drill="' + dk + '"' : ' disabled') + '>' +
        '<span class="st-col-val">' + (b.count || '') + '</span>' +
        '<span class="st-col-bar" style="height:' + pct + '%;' + (!b.count ? 'opacity:.22' : '') + '"></span>' +
        '<span class="st-col-lbl">' + esc(b.label) + '</span>' +
      '</button>';
    }).join('') + '</div>' + (maxLabel ? '<p class="st-hint">' + esc(maxLabel) + '</p>' : '');
  }

  function renderMedia(data) {
    var items = data.media;
    if (!items.length) {
      return '<div class="st-empty">No movies or series in <strong>' + esc(periodLabel()) + '</strong>.<br><button type="button" class="btn btn-ghost" id="st-reset-filter">Show All Years</button></div>';
    }
    var p = computePersonality(data);
    var totalMins = items.reduce(function (s, e) { return s + mediaMins(e); }, 0);
    var rated = items.filter(function (e) { return Number(e.rating) > 0; });
    var avgR = avg(rated.map(function (e) { return Number(e.rating); }));
    var longest = items.slice().sort(function (a, b) { return baseMins(b) - baseMins(a); })[0];
    var peak = peakMonthBucket(items, function (e) { return { y: e.yearWatched, m: e.monthWatched }; });
    var movies = items.filter(function (e) { return e.type === 'movie'; });
    var series = items.filter(function (e) { return e.type === 'series'; });
    var th = movies.filter(function (e) { return e.theatre; });
    var home = movies.filter(function (e) { return !e.theatre; });
    var thAvg = avg(th.filter(function (e) { return Number(e.rating) > 0; }).map(function (e) { return Number(e.rating); }));
    var hmAvg = avg(home.filter(function (e) { return Number(e.rating) > 0; }).map(function (e) { return Number(e.rating); }));
    var gs = genreRatingStats(items, function (e) { return Number(e.rating) || null; }, 6);
    var decs = decadeStats(items);
    var fresh = items.filter(function (e) { return Number(e.releaseYear) && Number(e.yearWatched) && (Number(e.yearWatched) - Number(e.releaseYear)) <= 1; });
    var backlog = items.filter(function (e) { return Number(e.releaseYear) && Number(e.yearWatched) && (Number(e.yearWatched) - Number(e.releaseYear)) > 1; });

    // Re-watch rating drift & critic stats
    var driftDiffs = [];
    var totalRw = 0;
    var mostRw = null;
    var reviewWords = 0, reviewCount = 0;
    items.forEach(function (e) {
      var rc = Number(e.rewatchCount) || (Array.isArray(e.rewatches) ? e.rewatches.length : 0);
      totalRw += rc;
      if (rc > 0 && (!mostRw || rc > mostRw.c)) mostRw = { e: e, c: rc };
      if (Array.isArray(e.rewatches) && Number(e.rating) > 0) {
        e.rewatches.forEach(function (rw) {
          if (rw && Number(rw.rating) > 0) driftDiffs.push(Number(rw.rating) - Number(e.rating));
        });
      }
      if (e.review && String(e.review).trim()) {
        reviewCount++;
        reviewWords += String(e.review).trim().split(/\s+/).length;
      }
    });
    var driftAvg = avg(driftDiffs);

    var rBins = [1, 2, 3, 4, 5].map(function (n) {
      var grp = rated.filter(function (e) { return Math.round(Number(e.rating)) === n; });
      return { label: EMOJIS[n], count: grp.length, items: grp, title: EMOJIS[n] + ' Rated ' + n + '/5' };
    });
    var mBins = MONTHS.map(function (lbl, i) {
      var grp = items.filter(function (e) { return Number(e.monthWatched) === i + 1; });
      return { label: lbl, count: grp.length, items: grp, title: lbl + ' Watches' };
    });

    var decChip = decs.length ? decs.slice().sort(function (a, b) { return b.items.length - a.items.length; })[0].label : null;
    var topPicks = items.filter(function (e) { return Number(e.rating) === 5; }).slice(0, 10);

    return (
      '<div class="st-story-hero">' +
        '<span class="st-eyebrow">' + esc(p.badge) + '</span>' +
        '<h2 class="st-story-title">' + esc(p.title) + '</h2>' +
        '<p class="st-story-sub">' + esc(p.desc) + '</p>' +
      '</div>' +

      '<div class="st-kpi-grid">' +
        '<div class="st-kpi"><b>' + items.length + '</b><span>Titles</span></div>' +
        '<div class="st-kpi"><b>' + fmtH(totalMins) + '</b><span>Watched</span></div>' +
        '<div class="st-kpi"><b>' + (avgR != null ? avgR.toFixed(1) + '★' : '—') + '</b><span>Avg (' + rated.length + ')</span></div>' +
      '</div>' +

      '<div class="st-chips">' +
        (longest && baseMins(longest) ? '<button type="button" class="st-chip" data-drill="' + regDrill('Longest Watch', [longest]) + '">⏳ Longest: <b>' + esc(longest.title) + '</b> (' + fmtH(baseMins(longest)) + ')</button>' : '') +
        (peak ? '<span class="st-chip">🔥 Peak: <b>' + esc(peak.label) + '</b> (' + peak.count + ')</span>' : '') +
        (decChip ? '<span class="st-chip">🕰 Era: <b>' + esc(decChip) + '</b></span>' : '') +
        (reviewCount ? '<span class="st-chip">✍️ <b>' + reviewCount + '</b> reviews · ' + reviewWords + ' words</span>' : '') +
        (totalRw ? '<span class="st-chip">🔁 <b>' + totalRw + '</b> re-watches' + (driftAvg != null ? ' (' + (driftAvg >= 0 ? '+' : '') + driftAvg.toFixed(1) + '★ drift)' : '') + '</span>' : '') +
      '</div>' +

      (th.length ? '<div class="st-card" style="margin-bottom:16px">' +
        '<div class="st-card-head"><h3 class="st-card-title">🎟 Theatre vs Home</h3><span class="st-card-pill">' + Math.round(th.length / Math.max(1, movies.length) * 100) + '% big screen</span></div>' +
        '<div class="st-vs">' +
          '<button type="button" class="st-vs-side" style="border:0;cursor:pointer" data-drill="' + regDrill('Watched in Theatres', th) + '"><b>' + (thAvg != null ? thAvg.toFixed(1) + '★' : th.length) + '</b><span>Theatres</span><small>' + th.length + ' films · ' + fmtH(th.reduce(function (s, e) { return s + mediaMins(e); }, 0)) + '</small></button>' +
          '<span class="st-vs-mid">vs</span>' +
          '<button type="button" class="st-vs-side" style="border:0;cursor:pointer" data-drill="' + regDrill('Watched at Home', home) + '"><b>' + (hmAvg != null ? hmAvg.toFixed(1) + '★' : home.length) + '</b><span>At Home</span><small>' + home.length + ' films</small></button>' +
        '</div>' +
        '<div style="margin-top:12px">' + renderPosterRow(th.slice(0, 12), function (e) { return e.rating ? EMOJIS[e.rating] : ''; }) + '</div>' +
      '</div>' : '') +

      '<div class="st-grid two">' +
        '<div class="st-card">' +
          '<div class="st-card-head"><h3 class="st-card-title">Monthly Activity</h3><span class="st-card-pill">' + movies.length + 'M · ' + series.length + 'S</span></div>' +
          renderHistogram(mBins, 'Tap any bar to see titles.') +
        '</div>' +
        '<div class="st-card">' +
          '<div class="st-card-head"><h3 class="st-card-title">Ratings Spread</h3><span class="st-card-pill">1–5 scale</span></div>' +
          renderHistogram(rBins, 'Unrated items excluded from average.') +
        '</div>' +
      '</div>' +

      '<div class="st-grid two">' +
        '<div class="st-card">' +
          '<div class="st-card-head"><h3 class="st-card-title">Genres &amp; Taste</h3>' +
          (gs.fav ? '<span class="st-card-pill">Top rated: ' + esc(gs.fav.name) + ' ★' + gs.fav.avg.toFixed(1) + '</span>' : '') + '</div>' +
          renderGenreGrid(gs, items.length, false) +
        '</div>' +
        '<div class="st-card">' +
          '<div class="st-card-head"><h3 class="st-card-title">Release Eras</h3>' +
          ((fresh.length + backlog.length) ? '<span class="st-card-pill">' + Math.round(fresh.length / (fresh.length + backlog.length) * 100) + '% new releases</span>' : '') + '</div>' +
          renderBars(decs.map(function (d) { return { name: d.label, val: d.items.length, items: d.items, drillTitle: d.label + ' Releases' }; }), function (r) { return r.val + ' title' + (r.val === 1 ? '' : 's'); }) +
        '</div>' +
      '</div>' +

      (topPicks.length ? '<div class="st-card"><div class="st-card-head"><h3 class="st-card-title">🤩 Five-Star Picks</h3></div>' + renderPosterRow(topPicks, function () { return '🤩'; }) + '</div>' : '')
    );
  }

  function renderGames(data) {
    var items = data.games;
    if (!items.length && !data.gamesWish.length) {
      return '<div class="st-empty">No games logged in <strong>' + esc(periodLabel()) + '</strong>.<br><button type="button" class="btn btn-ghost" id="st-reset-filter">Show All Years</button></div>';
    }
    var p = computePersonality(data);
    var totalH = items.reduce(function (s, e) { return s + gameHours(e); }, 0);
    var rated = items.filter(function (e) { return Number(e.gameRating) > 0; });
    var avgR = avg(rated.map(function (e) { return Number(e.gameRating); }));
    var completed = items.filter(function (e) { return e.completionStatus === 'completed'; });
    var playing = items.filter(function (e) { return e.completionStatus === 'playing'; });
    var dropped = items.filter(function (e) { return e.completionStatus === 'dropped'; });
    var wishlist = data.gamesWish;

    var leaderboard = items.filter(function (e) { return gameHours(e) > 0; })
      .sort(function (a, b) { return gameHours(b) - gameHours(a); }).slice(0, 5);
    var gs = genreRatingStats(items, function (e) { return Number(e.gameRating) || null; }, 6);
    var decs = decadeStats(items);

    // Value / Obsession breakdown
    var shortGems = items.filter(function (e) { var h = gameHours(e); return h > 0 && h <= 12 && Number(e.gameRating) >= 8; });
    var epics = items.filter(function (e) { return gameHours(e) >= 40; });
    var droppedWithHrs = dropped.filter(function (e) { return gameHours(e) > 0; });
    var dropAvgH = avg(droppedWithHrs.map(gameHours));
    var dropReasons = dropped.filter(function (e) { return e.dropReason && String(e.dropReason).trim(); });

    var rBins = [];
    for (var n = 1; n <= 10; n++) {
      var grp = rated.filter(function (e) { return Math.round(Number(e.gameRating)) === n; });
      rBins.push({ label: String(n), count: grp.length, items: grp, title: 'Rated ' + n + '/10' });
    }
    var mBins = MONTHS.map(function (lbl, i) {
      var grp = items.filter(function (e) { return Number(e.monthWatched) === i + 1; });
      return { label: lbl, count: grp.length, items: grp, title: lbl + ' Games' };
    });

    var splitTotal = Math.max(1, completed.length + playing.length + dropped.length + wishlist.length);
    var seg = function (arr, c) { return arr.length ? '<i style="width:' + (arr.length / splitTotal * 100) + '%;background:' + c + '"></i>' : ''; };

    return (
      '<div class="st-story-hero">' +
        '<span class="st-eyebrow">' + esc(p.badge) + '</span>' +
        '<h2 class="st-story-title">' + esc(p.title) + '</h2>' +
        '<p class="st-story-sub">' + esc(p.desc) + '</p>' +
      '</div>' +

      '<div class="st-kpi-grid">' +
        '<div class="st-kpi"><b>' + completed.length + '</b><span>Completed</span></div>' +
        '<div class="st-kpi"><b>' + (Math.round(totalH * 10) / 10) + 'h</b><span>Playtime</span></div>' +
        '<div class="st-kpi"><b>' + (avgR != null ? avgR.toFixed(1) : '—') + '</b><span>Avg (' + rated.length + ')</span></div>' +
      '</div>' +

      '<div class="st-chips">' +
        (shortGems.length ? '<button type="button" class="st-chip" data-drill="' + regDrill('Short Gems (≤12h, 8+)', shortGems) + '">💎 <b>' + shortGems.length + '</b> Short Gems</button>' : '') +
        (epics.length ? '<button type="button" class="st-chip" data-drill="' + regDrill('40h+ Epics', epics) + '">🏔 <b>' + epics.length + '</b> 40h+ Epics</button>' : '') +
        (items.length ? '<span class="st-chip">🎯 <b>' + Math.round(completed.length / items.length * 100) + '%</b> finish rate</span>' : '') +
      '</div>' +

      '<div class="st-card" style="margin-bottom:16px">' +
        '<div class="st-card-head"><h3 class="st-card-title">Library Status</h3><span class="st-card-pill">' + wishlist.length + ' in wishlist</span></div>' +
        '<div class="st-split">' + seg(completed, '#22c55e') + seg(playing, '#f59e0b') + seg(dropped, '#ef4444') + seg(wishlist, '#6366f1') + '</div>' +
        '<div class="st-legend">' +
          '<button type="button" data-drill="' + regDrill('Completed Games', completed) + '"><i style="background:#22c55e"></i> Completed <b>' + completed.length + '</b></button>' +
          '<button type="button" data-drill="' + regDrill('Currently Playing', playing) + '"><i style="background:#f59e0b"></i> Playing <b>' + playing.length + '</b></button>' +
          '<button type="button" data-drill="' + regDrill('Dropped Games', dropped) + '"><i style="background:#ef4444"></i> Dropped <b>' + dropped.length + '</b></button>' +
          '<button type="button" data-drill="' + regDrill('Wishlist Games', wishlist) + '"><i style="background:#6366f1"></i> Wishlist <b>' + wishlist.length + '</b></button>' +
        '</div>' +
      '</div>' +

      (leaderboard.length ? '<div class="st-card" style="margin-bottom:16px">' +
        '<div class="st-card-head"><h3 class="st-card-title">🏆 Playtime Leaderboard</h3></div>' +
        renderBars(leaderboard.map(function (e) { return { name: e.title, val: gameHours(e), items: [e], drillTitle: e.title }; }), function (r) { return (Math.round(r.val * 10) / 10) + 'h'; }) +
      '</div>' : '') +

      '<div class="st-grid two">' +
        '<div class="st-card">' +
          '<div class="st-card-head"><h3 class="st-card-title">Ratings Spread</h3><span class="st-card-pill">1–10 scale</span></div>' +
          renderHistogram(rBins, 'Includes all scores 1–10 honestly.') +
        '</div>' +
        '<div class="st-card">' +
          '<div class="st-card-head"><h3 class="st-card-title">Monthly Activity</h3></div>' +
          renderHistogram(mBins, 'Tap any bar to see games.') +
        '</div>' +
      '</div>' +

      '<div class="st-grid two">' +
        '<div class="st-card">' +
          '<div class="st-card-head"><h3 class="st-card-title">Genres &amp; Taste</h3>' +
          (gs.fav ? '<span class="st-card-pill">Top rated: ' + esc(gs.fav.name) + ' ★' + gs.fav.avg.toFixed(1) + '</span>' : '') + '</div>' +
          renderGenreGrid(gs, items.length, false) +
        '</div>' +
        '<div class="st-card">' +
          '<div class="st-card-head"><h3 class="st-card-title">' + (dropped.length ? 'Why You Quit' : 'Release Eras') + '</h3>' +
          (dropped.length && dropAvgH != null ? '<span class="st-card-pill">' + dropAvgH.toFixed(1) + 'h avg sunk</span>' : '') + '</div>' +
          (dropped.length
            ? (dropReasons.length
                ? '<div class="st-bars">' + dropReasons.slice(0, 5).map(function (e) {
                    return '<a class="st-drill-item" style="background:var(--bg-card-2)" href="/entry.html?id=' + encodeURIComponent(e.id) + '"><div class="st-drill-info"><b>' + esc(e.title) + (gameHours(e) ? ' · ' + gameHours(e) + 'h' : '') + '</b><span>“' + esc(e.dropReason) + '”</span></div></a>';
                  }).join('') + '</div>'
                : '<p class="text-sm text-muted">' + dropped.length + ' dropped game' + (dropped.length === 1 ? '' : 's') + '. Add drop reasons when editing to see patterns here.</p>')
            : renderBars(decs.map(function (d) { return { name: d.label, val: d.items.length, items: d.items, drillTitle: d.label + ' Games' }; }), function (r) { return r.val + ' game' + (r.val === 1 ? '' : 's'); })) +
        '</div>' +
      '</div>'
    );
  }

  function renderBooks(data) {
    var read = data.booksRead;
    if (!read.length && !data.booksWant.length) {
      return '<div class="st-empty">No books finished in <strong>' + esc(periodLabel()) + '</strong>.<br><button type="button" class="btn btn-ghost" id="st-reset-filter">Show All Years</button></div>';
    }
    var p = computePersonality(data);
    var totalPages = read.reduce(function (s, b) { return s + (Number(b.pages) || 0); }, 0);
    var reReads = read.reduce(function (s, b) { return s + (Number(b.reReadCount) || 0); }, 0);
    var rated = read.filter(function (b) { return Number(b.bookRating) > 0; });
    var avgR = avg(rated.map(function (b) { return Number(b.bookRating); }));

    var fic = read.filter(function (b) { return b.fiction !== false; });
    var nfic = read.filter(function (b) { return b.fiction === false; });
    var ficAvg = avg(fic.filter(function (b) { return Number(b.bookRating) > 0; }).map(function (b) { return Number(b.bookRating); }));
    var nfAvg = avg(nfic.filter(function (b) { return Number(b.bookRating) > 0; }).map(function (b) { return Number(b.bookRating); }));

    // Real reading speed from startDate -> finishDate
    var spans = read.map(function (b) {
      if (!b.startDate || !b.finishDate) return null;
      var d = Math.round((Date.parse(b.finishDate) - Date.parse(b.startDate)) / 86400000);
      return d >= 0 ? { b: b, days: Math.max(1, d) } : null;
    }).filter(Boolean).sort(function (a, b) { return a.days - b.days; });
    var avgDays = spans.length ? avg(spans.map(function (x) { return x.days; })) : null;

    // Ratings (1-10 honest bins) & Page buckets
    var rBins = [];
    for (var n = 1; n <= 10; n++) {
      var grp = rated.filter(function (b) { return Math.round(Number(b.bookRating)) === n; });
      rBins.push({ label: String(n), count: grp.length, items: grp.map(function (b) { return Object.assign({ _isBook: true }, b); }), title: 'Rated ' + n + '/10' });
    }
    var pageBuckets = [
      ['<200', 0, 199], ['200–349', 200, 349], ['350–499', 350, 499], ['500–699', 500, 699], ['700+', 700, 99999]
    ].map(function (bk) {
      var grp = read.filter(function (b) { var pg = Number(b.pages) || 0; return pg >= bk[1] && pg <= bk[2] && pg > 0; });
      return { label: bk[0], count: grp.length, items: grp.map(function (b) { return Object.assign({ _isBook: true }, b); }), title: bk[0] + ' pages' };
    });
    var mBins = MONTHS.map(function (lbl, i) {
      var grp = read.filter(function (b) { return bookYM(b).m === i + 1; });
      return { label: lbl, count: grp.length, items: grp.map(function (b) { return Object.assign({ _isBook: true }, b); }), title: lbl + ' Books' };
    });

    // Series & Authors & Genres
    var gs = genreRatingStats(read, function (b) { return Number(b.bookRating) || null; }, 6);
    var seriesMap = {};
    ALL_BOOKS.forEach(function (b) {
      if (!b.seriesName) return;
      var k = b.seriesName.trim();
      if (!seriesMap[k]) seriesMap[k] = { name: k, total: 0, done: 0, items: [] };
      seriesMap[k].total++;
      if (b.bookStatus === 'read') seriesMap[k].done++;
      seriesMap[k].items.push(Object.assign({ _isBook: true }, b));
    });
    var seriesRows = Object.keys(seriesMap).map(function (k) { return seriesMap[k]; }).sort(function (a, b) { return b.total - a.total; }).slice(0, 5);

    var auMap = {};
    read.forEach(function (b) {
      var a = (b.author || '').trim();
      if (!a) return;
      if (!auMap[a]) auMap[a] = { name: a, items: [] };
      auMap[a].items.push(b);
    });
    var authors = Object.keys(auMap).map(function (k) { return auMap[k]; })
      .sort(function (a, b) { return b.items.length - a.items.length; }).slice(0, 5);

    var wantWithPages = data.booksWant.filter(function (b) { return Number(b.pages) > 0; }).sort(function (a, b) { return Number(a.pages) - Number(b.pages); });
    var wantWithOL = data.booksWant.filter(function (b) { return b.openLibraryRating && Number(b.openLibraryRating.average) > 0; })
      .sort(function (a, b) { return Number(b.openLibraryRating.average) - Number(a.openLibraryRating.average); });

    return (
      '<div class="st-story-hero">' +
        '<span class="st-eyebrow">' + esc(p.badge) + '</span>' +
        '<h2 class="st-story-title">' + esc(p.title) + '</h2>' +
        '<p class="st-story-sub">' + esc(p.desc) + '</p>' +
      '</div>' +

      '<div class="st-kpi-grid cols-4">' +
        '<div class="st-kpi"><b>' + read.length + '</b><span>Books Read</span></div>' +
        '<div class="st-kpi"><b>' + totalPages.toLocaleString() + '</b><span>Pages</span></div>' +
        '<div class="st-kpi"><b>' + (avgR != null ? avgR.toFixed(1) : '—') + '</b><span>Avg (' + rated.length + ')</span></div>' +
        '<div class="st-kpi"><b>' + reReads + '</b><span>Re-reads</span></div>' +
      '</div>' +

      (read.length ? '<div class="st-card" style="margin-bottom:16px">' +
        '<div class="st-card-head"><h3 class="st-card-title">Fiction vs Non-Fiction</h3>' +
        (avgDays != null ? '<span class="st-card-pill">Avg ' + avgDays.toFixed(1) + ' days/book</span>' : '') + '</div>' +
        '<div class="st-vs">' +
          '<button type="button" class="st-vs-side" style="border:0;cursor:pointer" data-drill="' + regDrill('Fiction Books', fic.map(function (b) { return Object.assign({ _isBook: true }, b); })) + '"><b>' + fic.length + '</b><span>Fiction</span><small>' + (ficAvg != null ? ficAvg.toFixed(1) + '★ avg' : 'No ratings') + '</small></button>' +
          '<span class="st-vs-mid">vs</span>' +
          '<button type="button" class="st-vs-side" style="border:0;cursor:pointer" data-drill="' + regDrill('Non-Fiction Books', nfic.map(function (b) { return Object.assign({ _isBook: true }, b); })) + '"><b>' + nfic.length + '</b><span>Non-Fiction</span><small>' + (nfAvg != null ? nfAvg.toFixed(1) + '★ avg' : 'No ratings') + '</small></button>' +
        '</div>' +
        (spans.length ? '<p class="st-hint">Fastest read: <b>' + esc(spans[0].b.title) + '</b> (' + spans[0].days + 'd) · Slowest: <b>' + esc(spans[spans.length - 1].b.title) + '</b> (' + spans[spans.length - 1].days + 'd)</p>' : '') +
      '</div>' : '') +

      '<div class="st-grid two">' +
        '<div class="st-card"><div class="st-card-head"><h3 class="st-card-title">Monthly Reading</h3></div>' + renderHistogram(mBins) + '</div>' +
        '<div class="st-card"><div class="st-card-head"><h3 class="st-card-title">Ratings Spread</h3></div>' + renderHistogram(rBins) + '</div>' +
      '</div>' +

      '<div class="st-grid two">' +
        '<div class="st-card"><div class="st-card-head"><h3 class="st-card-title">Page Lengths</h3></div>' + renderHistogram(pageBuckets) + '</div>' +
        '<div class="st-card"><div class="st-card-head"><h3 class="st-card-title">Top Genres</h3>' + (gs.fav ? '<span class="st-card-pill">Fav: ' + esc(gs.fav.name) + ' ★' + gs.fav.avg.toFixed(1) + '</span>' : '') + '</div>' +
          renderGenreGrid(gs, read.length, true) +
        '</div>' +
      '</div>' +

      (seriesRows.length ? '<div class="st-card" style="margin-bottom:16px"><div class="st-card-head"><h3 class="st-card-title">Series Progress</h3></div>' +
        renderBars(seriesRows.map(function (s) { return { name: s.name, val: s.done / Math.max(1, s.total), done: s.done, total: s.total, items: s.items, drillTitle: s.name }; }), function (r) { return r.done + '/' + r.total + ' read'; }, 1) +
      '</div>' : '') +

      (authors.length ? '<div class="st-card" style="margin-bottom:16px"><div class="st-card-head"><h3 class="st-card-title">Most Read Authors</h3></div>' +
        authors.map(function (a) {
          var ar = avg(a.items.filter(function (b) { return Number(b.bookRating) > 0; }).map(function (b) { return Number(b.bookRating); }));
          return '<div class="st-au-row"><div><b>' + esc(a.name) + '</b><div class="text-sm text-muted">' + a.items.length + ' book' + (a.items.length === 1 ? '' : 's') + (ar != null ? ' · ' + ar.toFixed(1) + ' avg' : '') + '</div></div>' +
            '<div class="st-au-covers">' + a.items.slice(0, 4).map(function (b) {
              return b.poster ? '<img src="' + esc(b.poster) + '" alt="" loading="lazy">' : '<span>📖</span>';
            }).join('') + '</div></div>';
        }).join('') + '</div>' : '') +

      (data.booksWant.length ? '<div class="st-card"><div class="st-card-head"><h3 class="st-card-title">To-Read Shelf</h3><span class="st-card-pill">' + data.booksWant.length + ' queued</span></div>' +
        '<div class="st-vs">' +
          '<div class="st-vs-side"><b>' + (wantWithPages[0] ? wantWithPages[0].pages + 'p' : '—') + '</b><span>Quickest Read</span><small>' + esc(wantWithPages[0] ? wantWithPages[0].title : 'Add page counts') + '</small></div>' +
          '<span class="st-vs-mid">or</span>' +
          '<div class="st-vs-side"><b>' + (wantWithOL[0] ? Number(wantWithOL[0].openLibraryRating.average).toFixed(1) + '★' : '—') + '</b><span>Crowd Favorite</span><small>' + esc(wantWithOL[0] ? wantWithOL[0].title : 'No OL ratings yet') + '</small></div>' +
        '</div></div>' : '')
    );
  }

  function openDrill(key) {
    var rec = DRILL_MAP[key];
    if (!rec || !rec.items.length) return;
    var ov = document.createElement('div');
    ov.className = 'modal-overlay open';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = '<div class="modal-box" style="max-height:85vh;display:flex;flex-direction:column">' +
      '<p class="modal-title">' + esc(rec.title) + ' <span class="text-muted" style="font-size:13px;font-weight:600">(' + rec.items.length + ')</span></p>' +
      '<div class="st-drill-list">' + rec.items.map(function (it) {
        var isBk = !!it._isBook || it.type === 'book';
        var url = isBk ? it.poster : AppUtils.getPosterUrl(it.poster, 154);
        var href = isBk ? '/books.html' : ('/entry.html?id=' + encodeURIComponent(it.id));
        var meta = isBk
          ? [it.author, it.pages ? it.pages + 'p' : '', it.bookRating ? it.bookRating + '/10' : ''].filter(Boolean).join(' · ')
          : it.type === 'game'
            ? [it.completionStatus, gameHours(it) ? gameHours(it) + 'h' : '', it.gameRating ? it.gameRating + '/10' : ''].filter(Boolean).join(' · ')
            : [it.type === 'series' ? 'Series' : 'Movie', it.releaseYear, it.rating ? EMOJIS[it.rating] : '', baseMins(it) ? fmtH(baseMins(it)) : ''].filter(Boolean).join(' · ');
        return '<a class="st-drill-item" href="' + href + '">' +
          (url ? '<img class="st-drill-thumb" src="' + esc(url) + '" alt="" loading="lazy">' : '<div class="st-drill-thumb">' + (isBk ? '📖' : it.type === 'game' ? '🎮' : '🎬') + '</div>') +
          '<div class="st-drill-info"><b>' + esc(it.title) + '</b><span>' + esc(meta) + '</span></div>' +
        '</a>';
      }).join('') + '</div>' +
      '<div class="modal-actions" style="margin-top:14px"><button type="button" class="btn btn-ghost" data-close>Close</button></div></div>';
    document.body.appendChild(ov);
    var close = function () { document.removeEventListener('keydown', onEsc); ov.remove(); };
    var onEsc = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onEsc);
    ov.querySelector('[data-close]').onclick = close;
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
  }

  function pickContrastInk(colorStr) {
    var m = /^#([0-9a-f]{6})$/i.exec((colorStr || '').trim());
    if (m) {
      var n = parseInt(m[1], 16);
      var lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
      return lum > 0.56 ? '#0b0d10' : '#ffffff';
    }
    var rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(colorStr || '');
    if (rgb) {
      var rlum = (0.299 * Number(rgb[1]) + 0.587 * Number(rgb[2]) + 0.114 * Number(rgb[3])) / 255;
      return rlum > 0.56 ? '#0b0d10' : '#ffffff';
    }
    return '#0b0d10';
  }

  function applyTabAccent() {
    var root = document.querySelector('.stats-page');
    if (!root) return;
    if (document.documentElement.dataset.customAccent === '1') {
      var custom = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#c9a84c';
      root.style.setProperty('--vz', 'var(--accent, #c9a84c)');
      root.style.setProperty('--vz-ink', pickContrastInk(custom));
      return;
    }
    var varName = ACTIVE_TAB === 'games' ? '--viz-games-accent' : ACTIVE_TAB === 'books' ? '--viz-books-accent' : ACTIVE_TAB === 'media' ? '--viz-media-accent' : '--accent';
    var fallback = ACTIVE_TAB === 'games' ? '#7c3aed' : ACTIVE_TAB === 'books' ? '#34b887' : '#c9a84c';
    root.style.setProperty('--vz', 'var(' + varName + ', ' + fallback + ')');
    var resolved = getComputedStyle(root).getPropertyValue(varName).trim() || fallback;
    root.style.setProperty('--vz-ink', pickContrastInk(resolved));
  }

  function activeItemCount(data) {
    if (ACTIVE_TAB === 'games') return data.games.length;
    if (ACTIVE_TAB === 'books') return data.booksRead.length;
    return data.media.length;
  }

  function activeNoun(count) {
    if (ACTIVE_TAB === 'games') return count === 1 ? 'game' : 'games';
    if (ACTIVE_TAB === 'books') return count === 1 ? 'book' : 'books';
    return count === 1 ? 'title' : 'titles';
  }

  function syncFilterControls() {
    var topY = $('year-select'), wrapY = $('wrapped-year'), wrapM = $('wrapped-month');
    if (topY) topY.value = YEAR;
    if (wrapY) wrapY.value = YEAR;
    if (wrapM) wrapM.value = MONTH;
    document.querySelectorAll('#month-filter .chip').forEach(function (c) {
      c.classList.toggle('selected', c.dataset.month === MONTH);
    });
  }

  function updateWrappedStudio(data) {
    var cnt = activeItemCount(data);
    var pText = periodLabel();
    var badge = $('wrapped-period-badge');
    if (badge) badge.textContent = pText + ' · ' + cnt + ' ' + activeNoun(cnt);

    var mock = $('wrapped-placeholder');
    if (mock) {
      var styleNames = { hero: 'Top 1', poster: 'Poster', minimal: 'Minimal' };
      var tabNames = { media: 'MOVIES & SERIES', games: 'GAMES', books: 'BOOKS' };
      mock.classList.toggle('is-paper', CARD_TONE === 'light');
      mock.classList.toggle('is-dark', CARD_TONE !== 'light');
      mock.classList.toggle('is-tall', CARD_STYLE === 'poster' || CARD_STYLE === 'hero');
      mock.classList.toggle('is-minimal', CARD_STYLE === 'minimal');
      mock.classList.toggle('is-hero', CARD_STYLE === 'hero');
      var ey = $('mock-eyebrow'), meta = $('mock-meta'), lay = $('mock-layout');
      if (ey) ey.textContent = (tabNames[ACTIVE_TAB] || 'PLAYLOG') + ' · ' + pText.toUpperCase();
      if (meta) meta.textContent = cnt ? (cnt + ' ' + activeNoun(cnt) + ' ready') : ('No entries in ' + pText);
      if (lay) lay.textContent = (styleNames[CARD_STYLE] || 'Minimal') + ' · ' + (CARD_TONE === 'light' ? 'Paper' : 'Dark');
    }
  }

  function resetWrappedPreview() {
    currentCanvas = null;
    var cw = $('canvas-wrap'), mock = $('wrapped-placeholder'), exp = $('wrapped-export-row'), hint = $('wrapped-zoom-hint'), msg = $('wrapped-card-message');
    if (cw) cw.style.display = 'none';
    if (mock) mock.style.display = '';
    if (exp) exp.hidden = true;
    if (hint) hint.hidden = true;
    if (msg) msg.style.display = 'none';
  }

  function render() {
    DRILL_MAP = {};
    applyTabAccent();
    var data = getFiltered();
    var root = $('stats-root');
    if (ACTIVE_TAB === 'games') root.innerHTML = renderGames(data);
    else if (ACTIVE_TAB === 'books') root.innerHTML = renderBooks(data);
    else root.innerHTML = renderMedia(data);

    syncFilterControls();
    updateWrappedStudio(data);
    $('wrapped-section').hidden = false;

    var resetBtn = $('st-reset-filter');
    if (resetBtn) {
      resetBtn.onclick = function () {
        YEAR = 'all'; MONTH = 'all';
        render();
        if (currentCanvas) generateInlineCard();
      };
    }
    root.querySelectorAll('[data-drill]').forEach(function (el) {
      el.addEventListener('click', function () { openDrill(el.dataset.drill); });
    });
    root.querySelectorAll('[data-go-tab]').forEach(function (el) {
      el.addEventListener('click', function () { switchTab(el.dataset.goTab); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    });
  }

  function populateYears() {
    var ys = {};
    ALL_ENTRIES.forEach(function (e) { if (e.yearWatched) ys[Number(e.yearWatched)] = true; });
    ALL_BOOKS.forEach(function (b) { var y = bookYM(b).y; if (y) ys[y] = true; });
    var sorted = Object.keys(ys).map(Number).sort(function (a, b) { return b - a; });
    [$('year-select'), $('wrapped-year')].forEach(function (sel) {
      if (!sel) return;
      sel.innerHTML = '<option value="all">All Years</option>';
      sorted.forEach(function (y) {
        var opt = document.createElement('option');
        opt.value = String(y);
        opt.textContent = String(y);
        sel.appendChild(opt);
      });
      sel.value = YEAR;
    });
  }

  function switchTab(tab) {
    ACTIVE_TAB = tab;
    document.querySelectorAll('#stats-type-pills .type-pill').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    resetWrappedPreview();
    render();
  }

  // ===== Clean Modern Canvas Wrapped Generator (No checkerboard, theme-adaptive!) =====
  function fitFont(ctx, text, maxW, startPx, weight, family) {
    var sz = startPx;
    while (sz > 20) {
      ctx.font = weight + ' ' + sz + 'px ' + family;
      if (ctx.measureText(text).width <= maxW) break;
      sz -= 2;
    }
    return sz;
  }

  function buildWrappedPayload(data) {
    var tab = ACTIVE_TAB;
    var p = computePersonality(data);
    var topItems = [], metrics = [], signatures = [], ratingBins = [], headline = '', quote = '';

    if (tab === 'books') {
      var pages = data.booksRead.reduce(function (s, b) { return s + (Number(b.pages) || 0); }, 0);
      var rAvg = avg(data.booksRead.filter(function (b) { return Number(b.bookRating) > 0; }).map(function (b) { return Number(b.bookRating); }));
      var topAu = topKey(data.booksRead.reduce(function (m, b) { if (b.author) m[b.author] = (m[b.author] || 0) + 1; return m; }, {}));
      var bPeak = peakMonthBucket(data.booksRead, bookYM);
      var ficPct = data.booksRead.length ? Math.round(data.booksRead.filter(function (b) { return b.fiction !== false; }).length / data.booksRead.length * 100) : 0;
      headline = data.booksRead.length + ' Book' + (data.booksRead.length === 1 ? '' : 's') + ' Read';
      metrics = [['Pages', pages.toLocaleString()], ['Avg Rating', rAvg != null ? rAvg.toFixed(1) + '/10' : '—'], ['Top Author', topAu ? topAu.key : '—']];
      signatures = [bPeak ? 'Peak: ' + bPeak.label : null, data.booksRead.length ? ficPct + '% Fiction' : null, data.booksWant.length ? data.booksWant.length + ' To-Read' : null].filter(Boolean);
      for (var bi = 1; bi <= 10; bi++) ratingBins.push(data.booksRead.filter(function (b) { return Math.round(Number(b.bookRating)) === bi; }).length);
      topItems = data.booksRead.slice().sort(function (a, b) { return (Number(b.bookRating) || 0) - (Number(a.bookRating) || 0); }).slice(0, 4);
      var qBook = topItems.filter(function (b) { return b.review && String(b.review).trim(); })[0];
      if (qBook) quote = String(qBook.review).trim();
    } else if (tab === 'games') {
      var gHrs = Math.round(data.games.reduce(function (s, e) { return s + gameHours(e); }, 0) * 10) / 10;
      var gAvg = avg(data.games.filter(function (e) { return Number(e.gameRating) > 0; }).map(function (e) { return Number(e.gameRating); }));
      var gg = genreRatingStats(data.games, function (e) { return Number(e.gameRating) || null; }, 1);
      var comp = data.games.filter(function (e) { return e.completionStatus === 'completed'; }).length;
      var gDecs = decadeStats(data.games).sort(function (a, b) { return b.items.length - a.items.length; });
      var gPeak = peakMonthBucket(data.games, function (e) { return { y: e.yearWatched, m: e.monthWatched }; });
      var finRate = data.games.length ? Math.round(comp / data.games.length * 100) : 0;
      headline = comp + ' Game' + (comp === 1 ? '' : 's') + ' Beaten';
      metrics = [['Playtime', gHrs + 'h'], ['Avg Score', gAvg != null ? gAvg.toFixed(1) + '/10' : '—'], ['Top Genre', gg.top ? gg.top.name : '—']];
      signatures = [gDecs[0] ? gDecs[0].label + ' Era' : null, gPeak ? 'Peak: ' + gPeak.label : null, data.games.length ? finRate + '% Finished' : null].filter(Boolean);
      for (var gi = 1; gi <= 10; gi++) ratingBins.push(data.games.filter(function (e) { return Math.round(Number(e.gameRating)) === gi; }).length);
      topItems = data.games.slice().sort(function (a, b) { return (Number(b.gameRating) || 0) - (Number(a.gameRating) || 0) || gameHours(b) - gameHours(a); }).slice(0, 4);
      var qGame = topItems.filter(function (e) { return e.review && String(e.review).trim(); })[0];
      if (qGame) quote = String(qGame.review).trim();
    } else {
      var mMins = data.media.reduce(function (s, e) { return s + mediaMins(e); }, 0);
      var mAvg = avg(data.media.filter(function (e) { return Number(e.rating) > 0; }).map(function (e) { return Number(e.rating); }));
      var mg = genreRatingStats(data.media, function (e) { return Number(e.rating) || null; }, 1);
      var mDecs = decadeStats(data.media).sort(function (a, b) { return b.items.length - a.items.length; });
      var mPeak = peakMonthBucket(data.media, function (e) { return { y: e.yearWatched, m: e.monthWatched }; });
      var moviesOnly = data.media.filter(function (e) { return e.type === 'movie'; });
      var thPct = moviesOnly.length ? Math.round(moviesOnly.filter(function (e) { return e.theatre; }).length / moviesOnly.length * 100) : 0;
      headline = data.media.length + ' Title' + (data.media.length === 1 ? '' : 's') + ' Watched';
      metrics = [['Watch Time', fmtH(mMins)], ['Avg Rating', mAvg != null ? mAvg.toFixed(1) + ' / 5' : '—'], ['Top Genre', mg.top ? mg.top.name : '—']];
      signatures = [mDecs[0] ? mDecs[0].label + ' Era' : null, mPeak ? 'Peak: ' + mPeak.label : null, moviesOnly.length ? thPct + '% Theatre' : null].filter(Boolean);
      for (var mi = 1; mi <= 5; mi++) ratingBins.push(data.media.filter(function (e) { return Math.round(Number(e.rating)) === mi; }).length);
      topItems = data.media.slice().sort(function (a, b) { return (Number(b.rating) || 0) - (Number(a.rating) || 0) || baseMins(b) - baseMins(a); }).slice(0, 4);
      var qMed = topItems.filter(function (e) { return e.review && String(e.review).trim(); })[0];
      if (qMed) quote = String(qMed.review).trim();
    }
    return { tab: tab, personality: p, headline: headline, metrics: metrics, signatures: signatures, ratingBins: ratingBins, topItems: topItems, quote: quote, period: periodLabel() };
  }

  function renderWrappedCanvas(style, toneOverride) {
    var data = getFiltered();
    var payload = buildWrappedPayload(data);
    if (!payload.topItems.length && payload.metrics.every(function (m) { return m[1] === '0' || m[1] === '0m' || m[1] === '0h' || m[1] === '—'; })) {
      return Promise.resolve(null);
    }
    var tone = toneOverride || CARD_TONE;
    var isLight = tone === 'light';
    var theme = AppWrapped.getTheme();
    var pal = AppWrapped.palette(theme, payload.tab === 'media' ? 'media' : payload.tab);
    var font = AppWrapped.fontForTheme(theme);
    var isTall = style === 'poster' || style === 'hero';
    var canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = isTall ? 1920 : 1350;
    var ctx = canvas.getContext('2d');

    var loadPromises = payload.topItems.slice(0, 4).map(function (it) {
      var u = it.bookStatus ? it.poster : AppUtils.getPosterUrl(it.poster, 500);
      return AppWrapped.loadImg(u);
    });

    return Promise.all([
      AppWrapped.loadFonts(['800 72px ' + font, '600 28px Inter, sans-serif']),
      Promise.all(loadPromises)
    ]).then(function (res) {
      var imgs = res[1];
      var W = canvas.width, H = canvas.height;
      // Extract dominant color from #1 poster for bespoke card glow (safe fallback to pal.accent)
      var accent = AppWrapped.extractAccent(imgs[0], pal.accent);
      var ink = isLight ? '#191714' : '#ffffff';
      var mute = isLight ? 'rgba(25,23,20,0.62)' : 'rgba(255,255,255,0.68)';
      var panelFill = isLight ? 'rgba(25,23,20,0.05)' : 'rgba(255,255,255,0.075)';
      var panelStroke = isLight ? 'rgba(25,23,20,0.12)' : 'rgba(255,255,255,0.14)';

      function drawPanel(x, y, w, h, r) {
        ctx.fillStyle = panelFill;
        AppUtils.roundRectPath(ctx, x, y, w, h, r); ctx.fill();
        ctx.strokeStyle = panelStroke; ctx.lineWidth = 1.5;
        AppUtils.roundRectPath(ctx, x, y, w, h, r); ctx.stroke();
      }

      // Background — Dark editorial gradient OR Warm Light Paper
      var bg = ctx.createLinearGradient(0, 0, W, H);
      if (isLight) {
        bg.addColorStop(0, '#faf6ee');
        bg.addColorStop(0.55, '#f2ece0');
        bg.addColorStop(1, '#e6dcc9');
      } else {
        bg.addColorStop(0, pal.bg0);
        bg.addColorStop(0.55, pal.bg1);
        bg.addColorStop(1, pal.bg2);
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      if (imgs[0]) AppWrapped.blurDraw(ctx, imgs[0], 0, 0, W, H, isLight ? 0.08 : (style === 'minimal' ? 0.14 : 0.28));
      var glow = ctx.createRadialGradient(W * 0.85, H * 0.12, 40, W * 0.85, H * 0.12, W * 0.72);
      glow.addColorStop(0, accent + (isLight ? '28' : '42'));
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);

      if (!isLight) {
        var shade = ctx.createLinearGradient(0, 0, 0, H);
        shade.addColorStop(0, 'rgba(0,0,0,0.22)');
        shade.addColorStop(0.65, 'rgba(0,0,0,0.45)');
        shade.addColorStop(1, 'rgba(0,0,0,0.82)');
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, W, H);
      }

      // For readability on light paper, deepen extracted colors so contrast stays crisp (AA+)
      var textAccent = accent;
      if (isLight) {
        var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(accent);
        if (m) {
          var r0 = parseInt(m[1], 16), g0 = parseInt(m[2], 16), b0 = parseInt(m[3], 16);
          var lum = (0.299 * r0 + 0.587 * g0 + 0.114 * b0) / 255;
          if (lum > 0.42) {
            var factor = 0.42 / lum;
            textAccent = 'rgb(' + Math.round(r0 * factor) + ',' + Math.round(g0 * factor) + ',' + Math.round(b0 * factor) + ')';
          }
        }
      }

      // Top hairline & eyebrow
      ctx.fillStyle = textAccent;
      ctx.fillRect(72, 74, 68, 6);
      ctx.textAlign = 'left';
      ctx.fillStyle = textAccent;
      ctx.font = '700 24px Inter, sans-serif';
      var tabTitle = { media: 'MOVIES & SERIES WRAPPED', games: 'GAMES WRAPPED', books: 'BOOKS WRAPPED' }[payload.tab] || 'PLAYLOG WRAPPED';
      ctx.fillText(tabTitle + '  ·  ' + payload.period.toUpperCase(), 72, 128);

      // Headline & Archetype
      ctx.fillStyle = ink;
      fitFont(ctx, payload.personality.title, W - 144, isTall ? 88 : 74, '800', font);
      ctx.fillText(payload.personality.title, 72, isTall ? 248 : 226);

      ctx.fillStyle = mute;
      ctx.font = '600 32px Inter, sans-serif';
      ctx.fillText(payload.headline, 72, isTall ? 310 : 284);

      // 3 Metric Cards
      var cardY = isTall ? 366 : 334;
      var cardW = Math.floor((W - 144 - 36) / 3);
      payload.metrics.forEach(function (m, i) {
        var cx = 72 + i * (cardW + 18);
        drawPanel(cx, cardY, cardW, 144, 24);
        ctx.fillStyle = mute;
        ctx.font = '600 18px Inter, sans-serif';
        ctx.fillText(m[0].toUpperCase(), cx + 26, cardY + 46);
        ctx.fillStyle = textAccent;
        fitFont(ctx, m[1], cardW - 44, 44, '800', 'Inter, sans-serif');
        ctx.fillText(AppWrapped.trunc(ctx, m[1], cardW - 44), cx + 26, cardY + 106);
      });

      // Signature Pill Strip (Top Era + Peak Month + Theatre/Finish/Fiction %)
      var listTop = cardY + 184;
      if (payload.signatures.length) {
        var sx = 72;
        ctx.font = '700 20px Inter, sans-serif';
        payload.signatures.forEach(function (txt) {
          var tw = ctx.measureText(txt).width + 36;
          if (sx + tw > W - 72) return;
          drawPanel(sx, listTop, tw, 46, 23);
          ctx.fillStyle = ink;
          ctx.fillText(txt, sx + 18, listTop + 30);
          sx += tw + 12;
        });
        listTop += 84;
      }

      // Hero Split Layout ('Top 1 Hero' 9:16 Instagram Story style)
      if (style === 'hero' && payload.topItems.length) {
        var hBoxY = listTop + 10;
        var heroW = 450, heroH = 675;
        if (imgs[0]) {
          ctx.save();
          ctx.shadowColor = isLight ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.6)';
          ctx.shadowBlur = 32;
          AppUtils.roundRectPath(ctx, 72, hBoxY, heroW, heroH, 26);
          ctx.clip();
          AppWrapped.drawCover(ctx, imgs[0], 72, hBoxY, heroW, heroH);
          ctx.restore();
        } else {
          drawPanel(72, hBoxY, heroW, heroH, 26);
        }
        ctx.fillStyle = textAccent;
        ctx.font = '800 22px Inter, sans-serif';
        ctx.fillText('#1 PICK', 72, hBoxY + heroH + 44);
        ctx.fillStyle = ink;
        fitFont(ctx, payload.topItems[0].title, heroW, 40, '800', font);
        ctx.fillText(AppWrapped.trunc(ctx, payload.topItems[0].title, heroW), 72, hBoxY + heroH + 92);

        // Right column: #2-#4 stacked cleanly
        var rx = 558, rw = W - 72 - rx, ry = hBoxY;
        ctx.fillStyle = textAccent;
        ctx.font = '700 20px Inter, sans-serif';
        ctx.fillText('RUNNERS-UP', rx, ry + 20);
        ry += 44;
        payload.topItems.slice(1, 4).forEach(function (it, i) {
          drawPanel(rx, ry, rw, 192, 22);
          var im = imgs[i + 1];
          if (im) {
            ctx.save();
            AppUtils.roundRectPath(ctx, rx + 18, ry + 18, 104, 156, 14);
            ctx.clip();
            AppWrapped.drawCover(ctx, im, rx + 18, ry + 18, 104, 156);
            ctx.restore();
          }
          var tx = im ? rx + 140 : rx + 22;
          ctx.fillStyle = textAccent;
          ctx.font = '800 20px Inter, sans-serif';
          ctx.fillText('#' + (i + 2), tx, ry + 54);
          ctx.fillStyle = ink;
          ctx.font = '700 26px Inter, sans-serif';
          ctx.fillText(AppWrapped.trunc(ctx, it.title, rx + rw - tx - 18), tx, ry + 96);
          ctx.fillStyle = mute;
          ctx.font = '600 21px Inter, sans-serif';
          var rStr = it.bookStatus ? (it.bookRating ? it.bookRating + '/10' : '') : it.type === 'game' ? (it.gameRating ? it.gameRating + '/10' : '') : (it.rating ? EMOJIS[it.rating] : '');
          ctx.fillText(rStr || '—', tx, ry + 136);
          ry += 212;
        });
        listTop = hBoxY + heroH + 148;
      } else {
        // Optional tilted 3-poster fan on Poster style
        if (style === 'poster' && imgs.filter(Boolean).length) {
          var validImgs = imgs.filter(Boolean).slice(0, 3);
          var pw = 290, ph = 435;
          validImgs.forEach(function (im, i) {
            var px = W / 2 + (i - (validImgs.length - 1) / 2) * 235 - pw / 2;
            var py = listTop + 26 + (i === 1 ? -18 : 22);
            var ang = (i - (validImgs.length - 1) / 2) * 0.07;
            ctx.save();
            ctx.translate(px + pw / 2, py + ph / 2);
            ctx.rotate(ang);
            ctx.shadowColor = isLight ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.55)';
            ctx.shadowBlur = 32;
            AppUtils.roundRectPath(ctx, -pw / 2, -ph / 2, pw, ph, 22);
            ctx.clip();
            AppWrapped.drawCover(ctx, im, -pw / 2, -ph / 2, pw, ph);
            ctx.restore();
          });
          listTop += 520;
        }

        // Top Picks Header + Mini Rating Sparkline!
        ctx.fillStyle = textAccent;
        ctx.font = '700 22px Inter, sans-serif';
        ctx.fillText('STANDOUTS', 72, listTop);

        if (payload.ratingBins.some(function (v) { return v > 0; })) {
          var spW = 190, spH = 44, spX = W - 72 - spW, spY = listTop - 32;
          var mxB = Math.max.apply(null, payload.ratingBins) || 1;
          var bw = (spW - (payload.ratingBins.length - 1) * 4) / payload.ratingBins.length;
          payload.ratingBins.forEach(function (v, idx) {
            var bh = v ? Math.max(6, Math.round(v / mxB * spH)) : 3;
            ctx.fillStyle = v ? textAccent : (isLight ? 'rgba(25,23,20,0.16)' : 'rgba(255,255,255,0.18)');
            AppUtils.roundRectPath(ctx, spX + idx * (bw + 4), spY + spH - bh, bw, bh, 3);
            ctx.fill();
          });
        }

        var rowY = listTop + 30;
        payload.topItems.slice(0, isTall ? 4 : 3).forEach(function (it, i) {
          drawPanel(72, rowY, W - 144, isTall ? 130 : 122, 22);
          var thumb = imgs[i];
          if (thumb) {
            ctx.save();
            AppUtils.roundRectPath(ctx, 94, rowY + 13, 66, isTall ? 104 : 96, 12);
            ctx.clip();
            AppWrapped.drawCover(ctx, thumb, 94, rowY + 13, 66, isTall ? 104 : 96);
            ctx.restore();
          }
          var tx = thumb ? 184 : 102;
          var ratingStr = it.bookStatus ? (it.bookRating ? it.bookRating + '/10' : '') : it.type === 'game' ? (it.gameRating ? it.gameRating + '/10' : '') : (it.rating ? EMOJIS[it.rating] : '');
          ctx.fillStyle = textAccent;
          ctx.textAlign = 'right';
          ctx.font = '800 30px Inter, sans-serif';
          var rWidth = ratingStr ? ctx.measureText(ratingStr).width + 32 : 0;
          if (ratingStr) ctx.fillText(ratingStr, W - 104, rowY + (isTall ? 74 : 70));
          ctx.textAlign = 'left';
          ctx.fillStyle = ink;
          ctx.font = '700 30px Inter, sans-serif';
          ctx.fillText(AppWrapped.trunc(ctx, it.title, W - 104 - tx - rWidth), tx, rowY + 56);
          ctx.fillStyle = mute;
          ctx.font = '500 22px Inter, sans-serif';
          var sub = it.bookStatus ? (it.author || 'Book') : it.type === 'game' ? (gameHours(it) ? gameHours(it) + 'h played' : 'Game') : (it.type === 'series' ? 'Series' : 'Movie') + (baseMins(it) ? ' · ' + fmtH(baseMins(it)) : '');
          ctx.fillText(AppWrapped.trunc(ctx, sub, W - 104 - tx - rWidth), tx, rowY + 92);
          rowY += (isTall ? 148 : 140);
        });
        listTop = rowY;
      }

      // Rating Sparkline on Hero layout too
      if (style === 'hero' && payload.ratingBins.some(function (v) { return v > 0; }) && listTop + 80 < H - 100) {
        var spW2 = 260, spH2 = 54, spX2 = 72, spY2 = listTop + 16;
        ctx.fillStyle = mute;
        ctx.font = '700 16px Inter, sans-serif';
        ctx.fillText('RATING SPREAD', spX2, spY2);
        var mxB2 = Math.max.apply(null, payload.ratingBins) || 1;
        var bw2 = (spW2 - (payload.ratingBins.length - 1) * 5) / payload.ratingBins.length;
        payload.ratingBins.forEach(function (v, idx) {
          var bh2 = v ? Math.max(7, Math.round(v / mxB2 * spH2)) : 3;
          ctx.fillStyle = v ? textAccent : (isLight ? 'rgba(25,23,20,0.16)' : 'rgba(255,255,255,0.18)');
          AppUtils.roundRectPath(ctx, spX2 + idx * (bw2 + 5), spY2 + 16 + spH2 - bh2, bw2, bh2, 3);
          ctx.fill();
        });
      }

      // Pull quote (when present & fits)
      if (payload.quote && listTop + 140 < H - 96) {
        ctx.fillStyle = mute;
        ctx.font = 'italic 500 25px Inter, sans-serif';
        ctx.fillText(AppWrapped.trunc(ctx, '“' + payload.quote + '”', W - 144), 72, H - 118);
      }

      // Footer
      ctx.fillStyle = mute;
      ctx.font = '600 22px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('Playlog  ·  Personal Media Diary', 72, H - 52);
      ctx.textAlign = 'right';
      ctx.fillStyle = textAccent;
      ctx.fillText(payload.personality.badge.toUpperCase(), W - 72, H - 52);

      currentFilename = 'playlog-wrapped-' + payload.tab + '-' + style + '-' + tone + '-' + String(YEAR).toLowerCase() + (MONTH === 'all' ? '' : '-m' + MONTH) + '.png';
      return canvas;
    });
  }

  function generateInlineCard() {
    var seq = ++GEN_SEQ;
    var btn = $('btn-generate'), msg = $('wrapped-card-message'), exp = $('wrapped-export-row'), mock = $('wrapped-placeholder'), hint = $('wrapped-zoom-hint');
    btn.disabled = true;
    btn.textContent = 'Building…';
    msg.style.display = 'none';
    renderWrappedCanvas(CARD_STYLE).then(function (canvas) {
      if (seq !== GEN_SEQ) return;
      btn.disabled = false;
      btn.textContent = '✨ Generate Card';
      if (!canvas) {
        resetWrappedPreview();
        msg.textContent = 'No entries in ' + periodLabel() + ' yet — try switching the timeframe above.';
        msg.style.display = 'block';
        return;
      }
      currentCanvas = canvas;
      if (mock) mock.style.display = 'none';
      AppWrapped.showPreview($('canvas-wrap'), $('wrapped-card-result'), canvas, 'Wrapped card preview');
      if (exp) exp.hidden = false;
      if (hint) hint.hidden = false;
    }).catch(function () {
      if (seq !== GEN_SEQ) return;
      btn.disabled = false;
      btn.textContent = '✨ Generate Card';
      AppUtils.showToast('Failed to build card.');
    });
  }

  function openStoryWrapped() {
    var data = getFiltered();
    var payload = buildWrappedPayload(data);
    var theme = AppWrapped.getTheme();
    var pal = AppWrapped.palette(theme, payload.tab === 'overview' ? 'media' : payload.tab);
    var idx = 0;

    var slides = [
      {
        html: '<span class="st-eyebrow" style="background:rgba(255,255,255,.16);color:#fff">' + esc(payload.period) + '</span>' +
          '<div style="margin:auto 0"><p style="font-size:13px;opacity:.75;margin-bottom:8px">YOUR ARCHETYPE</p>' +
          '<div class="story-big" style="color:' + pal.accent + ';font-size:38px">' + esc(payload.personality.title) + '</div>' +
          '<p style="margin-top:14px;font-size:15px;line-height:1.55;opacity:.9">' + esc(payload.personality.desc) + '</p></div>' +
          '<p style="font-size:12px;opacity:.6">Tap Next to unwrap your numbers →</p>'
      },
      {
        html: '<span class="st-eyebrow" style="background:rgba(255,255,255,.16);color:#fff">THE NUMBERS</span>' +
          '<div style="margin:auto 0"><div class="story-big" style="color:' + pal.accent + '">' + esc(payload.headline) + '</div>' +
          '<div style="display:grid;gap:10px;margin-top:22px">' + payload.metrics.map(function (m) {
            return '<div style="padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.1);display:flex;justify-content:space-between;align-items:center"><span style="opacity:.78;font-size:13px">' + esc(m[0]) + '</span><b style="font-size:18px;color:' + pal.accent + '">' + esc(m[1]) + '</b></div>';
          }).join('') + '</div></div><p style="font-size:12px;opacity:.6">Powered by your real Playlog diary</p>'
      },
      {
        html: '<span class="st-eyebrow" style="background:rgba(255,255,255,.16);color:#fff">STANDOUTS</span>' +
          '<div style="margin:auto 0"><h3 style="margin:0 0 8px;font-size:24px">Top of the pile</h3>' +
          '<div class="story-posters">' + payload.topItems.slice(0, 3).map(function (it) {
            var u = it.bookStatus ? it.poster : AppUtils.getPosterUrl(it.poster, 342);
            return u ? '<img src="' + esc(u) + '" alt="' + esc(it.title) + '">' : '<div style="aspect-ratio:2/3;border-radius:10px;background:rgba(255,255,255,.12);display:grid;place-items:center;padding:6px;text-align:center;font-size:11px">' + esc(it.title) + '</div>';
          }).join('') + '</div>' +
          (payload.quote ? '<div class="story-quote">“' + esc(payload.quote.slice(0, 180)) + '”</div>' : '') +
          '</div><p style="font-size:12px;opacity:.6">Next slide: Shareable Card →</p>'
      },
      { html: '<span class="st-eyebrow" style="background:rgba(255,255,255,.16);color:#fff">SHARE CARD</span><div class="story-canvas-slot" id="story-canvas-slot" style="margin:auto 0;text-align:center;padding:24px 0;opacity:.8">Rendering your card…</div><div></div>' }
    ];

    var ov = document.createElement('div');
    ov.className = 'story-overlay';
    ov.style.setProperty('--story-accent', pal.accent);
    ov.innerHTML =
      '<div class="story-shell">' +
        '<div class="story-progress" id="story-prog"></div>' +
        '<div class="story-frame" id="story-frame" style="background:linear-gradient(155deg,' + pal.bg0 + ',' + pal.bg1 + ' 55%,' + pal.bg2 + ')">' +
          '<button type="button" class="story-close" id="story-x" aria-label="Close">×</button>' +
          '<div id="story-body" style="display:flex;flex-direction:column;justify-content:space-between;flex:1"></div>' +
        '</div>' +
        '<div class="story-nav">' +
          '<button type="button" id="story-prev">← Back</button>' +
          '<button type="button" id="story-next" class="primary">Next →</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);

    var storyCanvas = null;
    function paintSlide() {
      ov.querySelector('#story-prog').innerHTML = slides.map(function (_, i) { return '<i class="' + (i <= idx ? 'done' : '') + '"></i>'; }).join('');
      ov.querySelector('#story-body').innerHTML = slides[idx].html;
      ov.querySelector('#story-prev').disabled = idx === 0;
      var nextBtn = ov.querySelector('#story-next');
      if (idx === slides.length - 1) {
        nextBtn.textContent = '⬇ Download PNG';
        var slot = ov.querySelector('#story-canvas-slot');
        renderWrappedCanvas('minimal').then(function (cv) {
          storyCanvas = cv;
          if (!slot.isConnected) return;
          if (cv) { slot.innerHTML = ''; slot.appendChild(cv); }
          else slot.textContent = 'Not enough entries for a card yet.';
        });
      } else {
        nextBtn.textContent = 'Next →';
      }
    }
    var close = function () { document.removeEventListener('keydown', onKey); ov.remove(); };
    var onKey = function (e) {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight' && idx < slides.length - 1) { idx++; paintSlide(); }
      if (e.key === 'ArrowLeft' && idx > 0) { idx--; paintSlide(); }
    };
    document.addEventListener('keydown', onKey);
    ov.querySelector('#story-x').onclick = close;
    ov.onclick = function (e) { if (e.target === ov) close(); };
    ov.querySelector('#story-prev').onclick = function () { if (idx > 0) { idx--; paintSlide(); } };
    ov.querySelector('#story-next').onclick = function () {
      if (idx < slides.length - 1) { idx++; paintSlide(); }
      else if (storyCanvas) downloadCanvas(storyCanvas);
    };
    paintSlide();
  }

  function downloadCanvas(canvas) {
    if (!canvas) return;
    if (canvas.toBlob) {
      canvas.toBlob(function (blob) {
        if (!blob) return;
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = currentFilename;
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      }, 'image/png');
    } else {
      var a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = currentFilename;
      a.click();
    }
  }

  // ===== Bootstrap =====
  function setupTabs() {
    var wrap = $('stats-type-pills');
    if (BOOKS_ON) {
      var bp = document.createElement('button');
      bp.type = 'button';
      bp.className = 'type-pill';
      bp.dataset.tab = 'books';
      bp.textContent = 'Books';
      wrap.appendChild(bp);
      wrap.classList.add('has-3');
    }
    var reqTab = new URLSearchParams(location.search).get('tab');
    if (reqTab === 'games' || reqTab === 'media' || (reqTab === 'books' && BOOKS_ON)) {
      ACTIVE_TAB = reqTab;
    }
    document.querySelectorAll('#stats-type-pills .type-pill').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === ACTIVE_TAB);
    });
    wrap.addEventListener('click', function (e) {
      var b = e.target.closest('.type-pill');
      if (b) switchTab(b.dataset.tab);
    });
  }

  AppAuth.requireAuth(function (user) {
    setupTabs();
    $('btn-back').onclick = function () {
      if (document.referrer && document.referrer.indexOf(location.origin) === 0 && history.length > 1) history.back();
      else location.href = '/home.html';
    };
    $('year-select').addEventListener('change', function () {
      YEAR = this.value;
      render();
      if (currentCanvas) generateInlineCard();
    });
    $('month-filter').addEventListener('click', function (e) {
      var c = e.target.closest('.chip');
      if (!c) return;
      MONTH = c.dataset.month;
      render();
      if (currentCanvas) generateInlineCard();
    });
    if ($('wrapped-year')) {
      $('wrapped-year').addEventListener('change', function () {
        YEAR = this.value;
        render();
        if (currentCanvas) generateInlineCard();
      });
    }
    if ($('wrapped-month')) {
      $('wrapped-month').addEventListener('change', function () {
        MONTH = this.value;
        render();
        if (currentCanvas) generateInlineCard();
      });
    }
    $('card-style').addEventListener('click', function (e) {
      var b = e.target.closest('.st-style-chip');
      if (!b) return;
      document.querySelectorAll('#card-style .st-style-chip').forEach(function (x) { x.classList.remove('active'); });
      b.classList.add('active');
      CARD_STYLE = b.dataset.style;
      updateWrappedStudio(getFiltered());
      if (currentCanvas) generateInlineCard();
    });
    if ($('card-tone')) {
      $('card-tone').addEventListener('click', function (e) {
        var b = e.target.closest('button[data-tone]');
        if (!b) return;
        document.querySelectorAll('#card-tone button').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        CARD_TONE = b.dataset.tone;
        updateWrappedStudio(getFiltered());
        if (currentCanvas) generateInlineCard();
      });
    }
    $('btn-generate').onclick = generateInlineCard;
    $('btn-open-story').onclick = openStoryWrapped;
    $('btn-story-inline').onclick = openStoryWrapped;
    $('btn-download').onclick = function () { downloadCanvas(currentCanvas); };
    $('btn-share').onclick = function () {
      if (!currentCanvas) return;
      AppUtils.shareCanvas(currentCanvas, currentFilename, 'My Playlog Wrapped').catch(function (err) {
        if (err && err.name !== 'AbortError') AppUtils.showToast(err.message || 'Share unavailable.');
      });
    };

    Promise.all([
      AppDB.getAllEntries(user.uid).catch(function () { return []; }),
      BOOKS_ON && AppDB.getBooks ? AppDB.getBooks(user.uid).catch(function () { return []; }) : Promise.resolve([])
    ]).then(function (results) {
      ALL_ENTRIES = results[0] || [];
      ALL_BOOKS = results[1] || [];
      populateYears();
      render();
    }).catch(function () {
      $('stats-root').innerHTML = '<div class="st-empty">Failed to load stats. Check your connection.</div>';
    });
  });
})();
