/**
 * ALL-IN Basketball League — Box Score 輸入介面
 * 需求：7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 12.6
 * 功能：出席球員選擇、OREB/DREB 分開輸入、Q1-Q4 節分
 */
(function () {
  'use strict';

  // Keep UI order aligned with scorer workflow.
  // Note: fgm now included — must match table header order in boxscore.html
  var STAT_FIELDS = ['fouls','pts','fgm','fga','tpm','tpa','ftm','fta','oreb','dreb','ast','stl','blk','to'];
  var seasonSelect = document.getElementById('season-select');
  var gameSelect = document.getElementById('game-select');
  var messageEl = document.getElementById('boxscore-message');
  var desktopWrapper = document.getElementById('boxscore-desktop');
  var mobileWrapper = document.getElementById('boxscore-mobile');
  var actionsEl = document.getElementById('boxscore-actions');
  var submitBtn = document.getElementById('btn-submit-boxscore');
  var updateBtn = document.getElementById('btn-update-boxscore');
  var mvpSelectEl = document.getElementById('mvp-select');
  var mvpAutoCheckEl = document.getElementById('mvp-auto-check');
  var swipeHint = document.getElementById('swipe-hint');
  var playerIndicator = document.getElementById('player-indicator');
  var boxscoreBody = document.getElementById('boxscore-body');
  var attendanceSection = document.getElementById('attendance-section');
  var attendanceHome = document.getElementById('attendance-home');
  var attendanceAway = document.getElementById('attendance-away');
  var confirmAttendanceBtn = document.getElementById('btn-confirm-attendance');
  var quarterSection = document.getElementById('quarter-scores-section');
  var urlParams = new URLSearchParams(window.location.search);
  var requestedGameId = urlParams.get('gameId');
  var requestedSeasonId = urlParams.get('seasonId');
  var timekeeperMode = urlParams.get('timekeeper') === '1';

  var currentGame = null;
  var allRosterPlayers = []; // all players from both teams
  var allPlayers = [];       // only attending players
  var existingBoxScore = null;
  var mobileCurrentIndex = 0;
  var pendingGuestCreations = 0; // tracks in-flight createPlayer calls
  var guestSyncNeedsReload = false; // never submit a temporary guest ID
  var rosterLoadToken = 0; // discards late responses from a previously selected game
  var rosterPersistTimer = null; // debounces saveGameRoster server writes
  var rosterWriteQueue = Promise.resolve(); // serializes saveGameRoster writes to avoid LockService 409s

  loadSeasons();
  seasonSelect.addEventListener('change', function () { loadGames(seasonSelect.value); });
  gameSelect.addEventListener('change', function () {
    if (gameSelect.value) loadGameRosters(gameSelect.value);
    else hideBoxScore();
  });
  submitBtn.addEventListener('click', handleSubmit);
  updateBtn.addEventListener('click', handleUpdate);
  if (mvpSelectEl) mvpSelectEl.addEventListener('change', updateMvpProfileLink);
  if (mvpSelectEl && mvpAutoCheckEl) {
    mvpSelectEl.addEventListener('change', function () {
      // Manual MVP choice overrides auto-selection
      if (mvpAutoCheckEl.checked) mvpAutoCheckEl.checked = false;
    });
    mvpAutoCheckEl.addEventListener('change', function () {
      if (mvpAutoCheckEl.checked) autoSelectMvp();
    });
  }
  boxscoreBody.addEventListener('input', onStatInput);
  mobileWrapper.addEventListener('input', onStatInput);
  confirmAttendanceBtn.addEventListener('click', confirmAttendance);
  var addRosterBtn = document.getElementById('btn-add-roster-player');
  var addGuestBtn = document.getElementById('btn-add-guest-player');
  var reloadRosterBtn = document.getElementById('btn-reload-roster');
  if (addRosterBtn) addRosterBtn.addEventListener('click', addRosterPlayer);
  if (addGuestBtn) addGuestBtn.addEventListener('click', addGuestPlayer);
  if (reloadRosterBtn) reloadRosterBtn.addEventListener('click', reloadRosterPlayers);
  document.addEventListener('allin:boxscoreShowSparePicker', handleShowSparePicker);
  document.addEventListener('allin:boxscoreJerseyNumberChanged', handleJerseyNumberChanged);

  function loadSeasons() {
    API.getSeasons().then(function (seasons) {
      seasonSelect.innerHTML = '<option value="">--</option>';
      var defaultSeason = getDefaultSeason(seasons || []);
      (seasons || []).forEach(function (s) {
        var o = document.createElement('option');
        o.value = s.id; o.textContent = s.name;
        seasonSelect.appendChild(o);
      });
      var initialSeason = null;
      if (requestedSeasonId) {
        initialSeason = (seasons || []).find(function (s) { return String(s.id) === String(requestedSeasonId); }) || null;
      }
      initialSeason = initialSeason || defaultSeason;
      if (initialSeason) { seasonSelect.value = initialSeason.id; loadGames(initialSeason.id); }
    }).catch(function () { showMessage(I18n.t('error.loadFailed'), 'error'); });
  }

  function getDefaultSeason(seasons) {
    for (var s3 = 0; s3 < seasons.length; s3++) {
      if (isActiveSeason(seasons[s3]) && isSeasonThree(seasons[s3])) return seasons[s3];
    }
    for (var s1 = 0; s1 < seasons.length; s1++) {
      if (isActiveSeason(seasons[s1]) && isSeasonOne(seasons[s1])) return seasons[s1];
    }
    for (var i = seasons.length - 1; i >= 0; i--) {
      if (isActiveSeason(seasons[i])) return seasons[i];
    }
    return seasons[seasons.length - 1];
  }

  function isActiveSeason(season) {
    return season && String(season.status || '').toLowerCase() === 'active';
  }

  function isSeasonOne(season) {
    if (!season) return false;
    var name = String(season.name || season.id || '').toLowerCase();
    return season.id === '845ca40d-4346-448f-bbe2-06b4104bdbda'
      || /season\s*1/.test(name)
      || name.indexOf('第一') !== -1
      || String(season.minGamesForRanking || '') === '7';
  }

  function isSeasonThree(season) {
    if (!season) return false;
    var format = String(season.formatVersion || season.competitionFormat || season.format || '').toLowerCase();
    var name = String(season.name || season.id || '').toLowerCase();
    return format === 'season3' || format === 'season-3' || format === 's3' || /(?:season|s)\s*0?3\b/.test(name) || /第\s*(?:三|3)\s*(?:季|屆)/.test(name);
  }

  function loadGames(seasonId) {
    hideBoxScore();
    if (!seasonId) {
      gameSelect.innerHTML = '<option value="">--</option>';
      gameSelect.disabled = true; return;
    }
    API.getGames(seasonId).then(function (games) {
      var sortedGames = (games || []).slice().sort(function (a, b) {
        return String(b.date || '').localeCompare(String(a.date || '')) || String(b.time || '').localeCompare(String(a.time || ''));
      });
      gameSelect.innerHTML = '<option value="">--</option>';
      gameSelect.disabled = false;
      sortedGames.forEach(function (g) {
        var o = document.createElement('option'); o.value = g.id;
        var dateStr = Utils.formatDateWithDay(g.date);
        var timeStr = Utils.formatTime(g.time);
        o.textContent = dateStr + (timeStr ? ' ' + timeStr : '') + ' — ' + (g.homeTeamName || g.homeTeamId) + ' vs ' + (g.awayTeamName || g.awayTeamId) + (g.status === 'completed' ? ' ✓' : '');
        gameSelect.appendChild(o);
      });
      if (requestedGameId) {
        if (sortedGames.some(function (g) { return String(g.id) === String(requestedGameId); })) {
          gameSelect.value = requestedGameId;
          var directGameId = requestedGameId;
          requestedGameId = '';
          loadGameRosters(directGameId);
        } else if (!requestedSeasonId) {
          var fallbackGameId = requestedGameId;
          API.getBoxScore(fallbackGameId).then(function (boxData) {
            var targetSeasonId = boxData && boxData.game && boxData.game.seasonId ? String(boxData.game.seasonId) : '';
            if (targetSeasonId && targetSeasonId !== String(seasonSelect.value)) {
              requestedSeasonId = targetSeasonId;
              seasonSelect.value = targetSeasonId;
              loadGames(targetSeasonId);
            }
          }).catch(function () {});
        }
      }
    }).catch(function () { showMessage(I18n.t('error.loadFailed'), 'error'); });
  }

  function loadGameRosters(gameId) {
    var loadToken = ++rosterLoadToken;
    showMessage(I18n.t('common.loading'), 'info');
    var _boxData = null;
    var _savedGameRoster = null;
    Promise.all([
      API.getBoxScore(gameId),
      API.getGames(seasonSelect.value),
      API.getTeams(seasonSelect.value),
      API.getGameRoster(gameId)
    ]).then(function (r) {
      if (loadToken !== rosterLoadToken || gameSelect.value !== gameId) return null;
      _boxData = r[0]; var games = r[1] || []; var teams = r[2] || []; _savedGameRoster = r[3] || null;
      currentGame = games.find(function (g) { return String(g.id) === String(gameId); }) || null;
      console.log('[BoxScore] currentGame:', JSON.stringify(currentGame));

      // Client-side team name resolution — always override from teams list
      if (currentGame && teams.length > 0) {
        var teamMap = {};
        teams.forEach(function (t) { teamMap[t.id] = t.name; });
        var resolvedHome = teamMap[currentGame.homeTeamId];
        var resolvedAway = teamMap[currentGame.awayTeamId];
        console.log('[BoxScore] resolved home=' + resolvedHome + ' away=' + resolvedAway);
        if (resolvedHome) currentGame.homeTeamName = resolvedHome;
        if (resolvedAway) currentGame.awayTeamName = resolvedAway;
      }
      if (!currentGame) return [[], []];
      return Promise.all([API.getPlayers(currentGame.homeTeamId), API.getPlayers(currentGame.awayTeamId)]);
    }).then(function (playerResults) {
      if (!playerResults || loadToken !== rosterLoadToken || gameSelect.value !== gameId) return;
      var rawHome = playerResults[0] || [];
      var rawAway = playerResults[1] || [];
      var homeId = currentGame ? currentGame.homeTeamId : '';
      var awayId = currentGame ? currentGame.awayTeamId : '';
      var homePlayers = rawHome.filter(function(p) { return String(p.teamId) === String(homeId); });
      var awayPlayers = rawAway.filter(function(p) { return String(p.teamId) === String(awayId); });
      console.log('[BoxScore] filtered home=' + homePlayers.length + ' away=' + awayPlayers.length);
      var seen = {};
      var dedup = function (arr) {
        return arr.filter(function (p) {
          if (seen[p.id]) return false;
          seen[p.id] = true;
          return true;
        });
      };
      var hp = dedup(homePlayers).map(function(p){ return Object.assign({},p,{teamId:homeId,teamName:currentGame.homeTeamName||homeId,side:'home',profileNumber:p.number!=null&&p.number!==''?String(p.number):''}); });
      var ap = dedup(awayPlayers).map(function(p){ return Object.assign({},p,{teamId:awayId,teamName:currentGame.awayTeamName||awayId,side:'away',profileNumber:p.number!=null&&p.number!==''?String(p.number):''}); });
      var homeNumberOverrides = (_savedGameRoster && _savedGameRoster.homeJerseyNumberOverrides) || {};
      var awayNumberOverrides = (_savedGameRoster && _savedGameRoster.awayJerseyNumberOverrides) || {};
      hp = hp.map(function(player) { var override = homeNumberOverrides[String(player.id)]; return override ? Object.assign({}, player, { number: override }) : player; });
      ap = ap.map(function(player) { var override = awayNumberOverrides[String(player.id)]; return override ? Object.assign({}, player, { number: override }) : player; });
      allRosterPlayers = hp.concat(ap);
      console.log('[BoxScore] allRosterPlayers count=' + allRosterPlayers.length);

      var hasExisting = _boxData && (
        (Array.isArray(_boxData.homeStats) && _boxData.homeStats.length > 0) ||
        (Array.isArray(_boxData.awayStats) && _boxData.awayStats.length > 0)
      );
      if (hasExisting) {
        existingBoxScore = _boxData; buildFromExisting(_boxData);
      } else {
        existingBoxScore = null;
        if (mvpAutoCheckEl) mvpAutoCheckEl.checked = true;
        if (allRosterPlayers.length === 0) {
          showMessage('找不到球員資料。請先在球員管理頁面新增球員。', 'error'); return;
        }
        var savedHomeIds = Array.isArray(_savedGameRoster && _savedGameRoster.homePlayerIds) ? _savedGameRoster.homePlayerIds.map(String) : [];
        var savedAwayIds = Array.isArray(_savedGameRoster && _savedGameRoster.awayPlayerIds) ? _savedGameRoster.awayPlayerIds.map(String) : [];
        var handoff = consumeRosterHandoff(gameId);
        if (handoff) {
          if (!savedHomeIds.length && handoff.homePlayerIds.length) savedHomeIds = handoff.homePlayerIds;
          if (!savedAwayIds.length && handoff.awayPlayerIds.length) savedAwayIds = handoff.awayPlayerIds;
        }
        var uniqueIds = function(ids) {
          var map = {};
          return ids.filter(function(id) {
            if (!id || map[id]) return false;
            map[id] = true;
            return true;
          });
        };
        savedHomeIds = uniqueIds(savedHomeIds);
        savedAwayIds = uniqueIds(savedAwayIds);
        if (savedHomeIds.length && savedAwayIds.length) {
          var rosterById = {};
          allRosterPlayers.forEach(function(player) { rosterById[String(player.id)] = player; });
          var selectedHome = savedHomeIds.map(function(id) { return rosterById[id]; }).filter(function(player) { return player && player.side === 'home'; });
          var selectedAway = savedAwayIds.map(function(id) { return rosterById[id]; }).filter(function(player) { return player && player.side === 'away'; });
          if (selectedHome.length > 0 && selectedAway.length > 0) {
            allPlayers = selectedHome.concat(selectedAway);
            attendanceSection.hidden = true;
            showQuarterScores();
            populateMvpSelect();
            renderBoxScore();
            var skipped = (savedHomeIds.length - selectedHome.length) + (savedAwayIds.length - selectedAway.length);
            showMessage(
              skipped > 0
                ? '已載入預先設定的上陣名單（略過 ' + skipped + ' 位已不在球隊名單的球員）；如有臨時更改，可在下方管理名單。'
                : '已載入預先設定的上陣名單；如有臨時更改，可在下方管理名單。',
              skipped > 0 ? 'info' : 'success'
            );
            return;
          }
          showAttendanceSelection(savedHomeIds, savedAwayIds, '預先設定的上陣名單與目前球員資料不符，請重新確認出席名單。', 'error');
          return;
        }
        showAttendanceSelection(savedHomeIds, savedAwayIds);
      }
    }).catch(function () {
      if (loadToken !== rosterLoadToken || gameSelect.value !== gameId) return;
      existingBoxScore = null;
      showMessage(I18n.t('error.loadFailed'), 'error');
    });
  }

  // loadTeamPlayers is superseded by the chained roster fetch inside loadGameRosters

  function consumeRosterHandoff(targetGameId) {
    try {
      var key = 'allin_matchup_roster_handoff_' + String(targetGameId);
      var raw = sessionStorage.getItem(key);
      if (!raw) return null;
      sessionStorage.removeItem(key);
      var data = JSON.parse(raw);
      if (!data || String(data.gameId) !== String(targetGameId)) return null;
      if (data.savedAt && (Date.now() - Number(data.savedAt)) > 5 * 60 * 1000) return null;
      return {
        homePlayerIds: Array.isArray(data.homePlayerIds) ? data.homePlayerIds.map(String) : [],
        awayPlayerIds: Array.isArray(data.awayPlayerIds) ? data.awayPlayerIds.map(String) : []
      };
    } catch (error) {
      return null;
    }
  }

  // --- Attendance Selection ---
  function showAttendanceSelection(preselectedHomeIds, preselectedAwayIds, noticeMessage, noticeType) {
    // Hide boxscore UI elements only (don't reset currentGame)
    desktopWrapper.hidden = true; mobileWrapper.hidden = true; actionsEl.hidden = true; swipeHint.hidden = true;
    quarterSection.hidden = true;
    attendanceHome.innerHTML = '';
    attendanceAway.innerHTML = '';
    var homeLabel = document.createElement('h4');
    homeLabel.textContent = (currentGame.homeTeamName || currentGame.homeTeamId) + ' (主隊)';
    attendanceHome.appendChild(homeLabel);
    var awayLabel = document.createElement('h4');
    awayLabel.textContent = (currentGame.awayTeamName || currentGame.awayTeamId) + ' (客隊)';
    attendanceAway.appendChild(awayLabel);

    var preselected = {};
    (preselectedHomeIds || []).concat(preselectedAwayIds || []).forEach(function (id) {
      preselected[String(id)] = true;
    });

    allRosterPlayers.forEach(function (p, idx) {
      var container = p.side === 'home' ? attendanceHome : attendanceAway;
      var label = document.createElement('label');
      label.className = 'admin-attendance-item';
      var cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = !!preselected[String(p.id)];
      cb.dataset.rosterIndex = idx;
      label.appendChild(cb);
      var span = document.createElement('span');
      span.textContent = ' #' + (p.number != null && p.number !== '' ? p.number : '?') + ' ' + p.name;
      label.appendChild(span);
      container.appendChild(label);
    });

    attendanceSection.hidden = false;
    if (noticeMessage) showMessage(noticeMessage, noticeType || 'info');
    else hideMessage();
  }

  function confirmAttendance() {
    var checkboxes = attendanceSection.querySelectorAll('input[type="checkbox"]');
    allPlayers = [];
    checkboxes.forEach(function (cb) {
      if (cb.checked) {
        var idx = parseInt(cb.dataset.rosterIndex, 10);
        allPlayers.push(allRosterPlayers[idx]);
      }
    });
    if (allPlayers.length === 0) {
      showMessage('請至少選擇一位出席球員', 'error'); return;
    }
    attendanceSection.hidden = true;
    showQuarterScores();
    populateMvpSelect();
    renderBoxScore();
    persistRosterSelection();
    hideMessage();
  }

  function populateMvpSelect() {
    var mvpSelect = document.getElementById('mvp-select');
    var mvpSection = document.getElementById('mvp-section');
    if (!mvpSelect || !mvpSection) return;
    mvpSelect.innerHTML = '<option value="">-- 選擇 MVP --</option>';
    allPlayers.forEach(function (p) {
      var opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = '#' + (p.number != null && p.number !== '' ? p.number : '?') + ' ' + p.name + ' (' + (p.teamName || '') + ')';
      mvpSelect.appendChild(opt);
    });
    mvpSection.hidden = false;
    updateMvpProfileLink();
    autoSelectMvp();
  }

  function updateMvpProfileLink() {
    var profileBox = document.getElementById('mvp-profile-box');
    var profileLink = document.getElementById('mvp-profile-link');
    if (!profileBox || !profileLink || !mvpSelectEl) return;

    var playerId = mvpSelectEl.value;
    if (!playerId) {
      profileBox.hidden = true;
      profileLink.removeAttribute('href');
      return;
    }

    var player = allPlayers.find(function (p) { return p.id === playerId; }) || null;
    var playerLabel = player ? ('#' + (player.number != null && player.number !== '' ? player.number : '?') + ' ' + player.name) : playerId;

    profileLink.href = '../player.html?id=' + encodeURIComponent(playerId);
    profileLink.textContent = '查看球員檔案：' + playerLabel;
    profileBox.hidden = false;
  }

  function buildFromExisting(boxData) {
    allPlayers = [];
    var profileNumberById = {};
    allRosterPlayers.forEach(function (p) { profileNumberById[String(p.id)] = p.profileNumber != null ? String(p.profileNumber) : ''; });
    var map = function (stats, side) {
      return (stats||[]).map(function(s){
        var profile = profileNumberById[String(s.playerId)];
        return {id:s.playerId,name:s.playerName||s.playerId,number:s.number!=null?s.number:'',profileNumber:profile!==undefined?profile:(s.number!=null?String(s.number):''),teamId:s.teamId,teamName:s.teamName||s.teamId,side:side,stats:s};
      });
    };
    allPlayers = map(boxData.homeStats,'home').concat(map(boxData.awayStats,'away'));
    // Load existing quarter scores
    var game = boxData.game || {};
    showQuarterScores();
    populateMvpSelect();
    // Set existing MVP
    if (game.mvpPlayerId) {
      var mvpSelect = document.getElementById('mvp-select');
      if (mvpSelect) mvpSelect.value = game.mvpPlayerId;
    }
    // 已完成的比賽保留原本的 MVP：自動 MVP 預設關閉，除非管理員自行重新開啟
    if (gameIsCompleted() && mvpAutoCheckEl) mvpAutoCheckEl.checked = false;
    updateMvpProfileLink();
    ['homeQ1','homeQ2','homeQ3','homeQ4','awayQ1','awayQ2','awayQ3','awayQ4'].forEach(function(qf) {
      var el = document.getElementById('qs-' + qf);
      if (el) el.value = game[qf] ? game[qf] : '';
    });
    updateQuarterTotals();
    renderBoxScore(); submitBtn.hidden = true; updateBtn.hidden = false; hideMessage();
  }

  function showQuarterScores() {
    if (!currentGame) return;
    var homeLabel = document.getElementById('qs-home-label');
    var awayLabel = document.getElementById('qs-away-label');
    if (homeLabel) homeLabel.textContent = currentGame.homeTeamName || currentGame.homeTeamId || '主隊';
    if (awayLabel) awayLabel.textContent = currentGame.awayTeamName || currentGame.awayTeamId || '客隊';
    quarterSection.hidden = false;
    attachQuarterListeners();
  }

  function attachQuarterListeners() {
    ['homeQ1','homeQ2','homeQ3','homeQ4','awayQ1','awayQ2','awayQ3','awayQ4'].forEach(function(qf) {
      var el = document.getElementById('qs-' + qf);
      if (el) el.addEventListener('input', updateQuarterTotals);
    });
  }

  function updateQuarterTotals() {
    var homeTotal = 0, awayTotal = 0;
    ['homeQ1','homeQ2','homeQ3','homeQ4'].forEach(function(qf) {
      var el = document.getElementById('qs-' + qf);
      homeTotal += el ? (parseInt(el.value, 10) || 0) : 0;
    });
    ['awayQ1','awayQ2','awayQ3','awayQ4'].forEach(function(qf) {
      var el = document.getElementById('qs-' + qf);
      awayTotal += el ? (parseInt(el.value, 10) || 0) : 0;
    });
    var homeTotalEl = document.getElementById('qs-homeTotal');
    var awayTotalEl = document.getElementById('qs-awayTotal');
    if (homeTotalEl) homeTotalEl.value = homeTotal || '';
    if (awayTotalEl) awayTotalEl.value = awayTotal || '';
  }

  function syncRenderedStatsToPlayers() {
    allPlayers.forEach(function (player, idx) {
      var hasRenderedInputs = !!getInput(idx, 'pts');
      if (!hasRenderedInputs) return;
      player.stats = player.stats || {};
      STAT_FIELDS.forEach(function (field) {
        var input = getInput(idx, field);
        player.stats[field] = input ? (parseInt(input.value, 10) || 0) : 0;
      });
    });
  }

  function renderBoxScore() {
    renderDesktopTable(); renderMobileCards();
    desktopWrapper.hidden = false; mobileWrapper.hidden = false; actionsEl.hidden = false;
    if (!existingBoxScore) { submitBtn.hidden = false; updateBtn.hidden = true; }
    updateTeamPointTotals();
    updateEffDisplay();
    updateSwipeHint();
    refreshAddPlayerDropdown();
  }

  function renderDesktopTable() {
    boxscoreBody.innerHTML = '';
    var curSide = '';
    var curTeamName = '';
    allPlayers.forEach(function (p, idx) {
      if (p.side !== curSide) {
        if (curSide) appendTeamTotalRow(curSide, curTeamName);
        curSide = p.side;
        curTeamName = p.teamName;
        var hr = document.createElement('tr'); hr.className = 'admin-team-header-row';
        var hc = document.createElement('td'); hc.colSpan = STAT_FIELDS.length + 3;
        hc.className = 'admin-team-header';
        hc.textContent = p.teamName + ' (' + I18n.t(p.side === 'home' ? 'admin.homeTeamPlayers' : 'admin.awayTeamPlayers') + ')';
        hr.appendChild(hc); boxscoreBody.appendChild(hr);
      }
      var tr = document.createElement('tr'); tr.dataset.playerIndex = idx; tr.dataset.playerId = p.id; tr.dataset.side = p.side;
      var nc = document.createElement('td'); nc.className = 'admin-player-name';
      nc.textContent = '#' + (p.number != null && p.number !== '' ? p.number : '?') + ' ' + p.name; tr.appendChild(nc);
      STAT_FIELDS.forEach(function (f) {
        var td = document.createElement('td'); td.className = 'admin-input-cell stat-col-' + f;
        var inp = document.createElement('input');
        inp.type = 'text'; inp.inputMode = 'numeric'; inp.pattern = '[0-9]*';
        inp.className = 'admin-stat-input'; inp.dataset.playerIndex = idx; inp.dataset.field = f;
        inp.id = 'stat-' + idx + '-' + f;
        inp.setAttribute('aria-label', p.name + ' ' + f.toUpperCase());
        inp.placeholder = '0';
        if (p.stats && p.stats[f] !== undefined && p.stats[f] !== '' && p.stats[f] !== 0) inp.value = p.stats[f];
        if (f === 'pts') inp.addEventListener('input', updateTeamPointTotals);
        td.appendChild(inp);
        var err = document.createElement('span'); err.className = 'admin-field-error';
        err.id = 'err-' + idx + '-' + f; err.setAttribute('role','alert'); err.hidden = true;
        td.appendChild(err); tr.appendChild(td);
      });
      var etd = document.createElement('td'); etd.className = 'admin-eff-cell stat-col-eff';
      var effVal = document.createElement('span'); effVal.className = 'admin-eff-value';
      effVal.id = 'eff-' + idx; effVal.textContent = '0';
      etd.appendChild(effVal); tr.appendChild(etd);
      // Remove button column
      var rtd = document.createElement('td'); rtd.className = 'admin-op-col';
      var rbtn = document.createElement('button');
      rbtn.className = 'admin-btn-remove'; rbtn.type = 'button';
      rbtn.setAttribute('aria-label', '移除 ' + p.name);
      rbtn.textContent = '✕';
      (function(i){ rbtn.addEventListener('click', function(){ removePlayer(i); }); })(idx);
      rtd.appendChild(rbtn); tr.appendChild(rtd);
      boxscoreBody.appendChild(tr);
    });
    if (curSide) appendTeamTotalRow(curSide, curTeamName);
  }

  function appendTeamTotalRow(side, teamName) {
    var tr = document.createElement('tr');
    tr.className = 'admin-team-total-row';
    var label = document.createElement('td');
    label.className = 'admin-team-total-label';
    label.textContent = (teamName || '') + ' 總得分';
    tr.appendChild(label);
    STAT_FIELDS.forEach(function (f) {
      var td = document.createElement('td');
      td.className = 'admin-team-total-cell stat-col-' + f;
      if (f === 'pts') {
        var span = document.createElement('span');
        span.className = 'admin-team-total-points';
        span.id = 'team-total-pts-' + side;
        span.textContent = '0';
        td.appendChild(span);
      }
      tr.appendChild(td);
    });
    tr.appendChild(document.createElement('td')); // eff
    tr.appendChild(document.createElement('td')); // op
    boxscoreBody.appendChild(tr);
  }

  function renderMobileCards() {
    mobileWrapper.innerHTML = ''; mobileCurrentIndex = 0;
    var summary = document.createElement('div');
    summary.className = 'admin-mobile-team-totals';
    summary.innerHTML = '<div><span>主隊總得分</span><strong id="mobile-total-pts-home">0</strong></div>'
      + '<div><span>客隊總得分</span><strong id="mobile-total-pts-away">0</strong></div>';
    mobileWrapper.appendChild(summary);
    allPlayers.forEach(function (p, idx) {
      var card = document.createElement('div');
      card.className = 'admin-player-card' + (idx === 0 ? ' active' : '');
      card.dataset.playerIndex = idx;
      var hdr = document.createElement('div'); hdr.className = 'admin-player-card-header';
      hdr.innerHTML = '<span class="admin-player-card-team">' + esc(p.teamName) + '</span>' +
        '<span class="admin-player-card-name">#' + esc(p.number != null && p.number !== '' ? String(p.number) : '?') + ' ' + esc(p.name) + '</span>';
      var rbtn = document.createElement('button');
      rbtn.className = 'admin-btn-remove'; rbtn.type = 'button';
      rbtn.setAttribute('aria-label', '移除 ' + p.name);
      rbtn.textContent = '✕';
      (function(i){ rbtn.addEventListener('click', function(){ removePlayer(i); }); })(idx);
      hdr.appendChild(rbtn);
      card.appendChild(hdr);
      var grid = document.createElement('div'); grid.className = 'admin-stat-grid';
      STAT_FIELDS.forEach(function (f) {
        var item = document.createElement('div'); item.className = 'admin-stat-item stat-col-' + f;
        var lbl = document.createElement('label'); lbl.className = 'admin-stat-label';
        lbl.setAttribute('for','mob-'+idx+'-'+f); lbl.textContent = f.toUpperCase(); item.appendChild(lbl);
        var inp = document.createElement('input');
        inp.type = 'text'; inp.inputMode = 'numeric'; inp.pattern = '[0-9]*';
        inp.className = 'admin-stat-input'; inp.id = 'mob-'+idx+'-'+f;
        inp.dataset.playerIndex = idx; inp.dataset.field = f;
        inp.placeholder = '0';
        if (p.stats && p.stats[f] !== undefined && p.stats[f] !== '' && p.stats[f] !== 0) inp.value = p.stats[f];
        (function (index, field, mobileInput) {
          mobileInput.addEventListener('input', function () {
            var desktopInput = document.getElementById('stat-' + index + '-' + field);
            if (desktopInput) desktopInput.value = mobileInput.value;
            if (field === 'pts') updateTeamPointTotals();
          });
        })(idx, f, inp);
        if (f === 'pts') inp.addEventListener('input', updateTeamPointTotals);
        item.appendChild(inp);
        var err = document.createElement('span'); err.className = 'admin-field-error';
        err.id = 'mob-err-'+idx+'-'+f; err.setAttribute('role','alert'); err.hidden = true;
        item.appendChild(err); grid.appendChild(item);
      });
      var effItem = document.createElement('div'); effItem.className = 'admin-stat-item stat-col-eff';
      var effLbl = document.createElement('label'); effLbl.className = 'admin-stat-label';
      effLbl.textContent = 'EFF'; effItem.appendChild(effLbl);
      var effVal = document.createElement('span'); effVal.className = 'admin-eff-value';
      effVal.id = 'mob-eff-' + idx; effVal.textContent = '0';
      effItem.appendChild(effVal); grid.appendChild(effItem);
      card.appendChild(grid); mobileWrapper.appendChild(card);
    });
    setupSwipe();
  }

  function updateTeamPointTotals() {
    var totals = { home: 0, away: 0 };
    allPlayers.forEach(function (p, idx) {
      var side = p.side === 'away' ? 'away' : 'home';
      totals[side] += getStatNumeric(idx, 'pts');
    });
    setTotalText('team-total-pts-home', totals.home);
    setTotalText('team-total-pts-away', totals.away);
    setTotalText('mobile-total-pts-home', totals.home);
    setTotalText('mobile-total-pts-away', totals.away);
  }

  function getStatNumeric(idx, field) {
    var desktop = document.getElementById('stat-' + idx + '-' + field);
    var mobile = document.getElementById('mob-' + idx + '-' + field);
    var source = document.activeElement === mobile ? mobile : desktop;
    if ((!source || source.value === '') && mobile && mobile.value !== '') source = mobile;
    return source ? (parseInt(source.value, 10) || 0) : 0;
  }

  function setTotalText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = String(value || 0);
  }

  // --- EFF / 自動 MVP ---
  function computeEff(stats) {
    var pts = stats.pts || 0, oreb = stats.oreb || 0, dreb = stats.dreb || 0;
    var ast = stats.ast || 0, stl = stats.stl || 0, blk = stats.blk || 0;
    var fgm = stats.fgm || 0, fga = stats.fga || 0;
    var ftm = stats.ftm || 0, fta = stats.fta || 0, to = stats.to || 0;
    return pts + oreb + dreb + ast + stl + blk - (fga - fgm) - (fta - ftm) - to;
  }

  function readPlayerStats(idx) {
    var stats = {};
    STAT_FIELDS.forEach(function (f) { stats[f] = getStatNumeric(idx, f); });
    return stats;
  }

  function hasPlayed(stats) {
    return STAT_FIELDS.some(function (f) { return stats[f] > 0; });
  }

  function updateEffDisplay() {
    allPlayers.forEach(function (p, idx) {
      var eff = computeEff(readPlayerStats(idx));
      var desktopEl = document.getElementById('eff-' + idx);
      var mobileEl = document.getElementById('mob-eff-' + idx);
      if (desktopEl) desktopEl.textContent = String(eff);
      if (mobileEl) mobileEl.textContent = String(eff);
    });
  }

  function gameIsCompleted() {
    return !!currentGame && String(currentGame.status || '').toLowerCase() === 'completed';
  }

  function autoSelectMvp() {
    if (!mvpAutoCheckEl || !mvpAutoCheckEl.checked || !mvpSelectEl) return;
    var best = null;
    allPlayers.forEach(function (p, idx) {
      var stats = readPlayerStats(idx);
      if (!hasPlayed(stats)) return;
      var eff = computeEff(stats);
      if (!best || eff > best.eff || (eff === best.eff && stats.pts > best.pts)) {
        best = { playerId: p.id, eff: eff, pts: stats.pts };
      }
    });
    if (!best) return;
    mvpSelectEl.value = best.playerId;
    updateMvpProfileLink();
  }

  function onStatInput() {
    updateEffDisplay();
    autoSelectMvp();
  }

  var swipeBound = false;
  function setupSwipe() {
    if (swipeBound) return;
    swipeBound = true;
    var startX = 0;
    mobileWrapper.addEventListener('touchstart', function(e){ startX = e.touches[0].clientX; }, {passive:true});
    mobileWrapper.addEventListener('touchend', function(e){
      var diff = e.changedTouches[0].clientX - startX;
      if (Math.abs(diff) > 50) {
        if (diff < 0 && mobileCurrentIndex < allPlayers.length - 1) showMobileCard(mobileCurrentIndex + 1);
        else if (diff > 0 && mobileCurrentIndex > 0) showMobileCard(mobileCurrentIndex - 1);
      }
    }, {passive:true});
  }

  function showMobileCard(index) {
    mobileWrapper.querySelectorAll('.admin-player-card').forEach(function(c,i){ c.classList.toggle('active', i===index); });
    mobileCurrentIndex = index; updateSwipeHint();
  }

  function updateSwipeHint() {
    if (allPlayers.length > 0 && window.innerWidth < 768) {
      swipeHint.hidden = false;
      playerIndicator.textContent = I18n.t('admin.playerOf', {current: mobileCurrentIndex+1, total: allPlayers.length});
    } else { swipeHint.hidden = true; }
  }

  // --- Validation ---
  function validateAll() {
    clearAllErrors(); var errors = [];
    allPlayers.forEach(function (p, idx) { errors = errors.concat(validatePlayer(idx)); });
    return errors;
  }

  function validatePlayer(idx) {
    var errors = [], vals = {};
    STAT_FIELDS.forEach(function (f) {
      var inp = getInput(idx, f); var raw = inp ? inp.value.trim() : '';
      if (raw === '') { vals[f] = 0; return; }
      var num = Number(raw);
      if (!Number.isInteger(num)) { showFieldError(idx, f, I18n.t('error.notInteger',{field:f.toUpperCase()})); errors.push({idx:idx,field:f}); return; }
      if (num < 0) { showFieldError(idx, f, I18n.t('error.negativeNumber',{field:f.toUpperCase()})); errors.push({idx:idx,field:f}); return; }
      vals[f] = num;
    });
    if (vals.tpm !== undefined && vals.tpa !== undefined && vals.tpm > vals.tpa) {
      showFieldError(idx,'tpm',I18n.t('error.tpmExceedsTpa')); errors.push({idx:idx,field:'tpm'});
    }
    if (vals.ftm !== undefined && vals.fta !== undefined && vals.ftm > vals.fta) {
      showFieldError(idx,'ftm',I18n.t('error.ftmExceedsFta')); errors.push({idx:idx,field:'ftm'});
    }
    return errors;
  }

  function getInput(idx, f) {
    return document.getElementById('stat-'+idx+'-'+f) || document.getElementById('mob-'+idx+'-'+f);
  }

  function showFieldError(idx, f, msg) {
    ['err-'+idx+'-'+f, 'mob-err-'+idx+'-'+f].forEach(function(id){
      var el = document.getElementById(id); if(el){el.textContent=msg;el.hidden=false;}
    });
    ['stat-'+idx+'-'+f, 'mob-'+idx+'-'+f].forEach(function(id){
      var el = document.getElementById(id); if(el) el.classList.add('admin-input-error');
    });
  }

  function clearAllErrors() {
    document.querySelectorAll('.admin-field-error').forEach(function(el){el.textContent='';el.hidden=true;});
    document.querySelectorAll('.admin-input-error').forEach(function(el){el.classList.remove('admin-input-error');});
  }

  // --- Submit / Update ---
  function collectEntries() {
    return allPlayers.map(function (p, idx) {
      var entry = { playerId: p.id, teamId: p.teamId, jerseyNumber: p.number == null ? '' : String(p.number) };
      STAT_FIELDS.forEach(function(f){ var inp = getInput(idx,f); entry[f] = parseInt(inp.value,10)||0; });
      return entry;
    });
  }

  function collectQuarterScores() {
    var qs = {};
    ['homeQ1','homeQ2','homeQ3','homeQ4','awayQ1','awayQ2','awayQ3','awayQ4'].forEach(function(qf) {
      var el = document.getElementById('qs-' + qf);
      qs[qf] = el ? (parseInt(el.value, 10) || 0) : 0;
    });
    qs.homeScore = qs.homeQ1 + qs.homeQ2 + qs.homeQ3 + qs.homeQ4;
    qs.awayScore = qs.awayQ1 + qs.awayQ2 + qs.awayQ3 + qs.awayQ4;
    return qs;
  }

  function handleSubmit() {
    var errors = validateAll();
    if (errors.length > 0) { showMessage(I18n.t('error.invalidData'), 'error'); return; }
    submitBtn.disabled = true;
    autoSelectMvp();
    var mvpSelect = document.getElementById('mvp-select');
    var mvpPlayerId = mvpSelect ? mvpSelect.value : '';
    var payload = Object.assign({ gameId: gameSelect.value, seasonId: seasonSelect.value, entries: collectEntries(), mvpPlayerId: mvpPlayerId }, collectQuarterScores());
    API.post('submitBoxScore', payload).then(function () {
      document.dispatchEvent(new CustomEvent('allin:boxscoreSaved', { detail: { gameId: gameSelect.value } }));
      showMessage(I18n.t('admin.submitSuccess'), 'success');
      submitBtn.hidden = true; updateBtn.hidden = false; existingBoxScore = true;
    }).catch(function (err) {
      if (err.message === '請求超時') {
        // Timeout does NOT mean failure — GAS may have already written the data.
        // Show warning and switch to Update mode to prevent duplicate submission.
        document.dispatchEvent(new CustomEvent('allin:boxscoreSubmissionUncertain', { detail: { gameId: gameSelect.value } }));
        showMessage('⚠️ 請求逾時，但資料可能已成功儲存。請重新載入頁面確認，或使用「更新 Box Score」按鈕修正數據，切勿重新點擊提交。', 'error');
        submitBtn.hidden = true; updateBtn.hidden = false; existingBoxScore = true;
      } else {
        showMessage(err.message || I18n.t('error.submitFailed'), 'error');
        submitBtn.disabled = false;
      }
    });
  }

  function handleUpdate() {
    var errors = validateAll();
    if (errors.length > 0) { showMessage(I18n.t('error.invalidData'), 'error'); return; }
    updateBtn.disabled = true;
    autoSelectMvp();
    var mvpSelect = document.getElementById('mvp-select');
    var mvpPlayerId = mvpSelect ? mvpSelect.value : '';
    var payload = Object.assign({ gameId: gameSelect.value, seasonId: seasonSelect.value, entries: collectEntries(), mvpPlayerId: mvpPlayerId }, collectQuarterScores());
    API.post('submitBoxScore', payload).then(function () {
      document.dispatchEvent(new CustomEvent('allin:boxscoreSaved', { detail: { gameId: gameSelect.value } }));
      showMessage(I18n.t('admin.updateSuccess'), 'success');
    }).catch(function (err) {
      showMessage(err.message || I18n.t('error.submitFailed'), 'error');
    }).finally(function(){ updateBtn.disabled = false; });
  }

  // --- Helpers ---
  function hideBoxScore() {
    desktopWrapper.hidden = true; mobileWrapper.hidden = true; actionsEl.hidden = true; swipeHint.hidden = true;
    quarterSection.hidden = true; attendanceSection.hidden = true;
    submitBtn.disabled = false;
    updateBtn.disabled = false;
    ['homeQ1','homeQ2','homeQ3','homeQ4','awayQ1','awayQ2','awayQ3','awayQ4','homeTotal','awayTotal'].forEach(function(qf) {
      var el = document.getElementById('qs-' + qf);
      if (el) el.value = '';
    });
    boxscoreBody.innerHTML = '';
    mobileWrapper.innerHTML = '';
    document.body.classList.remove('live-entry-active');
    var mvpSection = document.getElementById('mvp-section');
    if (mvpSection) mvpSection.hidden = true;
    var profileBox = document.getElementById('mvp-profile-box');
    if (profileBox) profileBox.hidden = true;
    var playerMgmtSection = document.getElementById('player-mgmt-section');
    if (playerMgmtSection) playerMgmtSection.hidden = true;
    allPlayers = []; currentGame = null; existingBoxScore = null;
  }

  // --- Player Management ---
  function collectJerseyOverrides() {
    var overrides = {};
    allPlayers.forEach(function (p) {
      if (!p.id) return;
      var current = p.number == null ? '' : String(p.number);
      var profile;
      if (p.profileNumber !== undefined) {
        profile = String(p.profileNumber);
      } else {
        var src = null;
        for (var i = 0; i < allRosterPlayers.length; i++) {
          if (String(allRosterPlayers[i].id) === String(p.id)) { src = allRosterPlayers[i]; break; }
        }
        profile = src && src.profileNumber !== undefined ? String(src.profileNumber) : '';
      }
      if (current && current !== profile) overrides[p.id] = current;
    });
    return overrides;
  }

  function writeRosterSelection(targetGameId, homeIds, awayIds, payloadOverrides, baseMessage, isRetry) {
    // Promise.resolve 包一層：saveGameRoster 若同步拋錯也能走 catch（重試／錯誤提示），不會靜默消失
    return Promise.resolve().then(function () {
      return API.saveGameRoster(targetGameId, homeIds, awayIds, payloadOverrides);
    }).then(function () {
      if (String(gameSelect.value || '') !== targetGameId) return;
      if (baseMessage) showMessage(baseMessage + '；名單已同步到伺服器。', 'success');
    }).catch(function (err) {
      if (String(gameSelect.value || '') !== targetGameId) return;
      if (!isRetry) {
        // 最常見是伺服器鎖定衝突或 GAS 執行逾時：4 秒後以畫面上最新名單自動重試一次（重試再失敗則顯示錯誤）
        window.setTimeout(function () { persistRosterSelection(baseMessage, true); }, 4000);
        return;
      }
      showMessage('名單同步到伺服器失敗：' + (err.message || '請重試'), 'error');
    });
  }

  function persistRosterSelection(baseMessage, isRetry) {
    if (!currentGame || !gameSelect.value) return;
    if (pendingGuestCreations > 0) return;
    var status = String(currentGame.status || '').toLowerCase();
    if (status === 'completed' || status === 'cancelled') return;
    var homeIds = allPlayers.filter(function(p) { return p.side === 'home' && p.id && String(p.id).indexOf('guest-') !== 0; }).map(function(p) { return p.id; });
    var awayIds = allPlayers.filter(function(p) { return p.side === 'away' && p.id && String(p.id).indexOf('guest-') !== 0; }).map(function(p) { return p.id; });
    if (!homeIds.length || !awayIds.length) return;
    var targetGameId = String(gameSelect.value);
    var payloadOverrides = collectJerseyOverrides();
    if (rosterPersistTimer) window.clearTimeout(rosterPersistTimer);
    rosterPersistTimer = window.setTimeout(function () {
      rosterPersistTimer = null;
      if (String(gameSelect.value || '') !== targetGameId) return;
      rosterWriteQueue = rosterWriteQueue.then(function () {
        return writeRosterSelection(targetGameId, homeIds, awayIds, payloadOverrides, baseMessage, !!isRetry);
      }).catch(function (err) {
        // 保險：任何未預期錯誤不得卡死佇列（一般錯誤已在 writeRosterSelection 內處理）
        console.error('[boxscore] 名單同步佇列錯誤：', err);
      });
    }, 700);
  }

  function handleShowSparePicker(event) {
    var detail = event.detail || {};
    if (!currentGame || String(detail.gameId || '') !== String(gameSelect.value || '')) return;
    openSparePicker(detail.side === 'away' ? 'away' : 'home');
  }

  function closeSparePicker() {
    var overlay = document.getElementById('admin-spare-picker-overlay');
    if (overlay) overlay.remove();
  }

  function playerNumberLabel(player) {
    return '#' + (player.number != null && player.number !== '' ? player.number : '?');
  }

  function openSparePicker(side) {
    closeSparePicker();
    var sideLabel = side === 'home' ? '主隊' : '客隊';
    var activeIds = {};
    allPlayers.forEach(function (p) { if (p.id) activeIds[p.id] = true; });
    var candidates = allRosterPlayers.filter(function (p) { return p.side === side && !activeIds[p.id]; })
      .slice()
      .sort(function (a, b) {
        var na = parseInt(a.number, 10), nb = parseInt(b.number, 10);
        var ca = isNaN(na), cb = isNaN(nb);
        if (ca !== cb) return ca ? 1 : -1;
        if (na !== nb) return na - nb;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });

    var overlay = document.createElement('div');
    overlay.id = 'admin-spare-picker-overlay';
    overlay.className = 'admin-spare-picker-overlay';

    var panel = document.createElement('div');
    panel.className = 'admin-spare-picker';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', sideLabel + '加入上陣球員');

    var title = document.createElement('h3');
    title.className = 'admin-spare-picker-title';
    title.textContent = sideLabel + '：加入上陣球員';
    panel.appendChild(title);

    var list = document.createElement('div');
    list.className = 'admin-spare-picker-list';
    if (candidates.length) {
      candidates.forEach(function (player) {
        var row = document.createElement('button');
        row.type = 'button';
        row.className = 'admin-spare-picker-row';
        row.textContent = playerNumberLabel(player) + ' ' + (player.name || '未命名球員');
        row.addEventListener('click', function () {
          closeSparePicker();
          addExistingPlayerToGame(player);
        });
        list.appendChild(row);
      });
    } else {
      var empty = document.createElement('p');
      empty.className = 'admin-spare-picker-empty';
      empty.textContent = '此隊名單球員已全部上陣。';
      list.appendChild(empty);
    }
    panel.appendChild(list);

    var newRow = document.createElement('button');
    newRow.type = 'button';
    newRow.className = 'admin-spare-picker-row admin-spare-picker-row--new';
    newRow.textContent = '＋ 新球員（不在名單）';
    newRow.addEventListener('click', function () {
      newRow.disabled = true;
      addNewPlayerToGame(side, function (success) {
        newRow.disabled = false;
        if (success) closeSparePicker();
      });
    });
    panel.appendChild(newRow);

    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-outline admin-spare-picker-cancel';
    cancel.textContent = '取消';
    cancel.addEventListener('click', closeSparePicker);
    panel.appendChild(cancel);

    overlay.addEventListener('click', function (event) { if (event.target === overlay) closeSparePicker(); });
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
  }

  function addExistingPlayerToGame(player) {
    _insertPlayer(player);
    renderBoxScore();
    populateMvpSelect();
    showMessage('已加入 ' + playerNumberLabel(player) + ' ' + player.name + '；統計將記錄到此球員檔案。', 'success');
    persistRosterSelection('已加入 ' + playerNumberLabel(player) + ' ' + player.name + '；統計將記錄到此球員檔案');
  }

  function addNewPlayerToGame(side, onDone) {
    var sideLabel = side === 'home' ? '主隊' : '客隊';
    var nameInput = window.prompt(sideLabel + '新球員名稱：');
    if (!nameInput || !nameInput.trim()) {
      showMessage('已取消新增球員。', 'info');
      if (onDone) onDone(false);
      return;
    }
    var name = nameInput.trim();
    var numberInput = window.prompt(sideLabel + '新球員球衣號碼（可留空）：');
    var number = numberInput ? numberInput.trim() : '';
    var teamId = side === 'home' ? currentGame.homeTeamId : currentGame.awayTeamId;
    var teamName = side === 'home' ? (currentGame.homeTeamName || '主隊') : (currentGame.awayTeamName || '客隊');
    API.post('createPlayer', { teamId: teamId, name: name, number: number }).then(function (res) {
      var realId = (res && res.playerId) ? res.playerId : '';
      if (!realId) throw new Error('未能建立球員');
      var player = { id: realId, name: name, number: number, profileNumber: number, teamId: teamId, teamName: teamName, side: side };
      allRosterPlayers.push(player);
      addExistingPlayerToGame(player);
      if (onDone) onDone(true);
    }).catch(function (err) {
      showMessage('新球員建立失敗：' + (err.message || '請重試'), 'error');
      if (onDone) onDone(false);
    });
  }

  function handleJerseyNumberChanged(event) {
    var detail = event.detail || {};
    if (!currentGame || String(detail.gameId || '') !== String(gameSelect.value || '')) return;
    var idx = parseInt(detail.playerIndex, 10);
    var player = allPlayers[idx];
    if (!player) return;
    syncRenderedStatsToPlayers();
    player.number = String(detail.number || '').trim();
    renderBoxScore();
    populateMvpSelect();
    showMessage('本場球衣號碼已更新為 #' + player.number + ' ' + player.name + '；球員檔案資料不變。', 'success');
    persistRosterSelection('本場球衣號碼已更新為 #' + player.number + ' ' + player.name + '；球員檔案資料不變');
  }

  function removePlayer(idx) {
    syncRenderedStatsToPlayers();
    if (mobileCurrentIndex >= allPlayers.length - 1) mobileCurrentIndex = Math.max(0, allPlayers.length - 2);
    allPlayers.splice(idx, 1);
    notifyLiveRosterChanged();
    renderBoxScore();
    populateMvpSelect();
    persistRosterSelection();
  }

  function refreshAddPlayerDropdown() {
    var sel = document.getElementById('add-player-select');
    var playerMgmtSection = document.getElementById('player-mgmt-section');
    if (!sel) return;
    var activeIds = {};
    allPlayers.forEach(function(p) { if (p.id) activeIds[p.id] = true; });
    sel.innerHTML = '<option value="">-- 從名單加入球員 --</option>';
    allRosterPlayers.forEach(function(p) {
      if (activeIds[p.id]) return;
      var opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = (p.side === 'home' ? '主隊 ' : '客隊 ') + '#' + (p.number != null && p.number !== '' ? p.number : '?') + ' ' + p.name;
      sel.appendChild(opt);
    });
    if (playerMgmtSection) playerMgmtSection.hidden = false;
  }

  function reloadRosterPlayers() {
    if (!currentGame) return;
    var btn = document.getElementById('btn-reload-roster');
    if (btn) btn.disabled = true;
    Promise.all([
      API.getPlayers(currentGame.homeTeamId),
      API.getPlayers(currentGame.awayTeamId),
      API.getGameRoster(currentGame.id)
    ]).then(function (results) {
      var homeId = currentGame.homeTeamId;
      var awayId = currentGame.awayTeamId;
      var savedRoster = results[2] || {};
      var homeNumberOverrides = savedRoster.homeJerseyNumberOverrides || {};
      var awayNumberOverrides = savedRoster.awayJerseyNumberOverrides || {};
      // Preserve guest players added this session
      var seen = {};
      var freshRoster = allRosterPlayers.filter(function(p) { return p.isGuest; });
      freshRoster.forEach(function(p) { seen[p.id] = true; });
      var mapSide = function(arr, teamId, teamName, side) {
        return (arr || []).filter(function(p) { return String(p.teamId) === String(teamId); })
          .map(function(p) { return Object.assign({}, p, { teamId: teamId, teamName: teamName, side: side, profileNumber: p.number != null && p.number !== '' ? String(p.number) : '' }); });
      };
      var hp = mapSide(results[0], homeId, currentGame.homeTeamName || homeId, 'home').map(function(player) {
        var override = homeNumberOverrides[String(player.id)];
        return override ? Object.assign({}, player, { number: override }) : player;
      });
      var ap = mapSide(results[1], awayId, currentGame.awayTeamName || awayId, 'away').map(function(player) {
        var override = awayNumberOverrides[String(player.id)];
        return override ? Object.assign({}, player, { number: override }) : player;
      });
      hp.concat(ap).forEach(function(p) {
        if (!seen[p.id]) { freshRoster.push(p); seen[p.id] = true; }
      });
      allRosterPlayers = freshRoster;
      syncRenderedStatsToPlayers();
      allPlayers.forEach(function (activePlayer) {
        if (!activePlayer.isGuest || String(activePlayer.id).indexOf('guest-') !== 0) return;
        var resolved = freshRoster.filter(function (candidate) {
          return candidate.side === activePlayer.side && candidate.name === activePlayer.name && String(candidate.number || '') === String(activePlayer.number || '');
        })[0];
        if (resolved) activePlayer.id = resolved.id;
      });
      guestSyncNeedsReload = allPlayers.some(function (activePlayer) { return activePlayer.isGuest && String(activePlayer.id).indexOf('guest-') === 0; });
      if (!guestSyncNeedsReload) {
        notifyLiveRosterChanged();
        renderBoxScore();
        populateMvpSelect();
      }
      refreshAddPlayerDropdown();
      setPendingSubmitState();
      showMessage(guestSyncNeedsReload ? '未能確認所有臨時球員，請稍後再重新載入。' : '名單已重新載入', guestSyncNeedsReload ? 'error' : 'success');
    }).catch(function () {
      showMessage('名單載入失敗', 'error');
    }).finally(function () {
      if (btn) btn.disabled = false;
    });
  }

  function addRosterPlayer() {
    var sel = document.getElementById('add-player-select');
    if (!sel || !sel.value) return;
    var player = allRosterPlayers.find(function(p) { return p.id === sel.value; });
    if (!player) return;
    _insertPlayer(player);
    renderBoxScore();
    populateMvpSelect();
    persistRosterSelection();
  }

  function addGuestPlayer() {
    if (!currentGame) return;
    var sideEl = document.getElementById('guest-side');
    var numEl = document.getElementById('guest-number');
    var nameEl = document.getElementById('guest-name');
    var addBtn = document.getElementById('btn-add-guest-player');
    if (!sideEl || !numEl || !nameEl) return;
    var name = nameEl.value.trim();
    if (!name) { showMessage('請輸入球員名稱', 'error'); return; }
    var side = sideEl.value;
    var teamId = side === 'home' ? currentGame.homeTeamId : currentGame.awayTeamId;
    var teamName = side === 'home' ? (currentGame.homeTeamName || '主隊') : (currentGame.awayTeamName || '客隊');
    var number = numEl.value.trim();

    // Optimistically add with temp ID while API call is in flight
    var tempId = 'guest-' + Date.now();
    var guest = {
      id: tempId,
      name: name,
      number: number,
      teamId: teamId,
      teamName: teamName,
      side: side,
      isGuest: true
    };
    numEl.value = ''; nameEl.value = '';
    if (addBtn) addBtn.disabled = true;

    // Block submit until createPlayer resolves so the real ID is used in the boxscore
    pendingGuestCreations++;
    setPendingSubmitState();

    // Persist to the team's player roster immediately
    var guestSettled = false;
    function settleGuestCreation() {
      if (guestSettled) return;
      guestSettled = true;
      pendingGuestCreations = Math.max(0, pendingGuestCreations - 1);
      setPendingSubmitState();
      if (addBtn) addBtn.disabled = false;
    }
    API.post('createPlayer', { teamId: teamId, name: name, number: number })
      .then(function (res) {
        var realId = (res && res.playerId) ? res.playerId : tempId;
        // Keep totals before replacing the temporary player identity and rebuild
        // both layouts so the live board uses the durable server player ID.
        syncRenderedStatsToPlayers();
        guest.id = realId;
        allRosterPlayers.push(Object.assign({}, guest));
        notifyLiveRosterChanged();
        renderBoxScore();
        populateMvpSelect();
        showMessage('臨時球員已加入並同步更新名單', 'success');
        settleGuestCreation();
        persistRosterSelection();
      })
      .catch(function () {
        guestSyncNeedsReload = true;
        showMessage('臨時球員同步結果未能確認。請按「重新載入名單」確認球員後才可提交 Box Score。', 'error');
        settleGuestCreation();
      })
      .finally(function () {
        settleGuestCreation();
      });

    _insertPlayer(guest);
    renderBoxScore();
    populateMvpSelect();
  }

  function setPendingSubmitState() {
    var busy = pendingGuestCreations > 0 || guestSyncNeedsReload;
    submitBtn.disabled = busy;
    updateBtn.disabled = busy;
    if (pendingGuestCreations > 0) showMessage('正在同步球員資料，請稍候再提交...', 'info');
    else if (guestSyncNeedsReload) showMessage('請重新載入名單確認臨時球員後才可提交。', 'error');
  }

  function _insertPlayer(player) {
    syncRenderedStatsToPlayers();
    if (player.side === 'home') {
      var lastHomeIdx = -1;
      allPlayers.forEach(function(p, i) { if (p.side === 'home') lastHomeIdx = i; });
      allPlayers.splice(lastHomeIdx + 1, 0, player);
    } else {
      allPlayers.push(player);
    }
    notifyLiveRosterChanged();
  }

  function notifyLiveRosterChanged() {
    document.dispatchEvent(new CustomEvent('allin:boxscoreRosterChanged', { detail: { gameId: gameSelect.value } }));
  }

  function showMessage(text, type) {
    messageEl.textContent = text; messageEl.hidden = false;
    messageEl.className = 'admin-message admin-message--' + (type||'info');
  }
  function hideMessage() { messageEl.hidden = true; }
  function esc(s) { var d = document.createElement('div'); d.textContent = s; return d.innerHTML; }
  window.addEventListener('resize', updateSwipeHint);
})();
