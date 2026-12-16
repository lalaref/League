/**
 * ALL-IN Basketball League — Staff Management, Game Staff Assignment & Monthly Fee Calculator
 * Supports Referees (2), Table Officials (2, removable), and Camera Man (1) with 1 hr default.
 */
window.StaffSchedule = (function () {
  'use strict';

  var ROLE_LABELS = {
    referee: '球證',
    table: '記錄台',
    camera: '攝影師',
    all: '兼任全部'
  };
  var ROLE_SHORT = {
    referee: '吹',
    table: '台',
    camera: '攝'
  };
  var ROLE_ORDER = { referee: 0, table: 1, camera: 2, all: 3 };

  var staffList = [];
  var allGameStaff = []; // across all seasons (for conflict detection + monthly payroll)
  var byGameId = {};
  var editingStaffId = null;
  var assigningGame = null;
  var assigningSlots = [];
  var seasonsList = [];
  var onAssignmentsChanged = null;
  var initialized = false;

  // DOM refs
  var btnStaffRoster, btnMonthlyFees;
  var rosterPanel, assignPanel, feePanel;
  var msgEl;

  // Roster DOM
  var staffFormTitle, staffNameIn, staffRoleSel, staffRateIn, staffPhoneIn, staffNotesIn, btnSaveStaff, btnCancelStaff, staffTbody;

  // Assign DOM
  var assignTitle, assignMeta, assignConflictEl, assignSlotsEl, assignTotalEl;
  var btnAddRef, btnAddTable, btnAddCam, btnSaveAssign, btnCancelAssign;

  // Monthly Fee DOM
  var feeMonthIn, feeSeasonSel, feeRoleSel, feeExcludeCancelled, btnRefreshFee, btnExportCsv, btnCopyFee;
  var feeKpiGames, feeKpiRef, feeKpiTable, feeKpiCam, feeKpiTotal, feeTbody;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showMsg(text, type) {
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.className = 'admin-message admin-message--' + (type || 'info');
    msgEl.hidden = false;
    setTimeout(function () { msgEl.hidden = true; }, 4500);
  }

  function fmtMoney(n) {
    var v = Number(n) || 0;
    return 'HK$' + v.toLocaleString('en-US', { minimumFractionDigits: v % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 });
  }

  function currentMonthYmd() {
    var now = new Date();
    var m = now.getMonth() + 1;
    return now.getFullYear() + '-' + (m < 10 ? '0' + m : m);
  }

  function rebuildByGameId() {
    byGameId = {};
    allGameStaff.forEach(function (row) {
      var gid = String(row.gameId || '');
      if (!gid) return;
      if (!byGameId[gid]) byGameId[gid] = [];
      byGameId[gid].push(row);
    });
    Object.keys(byGameId).forEach(function (gid) {
      byGameId[gid].sort(function (a, b) {
        return (ROLE_ORDER[a.role] || 9) - (ROLE_ORDER[b.role] || 9) || String(a.staffName || '').localeCompare(String(b.staffName || ''));
      });
    });
  }

  function loadAllData() {
    return Promise.all([
      API.getStaff().catch(function () { return []; }),
      API.getGameStaff({}).catch(function () { return []; })
    ]).then(function (results) {
      staffList = Array.isArray(results[0]) ? results[0] : [];
      allGameStaff = Array.isArray(results[1]) ? results[1] : [];
      rebuildByGameId();
      renderStaffTable();
      if (feePanel && !feePanel.hidden) renderMonthlyFees();
      if (typeof onAssignmentsChanged === 'function') onAssignmentsChanged();
    });
  }

  // --- Staff Roster ---
  function resetStaffForm() {
    editingStaffId = null;
    if (staffFormTitle) staffFormTitle.textContent = '新增工作人員';
    if (staffNameIn) staffNameIn.value = '';
    if (staffRoleSel) staffRoleSel.value = 'referee';
    if (staffRateIn) staffRateIn.value = '';
    if (staffPhoneIn) staffPhoneIn.value = '';
    if (staffNotesIn) staffNotesIn.value = '';
    if (btnSaveStaff) btnSaveStaff.textContent = '新增';
  }

  function renderStaffTable() {
    if (!staffTbody) return;
    if (!staffList.length) {
      staffTbody.innerHTML = '<tr><td colspan="6" class="text-muted">尚未建立任何工作人員，請在上方新增球證、記錄台或攝影師。</td></tr>';
      return;
    }
    staffTbody.innerHTML = staffList.map(function (s) {
      var statusBadge = s.active
        ? '<span class="staff-badge staff-badge--active">啟用</span>'
        : '<span class="staff-badge staff-badge--inactive">停用</span>';
      var toggleLabel = s.active ? '停用' : '重新啟用';
      return '<tr class="' + (s.active ? '' : 'staff-row--inactive') + '">' +
        '<td><strong>' + esc(s.name) + '</strong>' + (s.notes ? '<div class="text-muted" style="font-size:11px">' + esc(s.notes) + '</div>' : '') + '</td>' +
        '<td><span class="staff-role-pill staff-role-pill--' + esc(s.role) + '">' + esc(ROLE_LABELS[s.role] || s.role) + '</span></td>' +
        '<td><strong>' + fmtMoney(s.hourlyRate) + '</strong> / hr</td>' +
        '<td>' + esc(s.phone || '—') + '</td>' +
        '<td>' + statusBadge + '</td>' +
        '<td style="white-space:nowrap">' +
          '<button type="button" class="btn btn-sm btn-outline btn-edit-staff" data-id="' + esc(s.id) + '">編輯</button> ' +
          '<button type="button" class="btn btn-sm btn-outline btn-toggle-staff" data-id="' + esc(s.id) + '" data-active="' + (s.active ? '1' : '0') + '">' + toggleLabel + '</button>' +
        '</td>' +
      '</tr>';
    }).join('');
  }

  function saveStaff() {
    var name = (staffNameIn.value || '').trim();
    var role = staffRoleSel.value || 'referee';
    var rate = parseFloat(staffRateIn.value);
    var phone = (staffPhoneIn.value || '').trim();
    var notes = (staffNotesIn.value || '').trim();

    if (!name) { showMsg('請輸入工作人員姓名', 'error'); staffNameIn.focus(); return; }
    if (isNaN(rate) || rate < 0) { showMsg('請輸入有效的時薪（HK$）', 'error'); staffRateIn.focus(); return; }

    btnSaveStaff.disabled = true;
    var req = editingStaffId
      ? API.updateStaff({ staffId: editingStaffId, name: name, role: role, hourlyRate: rate, phone: phone, notes: notes })
      : API.createStaff({ name: name, role: role, hourlyRate: rate, phone: phone, notes: notes });

    req.then(function () {
      showMsg(editingStaffId ? '工作人員資料已更新' : '工作人員已新增', 'success');
      resetStaffForm();
      return loadAllData();
    }).catch(function (err) {
      showMsg((err && err.message) || '儲存失敗', 'error');
    }).finally(function () {
      btnSaveStaff.disabled = false;
    });
  }

  // --- Game Staff Assignment ---
  function eligibleStaffForRole(role) {
    return staffList.filter(function (s) {
      return s.active && (s.role === role || s.role === 'all');
    });
  }

  function defaultSlots() {
    return [
      { role: 'referee', staffId: '', hours: 2, hourlyRate: '' },
      { role: 'referee', staffId: '', hours: 2, hourlyRate: '' },
      { role: 'table', staffId: '', hours: 2, hourlyRate: '' },
      { role: 'table', staffId: '', hours: 2, hourlyRate: '' },
      { role: 'camera', staffId: '', hours: 2, hourlyRate: '' }
    ];
  }

  function normalizeHkPhone(raw) {
    var digits = String(raw || '').replace(/\D+/g, '');
    if (!digits) return '';
    if (digits.length === 8) return '852' + digits;
    return digits;
  }

  function openWhatsAppUrl(phone, text) {
    var cleaned = normalizeHkPhone(phone);
    var url = cleaned
      ? 'https://api.whatsapp.com/send?phone=' + encodeURIComponent(cleaned) + '&text=' + encodeURIComponent(text)
      : 'https://api.whatsapp.com/send?text=' + encodeURIComponent(text);
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).catch(function () {});
    }
    window.open(url, '_blank');
  }

  function formatGameMetaForMessage(game) {
    var dateText = typeof Utils !== 'undefined' ? Utils.formatDateWithDay(game.date) : (game.date || '待定');
    var timeText = game.time ? (typeof Utils !== 'undefined' ? Utils.formatTime(game.time) : game.time) : '待定';
    var venueText = game.venue || '待定';
    var matchup = (game.homeTeamName || game.homeTeamId || '主隊') + ' vs ' + (game.awayTeamName || game.awayTeamId || '客隊');
    return { dateText: dateText, timeText: timeText, venueText: venueText, matchup: matchup };
  }

  function notifySingleStaff(slot) {
    if (!assigningGame || !slot || !slot.staffId) {
      showMsg('請先選擇工作人員再發送 WhatsApp 通知', 'error');
      return;
    }
    var st = staffList.find(function (c) { return String(c.id) === String(slot.staffId); }) || {};
    var meta = formatGameMetaForMessage(assigningGame);
    var hours = Number(slot.hours) || 0;
    var rate = slot.hourlyRate !== '' && slot.hourlyRate !== null ? Number(slot.hourlyRate) : Number(st.hourlyRate || 0);
    var fee = Math.round(hours * rate * 100) / 100;
    var lines = [
      '🏀【ALL-IN 工作人員更表通知】',
      '你好 ' + (st.name || '工作人員') + '，你已被指派以下賽事：',
      '📅 日期：' + meta.dateText,
      '⏰ 時間：' + meta.timeText,
      '📍 場地：' + meta.venueText,
      '🏀 對陣：' + meta.matchup,
      '👮 職位：' + (ROLE_LABELS[slot.role] || slot.role),
      '⏱️ 時數：' + hours + ' 小時',
      '💰 費用：' + fmtMoney(fee) + '（' + fmtMoney(rate) + '/hr）',
      '',
      '請準時到達場地，謝謝！'
    ];
    openWhatsAppUrl(st.phone || '', lines.join('\n'));
  }

  function notifyGameCrewWhatsApp() {
    if (!assigningGame) return;
    var assigned = assigningSlots.filter(function (s) { return !!s.staffId; });
    if (!assigned.length) {
      showMsg('請先至少指派一位工作人員', 'error');
      return;
    }
    var meta = formatGameMetaForMessage(assigningGame);
    var lines = [
      '🏀【ALL-IN 賽事工作人員安排】',
      '📅 日期：' + meta.dateText,
      '⏰ 時間：' + meta.timeText,
      '📍 場地：' + meta.venueText,
      '🏀 對陣：' + meta.matchup,
      ''
    ];
    ['referee', 'table', 'camera'].forEach(function (role) {
      var list = assigned.filter(function (s) { return s.role === role; });
      if (!list.length) return;
      var names = list.map(function (s) {
        var st = staffList.find(function (c) { return String(c.id) === String(s.staffId); }) || {};
        return (st.name || s.staffId) + ' (' + (Number(s.hours) || 0) + 'hr)';
      });
      lines.push((ROLE_LABELS[role] || role) + '：' + names.join('、'));
    });
    lines.push('');
    lines.push('請各位工作人員準時到達場地，辛苦了！');
    openWhatsAppUrl('', lines.join('\n'));
  }

  function openAssign(game) {
    if (!game || !assignPanel) return;
    assigningGame = game;
    var existing = byGameId[String(game.id)] || [];
    if (existing.length > 0) {
      assigningSlots = existing.map(function (row) {
        var st = staffList.find(function (c) { return String(c.id) === String(row.staffId); });
        var resolvedRate = (row.hourlyRate !== undefined && row.hourlyRate !== '' && row.hourlyRate !== null)
          ? Number(row.hourlyRate)
          : (st ? Number(st.hourlyRate || 0) : '');
        return {
          role: row.role || 'referee',
          staffId: String(row.staffId || ''),
          hours: row.hours !== undefined && row.hours !== '' ? Number(row.hours) : 2,
          hourlyRate: resolvedRate
        };
      });
    } else {
      assigningSlots = defaultSlots();
    }

    var dateText = typeof Utils !== 'undefined' ? Utils.formatDateWithDay(game.date) : (game.date || '未排期');
    var timeText = game.time ? (typeof Utils !== 'undefined' ? Utils.formatTime(game.time) : game.time) : '';
    assignTitle.textContent = '指派工作人員：' + (game.homeTeamName || game.homeTeamId) + ' vs ' + (game.awayTeamName || game.awayTeamId);
    assignMeta.textContent = dateText + (timeText ? ' · ' + timeText : '') + (game.venue ? ' · ' + game.venue : '') + '（預設 2 小時，選擇人員後自動帶入註冊時薪；可按 ✕ 移除欄位）';

    rosterPanel.hidden = true;
    feePanel.hidden = true;
    assignPanel.hidden = false;
    renderAssignSlots();
    assignPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderAssignSlots() {
    if (!assignSlotsEl) return;
    if (!assigningSlots.length) {
      assignSlotsEl.innerHTML = '<div class="text-muted" style="padding:12px 0;">未有指派欄位，請按下方按鈕新增球證、記錄台或攝影師。</div>';
      updateAssignSummary();
      return;
    }

    var roleCounters = { referee: 0, table: 0, camera: 0 };
    assignSlotsEl.innerHTML = assigningSlots.map(function (slot, idx) {
      roleCounters[slot.role] = (roleCounters[slot.role] || 0) + 1;
      var slotLabel = (ROLE_LABELS[slot.role] || slot.role) + ' ' + roleCounters[slot.role];
      var candidates = eligibleStaffForRole(slot.role);
      // Include currently assigned staff even if deactivated
      if (slot.staffId && !candidates.some(function (c) { return String(c.id) === String(slot.staffId); })) {
        var found = staffList.find(function (c) { return String(c.id) === String(slot.staffId); });
        if (found) candidates = candidates.concat([found]);
      }
      var optionsHtml = '<option value="">-- 未指派 --</option>' + candidates.map(function (c) {
        var sel = String(c.id) === String(slot.staffId) ? ' selected' : '';
        return '<option value="' + esc(c.id) + '"' + sel + '>' + esc(c.name) + ' (' + fmtMoney(c.hourlyRate) + '/hr)</option>';
      }).join('');

      var h = Number(slot.hours) || 0;
      var r = Number(slot.hourlyRate) || 0;
      var sub = slot.staffId ? (h * r) : 0;

      var waDisabled = slot.staffId ? '' : ' disabled';
      return '<div class="staff-slot-row" data-idx="' + idx + '">' +
        '<span class="staff-role-pill staff-role-pill--' + esc(slot.role) + '">' + esc(slotLabel) + '</span>' +
        '<select class="admin-select staff-slot-select" data-idx="' + idx + '">' + optionsHtml + '</select>' +
        '<label class="staff-slot-num"><span>時數</span><input type="number" class="admin-input staff-slot-hours" data-idx="' + idx + '" min="0" step="0.5" value="' + esc(slot.hours) + '"></label>' +
        '<label class="staff-slot-num"><span>時薪 HK$</span><input type="number" class="admin-input staff-slot-rate" data-idx="' + idx + '" min="0" step="10" value="' + esc(slot.hourlyRate) + '" placeholder="自動帶入"></label>' +
        '<span class="staff-slot-sub" data-sub-idx="' + idx + '">' + fmtMoney(sub) + '</span>' +
        '<button type="button" class="btn btn-sm btn-outline staff-slot-wa" data-idx="' + idx + '" title="WhatsApp 通知此人員"' + waDisabled + '>📱</button>' +
        '<button type="button" class="btn btn-sm btn-outline staff-slot-remove" data-idx="' + idx + '" title="移除此欄位">✕</button>' +
      '</div>';
    }).join('');

    updateAssignSummary();
  }

  function updateAssignSummary() {
    var total = 0;
    var selectedIds = [];
    assigningSlots.forEach(function (slot, idx) {
      var sub = slot.staffId ? ((Number(slot.hours) || 0) * (Number(slot.hourlyRate) || 0)) : 0;
      total += sub;
      if (slot.staffId) selectedIds.push(String(slot.staffId));
      var subEl = assignSlotsEl && assignSlotsEl.querySelector('[data-sub-idx="' + idx + '"]');
      if (subEl) subEl.textContent = fmtMoney(sub);
    });
    if (assignTotalEl) assignTotalEl.textContent = fmtMoney(total);

    // Check duplicate in same game or conflict with another game at same date + time
    var warnings = [];
    var seen = {};
    selectedIds.forEach(function (id) {
      if (seen[id]) {
        var st = staffList.find(function (s) { return String(s.id) === id; });
        warnings.push((st ? st.name : id) + ' 在同一場比賽被重複指派');
      }
      seen[id] = true;
    });
    if (assigningGame && assigningGame.date && assigningGame.time) {
      var gDate = String(assigningGame.date).slice(0, 10);
      var gTime = typeof Utils !== 'undefined' ? Utils.formatTime(assigningGame.time) : String(assigningGame.time);
      allGameStaff.forEach(function (row) {
        if (String(row.gameId) === String(assigningGame.id)) return;
        if (row.gameStatus === 'cancelled') return;
        var rDate = String(row.gameDate || '').slice(0, 10);
        var rTime = row.gameTime ? (typeof Utils !== 'undefined' ? Utils.formatTime(row.gameTime) : String(row.gameTime)) : '';
        if (rDate === gDate && rTime === gTime && selectedIds.indexOf(String(row.staffId)) !== -1) {
          warnings.push(row.staffName + ' 已在同時段指派給另一場比賽（' + row.homeTeamName + ' vs ' + row.awayTeamName + '）');
        }
      });
    }
    if (assignConflictEl) {
      if (warnings.length) {
        assignConflictEl.textContent = '⚠️ 注意：' + warnings.join('；');
        assignConflictEl.hidden = false;
      } else {
        assignConflictEl.hidden = true;
      }
    }
  }

  function saveAssign() {
    if (!assigningGame) return;
    var payload = assigningSlots.filter(function (s) { return !!s.staffId; }).map(function (s) {
      var st = staffList.find(function (c) { return String(c.id) === String(s.staffId); }) || {};
      return {
        staffId: s.staffId,
        staffName: st.name || s.staffId,
        role: s.role,
        hours: Number(s.hours) || 0,
        hourlyRate: s.hourlyRate !== '' && s.hourlyRate !== null ? Number(s.hourlyRate) : Number(st.hourlyRate || 0)
      };
    });

    btnSaveAssign.disabled = true;
    btnSaveAssign.textContent = '儲存中…';
    API.saveGameStaff(assigningGame.id, assigningGame.seasonId || '', payload).then(function () {
      showMsg('工作人員指派已儲存', 'success');
      assignPanel.hidden = true;
      assigningGame = null;
      return loadAllData();
    }).catch(function (err) {
      showMsg((err && err.message) || '儲存指派失敗', 'error');
    }).finally(function () {
      btnSaveAssign.disabled = false;
      btnSaveAssign.textContent = '儲存工作人員';
    });
  }

  // --- Monthly Fee Report ---
  function filteredMonthlyRows() {
    var month = (feeMonthIn && feeMonthIn.value) || '';
    var seasonId = (feeSeasonSel && feeSeasonSel.value) || '';
    var roleFilter = (feeRoleSel && feeRoleSel.value) || '';
    var excludeCancelled = feeExcludeCancelled ? feeExcludeCancelled.checked : true;

    return allGameStaff.filter(function (row) {
      if (month && String(row.gameDate || '').indexOf(month) !== 0) return false;
      if (seasonId && String(row.seasonId) !== String(seasonId)) return false;
      if (roleFilter && row.role !== roleFilter) return false;
      if (excludeCancelled && row.gameStatus === 'cancelled') return false;
      return true;
    });
  }

  var lastMonthlySummaries = [];

  function sendStaffMonthlyWhatsApp(summary) {
    if (!summary) return;
    var month = (feeMonthIn && feeMonthIn.value) || '全部';
    var st = staffList.find(function (c) { return String(c.id) === String(summary.staffId); }) || {};
    var sortedItems = (summary.items || []).slice().sort(function (a, b) {
      return String(a.gameDate || '').localeCompare(String(b.gameDate || '')) || String(a.gameTime || '').localeCompare(String(b.gameTime || ''));
    });
    var lines = [
      '💰【ALL-IN 月結工作明細】(' + month + ')',
      '工作人員：' + summary.staffName,
      '總場數：' + summary.games + ' 場｜總時數：' + (Math.round(summary.hours * 100) / 100) + ' hr',
      '應付總額：' + fmtMoney(summary.fee),
      '',
      '📋 場次明細：'
    ];
    sortedItems.forEach(function (item, i) {
      var t = item.gameTime ? (typeof Utils !== 'undefined' ? Utils.formatTime(item.gameTime) : item.gameTime) : '';
      var matchup = (item.homeTeamName || '') + ' vs ' + (item.awayTeamName || '');
      lines.push((i + 1) + '. ' + (item.gameDate || '') + (t ? ' ' + t : '') + '｜' + matchup + '（' + (ROLE_LABELS[item.role] || item.role) + '，' + item.hours + 'hr × ' + fmtMoney(item.hourlyRate) + ' = ' + fmtMoney(item.fee) + '）');
    });
    lines.push('');
    lines.push('請核對以上場次及金額，如有問題請聯絡聯賽管理員，辛苦了！');
    openWhatsAppUrl(st.phone || '', lines.join('\n'));
  }

  function renderMonthlyFees() {
    if (!feeTbody) return;
    var rows = filteredMonthlyRows();
    var uniqueGames = {};
    var sumRef = 0, sumTable = 0, sumCam = 0, sumTotal = 0;
    var byStaff = {};

    rows.forEach(function (r) {
      uniqueGames[r.gameId] = true;
      var fee = Number(r.fee) || 0;
      var hours = Number(r.hours) || 0;
      sumTotal += fee;
      if (r.role === 'referee') sumRef += fee;
      else if (r.role === 'table') sumTable += fee;
      else if (r.role === 'camera') sumCam += fee;

      var key = String(r.staffId || r.staffName);
      if (!byStaff[key]) {
        byStaff[key] = {
          staffId: r.staffId,
          staffName: r.staffName || r.staffId,
          roles: {},
          games: 0,
          hours: 0,
          fee: 0,
          items: []
        };
      }
      byStaff[key].roles[r.role] = true;
      byStaff[key].games += 1;
      byStaff[key].hours += hours;
      byStaff[key].fee += fee;
      byStaff[key].items.push(r);
    });

    if (feeKpiGames) feeKpiGames.textContent = String(Object.keys(uniqueGames).length);
    if (feeKpiRef) feeKpiRef.textContent = fmtMoney(sumRef);
    if (feeKpiTable) feeKpiTable.textContent = fmtMoney(sumTable);
    if (feeKpiCam) feeKpiCam.textContent = fmtMoney(sumCam);
    if (feeKpiTotal) feeKpiTotal.textContent = fmtMoney(sumTotal);

    var summaryList = Object.keys(byStaff).map(function (k) { return byStaff[k]; });
    summaryList.sort(function (a, b) { return b.fee - a.fee || a.staffName.localeCompare(b.staffName); });
    lastMonthlySummaries = summaryList;

    if (!summaryList.length) {
      feeTbody.innerHTML = '<tr><td colspan="6" class="text-muted">此月份暫未有工作人員指派紀錄。</td></tr>';
      return;
    }

    feeTbody.innerHTML = summaryList.map(function (s, idx) {
      var roleText = Object.keys(s.roles).map(function (r) { return ROLE_LABELS[r] || r; }).join('／');
      var detailRows = s.items.slice().sort(function (a, b) {
        return String(a.gameDate || '').localeCompare(String(b.gameDate || '')) || String(a.gameTime || '').localeCompare(String(b.gameTime || ''));
      }).map(function (item) {
        var t = item.gameTime ? (typeof Utils !== 'undefined' ? Utils.formatTime(item.gameTime) : item.gameTime) : '';
        return '<div class="fee-detail-item">' +
          '<span>' + esc(item.gameDate) + (t ? ' ' + esc(t) : '') + '</span>' +
          '<span>' + esc(item.homeTeamName + ' vs ' + item.awayTeamName) + (item.seasonName ? ' (' + esc(item.seasonName) + ')' : '') + '</span>' +
          '<span>' + esc(ROLE_LABELS[item.role] || item.role) + ' · ' + esc(item.hours) + 'hr × ' + fmtMoney(item.hourlyRate) + '</span>' +
          '<strong>' + fmtMoney(item.fee) + '</strong>' +
        '</div>';
      }).join('');

      return '<tr>' +
        '<td><strong>' + esc(s.staffName) + '</strong></td>' +
        '<td>' + esc(roleText) + '</td>' +
        '<td>' + s.games + ' 場</td>' +
        '<td>' + (Math.round(s.hours * 100) / 100) + ' hr</td>' +
        '<td><strong style="color:#cc0000">' + fmtMoney(s.fee) + '</strong></td>' +
        '<td style="white-space:nowrap"><button type="button" class="btn btn-sm btn-outline btn-fee-detail" data-detail-idx="' + idx + '">展開明細</button> <button type="button" class="btn btn-sm btn-primary btn-fee-wa" data-wa-idx="' + idx + '">📱 WhatsApp</button></td>' +
      '</tr>' +
      '<tr class="fee-detail-row" id="fee-detail-' + idx + '" hidden><td colspan="6"><div class="fee-detail-list">' + detailRows + '</div></td></tr>';
    }).join('');
  }

  function exportMonthlyCsv() {
    var month = (feeMonthIn && feeMonthIn.value) || 'all';
    var rows = filteredMonthlyRows();
    if (!rows.length) { showMsg('此月份沒有可匯出的資料', 'error'); return; }
    var headers = ['月份', '賽季', '日期', '時間', '場地', '對陣', '工作人員', '職位', '時數', '時薪(HK$)', '費用(HK$)'];
    var csvLines = [headers.join(',')];
    rows.slice().sort(function (a, b) {
      return String(a.staffName || '').localeCompare(String(b.staffName || '')) || String(a.gameDate || '').localeCompare(String(b.gameDate || ''));
    }).forEach(function (r) {
      var t = r.gameTime ? (typeof Utils !== 'undefined' ? Utils.formatTime(r.gameTime) : r.gameTime) : '';
      var cols = [
        month,
        r.seasonName || '',
        r.gameDate || '',
        t,
        r.gameVenue || '',
        (r.homeTeamName || '') + ' vs ' + (r.awayTeamName || ''),
        r.staffName || '',
        ROLE_LABELS[r.role] || r.role,
        r.hours,
        r.hourlyRate,
        r.fee
      ].map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; });
      csvLines.push(cols.join(','));
    });
    var blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'aibl-staff-fees-' + month + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function copyMonthlySummary() {
    var month = (feeMonthIn && feeMonthIn.value) || '全部';
    var rows = filteredMonthlyRows();
    if (!rows.length) { showMsg('此月份沒有資料可複製', 'error'); return; }
    var byStaff = {};
    var sumTotal = 0;
    rows.forEach(function (r) {
      var k = String(r.staffId || r.staffName);
      if (!byStaff[k]) byStaff[k] = { name: r.staffName || r.staffId, games: 0, hours: 0, fee: 0 };
      byStaff[k].games++;
      byStaff[k].hours += Number(r.hours) || 0;
      byStaff[k].fee += Number(r.fee) || 0;
      sumTotal += Number(r.fee) || 0;
    });
    var lines = ['💰 ALL-IN 工作人員月結費用（' + month + '）', ''];
    Object.keys(byStaff).map(function (k) { return byStaff[k]; })
      .sort(function (a, b) { return b.fee - a.fee; })
      .forEach(function (s) {
        lines.push('• ' + s.name + '：' + s.games + '場 / ' + (Math.round(s.hours * 100) / 100) + 'hr — ' + fmtMoney(s.fee));
      });
    lines.push('');
    lines.push('總支出：' + fmtMoney(sumTotal));
    var text = lines.join('\n');
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { showMsg('已複製月結摘要', 'success'); }).catch(function () { window.prompt('複製摘要：', text); });
    } else {
      window.prompt('複製摘要：', text);
    }
  }

  // --- Badge HTML for Games Table ---
  function renderGameBadgesHtml(gameId) {
    var list = byGameId[String(gameId)] || [];
    if (!list.length) return '<span class="text-muted" style="font-size:12px;">未指派</span>';
    var grouped = { referee: [], table: [], camera: [] };
    list.forEach(function (r) {
      if (grouped[r.role]) grouped[r.role].push(r.staffName);
    });
    var parts = [];
    ['referee', 'table', 'camera'].forEach(function (role) {
      if (grouped[role].length) {
        parts.push('<span class="staff-cell-chip staff-cell-chip--' + role + '">' + ROLE_SHORT[role] + '：' + esc(grouped[role].join('、')) + '</span>');
      }
    });
    return '<div class="staff-cell-list">' + parts.join('') + '</div>';
  }

  function setSeasons(seasons) {
    seasonsList = seasons || [];
    if (!feeSeasonSel) return;
    var prev = feeSeasonSel.value;
    feeSeasonSel.innerHTML = '<option value="">所有賽季（跨賽季合計）</option>' + seasonsList.map(function (s) {
      return '<option value="' + esc(s.id) + '">' + esc(s.name || s.id) + '</option>';
    }).join('');
    if (prev) feeSeasonSel.value = prev;
  }

  function init(opts) {
    if (initialized) return;
    initialized = true;
    onAssignmentsChanged = opts && opts.onAssignmentsChanged;

    msgEl = document.getElementById('schedule-message');
    btnStaffRoster = document.getElementById('btn-staff-roster');
    btnMonthlyFees = document.getElementById('btn-monthly-fees');
    rosterPanel = document.getElementById('staff-roster-panel');
    assignPanel = document.getElementById('game-staff-panel');
    feePanel = document.getElementById('monthly-fee-panel');

    staffFormTitle = document.getElementById('staff-form-title');
    staffNameIn = document.getElementById('staff-name');
    staffRoleSel = document.getElementById('staff-role');
    staffRateIn = document.getElementById('staff-hourly-rate');
    staffPhoneIn = document.getElementById('staff-phone');
    staffNotesIn = document.getElementById('staff-notes');
    btnSaveStaff = document.getElementById('btn-save-staff');
    btnCancelStaff = document.getElementById('btn-cancel-staff');
    staffTbody = document.getElementById('staff-tbody');

    assignTitle = document.getElementById('game-staff-title');
    assignMeta = document.getElementById('game-staff-meta');
    assignConflictEl = document.getElementById('game-staff-conflict');
    assignSlotsEl = document.getElementById('game-staff-slots');
    assignTotalEl = document.getElementById('game-staff-total');
    btnAddRef = document.getElementById('btn-add-referee-slot');
    btnAddTable = document.getElementById('btn-add-table-slot');
    btnAddCam = document.getElementById('btn-add-camera-slot');
    btnSaveAssign = document.getElementById('btn-save-game-staff');
    btnCancelAssign = document.getElementById('btn-cancel-game-staff');

    feeMonthIn = document.getElementById('fee-month-input');
    feeSeasonSel = document.getElementById('fee-season-filter');
    feeRoleSel = document.getElementById('fee-role-filter');
    feeExcludeCancelled = document.getElementById('fee-exclude-cancelled');
    btnRefreshFee = document.getElementById('btn-refresh-fees');
    btnExportCsv = document.getElementById('btn-export-fees-csv');
    btnCopyFee = document.getElementById('btn-copy-fees-summary');
    feeKpiGames = document.getElementById('fee-kpi-games');
    feeKpiRef = document.getElementById('fee-kpi-ref');
    feeKpiTable = document.getElementById('fee-kpi-table');
    feeKpiCam = document.getElementById('fee-kpi-cam');
    feeKpiTotal = document.getElementById('fee-kpi-total');
    feeTbody = document.getElementById('monthly-fee-tbody');

    if (feeMonthIn && !feeMonthIn.value) feeMonthIn.value = currentMonthYmd();

    if (btnStaffRoster) {
      btnStaffRoster.addEventListener('click', function () {
        var willOpen = rosterPanel.hidden;
        assignPanel.hidden = true;
        feePanel.hidden = true;
        rosterPanel.hidden = !willOpen;
        if (willOpen) rosterPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    if (btnMonthlyFees) {
      btnMonthlyFees.addEventListener('click', function () {
        var willOpen = feePanel.hidden;
        rosterPanel.hidden = true;
        assignPanel.hidden = true;
        feePanel.hidden = !willOpen;
        if (willOpen) {
          renderMonthlyFees();
          feePanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }

    if (btnSaveStaff) btnSaveStaff.addEventListener('click', saveStaff);
    if (btnCancelStaff) btnCancelStaff.addEventListener('click', function () { resetStaffForm(); });

    if (staffTbody) {
      staffTbody.addEventListener('click', function (e) {
        var editBtn = e.target.closest('.btn-edit-staff');
        if (editBtn) {
          var s = staffList.find(function (item) { return String(item.id) === String(editBtn.dataset.id); });
          if (!s) return;
          editingStaffId = s.id;
          staffFormTitle.textContent = '編輯工作人員：' + s.name;
          staffNameIn.value = s.name;
          staffRoleSel.value = s.role || 'referee';
          staffRateIn.value = s.hourlyRate;
          staffPhoneIn.value = s.phone || '';
          staffNotesIn.value = s.notes || '';
          btnSaveStaff.textContent = '更新';
          staffNameIn.focus();
          return;
        }
        var toggleBtn = e.target.closest('.btn-toggle-staff');
        if (toggleBtn) {
          var nextActive = toggleBtn.dataset.active !== '1';
          API.updateStaff({ staffId: toggleBtn.dataset.id, active: nextActive }).then(function () {
            showMsg(nextActive ? '已重新啟用工作人員' : '已停用工作人員（歷史帳目保留）', 'success');
            return loadAllData();
          }).catch(function (err) {
            showMsg((err && err.message) || '更新狀態失敗', 'error');
          });
        }
      });
    }

    if (assignSlotsEl) {
      assignSlotsEl.addEventListener('change', function (e) {
        var idx = Number(e.target.dataset.idx);
        if (isNaN(idx) || !assigningSlots[idx]) return;
        if (e.target.classList.contains('staff-slot-select')) {
          var sid = e.target.value;
          assigningSlots[idx].staffId = sid;
          var st = staffList.find(function (c) { return String(c.id) === String(sid); });
          var rateInput = assignSlotsEl.querySelector('.staff-slot-rate[data-idx="' + idx + '"]');
          var waBtn = assignSlotsEl.querySelector('.staff-slot-wa[data-idx="' + idx + '"]');
          if (st) {
            assigningSlots[idx].hourlyRate = Number(st.hourlyRate || 0);
            if (rateInput) rateInput.value = assigningSlots[idx].hourlyRate;
            if (waBtn) waBtn.disabled = false;
          } else {
            assigningSlots[idx].hourlyRate = '';
            if (rateInput) rateInput.value = '';
            if (waBtn) waBtn.disabled = true;
          }
          updateAssignSummary();
        }
      });
      assignSlotsEl.addEventListener('input', function (e) {
        var idx = Number(e.target.dataset.idx);
        if (isNaN(idx) || !assigningSlots[idx]) return;
        if (e.target.classList.contains('staff-slot-hours')) {
          assigningSlots[idx].hours = e.target.value;
          updateAssignSummary();
        } else if (e.target.classList.contains('staff-slot-rate')) {
          assigningSlots[idx].hourlyRate = e.target.value;
          updateAssignSummary();
        }
      });
      assignSlotsEl.addEventListener('click', function (e) {
        var waBtn = e.target.closest('.staff-slot-wa');
        if (waBtn) {
          var waIdx = Number(waBtn.dataset.idx);
          if (!isNaN(waIdx) && assigningSlots[waIdx]) notifySingleStaff(assigningSlots[waIdx]);
          return;
        }
        var rmBtn = e.target.closest('.staff-slot-remove');
        if (!rmBtn) return;
        var idx = Number(rmBtn.dataset.idx);
        if (isNaN(idx)) return;
        assigningSlots.splice(idx, 1);
        renderAssignSlots();
      });
    }

    if (btnAddRef) btnAddRef.addEventListener('click', function () { assigningSlots.push({ role: 'referee', staffId: '', hours: 2, hourlyRate: '' }); renderAssignSlots(); });
    if (btnAddTable) btnAddTable.addEventListener('click', function () { assigningSlots.push({ role: 'table', staffId: '', hours: 2, hourlyRate: '' }); renderAssignSlots(); });
    if (btnAddCam) btnAddCam.addEventListener('click', function () { assigningSlots.push({ role: 'camera', staffId: '', hours: 2, hourlyRate: '' }); renderAssignSlots(); });
    if (btnSaveAssign) btnSaveAssign.addEventListener('click', saveAssign);
    if (btnCancelAssign) btnCancelAssign.addEventListener('click', function () { assignPanel.hidden = true; assigningGame = null; });
    var btnWaCrew = document.getElementById('btn-wa-notify-crew');
    if (btnWaCrew) btnWaCrew.addEventListener('click', notifyGameCrewWhatsApp);

    [feeMonthIn, feeSeasonSel, feeRoleSel, feeExcludeCancelled].forEach(function (el) {
      if (el) el.addEventListener('change', renderMonthlyFees);
    });
    if (btnRefreshFee) btnRefreshFee.addEventListener('click', function () { loadAllData().then(renderMonthlyFees); });
    if (btnExportCsv) btnExportCsv.addEventListener('click', exportMonthlyCsv);
    if (btnCopyFee) btnCopyFee.addEventListener('click', copyMonthlySummary);

    if (feeTbody) {
      feeTbody.addEventListener('click', function (e) {
        var waBtn = e.target.closest('.btn-fee-wa');
        if (waBtn) {
          var waIdx = Number(waBtn.dataset.waIdx);
          if (!isNaN(waIdx) && lastMonthlySummaries[waIdx]) {
            sendStaffMonthlyWhatsApp(lastMonthlySummaries[waIdx]);
          }
          return;
        }
        var btn = e.target.closest('.btn-fee-detail');
        if (!btn) return;
        var row = document.getElementById('fee-detail-' + btn.dataset.detailIdx);
        if (!row) return;
        row.hidden = !row.hidden;
        btn.textContent = row.hidden ? '展開明細' : '收起明細';
      });
    }

    if (window.AdminAuth && typeof AdminAuth.onReady === 'function') {
      AdminAuth.onReady(loadAllData);
    } else {
      loadAllData();
    }
  }

  return {
    init: init,
    setSeasons: setSeasons,
    openAssign: openAssign,
    renderGameBadgesHtml: renderGameBadgesHtml,
    reload: loadAllData
  };
})();
