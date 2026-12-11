/**
 * ALL-IN Basketball League — 球隊自助管理頁面
 * 球隊隊長透過 ?token=xxx 連結管理球隊資料及球員名單
 */
(function () {
  'use strict';

  var token = new URLSearchParams(window.location.search).get('token');
  var loadingEl = document.getElementById('loading-msg');
  var errorEl = document.getElementById('error-msg');
  var teamSection = document.getElementById('team-section');
  var teamMsg = document.getElementById('team-msg');
  var playersBody = document.getElementById('players-body');
  var playerForm = document.getElementById('player-form');
  var playerFormTitle = document.getElementById('player-form-title');

  var currentTeam = null;
  var currentPlayers = [];
  var editingPlayerId = null;
  var teamLogoImport = ImageImport.createController({
    input: 't-logo',
    preview: 't-logo-preview',
    maxSize: 520,
    minSize: 120,
    quality: 0.76,
    minQuality: 0.28,
    maxDataUrlLength: 38000,
    outputType: 'image/jpeg',
    onError: function (err) { showTeamMsg((err && err.message) || '圖片匯入失敗', 'error'); }
  });
  var playerPhotoImport = ImageImport.createController({
    input: 'p-photo',
    preview: 'p-photo-preview',
    maxSize: 480,
    minSize: 120,
    quality: 0.72,
    minQuality: 0.26,
    maxDataUrlLength: 38000,
    outputType: 'image/jpeg',
    onError: function (err) { showTeamMsg((err && err.message) || '圖片匯入失敗', 'error'); }
  });
  var playerLeaderPhotoImport = ImageImport.createController({
    input: 'p-leader-photo',
    preview: 'p-leader-photo-preview',
    maxSize: 560,
    minSize: 140,
    quality: 0.72,
    minQuality: 0.26,
    maxDataUrlLength: 38000,
    outputType: 'image/jpeg',
    onError: function (err) { showTeamMsg((err && err.message) || '圖片匯入失敗', 'error'); }
  });

  if (!token) {
    showError('無效的連結，缺少球隊 token 參數。請聯絡聯賽管理員取得正確連結。');
    return;
  }

  loadTeamData();

  // --- Event Listeners ---
  document.getElementById('btn-save-team').addEventListener('click', saveTeam);
  document.getElementById('btn-add-player').addEventListener('click', function () {
    editingPlayerId = null;
    playerFormTitle.textContent = '新增球員';
    clearPlayerForm();
    playerForm.hidden = false;
  });
  document.getElementById('btn-cancel-player').addEventListener('click', function () {
    playerForm.hidden = true;
  });
  document.getElementById('btn-save-player').addEventListener('click', savePlayer);

  // Color picker sync
  document.getElementById('t-jersey-home-color').addEventListener('input', function () {
    document.getElementById('t-jersey-home').value = this.value;
  });
  document.getElementById('t-jersey-away-color').addEventListener('input', function () {
    document.getElementById('t-jersey-away').value = this.value;
  });

  function loadTeamData() {
    API.get('teamByToken', { token: token })
      .then(function (data) {
        loadingEl.hidden = true;
        currentTeam = data.team;
        currentPlayers = data.players || [];
        renderTeam();
        renderPlayers();
        teamSection.hidden = false;
      })
      .catch(function (err) {
        showError(err.message || '載入失敗，請確認連結是否正確。');
      });
  }

  function renderTeam() {
    document.getElementById('team-title').textContent = currentTeam.name + ' — 球隊管理';
    document.getElementById('t-name').value = currentTeam.name || '';
    teamLogoImport.setValue(currentTeam.logo || '');
    document.getElementById('t-captain').value = currentTeam.captain || '';
    document.getElementById('t-whatsapp').value = currentTeam.captainWhatsApp || '';
    document.getElementById('t-desc').value = currentTeam.description || '';
    document.getElementById('t-jersey-home').value = currentTeam.jerseyHome || '';
    document.getElementById('t-jersey-away').value = currentTeam.jerseyAway || '';
    // Try to set color picker from stored hex or leave default
    if (currentTeam.jerseyHome && currentTeam.jerseyHome.charAt(0) === '#') {
      document.getElementById('t-jersey-home-color').value = currentTeam.jerseyHome;
    }
    if (currentTeam.jerseyAway && currentTeam.jerseyAway.charAt(0) === '#') {
      document.getElementById('t-jersey-away-color').value = currentTeam.jerseyAway;
    }
  }

  function renderPlayers() {
    playersBody.innerHTML = '';
    if (currentPlayers.length === 0) {
      playersBody.innerHTML = '<tr><td colspan="5" class="text-muted">尚未新增球員</td></tr>';
      return;
    }
    currentPlayers.forEach(function (p) {
      var tr = document.createElement('tr');
      var photoHtml = p.photo ? '<img src="' + esc(p.photo) + '" alt="" style="width:32px;height:32px;border-radius:50%;object-fit:cover">' : '-';
      tr.innerHTML =
        '<td data-label="背號">' + esc(p.number !== '' && p.number != null ? p.number : '-') + '</td>' +
        '<td data-label="姓名">' + esc(p.name) + '</td>' +
        '<td data-label="位置">' + esc(p.position || '-') + '</td>' +
        '<td data-label="照片">' + photoHtml + '</td>' +
        '<td data-label="操作">' +
        '<button class="btn btn-sm btn-outline btn-edit-p" data-id="' + esc(p.id) + '">編輯</button> ' +
        '<button class="btn btn-sm btn-outline btn-del-p" data-id="' + esc(p.id) + '">刪除</button>' +
        '</td>';
      playersBody.appendChild(tr);
    });
    bindPlayerButtons();
  }

  function bindPlayerButtons() {
    playersBody.querySelectorAll('.btn-edit-p').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-id');
        var p = currentPlayers.find(function (x) { return x.id === id; });
        if (!p) return;
        editingPlayerId = id;
        playerFormTitle.textContent = '編輯球員';
        document.getElementById('p-name').value = p.name || '';
        document.getElementById('p-number').value = (p.number != null) ? p.number : '';
        document.getElementById('p-position').value = p.position || '';
        playerPhotoImport.setValue(p.photo || '');
        playerLeaderPhotoImport.setValue(p.leaderPhoto || '');
        playerForm.hidden = false;
      });
    });
    playersBody.querySelectorAll('.btn-del-p').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-id');
        if (!confirm('確定刪除此球員？')) return;
        API.post('publicDeletePlayer', { teamToken: token, playerId: id })
          .then(function () { showTeamMsg('球員已刪除', 'success'); loadTeamData(); })
          .catch(function (err) { showTeamMsg(err.message || '刪除失敗', 'error'); });
      });
    });
  }

  function saveTeam() {
    teamLogoImport.ready().then(function () {
    var data = {
      teamToken: token,
      name: document.getElementById('t-name').value.trim(),
      captain: document.getElementById('t-captain').value.trim(),
      captainWhatsApp: document.getElementById('t-whatsapp').value.trim(),
      description: document.getElementById('t-desc').value.trim(),
      jerseyHome: document.getElementById('t-jersey-home').value.trim() || document.getElementById('t-jersey-home-color').value,
      jerseyAway: document.getElementById('t-jersey-away').value.trim() || document.getElementById('t-jersey-away-color').value
    };
    if (teamLogoImport.isDirty()) data.logo = teamLogoImport.getValue();
    if (!data.name) { showTeamMsg('球隊名稱為必填', 'error'); return; }
    API.post('publicUpdateTeam', data)
      .then(function () { showTeamMsg('球隊資料已更新', 'success'); loadTeamData(); })
      .catch(function (err) { showTeamMsg(formatSaveError(err, '更新失敗'), 'error'); });
    }).catch(function (err) { showTeamMsg((err && err.message) || '圖片處理失敗，請重新選擇較小圖片', 'error'); });
  }

  function savePlayer() {
    Promise.all([playerPhotoImport.ready(), playerLeaderPhotoImport.ready()]).then(function () {
    var data = {
      teamToken: token,
      name: document.getElementById('p-name').value.trim(),
      number: document.getElementById('p-number').value.trim(),
      position: document.getElementById('p-position').value
    };
    if (!editingPlayerId || playerPhotoImport.isDirty()) data.photo = playerPhotoImport.getValue();
    if (!editingPlayerId || playerLeaderPhotoImport.isDirty()) data.leaderPhoto = playerLeaderPhotoImport.getValue();
    if (!data.name) { showTeamMsg('球員姓名為必填', 'error'); return; }

    var action = editingPlayerId ? 'publicUpdatePlayer' : 'publicCreatePlayer';
    if (editingPlayerId) data.playerId = editingPlayerId;

    API.post(action, data)
      .then(function () {
        showTeamMsg(editingPlayerId ? '球員已更新' : '球員已新增', 'success');
        playerForm.hidden = true;
        clearPlayerForm();
        loadTeamData();
      })
      .catch(function (err) { showTeamMsg(formatSaveError(err, '儲存失敗'), 'error'); });
    }).catch(function (err) { showTeamMsg((err && err.message) || '圖片處理失敗，請重新選擇較小圖片', 'error'); });
  }

  function formatSaveError(err, fallback) {
    var message = err && err.message ? err.message : fallback;
    if (message === 'Failed to fetch' || message === 'NetworkError when attempting to fetch resource.') {
      return '儲存失敗：圖片或資料可能太大，請重新選擇較小圖片後再試。';
    }
    if (message === '請求超時') {
      return '儲存逾時：圖片或資料可能太大，請重新選擇較小圖片後再試。';
    }
    return message || fallback;
  }

  function clearPlayerForm() {
    document.getElementById('p-name').value = '';
    document.getElementById('p-number').value = '';
    document.getElementById('p-position').value = '';
    playerPhotoImport.setValue('');
    playerLeaderPhotoImport.setValue('');
  }

  function showError(msg) {
    loadingEl.hidden = true;
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }

  function showTeamMsg(text, type) {
    teamMsg.textContent = text;
    teamMsg.className = 'admin-message admin-message--' + type;
    teamMsg.hidden = false;
    setTimeout(function () { teamMsg.hidden = true; }, 4000);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
})();
