(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  var gameId = params.get('gameId');
  var teamToken = params.get('teamToken');
  var loadingEl = document.getElementById('lineup-loading');
  var errorEl = document.getElementById('lineup-error');
  var contentEl = document.getElementById('lineup-content');
  var fixtureEl = document.getElementById('lineup-fixture');
  var teamTitleEl = document.getElementById('lineup-team-title');
  var sideEl = document.getElementById('lineup-side');
  var playersEl = document.getElementById('lineup-players');
  var saveButton = document.getElementById('btn-save-lineup');
  var addPlayerSection = document.getElementById('lineup-add-player');
  var newPlayerNameEl = document.getElementById('lineup-new-player-name');
  var newPlayerNumberEl = document.getElementById('lineup-new-player-number');
  var addPlayerButton = document.getElementById('btn-add-lineup-player');

  if (!gameId || !teamToken) {
    showError('此名單連結無效。請向聯賽管理員索取本場比賽的正確連結。');
    return;
  }

  function showError(message) {
    loadingEl.hidden = true;
    contentEl.hidden = true;
    errorEl.textContent = message;
    errorEl.hidden = false;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function selectedLineup() {
    var playerIds = [];
    var jerseyNumberOverrides = {};
    Array.prototype.slice.call(document.querySelectorAll('.lineup-player')).forEach(function (row) {
      var checkbox = row.querySelector('input[type="checkbox"]');
      var numberInput = row.querySelector('.lineup-game-number');
      if (!checkbox || !checkbox.checked) return;
      playerIds.push(checkbox.value);
      var number = numberInput ? numberInput.value.trim() : '';
      if (number) jerseyNumberOverrides[checkbox.value] = number;
    });
    return { playerIds: playerIds, jerseyNumberOverrides: jerseyNumberOverrides };
  }

  function render(data, preserveDraft) {
    loadingEl.hidden = true;
    if (!data || data.error) { showError((data && data.error) || '無法載入此場名單。'); return; }
    var game = data.game || {}, team = data.team || {};
    var date = typeof Utils !== 'undefined' ? Utils.formatDateWithDay(game.date) : game.date;
    var time = game.time ? (typeof Utils !== 'undefined' ? Utils.formatTime(game.time) : game.time) : '';
    fixtureEl.textContent = date + (time ? ' · ' + time : '') + (game.venue ? ' · ' + game.venue : '') + '｜對手：' + (data.opponentName || '—');
    teamTitleEl.textContent = team.name || '球隊';
    sideEl.textContent = (team.side || '') + ' 名單';
    var selected = {};
    var draftOverrides = (preserveDraft && preserveDraft.jerseyNumberOverrides) || {};
    if (preserveDraft && Array.isArray(preserveDraft.playerIds)) {
      preserveDraft.playerIds.forEach(function (id) { selected[String(id)] = true; });
    } else {
      (data.selectedPlayerIds || []).forEach(function (id) { selected[String(id)] = true; });
    }
    var players = data.players || [];
    playersEl.innerHTML = players.length ? players.map(function (player, idx) {
      var defaultNumber = player.number !== undefined && player.number !== null && player.number !== '' ? String(player.number) : '?';
      var override = draftOverrides[String(player.id)] !== undefined ? draftOverrides[String(player.id)] : (player.jerseyNumberOverride || '');
      var displayNumber = override || defaultNumber;
      var cbId = 'lineup-cb-' + idx;
      var numId = 'lineup-num-' + idx;
      return '<div class="lineup-player"><input id="' + cbId + '" type="checkbox" value="' + escapeHtml(player.id) + '"' + (selected[String(player.id)] ? ' checked' : '') + '><label for="' + cbId + '" class="lineup-player-number" data-default-number="' + escapeHtml(defaultNumber) + '">' + escapeHtml(displayNumber) + '</label><label for="' + cbId + '">' + escapeHtml(player.name || '未命名球員') + '</label><span class="lineup-number-field"><label for="' + numId + '">本場背號</label><input id="' + numId + '" class="lineup-game-number" type="text" inputmode="numeric" maxlength="3" value="' + escapeHtml(override) + '" placeholder="原：' + escapeHtml(defaultNumber) + '"></span></div>';
    }).join('') : '<div class="lineup-empty">目前沒有可選球員，請聯絡聯賽管理員。</div>';
    contentEl.hidden = false;
    if (!data.editable) {
      saveButton.hidden = true;
      if (addPlayerSection) addPlayerSection.hidden = true;
      var locked = document.createElement('div');
      locked.className = 'lineup-locked';
      locked.textContent = '此比賽的名單已鎖定，不能再修改。';
      playersEl.after(locked);
    } else {
      saveButton.hidden = false;
      saveButton.disabled = !players.length;
      if (addPlayerSection) addPlayerSection.hidden = false;
    }
  }

  function load(preserveDraft) {
    API.getGameLineupByToken(gameId, teamToken).then(function (data) {
      render(data, preserveDraft);
    }).catch(function (error) {
      showError(error.message || '無法載入此場名單，請稍後再試。');
    });
  }

  playersEl.addEventListener('input', function (event) {
    if (!event.target.classList.contains('lineup-game-number')) return;
    var row = event.target.closest('.lineup-player');
    var numberEl = row && row.querySelector('.lineup-player-number');
    if (numberEl) numberEl.textContent = event.target.value.trim() || numberEl.dataset.defaultNumber || '?';
  });

  saveButton.addEventListener('click', function () {
    var lineup = selectedLineup();
    if (!lineup.playerIds.length) {
      alert('請至少選擇一位上陣球員。');
      return;
    }
    saveButton.disabled = true;
    saveButton.textContent = '儲存中…';
    API.savePublicGameRoster(gameId, teamToken, lineup.playerIds, lineup.jerseyNumberOverrides).then(function () {
      saveButton.textContent = '✓ 名單已儲存';
      window.setTimeout(function () { saveButton.textContent = '✓ 儲存本場上陣名單'; saveButton.disabled = false; }, 1800);
    }).catch(function (error) {
      alert(error.message || '儲存失敗，請重試。');
      saveButton.textContent = '✓ 儲存本場上陣名單';
      saveButton.disabled = false;
    });
  });

  if (addPlayerButton) addPlayerButton.addEventListener('click', function () {
    var name = newPlayerNameEl ? newPlayerNameEl.value.trim() : '';
    var number = newPlayerNumberEl ? newPlayerNumberEl.value.trim() : '';
    if (!name) { alert('請輸入新球員名稱。'); return; }
    addPlayerButton.disabled = true;
    addPlayerButton.textContent = '加入中…';
    API.createPublicPlayer(teamToken, name, number).then(function (res) {
      var draft = selectedLineup();
      if (res && res.playerId) draft.playerIds.push(String(res.playerId));
      if (newPlayerNameEl) newPlayerNameEl.value = '';
      if (newPlayerNumberEl) newPlayerNumberEl.value = '';
      load(draft);
      alert('新球員已加入並自動勾選，請記得按「儲存本場上陣名單」。');
    }).catch(function (error) {
      alert(error.message || '新增球員失敗，請重試。');
    }).finally(function () {
      addPlayerButton.disabled = false;
      addPlayerButton.textContent = '加入名單';
    });
  });

  load();
})();
