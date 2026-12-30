/**
 * ALL-IN Basketball League — 賽程表及季後賽頁面
 * 顯示完整賽程列表及季後賽淘汰賽樹狀圖
 * 需求：8.2, 8.4, 12.9
 */
(function () {
  'use strict';

  // --- DOM 元素 ---
  var seasonSelect = document.getElementById('season-select');
  var teamFilter = document.getElementById('team-filter');
  var tabBtns = document.querySelectorAll('.tab-btn');
  var tabPanels = document.querySelectorAll('.tab-panel');

  // 賽程列表
  var scheduleLoading = document.getElementById('schedule-loading');
  var presetMatchupsPanel = document.getElementById('preset-matchups-panel');
  var scheduleEmpty = document.getElementById('schedule-empty');
  var scheduleList = document.getElementById('schedule-list');
  var scheduleTbody = document.getElementById('schedule-tbody');
  var scheduleFormatNote = document.getElementById('schedule-format-note');

  // 季後賽
  var playoffsLoading = document.getElementById('playoffs-loading');
  var playoffsEmpty = document.getElementById('playoffs-empty');
  var playoffsBracketWrapper = document.getElementById('playoffs-bracket-wrapper');
  var playoffsBracket = document.getElementById('playoffs-bracket');

  var currentSeasonId = '';
  var currentSeason = null;
  var seasonsCache = [];

  function _activateTab(targetTab) {
    var matchedBtn = null;
    tabBtns.forEach(function (b) {
      var isMatch = b.getAttribute('data-tab') === targetTab;
      b.classList.toggle('active', isMatch);
      b.setAttribute('aria-selected', isMatch ? 'true' : 'false');
      if (isMatch) matchedBtn = b;
    });
    if (!matchedBtn) return;
    tabPanels.forEach(function (panel) {
      panel.classList.remove('active');
    });
    var targetPanel = document.getElementById('tab-' + targetTab);
    if (targetPanel) targetPanel.classList.add('active');
  }

  // --- 初始化 ---
  function init() {
    _bindTabs();
    if (window.location.hash === '#playoffs') {
      _activateTab('playoffs');
    }
    _loadSeasons();
    if (seasonSelect) {
      seasonSelect.addEventListener('change', function () {
        currentSeasonId = seasonSelect.value;
        currentSeason = seasonsCache.filter(function (season) { return season.id === currentSeasonId; })[0] || {
          id: currentSeasonId,
          name: seasonSelect.options[seasonSelect.selectedIndex] ? seasonSelect.options[seasonSelect.selectedIndex].textContent : currentSeasonId
        };
        if (teamFilter) teamFilter.value = '';
        _loadCurrentTab();
      });
    }
    if (teamFilter) {
      teamFilter.addEventListener('change', function () {
        _applyTeamFilter();
      });
    }
  }

  // --- 分頁切換 ---
  function _bindTabs() {
    tabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetTab = btn.getAttribute('data-tab');
        tabBtns.forEach(function (b) {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        tabPanels.forEach(function (panel) {
          panel.classList.remove('active');
        });
        var targetPanel = document.getElementById('tab-' + targetTab);
        if (targetPanel) targetPanel.classList.add('active');
        _loadCurrentTab();
      });
    });
  }

  function _getActiveTab() {
    var active = document.querySelector('.tab-btn.active');
    return active ? active.getAttribute('data-tab') : 'schedule';
  }

  function _loadCurrentTab() {
    var tab = _getActiveTab();
    if (tab === 'schedule') {
      _loadSchedule();
    } else if (tab === 'playoffs') {
      _loadPlayoffs();
    }
  }

  // --- 載入賽季列表 ---
  function _loadSeasons() {
    API.getSeasons()
      .then(function (seasons) {
        if (!seasonSelect) return;
        seasonSelect.innerHTML = '';
        if (!seasons || seasons.length === 0) {
          seasonSelect.innerHTML = '<option value="">' + (I18n.t('common.noData')) + '</option>';
          return;
        }
        seasonsCache = seasons.slice();
        var defaultSeason = _getDefaultSeason(seasons);
        seasons.forEach(function (s) {
          var opt = document.createElement('option');
          opt.value = s.id;
          opt.textContent = s.name;
          if (defaultSeason && s.id === defaultSeason.id) opt.selected = true;
          seasonSelect.appendChild(opt);
        });
        currentSeason = defaultSeason || seasons[0];
        currentSeasonId = currentSeason.id;
        _loadCurrentTab();
      })
      .catch(function () {
        if (seasonSelect) {
          seasonSelect.innerHTML = '<option value="">' + (I18n.t('error.loadFailed')) + '</option>';
        }
      });
  }

  function _getDefaultSeason(seasons) {
    if (typeof SeasonRules !== 'undefined') return SeasonRules.getDefaultSeason(seasons);
    var active = (seasons || []).filter(function (season) { return season.status === 'active'; });
    return active.length ? active[active.length - 1] : seasons[seasons.length - 1];
  }

  // --- 載入賽程列表 ---
  // Team & game caches for jersey colors and team filter
  var _teamsCache = [];
  var _allRegularGamesCache = [];
  var _publishedGamesCache = [];
  var _s3GroupsCache = null;

  var S3_GROUP_NAMES = { A: 'Clutch', B: 'Fastbreak', C: 'Crossover' };

  function _phaseOfGame(game) {
    game = game || {};
    var phase = String(game.phase || '').trim().toLowerCase();
    if (phase) return phase;
    var notes = String(game.notes || '');
    if (notes.indexOf('預賽') !== -1) return 'preliminary';
    if (notes.indexOf('金腰帶') !== -1) return 'goldbelt';
    if (String(game.type || '').trim().toLowerCase() === 'playoff') return 'playoffs';
    return 'regular';
  }

  function _buildS3PreliminaryIndex(s3Groups) {
    var teamGroupById = {};
    var groupsList = [];
    var source = s3Groups && Array.isArray(s3Groups.preliminary) ? s3Groups.preliminary : [];
    source.forEach(function (entry) {
      var groupId = String(entry.groupId || '').trim().toUpperCase();
      if (!groupId) return;
      var label = S3_GROUP_NAMES[groupId] || ('Group ' + groupId);
      var teamIds = [];
      (entry.teams || []).forEach(function (t) {
        var id = String(t.teamId || t.id || '').trim();
        if (!id || teamGroupById[id]) return;
        teamGroupById[id] = { groupId: groupId, label: label };
        teamIds.push(id);
      });
      if (teamIds.length) {
        groupsList.push({ groupId: groupId, label: label, teamIds: teamIds });
      }
    });
    return { teamGroupById: teamGroupById, groupsList: groupsList };
  }

  function _pairKey(a, b) {
    return [String(a || ''), String(b || '')].sort().join('|');
  }

  /**
   * Align Season 3 preliminary matchups with season3Groups (same source of truth as schedule-check.html):
   * - Drop stale undated cross-group preliminary rows when teams moved between divisions.
   * - Deduplicate undated preliminary pairs.
   * - Synthesize any missing intra-group round-robin matchups so every division (e.g. Fastbreak) matches schedule-check.html.
   */
  function _reconcileSeason3PreliminaryGames(allRegular, teams, s3Groups) {
    var idx = _buildS3PreliminaryIndex(s3Groups);
    if (!idx.groupsList.length) return allRegular;

    var teamById = {};
    (teams || []).forEach(function (t) { teamById[String(t.id)] = t; });

    var kept = [];
    var prelimPairKeys = {};

    // Pass 1: Keep all non-preliminary games and all dated/completed preliminary games first
    (allRegular || []).forEach(function (g) {
      if (_phaseOfGame(g) !== 'preliminary') {
        kept.push(g);
        return;
      }
      var hasDateOrDone = _isPublishedGame(g) || !!String(g.date || '').trim();
      if (!hasDateOrDone) return;
      var hg = idx.teamGroupById[String(g.homeTeamId)];
      var ag = idx.teamGroupById[String(g.awayTeamId)];
      if (hg && ag && hg.groupId === ag.groupId) {
        g.groupId = hg.groupId;
      }
      prelimPairKeys[_pairKey(g.homeTeamId, g.awayTeamId)] = true;
      kept.push(g);
    });

    // Pass 2: Keep valid undated intra-group preliminary games, dropping stale cross-group rows
    (allRegular || []).forEach(function (g) {
      if (_phaseOfGame(g) !== 'preliminary') return;
      var hasDateOrDone = _isPublishedGame(g) || !!String(g.date || '').trim();
      if (hasDateOrDone) return;
      if (!g.homeTeamId || !g.awayTeamId) return;
      var hg = idx.teamGroupById[String(g.homeTeamId)];
      var ag = idx.teamGroupById[String(g.awayTeamId)];
      if (hg && ag && hg.groupId !== ag.groupId) return; // stale cross-group fixture
      var key = _pairKey(g.homeTeamId, g.awayTeamId);
      if (prelimPairKeys[key]) return;
      if (hg && ag && hg.groupId === ag.groupId) {
        g.groupId = hg.groupId;
      }
      prelimPairKeys[key] = true;
      kept.push(g);
    });

    // Pass 3: Enforce the same 6-game cap as schedule-check.html — only add missing
    // intra-group pairs for teams still below min(6, groupSize - 1)
    var expectedGamesCap = Number((currentSeason || {}).minGamesForRanking) || 6;
    var prelimCountByTeam = {};
    kept.forEach(function (g) {
      if (_phaseOfGame(g) !== 'preliminary') return;
      if (g.homeTeamId) prelimCountByTeam[String(g.homeTeamId)] = (prelimCountByTeam[String(g.homeTeamId)] || 0) + 1;
      if (g.awayTeamId) prelimCountByTeam[String(g.awayTeamId)] = (prelimCountByTeam[String(g.awayTeamId)] || 0) + 1;
    });
    idx.groupsList.forEach(function (group) {
      var ids = group.teamIds;
      var targetGames = Math.min(expectedGamesCap, Math.max(1, ids.length - 1));
      for (var i = 0; i < ids.length; i++) {
        for (var j = i + 1; j < ids.length; j++) {
          var a = ids[i], b = ids[j];
          if ((prelimCountByTeam[a] || 0) >= targetGames || (prelimCountByTeam[b] || 0) >= targetGames) continue;
          var key = _pairKey(a, b);
          if (prelimPairKeys[key]) continue;
          var homeTeam = teamById[a] || {};
          var awayTeam = teamById[b] || {};
          kept.push({
            id: '',
            seasonId: currentSeasonId,
            type: 'regular',
            phase: 'preliminary',
            groupId: group.groupId,
            homeTeamId: a,
            awayTeamId: b,
            homeTeamName: homeTeam.name || a,
            awayTeamName: awayTeam.name || b,
            _homeJersey: homeTeam.jerseyHome || '',
            _awayJersey: awayTeam.jerseyAway || '',
            date: '',
            time: '',
            venue: '',
            status: 'scheduled',
            _synthetic: true
          });
          prelimPairKeys[key] = true;
          prelimCountByTeam[a] = (prelimCountByTeam[a] || 0) + 1;
          prelimCountByTeam[b] = (prelimCountByTeam[b] || 0) + 1;
        }
      }
    });

    return kept;
  }

  function _populateTeamFilter(teams, allGames, s3Groups) {
    if (!teamFilter) return;
    var prev = teamFilter.value || '';
    var s3Index = _buildS3PreliminaryIndex(s3Groups);
    var gameDivByTeam = {};
    (allGames || []).forEach(function (g) {
      if (_phaseOfGame(g) !== 'preliminary') return;
      var label = S3_GROUP_NAMES[String(g.groupId || '').trim().toUpperCase()];
      if (!label) return;
      if (g.homeTeamId) gameDivByTeam[String(g.homeTeamId)] = label;
      if (g.awayTeamId) gameDivByTeam[String(g.awayTeamId)] = label;
    });

    var sorted = (teams || []).slice().sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

    teamFilter.innerHTML = '<option value="">全部球隊</option>';
    sorted.forEach(function (t) {
      var opt = document.createElement('option');
      opt.value = t.id;
      var s3Div = s3Index.teamGroupById[String(t.id)] ? s3Index.teamGroupById[String(t.id)].label : '';
      var div = s3Div || ((typeof SeasonRules !== 'undefined') ? SeasonRules.getTeamDivision(t) : '');
      if (!div || div === 'Unassigned') div = gameDivByTeam[String(t.id)] || '';
      opt.textContent = div && div !== 'Unassigned' ? (t.name + ' (' + div + ')') : (t.name || t.id);
      teamFilter.appendChild(opt);
    });

    if (prev && sorted.some(function (t) { return String(t.id) === String(prev); })) {
      teamFilter.value = prev;
    } else {
      teamFilter.value = '';
    }
  }

  function _enrichGamesWithTeams(games, teams) {
    if (!teams || !teams.length) return;
    var teamMap = {};
    teams.forEach(function (t) { teamMap[t.id] = t; });
    (games || []).forEach(function (g) {
      var homeTeam = teamMap[g.homeTeamId];
      var awayTeam = teamMap[g.awayTeamId];
      if (!g.homeTeamName && homeTeam) g.homeTeamName = homeTeam.name || '';
      if (!g.awayTeamName && awayTeam) g.awayTeamName = awayTeam.name || '';
      g._homeJersey = homeTeam ? (homeTeam.jerseyHome || '') : '';
      g._awayJersey = awayTeam ? (awayTeam.jerseyAway || '') : '';
    });
  }

  function _loadSchedule() {
    if (!currentSeasonId) return;
    _showEl(scheduleLoading);
    _hideEl(scheduleEmpty);
    _hideEl(scheduleList);
    if (presetMatchupsPanel) presetMatchupsPanel.style.display = 'none';

    var isSeasonThree = typeof SeasonRules !== 'undefined' && SeasonRules.isSeasonThree(currentSeason || currentSeasonId);
    Promise.all([
      API.getSchedule(currentSeasonId),
      API.getTeams(currentSeasonId),
      isSeasonThree ? API.get('season3Groups', { seasonId: currentSeasonId }).catch(function () { return null; }) : Promise.resolve(null)
    ])
      .then(function (results) {
        var rawGames = results[0] || [];
        var teams = results[1] || [];
        var s3Groups = results[2] || null;
        var allRegular = _allRegularSeasonGames(rawGames);
        _enrichGamesWithTeams(allRegular, teams);
        if (isSeasonThree && s3Groups) {
          allRegular = _reconcileSeason3PreliminaryGames(allRegular, teams, s3Groups);
        }
        var published = allRegular.filter(_isPublishedGame);

        _teamsCache = teams;
        _s3GroupsCache = s3Groups;
        _allRegularGamesCache = allRegular;
        _publishedGamesCache = published;

        _hideEl(scheduleLoading);
        _populateTeamFilter(teams, allRegular, s3Groups);
        _renderScheduleFormatNote(published, teams);
        _applyTeamFilter();
      })
      .catch(function () {
        _hideEl(scheduleLoading);
        _showEl(scheduleEmpty);
      });
  }

  function _applyTeamFilter() {
    var selectedTeamId = teamFilter ? String(teamFilter.value || '').trim() : '';
    if (!selectedTeamId) {
      if (presetMatchupsPanel) {
        presetMatchupsPanel.style.display = 'none';
        presetMatchupsPanel.innerHTML = '';
      }
      if (!_publishedGamesCache.length) {
        _hideEl(scheduleList);
        _showEl(scheduleEmpty);
        return;
      }
      _hideEl(scheduleEmpty);
      _renderScheduleTable(_publishedGamesCache, _teamsCache);
      _showEl(scheduleList);
      return;
    }

    var teamPresetGames = _allRegularGamesCache.filter(function (g) {
      return String(g.homeTeamId) === selectedTeamId || String(g.awayTeamId) === selectedTeamId;
    });
    var teamPublishedGames = teamPresetGames.filter(_isPublishedGame);

    _renderPresetMatchupsPanel(selectedTeamId, teamPresetGames, _teamsCache);

    if (teamPublishedGames.length) {
      _renderScheduleTable(teamPublishedGames, _teamsCache);
      _showEl(scheduleList);
      _hideEl(scheduleEmpty);
    } else {
      _hideEl(scheduleList);
      if (teamPresetGames.length) _hideEl(scheduleEmpty);
      else _showEl(scheduleEmpty);
    }
  }

  function _formatGameDivisionLabel(game, context) {
    if (game.phase === 'preliminary') {
      var s3Names = { A: 'Clutch', B: 'Fastbreak', C: 'Crossover' };
      return '分組預賽' + (game.groupId ? ' ' + (s3Names[game.groupId] || ('Group ' + game.groupId)) : '');
    }
    if (game.phase === 'regular') {
      return game.groupId ? '常規賽 Group ' + game.groupId : '跨組對壘';
    }
    if (game.phase === 'goldBelt') {
      return '金腰帶爭奪戰';
    }
    if (context && context.rules.isDivisionRoundRobin) {
      var homeDivision = context.teamDivisions[game.homeTeamId] || 'Unassigned';
      var awayDivision = context.teamDivisions[game.awayTeamId] || 'Unassigned';
      return homeDivision === awayDivision ? homeDivision : homeDivision + ' / ' + awayDivision;
    }
    return '常規賽';
  }

  function _renderPresetMatchupsPanel(teamId, presetGames, teams) {
    if (!presetMatchupsPanel) return;
    var team = (teams || []).filter(function (t) { return String(t.id) === String(teamId); })[0];
    var teamName = team ? team.name : teamId;
    var context = (typeof SeasonRules !== 'undefined') ? SeasonRules.buildContext(teams || [], presetGames || [], currentSeason || currentSeasonId) : null;

    if (!presetGames.length) {
      presetMatchupsPanel.style.display = 'none';
      presetMatchupsPanel.innerHTML = '';
      return;
    }

    var sorted = presetGames.slice().sort(function (a, b) {
      var aPub = _isPublishedGame(a) ? 0 : 1;
      var bPub = _isPublishedGame(b) ? 0 : 1;
      if (aPub !== bPub) return aPub - bPub;
      return String(a.date || '9999-99-99').localeCompare(String(b.date || '9999-99-99')) ||
        String(a.time || '').localeCompare(String(b.time || ''));
    });

    var publishedCount = sorted.filter(_isPublishedGame).length;
    var pendingCount = sorted.length - publishedCount;

    var rowsHtml = sorted.map(function (g, index) {
      var isHome = String(g.homeTeamId) === String(teamId);
      var oppId = isHome ? g.awayTeamId : g.homeTeamId;
      var oppName = isHome ? (g.awayTeamName || g.awayTeamId) : (g.homeTeamName || g.homeTeamId);
      var oppJersey = isHome ? (g._awayJersey || '') : (g._homeJersey || '');
      var oppJerseyHtml = oppJersey ? ' <span class="jersey-badge" style="' + _jerseyStyle(oppJersey) + '"></span>' : '';
      var sideLabel = g._synthetic ? '待定主客' : (isHome ? '主（淺）' : '客（深）');
      var divLabel = _formatGameDivisionLabel(g, context);

      var scheduleInfo = '';
      var statusBadge = '';
      if (g.status === 'completed') {
        var hasQuarters = g.homeQ1 || g.homeQ2 || g.homeQ3 || g.homeQ4 || g.awayQ1 || g.awayQ2 || g.awayQ3 || g.awayQ4;
        var hs = hasQuarters
          ? (parseInt(g.homeQ1, 10) || 0) + (parseInt(g.homeQ2, 10) || 0) + (parseInt(g.homeQ3, 10) || 0) + (parseInt(g.homeQ4, 10) || 0)
          : g.homeScore;
        var as_ = hasQuarters
          ? (parseInt(g.awayQ1, 10) || 0) + (parseInt(g.awayQ2, 10) || 0) + (parseInt(g.awayQ3, 10) || 0) + (parseInt(g.awayQ4, 10) || 0)
          : g.awayScore;
        scheduleInfo = _escHtml(Utils.formatDateWithDay(g.date)) + (g.venue ? ' · ' + _escHtml(g.venue) : '');
        statusBadge = '<a class="game-result-link" href="game.html?id=' + encodeURIComponent(g.id) + '">' + _escHtml(hs + ' - ' + as_) + '</a>';
      } else if (_isPublishedGame(g)) {
        scheduleInfo = _escHtml(Utils.formatDateWithDay(g.date)) + ' ' + _escHtml(Utils.formatTime(g.time)) + ' · ' + _escHtml(g.venue);
        statusBadge = '<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:rgba(16,185,129,0.15);color:#10b981;">已排期</span>';
      } else {
        scheduleInfo = '<span class="text-muted">日期及場地待定</span>';
        statusBadge = '<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:rgba(245,158,11,0.15);color:#f59e0b;">待定</span>';
      }

      return '<tr>' +
        '<td>#' + (index + 1) + '</td>' +
        '<td>' + _escHtml(divLabel) + '</td>' +
        '<td>' + _teamLink(oppId, oppName) + oppJerseyHtml + ' <span class="text-muted" style="font-size:12px;">(' + sideLabel + ')</span></td>' +
        '<td>' + scheduleInfo + '</td>' +
        '<td>' + statusBadge + '</td>' +
        '</tr>';
    }).join('');

    presetMatchupsPanel.innerHTML =
      '<div style="background:var(--card-bg, #16213e);border:1px solid var(--border-color, rgba(255,255,255,0.1));border-radius:12px;padding:16px 20px;">' +
        '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px;">' +
          '<h2 style="margin:0;font-size:1.1rem;">🏀 ' + _escHtml(teamName) + ' 預設對賽名單（共 ' + sorted.length + ' 場）</h2>' +
          '<span class="text-muted" style="font-size:0.85rem;">已排期／完成：' + publishedCount + ' 場 · 待定：' + pendingCount + ' 場</span>' +
        '</div>' +
        '<div class="table-wrapper">' +
          '<table class="data-table" aria-label="' + _escHtml(teamName) + ' 預設對賽名單">' +
            '<thead><tr><th>場次</th><th>階段／分組</th><th>對手</th><th>日期／場地</th><th>狀態</th></tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';
    presetMatchupsPanel.style.display = 'block';
  }

  function _isPublishedGame(game) {
    if (!game) return false;
    var status = String(game.status || '').trim().toLowerCase();
    if (status === 'completed') return true;
    return !!(String(game.date || '').trim() && String(game.venue || '').trim());
  }

  function _allRegularSeasonGames(games) {
    return (games || []).filter(function (game) {
      var type = String(game.type || 'regular').trim().toLowerCase();
      return (type === 'regular' || String(game.phase || '') === 'goldBelt') &&
        String(game.status || '').trim().toLowerCase() !== 'cancelled';
    });
  }

  function _regularSeasonGames(games) {
    return _allRegularSeasonGames(games).filter(_isPublishedGame);
  }

  function _renderScheduleFormatNote(games, teams) {
    if (!scheduleFormatNote || typeof SeasonRules === 'undefined') return;
    var context = SeasonRules.buildContext(teams || [], games || [], currentSeason || currentSeasonId);
    var rules = context.rules;
    if (!rules.isDivisionRoundRobin) {
      scheduleFormatNote.textContent = rules.label || '';
      return;
    }
    var divisions = SeasonRules.getDivisionNames(context);
    var divisionSummary = divisions.map(function (name) {
      return name + ' ' + (context.divisions[name] || []).length + ' teams';
    }).join(' · ');
    var expectedTeams = (rules.divisionCount || divisions.length) * (rules.groupSize || 0);
    var expectedTotal = Math.floor(((expectedTeams || context.teamIds.length) * rules.expectedGames) / 2);
    var counts = {}, valid = divisions.length === 2 && divisions.indexOf('Clutch') !== -1 && divisions.indexOf('Fastbreak') !== -1 && context.teamIds.length === expectedTeams && games.length === expectedTotal;
    context.teamIds.forEach(function (id) { counts[id] = 0; });
    games.forEach(function (game) {
      if (counts[game.homeTeamId] === undefined || counts[game.awayTeamId] === undefined) valid = false;
      else { counts[game.homeTeamId]++; counts[game.awayTeamId]++; }
    });
    context.teamIds.forEach(function (id) { if (counts[id] !== rules.expectedGames) valid = false; });
    scheduleFormatNote.textContent = 'Regular season: ' + divisionSummary + ' · ' + rules.expectedGames + ' games per team · ' + games.length + '/' + expectedTotal + ' games scheduled · ' + (valid ? '✓ format valid' : '⚠ schedule data does not match format');
  }

  function _renderScheduleTable(games, teams) {
    if (!scheduleTbody) return;
    scheduleTbody.innerHTML = '';
    var context = (typeof SeasonRules !== 'undefined') ? SeasonRules.buildContext(teams || [], games || [], currentSeason || currentSeasonId) : null;

    // Sort by date descending (most recent first)
    var sorted = games.slice().sort(function (a, b) {
      return (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || '');
    });

    sorted.forEach(function (game) {
      // Skip cancelled games on public schedule
      if (game.status === 'cancelled') return;

      var tr = document.createElement('tr');
      var homeName = game.homeTeamName || game.home || game.homeTeam || '—';
      var awayName = game.awayTeamName || game.away || game.awayTeam || '—';
      var division = '—';
      if (game.phase === 'preliminary') {
        var s3Names = { A: 'Clutch', B: 'Fastbreak', C: 'Crossover' };
        division = '分組預賽' + (game.groupId ? ' ' + (s3Names[game.groupId] || ('Group ' + game.groupId)) : '');
      } else if (game.phase === 'regular') {
        division = game.groupId ? '常規賽 Group ' + game.groupId : '跨組對壘';
      } else if (game.phase === 'goldBelt') {
        division = '金腰帶爭奪戰';
      } else if (context && context.rules.isDivisionRoundRobin) {
        var homeDivision = context.teamDivisions[game.homeTeamId] || 'Unassigned';
        var awayDivision = context.teamDivisions[game.awayTeamId] || 'Unassigned';
        division = homeDivision === awayDivision ? homeDivision : homeDivision + ' / ' + awayDivision;
      }

      // Build matchup with jersey color badges (swatch only, no text)
      var homeJersey = game._homeJersey || '';
      var awayJersey = game._awayJersey || '';
      var homeJerseyHtml = homeJersey ? ' <span class="jersey-badge" title="主場球衣: ' + _escHtml(homeJersey) + '" style="' + _jerseyStyle(homeJersey) + '"></span>' : '';
      var awayJerseyHtml = awayJersey ? ' <span class="jersey-badge" title="客場球衣: ' + _escHtml(awayJersey) + '" style="' + _jerseyStyle(awayJersey) + '"></span>' : '';

      var matchupHtml = _teamLink(game.homeTeamId, homeName) + homeJerseyHtml + ' vs ' + _teamLink(game.awayTeamId, awayName) + awayJerseyHtml;

      var result = '';
      if (game.status === 'cancelled') {
        result = '<span class="text-cancelled">' + I18n.t('admin.cancelled') + '</span>';
      } else if (game.status === 'completed') {
        // Use Q1-Q4 sum as source of truth when quarter data exists (same logic as dashboard.js)
        var hasQuarters = game.homeQ1 || game.homeQ2 || game.homeQ3 || game.homeQ4 ||
                          game.awayQ1 || game.awayQ2 || game.awayQ3 || game.awayQ4;
        var hs, as_;
        if (hasQuarters) {
          hs  = (parseInt(game.homeQ1, 10) || 0) + (parseInt(game.homeQ2, 10) || 0) +
                (parseInt(game.homeQ3, 10) || 0) + (parseInt(game.homeQ4, 10) || 0);
          as_ = (parseInt(game.awayQ1, 10) || 0) + (parseInt(game.awayQ2, 10) || 0) +
                (parseInt(game.awayQ3, 10) || 0) + (parseInt(game.awayQ4, 10) || 0);
        } else {
          hs  = game.homeScore;
          as_ = game.awayScore;
        }
        if (hs != null && as_ != null) {
          result = hs + ' - ' + as_;
        } else {
          result = I18n.t('schedule.upcoming');
        }
      } else if (game.result) {
        result = game.result;
      } else {
        result = I18n.t('schedule.upcoming');
      }

      var resultHtml = game.id ? '<a class="game-result-link" href="game.html?id=' + encodeURIComponent(game.id) + '">' + _escHtml(result) + '</a>' : _escHtml(result);

      tr.innerHTML =
        '<td>' + _escHtml(Utils.formatDateWithDay(game.date)) + '</td>' +
        '<td>' + _escHtml(Utils.formatTime(game.time)) + '</td>' +
        '<td>' + _escHtml(game.venue || '—') + '</td>' +
        '<td>' + _escHtml(division) + '</td>' +
        '<td>' + matchupHtml + '</td>' +
        '<td>' + resultHtml + '</td>';

      scheduleTbody.appendChild(tr);
    });
  }

  /**
   * Generate inline style for jersey color badge.
   * Supports hex colors (#fff, #ffffff) and Chinese color names.
   */
  function _jerseyStyle(color) {
    if (!color) return '';
    var colorMap = {
      '白色': '#ffffff', '白': '#ffffff',
      '黑色': '#222222', '黑': '#222222',
      '紅色': '#e53e3e', '紅': '#e53e3e',
      '藍色': '#3182ce', '藍': '#3182ce',
      '綠色': '#38a169', '綠': '#38a169',
      '黃色': '#ecc94b', '黃': '#ecc94b',
      '橙色': '#ed8936', '橙': '#ed8936',
      '紫色': '#805ad5', '紫': '#805ad5',
      '灰色': '#a0aec0', '灰': '#a0aec0',
      '深藍': '#1a365d', '淺藍': '#63b3ed',
      '深紅': '#9b2c2c', '粉紅': '#ed64a6', '粉紅色': '#ed64a6',
      '金色': '#d69e2e', '銀色': '#cbd5e0'
    };
    var bg = colorMap[color] || (/^#[0-9a-fA-F]{3,6}$/.test(color) ? color : '');
    if (!bg) return 'display:none';
    // Add border for light colors
    var border = (bg === '#ffffff' || bg === '#cbd5e0' || bg === '#ecc94b') ? 'border:1px solid rgba(0,0,0,0.3);' : 'border:1px solid rgba(255,255,255,0.2);';
    return 'background-color:' + bg + ';' + border;
  }

  // --- 載入季後賽對陣 ---
  function _loadPlayoffs() {
    if (!currentSeasonId) return;
    _showEl(playoffsLoading);
    _hideEl(playoffsEmpty);
    _hideEl(playoffsBracketWrapper);

    Promise.all([
      API.getPlayoffs(currentSeasonId),
      API.getTeams(currentSeasonId),
      API.getStandings(currentSeasonId)
    ])
      .then(function (results) {
        var data = results[0];
        var teams = results[1] || [];
        var standings = results[2] || [];
        _hideEl(playoffsLoading);
        if (!data || (!data.rounds && !data.bracket && !data.brackets)) {
          _showEl(playoffsEmpty);
          return;
        }
        // Client-side team name resolution fallback
        if (teams.length > 0) {
          var teamMap = {};
          teams.forEach(function (t) { teamMap[t.id] = t.name; });
          var resolveGames = function (games) {
            (games || []).forEach(function (g) {
              if (!g.homeTeamName && g.homeTeamId) g.homeTeamName = teamMap[g.homeTeamId] || '';
              if (!g.awayTeamName && g.awayTeamId) g.awayTeamName = teamMap[g.awayTeamId] || '';
            });
          };
          if (data.rounds) {
            data.rounds.forEach(function (r) { resolveGames(r.games); });
          }
          if (data.brackets) {
            data.brackets.forEach(function (b) { (b.rounds || []).forEach(function (r) { resolveGames(r.games); }); });
          }
          if (data.bracket) {
            data.bracket.forEach(function (roundGames) { resolveGames(roundGames); });
          }
        }
        _orderPlayoffBracketSlots(data, standings);
        _renderPlayoffBracket(data);
        _showEl(playoffsBracketWrapper);
        _initBracketTouch();
      })
      .catch(function () {
        _hideEl(playoffsLoading);
        _showEl(playoffsEmpty);
      });
  }

  // Round 1 arrives in sheet order; bracket position follows division seeding instead.
  function _orderPlayoffBracketSlots(data, standings) {
    if (!data || !data.brackets) return;
    if (typeof SeasonRules === 'undefined' || !SeasonRules.orderPlayoffBracketGames) return;
    data.brackets.forEach(function (bracket) {
      var first = (bracket.rounds || [])[0];
      if (!first) return;
      var ordered = SeasonRules.orderPlayoffBracketGames(bracket.id, first.games, standings);
      if (ordered) first.games = ordered;
    });
  }

  /**
   * Render playoff bracket as an elimination tree.
   * Supports two-bracket format: { brackets: [ { id, name, rounds }, ... ] }
   * Falls back to: { rounds: [...] } or { bracket: [[...], ...] }
   */
  function _renderPlayoffBracket(data) {
    if (!playoffsBracket) return;
    playoffsBracket.innerHTML = '';

    // --- Two-bracket display (champions + consolidation) ---
    if (data.brackets && data.brackets.length) {
      playoffsBracket.style.gridTemplateColumns = '';
      playoffsBracket.style.display = 'block';
      data.brackets.forEach(function (bracket) {
        var section = document.createElement('div');
        section.className = 'playoff-bracket-section';

        var header = document.createElement('h3');
        header.className = 'playoff-bracket-section-title';
        header.textContent = bracket.name || bracket.id;
        section.appendChild(header);

        var innerGrid = document.createElement('div');
        innerGrid.className = 'playoff-bracket';
        var isSeasonTwo = typeof SeasonRules !== 'undefined' && SeasonRules.isSeasonTwo(currentSeason || currentSeasonId);
        if (isSeasonTwo && SeasonRules.completePlayoffRounds) {
          SeasonRules.completePlayoffRounds(bracket.rounds || [], [
            I18n.t('schedule.roundFirst'),
            I18n.t('schedule.roundSemi'),
            I18n.t('schedule.roundFinal')
          ]);
        }
        innerGrid.style.gridTemplateColumns = 'repeat(' + (bracket.rounds || []).length + ', minmax(200px, 1fr))';
        _resolvePlayoffAdvancementPlaceholders(bracket.rounds || []);

        (bracket.rounds || []).forEach(function (round, roundIdx) {
          var roundCol = document.createElement('div');
          roundCol.className = 'playoff-round';

          var roundTitle = document.createElement('h3');
          roundTitle.className = 'playoff-round-title';
          roundTitle.textContent = round.name || ('Round ' + (roundIdx + 1));
          roundCol.appendChild(roundTitle);

          var gamesContainer = document.createElement('div');
          gamesContainer.className = 'playoff-round-games';
          (round.games || []).forEach(function (game) {
            gamesContainer.appendChild(_createPlayoffMatchup(game));
          });
          roundCol.appendChild(gamesContainer);
          innerGrid.appendChild(roundCol);
        });

        section.appendChild(innerGrid);
        playoffsBracket.appendChild(section);
      });
      return;
    }

    // --- Legacy single-bracket display ---
    playoffsBracket.style.display = '';
    var rounds = data.rounds || [];
    if (!rounds.length && Array.isArray(data.bracket)) {
      var roundNames = [
        I18n.t('schedule.roundFirst') || '首輪',
        I18n.t('schedule.roundSemi') || '準決賽',
        I18n.t('schedule.roundFinal') || '決賽'
      ];
      rounds = data.bracket.map(function (games, i) {
        return { name: roundNames[i] || ('Round ' + (i + 1)), games: games || [] };
      });
    }

    if (!rounds.length) {
      _showEl(playoffsEmpty);
      _hideEl(playoffsBracketWrapper);
      return;
    }

    _resolvePlayoffAdvancementPlaceholders(rounds);
    playoffsBracket.style.gridTemplateColumns = 'repeat(' + rounds.length + ', minmax(200px, 1fr))';

    rounds.forEach(function (round, roundIdx) {
      var roundCol = document.createElement('div');
      roundCol.className = 'playoff-round';

      var roundTitle = document.createElement('h3');
      roundTitle.className = 'playoff-round-title';
      roundTitle.textContent = round.name || ('Round ' + (roundIdx + 1));
      roundCol.appendChild(roundTitle);

      var gamesContainer = document.createElement('div');
      gamesContainer.className = 'playoff-round-games';

      (round.games || []).forEach(function (game) {
        var matchup = _createPlayoffMatchup(game);
        gamesContainer.appendChild(matchup);
      });

      roundCol.appendChild(gamesContainer);
      playoffsBracket.appendChild(roundCol);
    });
  }

  function _createPlayoffMatchup(game) {
    var card = document.createElement('div');
    card.className = 'playoff-matchup';

    var homeName = game.homeTeamName || game.home || game.homeTeam || game.team1 || 'TBD';
    var awayName = game.awayTeamName || game.away || game.awayTeam || game.team2 || 'TBD';
    var label = game.label || game.notes || '';
    var homeScore = game.homeScore != null ? game.homeScore : '';
    var awayScore = game.awayScore != null ? game.awayScore : '';
    var isCompleted = game.status === 'completed' || (homeScore !== '' && awayScore !== '');
    var scheduleDetails = [];
    if (game.date) scheduleDetails.push(Utils.formatDateWithDay(game.date));
    if (game.time) scheduleDetails.push(Utils.formatTime(game.time));
    if (game.venue) scheduleDetails.push(game.venue);

    var homeWin = isCompleted && Number(homeScore) > Number(awayScore);
    var awayWin = isCompleted && Number(awayScore) > Number(homeScore);

    var gameId = game.id != null && game.id !== '' ? String(game.id) : '';
    var detailLabel = I18n.t('game.viewDetails');
    if (detailLabel === 'game.viewDetails') detailLabel = '查看比賽詳情 →';
    var detailLink = gameId
      ? '<a class="playoff-matchup-detail" href="game.html?id=' + encodeURIComponent(gameId) + '" data-i18n="game.viewDetails">' + _escHtml(detailLabel) + '</a>'
      : '';

    card.innerHTML =
      (label ? '<div class="playoff-matchup-label">' + _escHtml(label) + '</div>' : '') +
      (scheduleDetails.length ? '<div class="playoff-matchup-schedule">' + _escHtml(scheduleDetails.join(' · ')) + '</div>' : '') +
      '<div class="playoff-team' + (homeWin ? ' playoff-team--winner' : '') + '">' +
        '<span class="playoff-team-name">' + _teamLink(game.homeTeamId, homeName) + '</span>' +
        '<span class="playoff-team-score">' + _escHtml(String(homeScore)) + '</span>' +
      '</div>' +
      '<div class="playoff-team' + (awayWin ? ' playoff-team--winner' : '') + '">' +
        '<span class="playoff-team-name">' + _teamLink(game.awayTeamId, awayName) + '</span>' +
        '<span class="playoff-team-score">' + _escHtml(String(awayScore)) + '</span>' +
      '</div>' +
      detailLink;

    return card;
  }

  function _resolvePlayoffAdvancementPlaceholders(rounds) {
    (rounds || []).forEach(function (round, roundIdx) {
      if (roundIdx === 0) return;
      var previousGames = (rounds[roundIdx - 1] && rounds[roundIdx - 1].games) || [];
      (round.games || []).forEach(function (game) {
        _setGameTeamName(game, 'home', _resolvePlayoffWinnerPlaceholder(_getGameTeamName(game, 'home'), previousGames));
        _setGameTeamName(game, 'away', _resolvePlayoffWinnerPlaceholder(_getGameTeamName(game, 'away'), previousGames));
        if (game.label) game.label = _resolvePlayoffWinnerPlaceholdersInText(game.label, previousGames);
        if (game.notes) game.notes = _resolvePlayoffWinnerPlaceholdersInText(game.notes, previousGames);
      });
    });
  }

  function _resolvePlayoffWinnerPlaceholdersInText(value, previousGames) {
    return String(value || '').replace(/(?:勝方|排名賽勝方|Winner\s+Game|Winner\s+Ranking\s+Game)\s*(\d+)/gi, function (token, indexText) {
      var index = parseInt(indexText, 10) - 1;
      return _playoffWinnerName(previousGames[index], token);
    });
  }

  function _resolvePlayoffWinnerPlaceholder(value, previousGames) {
    var text = String(value || '');
    var match = text.match(/(?:勝方|排名賽勝方|Winner\s+Game|Winner\s+Ranking\s+Game)\s*(\d+)/i);
    if (!match) return value;
    var index = parseInt(match[1], 10) - 1;
    return _playoffWinnerName(previousGames[index], value);
  }

  function _playoffWinnerName(game, fallback) {
    if (!game) return fallback;
    var homeScore = game.homeScore != null && game.homeScore !== '' ? Number(game.homeScore) : null;
    var awayScore = game.awayScore != null && game.awayScore !== '' ? Number(game.awayScore) : null;
    var isCompleted = game.status === 'completed' || (homeScore !== null && awayScore !== null);
    if (!isCompleted || !isFinite(homeScore) || !isFinite(awayScore) || homeScore === awayScore) return fallback;
    return homeScore > awayScore ? _getGameTeamName(game, 'home') : _getGameTeamName(game, 'away');
  }

  function _getGameTeamName(game, side) {
    if (!game) return '';
    if (side === 'home') return game.homeTeamName || game.home || game.homeTeam || game.team1 || 'TBD';
    return game.awayTeamName || game.away || game.awayTeam || game.team2 || 'TBD';
  }

  function _setGameTeamName(game, side, value) {
    if (!game) return;
    if (side === 'home') game.homeTeamName = value;
    else game.awayTeamName = value;
  }

  // --- 季後賽對陣表觸控支援（手機可縮放/滑動） ---
  var bracketTouchBound = false;
  function _initBracketTouch() {
    if (!playoffsBracketWrapper || bracketTouchBound) return;
    bracketTouchBound = true;

    var scale = 1;
    var originX = 0;
    var originY = 0;
    var startDist = 0;
    var startScale = 1;
    var isDragging = false;
    var startX = 0;
    var startY = 0;
    var translateX = 0;
    var translateY = 0;
    var startTranslateX = 0;
    var startTranslateY = 0;

    function _getTouchDist(touches) {
      var dx = touches[0].clientX - touches[1].clientX;
      var dy = touches[0].clientY - touches[1].clientY;
      return Math.sqrt(dx * dx + dy * dy);
    }

    function _applyTransform() {
      if (!playoffsBracket) return;
      playoffsBracket.style.transform =
        'translate(' + translateX + 'px, ' + translateY + 'px) scale(' + scale + ')';
    }

    playoffsBracketWrapper.addEventListener('touchstart', function (e) {
      if (e.touches.length === 2) {
        e.preventDefault();
        startDist = _getTouchDist(e.touches);
        startScale = scale;
      } else if (e.touches.length === 1) {
        isDragging = true;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        startTranslateX = translateX;
        startTranslateY = translateY;
      }
    }, { passive: false });

    playoffsBracketWrapper.addEventListener('touchmove', function (e) {
      if (e.touches.length === 2) {
        e.preventDefault();
        var dist = _getTouchDist(e.touches);
        scale = Math.max(0.5, Math.min(3, startScale * (dist / startDist)));
        _applyTransform();
      } else if (e.touches.length === 1 && isDragging) {
        var dx = e.touches[0].clientX - startX;
        var dy = e.touches[0].clientY - startY;
        translateX = startTranslateX + dx;
        translateY = startTranslateY + dy;
        _applyTransform();
      }
    }, { passive: false });

    playoffsBracketWrapper.addEventListener('touchend', function () {
      isDragging = false;
    });

    // Double-tap to reset
    var lastTap = 0;
    playoffsBracketWrapper.addEventListener('touchend', function (e) {
      var now = Date.now();
      if (now - lastTap < 300 && e.changedTouches.length === 1) {
        scale = 1;
        translateX = 0;
        translateY = 0;
        _applyTransform();
      }
      lastTap = now;
    });
  }

  // --- 工具函數 ---
  function _showEl(el) { if (el) el.style.display = ''; }
  function _hideEl(el) { if (el) el.style.display = 'none'; }

  function _escHtml(str) {
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
  }

  function _teamLink(teamId, name) {
    var label = _escHtml(name || 'TBD');
    if (!teamId) return label;
    return '<a class="team-link" href="team.html?id=' + encodeURIComponent(teamId) + '">' + label + '</a>';
  }

  // --- 啟動 ---
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
