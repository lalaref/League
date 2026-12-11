/**
 * ALL-IN Basketball League — 單場比賽詳情頁面
 * 讀取 URL 參數 ?id= 取得 gameId，呼叫 API.getBoxScore 渲染比賽資訊
 * 需求：3.4, 12.2, 19.1
 */
(function () {
  'use strict';

  var gameId = _getGameIdFromUrl();
  if (!gameId) {
    _showError('缺少比賽 ID 參數');
    return;
  }

  _loadGameData(gameId);

  /**
   * 從 URL 查詢參數取得 gameId
   * @returns {string|null}
   */
  function _getGameIdFromUrl() {
    var params = new URLSearchParams(window.location.search);
    return params.get('id') || null;
  }

  /**
   * 載入比賽數據並渲染頁面
   * @param {string} id
   */
  function _loadGameData(id) {
    API.getBoxScore(id)
      .then(function (data) {
        _renderGame(data);
      })
      .catch(function () {
        _showError(typeof I18n !== 'undefined' ? I18n.t('error.loadFailed') : '載入失敗，請重試');
      });
  }

  /**
   * 渲染比賽資訊及 Box Score
   * @param {Object} data - { game, homeStats[], awayStats[] }
   */
  function _renderGame(data) {
    var game = data.game || {};
    var homeStats = _dedupeBoxScoreStats(data.homeStats || []);
    var awayStats = _dedupeBoxScoreStats(data.awayStats || []);

    // 比賽日期
    var dateEl = document.getElementById('game-date');
    if (dateEl) dateEl.textContent = Utils.formatDateWithDay(game.date) + ' ' + Utils.formatTime(game.time);

    // 隊名 + 球衣顏色
    var homeNameEl = document.getElementById('home-team-name');
    var awayNameEl = document.getElementById('away-team-name');
    if (homeNameEl) {
      _setTeamNameLink(homeNameEl, game.homeTeamId, game.homeTeamName || game.homeTeamId || '—');
      if (game.homeJersey) _addJerseyBadge(homeNameEl, game.homeJersey, '主');
    }
    if (awayNameEl) {
      _setTeamNameLink(awayNameEl, game.awayTeamId, game.awayTeamName || game.awayTeamId || '—');
      if (game.awayJersey) _addJerseyBadge(awayNameEl, game.awayJersey, '客');
    }

    // 比分
    var homeScoreEl = document.getElementById('home-score');
    var awayScoreEl = document.getElementById('away-score');
    if (homeScoreEl) homeScoreEl.textContent = game.homeScore != null ? game.homeScore : '—';
    if (awayScoreEl) awayScoreEl.textContent = game.awayScore != null ? game.awayScore : '—';

    // 狀態
    var statusEl = document.getElementById('game-status');
    if (statusEl && game.status === 'completed') {
      statusEl.textContent = typeof I18n !== 'undefined' ? I18n.t('game.final') : '終場';
      statusEl.classList.add('text-accent');
    }

    // 表格標題中的隊名
    var homeLabelEl = document.getElementById('home-team-label');
    var awayLabelEl = document.getElementById('away-team-label');
    if (homeLabelEl) homeLabelEl.textContent = game.homeTeamName || game.homeTeamId || '';
    if (awayLabelEl) awayLabelEl.textContent = game.awayTeamName || game.awayTeamId || '';

    // 渲染 Box Score 表格
    _renderBoxScoreTable('home-boxscore-body', homeStats, game.mvpPlayerId);
    _renderBoxScoreTable('away-boxscore-body', awayStats, game.mvpPlayerId);

    // 渲染節分 (Q1-Q4)
    _renderQuarterScores(game);

    // 渲染本場 MVP（連結球員頁）
    _renderGameMvp(game, homeStats, awayStats);

    // 設定 WhatsApp 分享按鈕
    _setupWhatsAppShare(game, data);

    // 更新分享卡外觀
    _updateShareCard(game);
  }

  /**
   * 渲染本場 MVP 卡片，並連結到球員檔案
   * @param {Object} game
   * @param {Object[]} homeStats
   * @param {Object[]} awayStats
   */
  function _renderGameMvp(game, homeStats, awayStats) {
    var section = document.getElementById('game-mvp-section');
    var linkEl = document.getElementById('game-mvp-link');
    var teamEl = document.getElementById('game-mvp-team');
    var statsEl = document.getElementById('game-mvp-stats');
    if (!section || !linkEl || !teamEl || !statsEl) return;

    var mvpId = game.mvpPlayerId;
    if (!mvpId) {
      section.hidden = true;
      return;
    }

    var allStats = (homeStats || []).concat(awayStats || []);
    var mvp = allStats.find(function (p) { return p.playerId === mvpId; }) || null;
    if (!mvp) {
      section.hidden = true;
      return;
    }

    var mvpName = mvp.playerName || mvp.playerId || 'MVP';
    var teamName = mvp.teamName || (mvp.teamId === game.homeTeamId ? game.homeTeamName : game.awayTeamName) || mvp.teamId || '—';
    var reb = mvp.reb != null ? mvp.reb : ((mvp.oreb || 0) + (mvp.dreb || 0));

    linkEl.href = 'player.html?id=' + encodeURIComponent(mvp.playerId);
    linkEl.textContent = (mvp.number != null && mvp.number !== '' ? ('#' + mvp.number + ' ') : '') + mvpName;
    teamEl.textContent = '所屬球隊：' + teamName;
    statsEl.textContent =
      (mvp.pts != null ? mvp.pts : 0) + ' PTS  •  ' +
      reb + ' REB  •  ' +
      (mvp.ast != null ? mvp.ast : 0) + ' AST';

    section.hidden = false;
  }

  /**
   * 渲染 Box Score 表格
   * @param {string} tbodyId
   * @param {Object[]} stats
   * @param {string} mvpPlayerId
   */
  function _renderBoxScoreTable(tbodyId, stats, mvpPlayerId) {
    var tbody = document.getElementById(tbodyId);
    if (!tbody) return;
    tbody.innerHTML = '';

    if (!stats || stats.length === 0) {
      var tr = document.createElement('tr');
      var td = document.createElement('td');
      td.colSpan = 20;
      td.className = 'text-center text-muted';
      td.textContent = typeof I18n !== 'undefined' ? I18n.t('common.noData') : '暫無數據';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    stats.forEach(function (p) {
      var tr = document.createElement('tr');
      var name = p.playerName || p.playerId || '—';
      var num = p.number != null ? '#' + p.number + ' ' : '';

      var nameTd = document.createElement('td');
      nameTd.className = 'text-nowrap';
      if (p.playerId) {
        var a = document.createElement('a');
        a.href = 'player.html?id=' + encodeURIComponent(p.playerId);
        a.textContent = num + name;
        a.className = 'player-link';
        nameTd.appendChild(a);
      } else {
        nameTd.textContent = num + name;
      }

      var fgm  = p.fgm  != null ? p.fgm  : 0;
      var fga  = p.fga  != null ? p.fga  : 0;
      var tpm  = p.tpm  != null ? p.tpm  : 0;
      var tpa  = p.tpa  != null ? p.tpa  : 0;
      var ftm  = p.ftm  != null ? p.ftm  : 0;
      var fta  = p.fta  != null ? p.fta  : 0;
      var oreb = p.oreb != null ? p.oreb : 0;
      var dreb = p.dreb != null ? p.dreb : 0;
      var pct  = function(m, a) { return a > 0 ? (m / a * 100).toFixed(1) + '%' : '-'; };
      var pts  = p.pts != null ? p.pts : 0;
      var ast  = p.ast != null ? p.ast : 0;
      var stl  = p.stl != null ? p.stl : 0;
      var blk  = p.blk != null ? p.blk : 0;
      var to   = p.to  != null ? p.to  : 0;
      var eff  = pts + oreb + dreb + ast + stl + blk - (fga - fgm) - (fta - ftm) - to;

      var cells = [
        p.fouls != null ? p.fouls : 0,
        pts,
        fgm, fga, pct(fgm, fga),
        tpm, tpa, pct(tpm, tpa),
        ftm, fta, pct(ftm, fta),
        oreb, dreb, oreb + dreb,
        ast,
        stl,
        blk,
        to
      ];

      cells.forEach(function (val) {
        var td = document.createElement('td');
        td.textContent = val;
        td.className = 'text-right';
        tr.appendChild(td);
      });

      var effTd = document.createElement('td');
      effTd.textContent = eff;
      effTd.className = 'text-right stat-col-eff';
      tr.appendChild(effTd);

      tr.insertBefore(nameTd, tr.firstChild);
      if (mvpPlayerId && String(p.playerId) === String(mvpPlayerId)) tr.className = 'game-mvp-row';
      tbody.appendChild(tr);
    });
  }

  function _dedupeBoxScoreStats(stats) {
    var latestByPlayer = {};
    (stats || []).forEach(function (row, index) {
      var key = [row.teamId || '', row.playerId || row.playerName || ''].join('|');
      if (!key || key === '|') key = 'row|' + index;
      latestByPlayer[key] = row;
    });
    return Object.keys(latestByPlayer).map(function (key) { return latestByPlayer[key]; });
  }

  /**
   * 渲染節分 (Q1-Q4)
   * @param {Object} game
   */
  function _renderQuarterScores(game) {
    var container = document.getElementById('quarter-scores-display');
    if (!container) return;
    // Show for completed games or whenever any Q value is present
    var hasQuarters = !!(game.homeQ1 || game.homeQ2 || game.homeQ3 || game.homeQ4 ||
                         game.awayQ1 || game.awayQ2 || game.awayQ3 || game.awayQ4);
    var hasQS = game.status === 'completed' || game.homeScore != null || game.awayScore != null || hasQuarters;
    if (!hasQS) return;

    // Derive totals from Q1–Q4 only when quarter data exists; otherwise preserve game.homeScore/awayScore
    var homeTotal = hasQuarters
      ? ((parseInt(game.homeQ1, 10) || 0) + (parseInt(game.homeQ2, 10) || 0) +
         (parseInt(game.homeQ3, 10) || 0) + (parseInt(game.homeQ4, 10) || 0))
      : (game.homeScore != null ? game.homeScore : 0);
    var awayTotal = hasQuarters
      ? ((parseInt(game.awayQ1, 10) || 0) + (parseInt(game.awayQ2, 10) || 0) +
         (parseInt(game.awayQ3, 10) || 0) + (parseInt(game.awayQ4, 10) || 0))
      : (game.awayScore != null ? game.awayScore : 0);

    container.hidden = false;
    var setEl = function(id, val) { var el = document.getElementById(id); if (el) el.textContent = val != null ? val : '-'; };
    setEl('qs-home-name', game.homeTeamName || game.homeTeamId || '主隊');
    setEl('qs-away-name', game.awayTeamName || game.awayTeamId || '客隊');
    setEl('qs-hq1', hasQuarters ? (game.homeQ1 || 0) : '-');
    setEl('qs-hq2', hasQuarters ? (game.homeQ2 || 0) : '-');
    setEl('qs-hq3', hasQuarters ? (game.homeQ3 || 0) : '-');
    setEl('qs-hq4', hasQuarters ? (game.homeQ4 || 0) : '-');
    setEl('qs-aq1', hasQuarters ? (game.awayQ1 || 0) : '-');
    setEl('qs-aq2', hasQuarters ? (game.awayQ2 || 0) : '-');
    setEl('qs-aq3', hasQuarters ? (game.awayQ3 || 0) : '-');
    setEl('qs-aq4', hasQuarters ? (game.awayQ4 || 0) : '-');
    setEl('qs-htotal', homeTotal);
    setEl('qs-atotal', awayTotal);

    // Only sync the main scoreboard from quarters when quarter scores are actually recorded
    if (hasQuarters) {
      var homeScoreEl = document.getElementById('home-score');
      var awayScoreEl = document.getElementById('away-score');
      if (homeScoreEl) homeScoreEl.textContent = homeTotal;
      if (awayScoreEl) awayScoreEl.textContent = awayTotal;
    }
  }

  /**
   * 更新分享卡視覺顯示
   * @param {Object} game
   */
  function _updateShareCard(game) {
    var matchupEl = document.getElementById('sc-matchup');
    var scoreEl   = document.getElementById('sc-score');
    var dateEl    = document.getElementById('sc-date');
    var mvpBlock  = document.getElementById('sc-mvp');
    var mvpNameEl = document.getElementById('sc-mvp-name');
    var mvpStEl   = document.getElementById('sc-mvp-stats');

    if (matchupEl) matchupEl.textContent = (game.homeTeamName || '—') + '  vs  ' + (game.awayTeamName || '—');
    // Always use the same score as #home-score / #away-score (quarter-derived when available)
    var homeScoreEl = document.getElementById('home-score');
    var awayScoreEl = document.getElementById('away-score');
    var hs = homeScoreEl ? homeScoreEl.textContent : (game.homeScore != null ? game.homeScore : '—');
    var as = awayScoreEl ? awayScoreEl.textContent : (game.awayScore != null ? game.awayScore : '—');
    if (scoreEl) scoreEl.textContent = hs + ' – ' + as;
    if (dateEl) dateEl.textContent = game.date ? Utils.formatDateWithDay(game.date) : '';

    // populate MVP block if present
    var mvpLink = document.getElementById('game-mvp-link');
    var mvpStats = document.getElementById('game-mvp-stats');
    if (mvpBlock && mvpLink && mvpLink.textContent && mvpLink.textContent !== '—') {
      if (mvpNameEl) mvpNameEl.textContent = mvpLink.textContent;
      if (mvpStEl && mvpStats) mvpStEl.textContent = mvpStats.textContent;
      mvpBlock.style.display = 'block';
    }
  }

  /**
   * 依戰報模板格式化 WhatsApp 分享內容
   * @param {Object} game
   * @param {Object} data - 完整 boxscore 數據
   * @returns {string}
   */
  function _buildWhatsAppReport(game, data) {
    var homeName = game.homeTeamName || game.homeTeamId || 'Home';
    var awayName = game.awayTeamName || game.awayTeamId || 'Away';
    var hasQuarters = !!(game.homeQ1 || game.homeQ2 || game.homeQ3 || game.homeQ4 ||
                         game.awayQ1 || game.awayQ2 || game.awayQ3 || game.awayQ4);
    var homeScore = hasQuarters
      ? ((parseInt(game.homeQ1, 10) || 0) + (parseInt(game.homeQ2, 10) || 0) +
         (parseInt(game.homeQ3, 10) || 0) + (parseInt(game.homeQ4, 10) || 0))
      : (game.homeScore != null ? parseInt(game.homeScore, 10) || 0 : 0);
    var awayScore = hasQuarters
      ? ((parseInt(game.awayQ1, 10) || 0) + (parseInt(game.awayQ2, 10) || 0) +
         (parseInt(game.awayQ3, 10) || 0) + (parseInt(game.awayQ4, 10) || 0))
      : (game.awayScore != null ? parseInt(game.awayScore, 10) || 0 : 0);

    var outcome = homeScore > awayScore
      ? '(' + homeName + '勝)'
      : (awayScore > homeScore ? '(' + awayName + '勝)' : '(和局)');

    var lines = [];
    lines.push('🏀【賽後戰報】AIBL 賽事結果');
    lines.push(homeName + ' vs ' + awayName);
    lines.push('最終比分：' + homeScore + ' : ' + awayScore + ' ' + outcome);

    if (hasQuarters) {
      lines.push('');
      lines.push('各節比分 (' + homeName + ' vs ' + awayName + ')：');
      lines.push('Q1：' + (parseInt(game.homeQ1, 10) || 0) + ' : ' + (parseInt(game.awayQ1, 10) || 0));
      lines.push('Q2：' + (parseInt(game.homeQ2, 10) || 0) + ' : ' + (parseInt(game.awayQ2, 10) || 0));
      lines.push('Q3：' + (parseInt(game.homeQ3, 10) || 0) + ' : ' + (parseInt(game.awayQ3, 10) || 0));
      lines.push('Q4：' + (parseInt(game.homeQ4, 10) || 0) + ' : ' + (parseInt(game.awayQ4, 10) || 0));
    }

    var homeStats = _dedupeBoxScoreStats(data.homeStats || []);
    var awayStats = _dedupeBoxScoreStats(data.awayStats || []);

    function getReb(p) {
      return p.reb != null ? p.reb : ((parseInt(p.oreb, 10) || 0) + (parseInt(p.dreb, 10) || 0));
    }
    function formatNumPrefix(p) {
      return (p.number != null && p.number !== '') ? ('#' + p.number + ' ') : '';
    }

    // MVP section
    if (game.mvpPlayerId) {
      var allStats = homeStats.concat(awayStats);
      var mvp = allStats.find(function (p) { return String(p.playerId) === String(game.mvpPlayerId); }) || null;
      if (mvp) {
        var mvpName = mvp.playerName || mvp.playerId || 'MVP';
        var mvpTeam = mvp.teamName || (String(mvp.teamId) === String(game.homeTeamId) ? homeName : awayName) || mvp.teamId || '—';
        lines.push('');
        lines.push('🌟 全場 MVP：');
        lines.push(formatNumPrefix(mvp) + mvpName);
        lines.push('所屬球隊：' + mvpTeam);
        lines.push((mvp.pts != null ? mvp.pts : 0) + ' PTS • ' + getReb(mvp) + ' REB • ' + (mvp.ast != null ? mvp.ast : 0) + ' AST');
      }
    }

    // Top 3 scorers per team
    function topPlayers(stats) {
      return stats.slice().sort(function (a, b) {
        return ((b.pts || 0) - (a.pts || 0)) || (getReb(b) - getReb(a)) || ((b.ast || 0) - (a.ast || 0));
      }).slice(0, 3);
    }
    function formatPlayerLine(p) {
      var name = p.playerName || p.playerId || '—';
      return formatNumPrefix(p) + name + ' - ' + (p.pts != null ? p.pts : 0) + '分 ' + getReb(p) + '籃板 ' + (p.ast != null ? p.ast : 0) + '助攻';
    }

    var topHome = topPlayers(homeStats);
    var topAway = topPlayers(awayStats);
    if (topHome.length || topAway.length) {
      lines.push('');
      lines.push('📊 球員數據重點：');
      if (topHome.length) {
        lines.push(homeName);
        topHome.forEach(function (p) { lines.push(formatPlayerLine(p)); });
      }
      if (topAway.length) {
        if (topHome.length) lines.push('');
        lines.push(awayName);
        topAway.forEach(function (p) { lines.push(formatPlayerLine(p)); });
      }
    }

    var gameId = game.id || _getGameIdFromUrl() || '';
    var detailUrl = 'https://www.aiblhk.com/game.html' + (gameId ? '?id=' + encodeURIComponent(gameId) : '');

    lines.push('');
    lines.push('🔗 詳細數據統計：');
    lines.push(detailUrl);
    lines.push('辛苦各位球員，我們下次比賽見！☺️');

    return lines.join('\n');
  }

  function _copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
        area.remove();
        resolve();
      } catch (err) {
        area.remove();
        reject(err);
      }
    });
  }

  /**
   * 設定 WhatsApp 分享按鈕
   * @param {Object} game
   * @param {Object} data - 完整 boxscore 數據
   */
  function _setupWhatsAppShare(game, data) {
    var btn = document.getElementById('whatsapp-share-btn');
    if (btn) {
      btn.addEventListener('click', function () {
        var message = _buildWhatsAppReport(game, data);
        // 同時複製完整內容到剪貼簿，避免部分裝置 WhatsApp App 截斷長網址
        _copyText(message).catch(function () {});
        // 使用 api.whatsapp.com/send 避免 wa.me 轉址時截斷長訊息
        var url = 'https://api.whatsapp.com/send?text=' + encodeURIComponent(message);
        window.open(url, '_blank');
      });
    }

    var copyBtn = document.getElementById('copy-report-btn');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var message = _buildWhatsAppReport(game, data);
        var original = copyBtn.textContent;
        _copyText(message).then(function () {
          copyBtn.textContent = '✓ 已複製完整賽後戰報';
          setTimeout(function () { copyBtn.textContent = original; }, 2000);
        }).catch(function () {
          window.prompt('請手動複製以下戰報：', message);
        });
      });
    }
  }

  /**
   * 顯示錯誤訊息
   * @param {string} msg
   */
  function _showError(msg) {
    var main = document.querySelector('.main-content');
    if (!main) return;
    var div = document.createElement('div');
    div.className = 'container';
    div.style.padding = 'var(--spacing-2xl) var(--spacing-md)';
    div.innerHTML = '<p class="text-center text-muted">' + _escapeHtml(msg) + '</p>';
    main.innerHTML = '';
    main.appendChild(div);
  }

  function _setTeamNameLink(el, teamId, name) {
    el.textContent = '';
    if (!teamId) {
      el.textContent = name || '—';
      return;
    }
    var link = document.createElement('a');
    link.className = 'team-link';
    link.href = 'team.html?id=' + encodeURIComponent(teamId);
    link.textContent = name || '—';
    el.appendChild(link);
  }

  /**
   * 在隊名旁加上球衣顏色標示
   * @param {HTMLElement} el - 隊名元素
   * @param {string} color - 球衣顏色（hex 或文字）
   * @param {string} label - 主/客
   */
  function _addJerseyBadge(el, color, label) {
    var badge = document.createElement('span');
    badge.className = 'jersey-badge';
    badge.title = label + '場球衣：' + color;
    var isHex = /^#[0-9a-fA-F]{3,6}$/.test(color);
    if (isHex) {
      badge.style.backgroundColor = color;
      badge.style.display = 'inline-block';
      badge.style.width = '14px';
      badge.style.height = '14px';
      badge.style.borderRadius = '50%';
      badge.style.border = '1px solid rgba(255,255,255,0.3)';
      badge.style.verticalAlign = 'middle';
      badge.style.marginLeft = '6px';
    } else {
      badge.textContent = ' 🎽' + color;
      badge.style.fontSize = '0.8em';
      badge.style.opacity = '0.7';
    }
    el.appendChild(badge);
  }

  /**
   * HTML 轉義
   * @param {string} str
   * @returns {string}
   */
  function _escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
})();
