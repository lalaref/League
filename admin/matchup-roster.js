(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  var gameId = params.get('gameId');
  var requestedSeasonId = params.get('seasonId') || '';
  var detailEl = document.getElementById('matchup-game-detail');
  var teamsEl = document.getElementById('matchup-teams');
  var statusEl = document.getElementById('matchup-status');
  var saveButton = document.getElementById('btn-save-matchup-roster');
  var liveEntryLink = document.getElementById('btn-start-live-entry');

  if (!gameId || !detailEl || !teamsEl || !saveButton) {
    if (detailEl) detailEl.textContent = '缺少比賽資料，請從時間員記錄台重新選擇比賽。';
    return;
  }

  var game = null;
  var playersBySide = { home: [], away: [] };
  var hasUnsavedChanges = false;
  var hasSavedRoster = false;
  var activeSavePromise = null;
  var isNavigatingToLive = false;

  function showStatus(message, type) {
    statusEl.textContent = message;
    statusEl.className = 'admin-message admin-message--' + (type || 'info');
    statusEl.hidden = false;
  }

  function escapeHtml(value) {
    var div = document.createElement('div');
    div.textContent = value || '';
    return div.innerHTML;
  }

  function handoffKey() {
    return 'allin_matchup_roster_handoff_' + String(gameId);
  }

  function writeRosterHandoff(homePlayerIds, awayPlayerIds) {
    try {
      sessionStorage.setItem(handoffKey(), JSON.stringify({
        gameId: String(gameId),
        homePlayerIds: homePlayerIds.map(String),
        awayPlayerIds: awayPlayerIds.map(String),
        savedAt: Date.now()
      }));
    } catch (error) { /* ignore storage errors */ }
  }

  function renderTeam(side, players, selectedIds, numberOverrides) {
    var isHome = side === 'home';
    var name = isHome ? (game.homeTeamName || game.homeTeamId) : (game.awayTeamName || game.awayTeamId);
    var selected = {};
    var overrides = numberOverrides || {};
    (selectedIds || []).forEach(function (id) { selected[String(id)] = true; });
    var list = players.map(function (player) {
      var override = overrides[String(player.id)];
      var rawNumber = override || player.number;
      var number = rawNumber !== undefined && rawNumber !== null && rawNumber !== '' ? rawNumber : '?';
      return '<label class="matchup-player"><input class="matchup-player-checkbox" type="checkbox" data-side="' + side + '" value="' + escapeHtml(player.id) + '"' + (selected[String(player.id)] ? ' checked' : '') + '><span>#' + escapeHtml(number) + ' ' + escapeHtml(player.name || '未命名球員') + '</span></label>';
    }).join('');
    return '<section class="matchup-team matchup-team--' + side + '"><h2>' + (isHome ? '主隊：' : '客隊：') + escapeHtml(name) + '</h2><div class="matchup-player-list">' + (list || '<p class="matchup-empty">此隊暫未有可選球員。</p>') + '</div></section>';
  }

  function selectedIds(side) {
    return Array.prototype.slice.call(document.querySelectorAll('.matchup-player-checkbox[data-side="' + side + '"]:checked')).map(function (checkbox) { return checkbox.value; });
  }

  function setBusy(busy) {
    saveButton.disabled = busy || !playersBySide.home.length || !playersBySide.away.length;
    if (liveEntryLink) {
      if (busy) {
        liveEntryLink.setAttribute('aria-disabled', 'true');
        liveEntryLink.setAttribute('tabindex', '-1');
      } else if (game) {
        liveEntryLink.removeAttribute('aria-disabled');
        liveEntryLink.removeAttribute('tabindex');
      }
    }
  }

  function performSave(pendingMessage, successMessage) {
    var homePlayerIds = selectedIds('home');
    var awayPlayerIds = selectedIds('away');
    if (!homePlayerIds.length || !awayPlayerIds.length) {
      showStatus('主隊及客隊均須至少選擇一位上陣球員。', 'error');
      return Promise.reject(new Error('validation'));
    }
    setBusy(true);
    if (pendingMessage) showStatus(pendingMessage, 'info');
    var savePromise = API.saveGameRoster(gameId, homePlayerIds, awayPlayerIds).then(function () {
      hasUnsavedChanges = false;
      hasSavedRoster = true;
      writeRosterHandoff(homePlayerIds, awayPlayerIds);
      if (successMessage) showStatus(successMessage, 'success');
      return { homePlayerIds: homePlayerIds, awayPlayerIds: awayPlayerIds };
    }).catch(function (error) {
      showStatus(error.message || '名單儲存失敗，請重試。', 'error');
      throw error;
    }).finally(function () {
      if (activeSavePromise === savePromise) activeSavePromise = null;
      setBusy(false);
    });
    activeSavePromise = savePromise;
    return savePromise;
  }

  function load() {
    Promise.all([API.getBoxScore(gameId), API.getGameRoster(gameId)]).then(function (results) {
      var boxscore = results[0] || {};
      var saved = results[1] || {};
      game = boxscore.game;
      if (!game) throw new Error('找不到此比賽');
      if (String(game.status || '').toLowerCase() === 'completed' || String(game.status || '').toLowerCase() === 'cancelled') {
        throw new Error('此比賽已完成或取消，不能再設定上陣名單');
      }
      if (liveEntryLink) {
        var seasonId = requestedSeasonId || (game.seasonId ? String(game.seasonId) : '');
        var href = 'boxscore.html?timekeeper=1&gameId=' + encodeURIComponent(gameId);
        if (seasonId) href += '&seasonId=' + encodeURIComponent(seasonId);
        liveEntryLink.href = href;
      }
      return Promise.all([API.getPlayers(game.homeTeamId), API.getPlayers(game.awayTeamId)]).then(function (rosters) {
        playersBySide.home = (rosters[0] || []).filter(function (player) { return String(player.teamId) === String(game.homeTeamId); });
        playersBySide.away = (rosters[1] || []).filter(function (player) { return String(player.teamId) === String(game.awayTeamId); });
        var date = typeof Utils !== 'undefined' ? Utils.formatDateWithDay(game.date) : game.date;
        var time = game.time ? (typeof Utils !== 'undefined' ? Utils.formatTime(game.time) : game.time) : '';
        detailEl.textContent = date + (time ? ' · ' + time : '') + '｜' + (game.homeTeamName || game.homeTeamId) + ' vs ' + (game.awayTeamName || game.awayTeamId);
        teamsEl.innerHTML = renderTeam('home', playersBySide.home, saved.homePlayerIds, saved.homeJerseyNumberOverrides) + renderTeam('away', playersBySide.away, saved.awayPlayerIds, saved.awayJerseyNumberOverrides);
        hasUnsavedChanges = false;
        hasSavedRoster = !!(saved.homePlayerIds && saved.homePlayerIds.length && saved.awayPlayerIds && saved.awayPlayerIds.length);
        setBusy(false);
        if (hasSavedRoster) showStatus('已載入已儲存的上陣名單，可隨時修改後重新儲存或直接開始即時記錄。', 'info');
      });
    }).catch(function (error) {
      detailEl.textContent = '無法載入此場比賽。';
      teamsEl.innerHTML = '<div class="matchup-empty">請返回時間員記錄台後再試。</div>';
      showStatus(error.message || '載入失敗', 'error');
    });
  }

  teamsEl.addEventListener('change', function (event) {
    if (event.target && event.target.classList.contains('matchup-player-checkbox')) {
      hasUnsavedChanges = true;
    }
  });

  saveButton.addEventListener('click', function () {
    performSave('正在儲存上陣名單…', '上陣名單已儲存。進入即時記錄台時會自動載入，無須再選球員。').catch(function () {});
  });

  if (liveEntryLink) {
    liveEntryLink.addEventListener('click', function (event) {
      event.preventDefault();
      if (!game || isNavigatingToLive || (!playersBySide.home.length && !playersBySide.away.length)) return;
      var targetHref = liveEntryLink.href;
      var homePlayerIds = selectedIds('home');
      var awayPlayerIds = selectedIds('away');
      if (!homePlayerIds.length || !awayPlayerIds.length) {
        showStatus('主隊及客隊均須至少選擇一位上陣球員。', 'error');
        return;
      }
      isNavigatingToLive = true;
      var ready = activeSavePromise
        ? (showStatus('正在等待名單儲存完成並進入即時記錄…', 'info'), activeSavePromise.then(function () {
            if (hasUnsavedChanges) return performSave('正在儲存上陣名單並進入即時記錄…', '');
            writeRosterHandoff(selectedIds('home'), selectedIds('away'));
          }))
        : ((hasUnsavedChanges || !hasSavedRoster)
            ? performSave('正在儲存上陣名單並進入即時記錄…', '')
            : (writeRosterHandoff(homePlayerIds, awayPlayerIds), Promise.resolve()));
      ready.then(function () {
        window.location.href = targetHref;
      }).catch(function () {
        isNavigatingToLive = false;
      });
    });
  }

  load();
})();
