window.AppFlow = {
  undo: function (uid, id, data) {
    try { sessionStorage.setItem('pl-undo', JSON.stringify({ uid: uid, id: id, data: AppBackup._ser(data) })); } catch (e) { }
  },

  showUndo: function (uid, onDone) {
    var u = null;
    try { u = JSON.parse(sessionStorage.getItem('pl-undo') || 'null'); } catch (e) { }
    sessionStorage.removeItem('pl-undo');
    if (!u || u.uid !== uid) return;
    var tt = document.getElementById('toast'); if (tt) tt.classList.remove('show');
    var bar = document.createElement('div');
    bar.className = 'undo-bar';
    bar.innerHTML = '<span>Entry deleted</span><button type="button">Undo</button>';
    document.body.appendChild(bar);
    var timer = setTimeout(function () { bar.remove(); }, 7000), btn = bar.querySelector('button');
    btn.onclick = function () {
      clearTimeout(timer); btn.disabled = true; btn.textContent = '…';
      db.collection('users').doc(uid).collection('entries').doc(u.id).set(AppBackup._de(u.data)).then(function () {
        localStorage.removeItem('pl-entries'); bar.remove();
        AppUtils.showToast('Restored ✓');
        if (onDone) onDone();
      }).catch(function () { btn.disabled = false; btn.textContent = 'Undo'; AppUtils.showToast('Undo failed.'); });
    };
  },
  rewatch: function (title, year) {
    return new Promise(function (res) {
      var ov = document.createElement('div');
      ov.className = 'modal-overlay open';
      ov.innerHTML = '<div class="modal-box"><p class="modal-title">Already logged' + (year ? ' in ' + AppUtils.esc(year) : '') + '</p>' +
        '<p style="color:var(--text-muted);margin-bottom:20px">Add ' + AppUtils.esc(title) + ' as a rewatch?</p>' +
        '<button class="btn btn-primary" data-v="yes" style="margin-bottom:8px">Mark as rewatch</button>' +
        '<button class="btn btn-ghost" data-v="">Cancel</button></div>';
      ov.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        ov.remove(); res(b.dataset.v || null);
      });
      document.body.appendChild(ov);
    });
  },

  needs: function (e, name) {
    return e.type === 'game' && e.completionStatus === 'wishlist' &&
      ({ 'Completed Games': 'completed', 'Currently Playing': 'playing', 'Dropped Games': 'dropped' })[name];
  },

  move: function (uid, entry, pid, pname) {
    var st = AppFlow.needs(entry, pname);
    if (!st) return AppDB.moveEntry(uid, entry.id, pid).then(function () { return true; });
    return AppFlow.ask(entry, st).then(function (d) {
      if (!d) return false;
      d.playlistId = pid;
      return AppDB.updateEntry(uid, entry.id, d).then(function () { return true; });
    });
  },

  ask: function (entry, status) {
    return new Promise(function (resolve) {
      var now = new Date(), rating = null;
      var done = status === 'completed', drop = status === 'dropped', play = status === 'playing';
      var mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map(function (m, i) {
        return '<option value="' + (i + 1) + '"' + (i === now.getMonth() ? ' selected' : '') + '>' + m + '</option>';
      }).join('');
      var yr = ''; for (var y = now.getFullYear(); y >= 2015; y--) yr += '<option>' + y + '</option>';
      var ov = document.createElement('div');
      ov.className = 'modal-overlay open';
      ov.innerHTML = '<div class="modal-box" style="max-height:90vh;overflow-y:auto">' +
        '<p class="modal-title">' + ({ completed: 'Mark as Completed', playing: 'Start Playing', dropped: 'Mark as Dropped' })[status] + '</p>' +
        '<p class="modal-entry-title">' + AppUtils.esc(entry.title) + '</p>' +
        (play ? '' : '<label class="label">Rating (1–10)' + (done ? ' *' : '') + '</label><div class="number-rating-row" id="aw-rate" style="margin-bottom:16px"></div>') +
        '<label class="label">' + (play ? 'Started' : 'When did you play it?') + '</label>' +
        '<div style="display:flex;gap:8px;margin-bottom:16px"><select id="aw-m" class="input-field">' + mo + '</select><select id="aw-y" class="input-field">' + yr + '</select></div>' +
        '<label class="label">Hours played (optional)</label>' +
        '<input type="number" id="aw-h" class="input-field" min="0" max="9999" value="' + (Number(entry.playtime) || '') + '" style="margin-bottom:16px">' +
        (drop ? '<label class="label">Reason for dropping (optional)</label><textarea id="aw-r" class="input-field" rows="2" style="resize:none;margin-bottom:16px"></textarea>' : '') +
        (play ? '' : '<label class="label">Review (optional)</label><textarea id="aw-v" class="input-field" rows="3" style="resize:none"></textarea>') +
        '<div class="modal-actions"><button class="btn btn-ghost" id="aw-x">Cancel</button>' +
        '<button class="btn btn-primary" id="aw-ok"' + (done ? ' disabled' : '') + '>Save</button></div></div>';
      document.body.appendChild(ov);
      var q = function (s) { return ov.querySelector(s); }, ok = q('#aw-ok');
      if (!play) {
        var row = q('#aw-rate');
        for (var i = 1; i <= 10; i++) (function (n) {
          var b = document.createElement('button');
          b.className = 'num-rating-btn'; b.textContent = n;
          b.onclick = function () {
            AppUtils.hapticRating();
            row.querySelectorAll('.selected').forEach(function (x) { x.classList.remove('selected'); });
            b.classList.add('selected'); rating = n; ok.disabled = false;
          };
          row.appendChild(b);
        })(i);
      }
      q('#aw-x').onclick = function () { ov.remove(); resolve(null); };
      ok.onclick = function () {
        var m = +q('#aw-m').value, yv = +q('#aw-y').value;
        if (yv === now.getFullYear() && m > now.getMonth() + 1) return AppUtils.showToast('Pick a past or current month.');
        var pt = parseFloat(q('#aw-h').value);
        var d = { completionStatus: status, monthWatched: m, yearWatched: yv, playtime: isNaN(pt) || pt <= 0 ? null : Math.round(pt * 10) / 10 };
        if (!play) { d.gameRating = rating; d.review = q('#aw-v').value.trim() || null; }
        if (drop) d.dropReason = q('#aw-r').value.trim() || null;
        ov.remove(); resolve(d);
      };
    });
  }
};