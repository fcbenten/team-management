/**
 * ==========================================
 * 会計・集金管理 クライアントロジック
 * （年間活動費・リーグ参加費 ＆ 臨時集金・物販）
 * ==========================================
 */

window.accountingState = {
  subTab: 'annual',
  fiscalYear: new Date().getFullYear(),
  availableYears: [],
  yearSettings: null,
  feePayments: [],
  orders: [],
  orderItems: [],
  members: [],
  currentDetailOrderId: '',
  pendingOpenOrderId: '',
  isLoaded: false
};

function isAccountingAdminUser() {
  if (typeof isCurrentUserAdmin === 'function' && isCurrentUserAdmin()) return true;
  const u = window.currentUser || {};
  const role = String(u.role || '').trim();
  return role === '代表' || role === '副代表';
}

function getAccountingActorMemberId() {
  const u = window.currentUser || {};
  const candidate = u.memberId || u.id || '';
  const members = window.accountingState.members || [];
  if (candidate && members.some(m => m.memberId === candidate)) {
    return candidate;
  }
  if (u.name) {
    const found = members.find(m => m.name === u.name);
    if (found) return found.memberId;
  }
  return '';
}

function setAccStatusMsg(msg, type) {
  const el = document.getElementById('accStatusMsg');
  if (!el) return;
  if (!msg) {
    el.textContent = '';
    el.className = 'form-status-msg hidden mb-12';
    return;
  }
  el.textContent = msg;
  el.className = `form-status-msg ${type || 'error'} mb-12`;
}

function setAccOrderDetailStatusMsg(msg, type) {
  const el = document.getElementById('accOrderDetailStatusMsg');
  if (!el) return;
  if (!msg) {
    el.textContent = '';
    el.className = 'form-status-msg hidden mb-12';
    return;
  }
  el.textContent = msg;
  el.className = `form-status-msg ${type || 'error'} mb-12`;
}

function formatYen(val) {
  const num = Number(val || 0);
  if (!num) return '未設定';
  return num.toLocaleString() + '円';
}

function getTodayDateStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
}

function toHtmlDateInput(dateStr) {
  if (!dateStr) return '';
  const m = String(dateStr).match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function formatSlashDateFromHtml(htmlDate) {
  if (!htmlDate) return '';
  const m = String(htmlDate).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return toHtmlDateInput(htmlDate).replace(/-/g, '/');
  return `${m[1]}/${m[2]}/${m[3]}`;
}

function updateAccDateClearBtn(displayEl) {
  if (!displayEl) return;
  const wrap = displayEl.closest('.acc-date-input-wrap');
  if (!wrap) return;
  const hasVal = Boolean(displayEl.value && displayEl.value.trim());
  wrap.classList.toggle('has-value', hasVal);
  const clearBtn = wrap.querySelector('.acc-date-clear-btn');
  if (clearBtn) clearBtn.classList.toggle('hidden', !hasVal);
}

function onAccDatePickerChange(displayInputId, pickerEl) {
  const displayEl = document.getElementById(displayInputId);
  if (!displayEl) return;
  const val = pickerEl ? pickerEl.value : '';
  displayEl.value = val ? formatSlashDateFromHtml(val) : '';
  updateAccDateClearBtn(displayEl);
}

function clearAccDateField(displayInputId) {
  const displayEl = document.getElementById(displayInputId);
  if (!displayEl) return;
  displayEl.value = '';
  const wrap = displayEl.closest('.acc-date-input-wrap');
  const pickerEl = wrap ? wrap.querySelector('.acc-date-native-picker') : null;
  if (pickerEl) pickerEl.value = '';
  updateAccDateClearBtn(displayEl);
}

function setAccDateInputValue(el, dateStr) {
  if (!el) return;
  const htmlDate = toHtmlDateInput(dateStr);
  el.value = htmlDate ? formatSlashDateFromHtml(htmlDate) : '';
  const wrap = el.closest('.acc-date-input-wrap');
  const pickerEl = wrap ? wrap.querySelector('.acc-date-native-picker') : null;
  if (pickerEl) pickerEl.value = htmlDate || '';
  updateAccDateClearBtn(el);
}

function syncHomeAccountingAlertsCache() {
  const curYear = new Date().getFullYear();
  const base = (window.initialFullData && window.initialFullData.accountingAlertsData) || {
    fiscalYear: curYear,
    yearSettings: null,
    feePayments: [],
    orders: [],
    orderItems: []
  };
  const next = {
    fiscalYear: curYear,
    yearSettings: (Number(window.accountingState.fiscalYear) === curYear)
      ? (window.accountingState.yearSettings || base.yearSettings)
      : base.yearSettings,
    feePayments: (Number(window.accountingState.fiscalYear) === curYear)
      ? (window.accountingState.feePayments || [])
      : base.feePayments,
    orders: (window.accountingState.orders || []).filter(o => !o.is_closed),
    orderItems: window.accountingState.orderItems || []
  };
  if (window.initialFullData) {
    window.initialFullData.accountingAlertsData = next;
  }
  if (window.homeInitialData) {
    window.homeInitialData.accountingAlertsData = next;
  }
  if (typeof renderHomeNoticeArea === 'function') {
    try { renderHomeNoticeArea(window.homeInitialData || window.initialFullData || {}); } catch (e) {}
  }
}

function initAccountingView(forceRefresh) {
  const container = document.getElementById('tab-accounting');
  if (!container) return;

  if (window.accountingState.isLoaded && !forceRefresh) {
    renderAccountingUI();
    return;
  }
  refreshAccountingData(window.accountingState.fiscalYear);
}

function refreshAccountingData(fiscalYear) {
  const container = document.getElementById('tab-accounting');
  const loadingPlaceholder = container ? container.querySelector('.tab-loading-placeholder') : null;
  const mainContent = container ? container.querySelector('.tab-main-content') : null;

  if (!window.accountingState.isLoaded) {
    if (loadingPlaceholder) loadingPlaceholder.style.display = 'block';
    if (mainContent) mainContent.classList.add('hidden');
  }

  if (!window.SupabaseService || typeof window.SupabaseService.getAccountingData !== 'function') {
    if (loadingPlaceholder) loadingPlaceholder.style.display = 'none';
    if (mainContent) mainContent.classList.remove('hidden');
    return;
  }

  setAccStatusMsg('');

  window.SupabaseService.getAccountingData(fiscalYear)
    .then(res => {
      if (res && res.success) {
        window.accountingState.fiscalYear = Number(res.fiscalYear || fiscalYear);
        window.accountingState.availableYears = res.availableYears || [];
        window.accountingState.yearSettings = res.yearSettings || null;
        window.accountingState.feePayments = res.feePayments || [];
        window.accountingState.orders = res.orders || [];
        window.accountingState.orderItems = res.orderItems || [];
        window.accountingState.members = res.members || [];
        window.accountingState.isLoaded = true;
      }
      if (loadingPlaceholder) loadingPlaceholder.style.display = 'none';
      if (mainContent) mainContent.classList.remove('hidden');
      renderAccountingUI();
      syncHomeAccountingAlertsCache();
      if (window.accountingState.pendingOpenOrderId) {
        const openId = window.accountingState.pendingOpenOrderId;
        window.accountingState.pendingOpenOrderId = '';
        openAccountingOrderDetailModal(openId);
      } else if (window.accountingState.currentDetailOrderId) {
        const modal = document.getElementById('accOrderDetailModal');
        if (modal && modal.classList.contains('active')) {
          renderAccountingOrderDetailModal(window.accountingState.currentDetailOrderId);
        }
      }
    })
    .catch(err => {
      console.error('getAccountingData error:', err);
      if (loadingPlaceholder) loadingPlaceholder.style.display = 'none';
      if (mainContent) mainContent.classList.remove('hidden');
      setAccStatusMsg('会計データの取得に失敗しました。しばらく経ってから再度お試しください。', 'error');
    });
}

function switchAccountingSubTab(tabKey) {
  setAccStatusMsg('');
  window.accountingState.subTab = tabKey === 'orders' ? 'orders' : 'annual';
  const btnAnnual = document.getElementById('accSubTabAnnual');
  const btnOrders = document.getElementById('accSubTabOrders');
  const panelAnnual = document.getElementById('accPanelAnnual');
  const panelOrders = document.getElementById('accPanelOrders');

  const isAnnual = window.accountingState.subTab === 'annual';
  if (btnAnnual) btnAnnual.classList.toggle('active', isAnnual);
  if (btnOrders) btnOrders.classList.toggle('active', !isAnnual);
  if (panelAnnual) panelAnnual.classList.toggle('hidden', !isAnnual);
  if (panelOrders) panelOrders.classList.toggle('hidden', isAnnual);
}

function renderAccountingUI() {
  const isAdmin = isAccountingAdminUser();

  const adminActions = document.getElementById('accAnnualAdminActions');
  if (adminActions) adminActions.classList.toggle('hidden', !isAdmin);

  const adminHint = document.getElementById('accAnnualAdminHint');
  if (adminHint) adminHint.classList.toggle('hidden', !isAdmin);

  const ordersActionRow = document.getElementById('accOrdersActionRow');
  if (ordersActionRow) ordersActionRow.classList.toggle('hidden', !isAdmin);

  populateAccountingYearSelect();
  renderAccountingRateHeader();
  renderAccountingAnnualList();
  renderAccountingOrdersList();
}

function populateAccountingYearSelect() {
  const sel = document.getElementById('accountingYearSelect');
  if (!sel) return;
  const years = window.accountingState.availableYears || [new Date().getFullYear()];
  const current = Number(window.accountingState.fiscalYear);
  sel.replaceChildren();
  years.forEach(y => {
    const opt = document.createElement('option');
    opt.value = String(y);
    opt.textContent = y + '年';
    if (Number(y) === current) opt.selected = true;
    sel.appendChild(opt);
  });
}

function onAccountingYearChange() {
  const sel = document.getElementById('accountingYearSelect');
  if (!sel) return;
  const nextYear = Number(sel.value);
  if (!nextYear) return;
  window.accountingState.fiscalYear = nextYear;
  refreshAccountingData(nextYear);
}

function renderAccountingRateHeader() {
  const s = window.accountingState.yearSettings || {};
  const elM = document.getElementById('accRateMonthly');
  const elL = document.getElementById('accRateLump');
  const elLg = document.getElementById('accRateLeague');
  if (elM) elM.textContent = formatYen(s.monthly_amount);
  if (elL) {
    const rawLump = Number(s.annual_lump_amount || 0);
    if (!rawLump) {
      elL.textContent = '未設定';
    } else {
      const unitMonthly = rawLump < 15000 ? rawLump : Math.round(rawLump / 12);
      const annualTotal = rawLump < 15000 ? rawLump * 12 : rawLump;
      elL.replaceChildren();
      elL.appendChild(document.createTextNode(`${annualTotal.toLocaleString()}円`));
      const sub = document.createElement('span');
      sub.className = 'acc-rate-sub';
      sub.textContent = `（途中加入の場合は残り月×${unitMonthly.toLocaleString()}円）`;
      elL.appendChild(sub);
    }
  }
  if (elLg) elLg.textContent = formatYen(s.league_fee_amount);
}

function buildMemberPaymentMap(memberId) {
  const map = { months: {}, league: null };
  (window.accountingState.feePayments || []).forEach(p => {
    if (p.member_id !== memberId) return;
    if (p.fee_type === 'LEAGUE') {
      map.league = p;
    } else if (p.fee_type === 'MONTHLY') {
      map.months[Number(p.fee_month)] = p;
    }
  });
  return map;
}

function getEffectiveStatus(record) {
  if (!record || !record.status) return 'UNPAID';
  if (record.status === 'EXEMPT') return 'UNPAID';
  return record.status;
}

function getStatusMeta(status, isGridCell) {
  if (status === 'PAID') return { cls: 'acc-status-paid', label: isGridCell ? '●' : '支払済' };
  if (status === 'REFUND') return { cls: 'acc-status-refund', label: isGridCell ? '返' : '要返金' };
  if (status === 'NA') return { cls: 'acc-status-na', label: isGridCell ? '' : '対象外' };
  return { cls: 'acc-status-unpaid', label: isGridCell ? '-' : '未払' };
}

function createAccountingAvatarElement(member) {
  const wrap = document.createElement('div');
  wrap.className = 'holder-avatar-wrap';
  const url = typeof getMemberAvatarUrl === 'function' ? getMemberAvatarUrl(member) : (member.avatarUrl || '');
  if (url) {
    const img = document.createElement('img');
    img.className = 'holder-avatar-img';
    img.src = url;
    img.alt = '';
    img.onerror = function() {
      this.style.display = 'none';
      const icon = document.createElement('span');
      icon.className = 'material-symbols-outlined holder-avatar-icon';
      icon.textContent = 'person';
      wrap.appendChild(icon);
    };
    wrap.appendChild(img);
  } else {
    const icon = document.createElement('span');
    icon.className = 'material-symbols-outlined holder-avatar-icon';
    icon.textContent = 'person';
    wrap.appendChild(icon);
  }
  return wrap;
}

function getOrderedAccountingMembers() {
  const list = (window.accountingState.members || []).slice();
  return list.sort((a, b) => {
    const numA = (a.number != null && a.number !== '' && Number(a.number) !== 999) ? Number(a.number) : 9999;
    const numB = (b.number != null && b.number !== '' && Number(b.number) !== 999) ? Number(b.number) : 9999;
    if (numA !== numB) return numA - numB;
    return String(a.name || '').localeCompare(String(b.name || ''), 'ja');
  });
}

function buildAnnualMemberRows(members) {
  return members.map(m => {
    const pMap = buildMemberPaymentMap(m.memberId);
    let hasUnpaidMonth = false;
    let hasLumpFlag = false;
    for (let mo = 1; mo <= 12; mo++) {
      const rec = pMap.months[mo];
      const st = getEffectiveStatus(rec);
      if (st === 'UNPAID') hasUnpaidMonth = true;
      if (rec && rec.is_lump_sum && st === 'PAID') hasLumpFlag = true;
    }
    const isLumpCompleted = hasLumpFlag && !hasUnpaidMonth;
    return { member: m, pMap, isLumpCompleted };
  });
}

function renderAnnualMatrixSection(thead, tbody, rows, isAdmin, isSuspendedSection) {
  if (!thead || !tbody) return;
  thead.replaceChildren();
  tbody.replaceChildren();
  if (rows.length === 0) return;

  const headTr = document.createElement('tr');
  const thMember = document.createElement('th');
  thMember.className = 'acc-col-member';
  thMember.textContent = 'メンバー';
  headTr.appendChild(thMember);

  for (let mo = 1; mo <= 12; mo++) {
    const thM = document.createElement('th');
    thM.className = 'acc-col-month';
    thM.textContent = `${mo}月`;
    headTr.appendChild(thM);
  }

  const thLeague = document.createElement('th');
  thLeague.className = 'acc-col-league';
  thLeague.textContent = 'リーグ参加費';
  headTr.appendChild(thLeague);

  if (isAdmin) {
    const thLump = document.createElement('th');
    thLump.className = 'acc-col-lump';
    thLump.textContent = '一括';
    headTr.appendChild(thLump);

    const thEdit = document.createElement('th');
    thEdit.className = 'acc-col-edit';
    headTr.appendChild(thEdit);
  }
  thead.appendChild(headTr);

  const buildStatusCell = (member, feeType, feeMonth, status) => {
    const meta = getStatusMeta(status, true);
    const td = document.createElement('td');
    td.className = feeType === 'LEAGUE' ? 'acc-cell-league' : 'acc-cell-month';
    const cellEl = document.createElement(isAdmin ? 'button' : 'span');
    if (isAdmin) cellEl.type = 'button';
    cellEl.className = 'acc-grid-cell ' + meta.cls + (isAdmin ? ' is-clickable' : '');
    cellEl.textContent = meta.label;
    const itemLabel = feeType === 'LEAGUE' ? 'リーグ参加費' : `${feeMonth}月`;
    if (isAdmin) {
      if (isSuspendedSection) {
        cellEl.title = status === 'REFUND'
          ? `${member.name} ${itemLabel}（要返金：返金後にタップで「対象外」へ変更）`
          : `${member.name} ${itemLabel}（タップで 未払 → 支払済 → 要返金 → 対象外 切替）`;
      } else {
        cellEl.title = `${member.name} ${itemLabel}（タップで 未払 → 支払済 → 対象外 切替）`;
      }
      cellEl.onclick = () => toggleSingleFeeStatus(member.memberId, feeType, feeMonth, status, !!isSuspendedSection);
    } else {
      const fullLabel = getStatusMeta(status, false).label;
      cellEl.title = `${member.name} ${itemLabel}: ${fullLabel}`;
    }
    td.appendChild(cellEl);
    return td;
  };

  rows.forEach(row => {
    const { member, pMap, isLumpCompleted } = row;
    const tr = document.createElement('tr');

    const noteSamples = [];
    for (let mo = 1; mo <= 12; mo++) {
      const r = pMap.months[mo];
      if (r && r.notes && !noteSamples.includes(r.notes)) noteSamples.push(r.notes);
    }
    if (pMap.league && pMap.league.notes && !noteSamples.includes(pMap.league.notes)) {
      noteSamples.push(pMap.league.notes);
    }

    const tdMember = document.createElement('td');
    tdMember.className = 'acc-col-member';
    const memWrap = document.createElement('div');
    memWrap.className = 'acc-matrix-member-wrap';
    memWrap.title = noteSamples.length > 0
      ? `${member.name}（メモ: ${noteSamples.join(' / ')}）`
      : member.name;
    memWrap.appendChild(createAccountingAvatarElement(member));
    if (member.number != null && Number(member.number) !== 999) {
      const numEl = document.createElement('span');
      numEl.className = 'acc-matrix-num';
      numEl.textContent = '#' + member.number;
      memWrap.appendChild(numEl);
    }
    const nameEl = document.createElement('span');
    nameEl.className = 'acc-matrix-name';
    nameEl.textContent = member.name;
    memWrap.appendChild(nameEl);
    tdMember.appendChild(memWrap);
    tr.appendChild(tdMember);

    for (let mo = 1; mo <= 12; mo++) {
      const rec = pMap.months[mo];
      const st = getEffectiveStatus(rec);
      tr.appendChild(buildStatusCell(member, 'MONTHLY', mo, st));
    }

    const leagueStatus = getEffectiveStatus(pMap.league);
    tr.appendChild(buildStatusCell(member, 'LEAGUE', 0, leagueStatus));

    if (isAdmin) {
      const tdLump = document.createElement('td');
      tdLump.className = 'acc-cell-lump';
      const lumpCheck = document.createElement('input');
      lumpCheck.type = 'checkbox';
      lumpCheck.className = 'acc-lump-checkbox';
      lumpCheck.checked = isLumpCompleted;
      lumpCheck.setAttribute('aria-label', `${member.name} 年間一括払い`);
      lumpCheck.title = isLumpCompleted ? '年間一括払いを解除' : '1月〜12月を年間一括払いに更新';
      lumpCheck.onchange = () => handleToggleAnnualLumpSum(member, isLumpCompleted);
      tdLump.appendChild(lumpCheck);
      tr.appendChild(tdLump);

      const tdEdit = document.createElement('td');
      tdEdit.className = 'acc-cell-edit';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'acc-btn-edit-icon';
      editBtn.title = '詳細編集（対象外・メモ）';
      editBtn.innerHTML = '<span class="material-symbols-outlined">edit</span>';
      editBtn.onclick = () => openAnnualMemberEditModal(member);
      tdEdit.appendChild(editBtn);
      tr.appendChild(tdEdit);
    }

    tbody.appendChild(tr);
  });
}

function renderAccountingAnnualList() {
  const matrixCard = document.getElementById('accAnnualMatrixCard');
  const thead = document.getElementById('accAnnualMatrixHead');
  const tbody = document.getElementById('accAnnualMatrixBody');
  const emptyEl = document.getElementById('accAnnualEmptyState');
  const suspendedSection = document.getElementById('accSuspendedSection');
  const suspendedHead = document.getElementById('accSuspendedMatrixHead');
  const suspendedBody = document.getElementById('accSuspendedMatrixBody');
  const suspendedAdminHint = document.getElementById('accSuspendedAdminHint');
  if (!thead || !tbody) return;

  const isAdmin = isAccountingAdminUser();
  const ordered = getOrderedAccountingMembers();
  const activeMembers = ordered.filter(m => !m.isPast && !m.isSuspended);
  const suspendedMembers = ordered.filter(m => m.isSuspended && !m.isPast);

  const activeRows = buildAnnualMemberRows(activeMembers);
  const suspendedRows = buildAnnualMemberRows(suspendedMembers);

  renderAnnualMatrixSection(thead, tbody, activeRows, isAdmin, false);
  if (matrixCard) matrixCard.classList.toggle('hidden', activeRows.length === 0);
  if (emptyEl) emptyEl.classList.toggle('hidden', activeRows.length > 0 || suspendedRows.length > 0);

  if (suspendedSection && suspendedHead && suspendedBody) {
    renderAnnualMatrixSection(suspendedHead, suspendedBody, suspendedRows, isAdmin, true);
    suspendedSection.classList.toggle('hidden', suspendedRows.length === 0);
    if (suspendedAdminHint) suspendedAdminHint.classList.toggle('hidden', !isAdmin);
  }
}

function toggleSingleFeeStatus(memberId, feeType, feeMonth, currentStatus, isSuspended) {
  if (!isAccountingAdminUser()) return;
  setAccStatusMsg('');
  let nextStatus;
  if (isSuspended) {
    nextStatus = currentStatus === 'UNPAID'
      ? 'PAID'
      : (currentStatus === 'PAID'
        ? 'REFUND'
        : (currentStatus === 'REFUND' ? 'NA' : 'UNPAID'));
  } else {
    nextStatus = currentStatus === 'UNPAID'
      ? 'PAID'
      : (currentStatus === 'PAID' ? 'NA' : 'UNPAID');
  }
  const fiscalYear = window.accountingState.fiscalYear;
  const actorId = getAccountingActorMemberId();

  // 楽観的UI反映
  const list = window.accountingState.feePayments || [];
  let existing = list.find(p => p.member_id === memberId && p.fee_type === feeType && Number(p.fee_month) === Number(feeMonth));
  const prevClone = existing ? Object.assign({}, existing) : null;
  if (existing) {
    existing.status = nextStatus;
    if (nextStatus !== 'REFUND') existing.is_lump_sum = false;
    existing.paid_date = nextStatus === 'PAID'
      ? getTodayDateStr()
      : (nextStatus === 'REFUND' ? existing.paid_date : null);
  } else {
    existing = {
      payment_id: `FEE-${fiscalYear}-${memberId}-${feeType === 'LEAGUE' ? 'LEAGUE' : 'M' + String(feeMonth).padStart(2, '0')}`,
      fiscal_year: fiscalYear,
      member_id: memberId,
      fee_type: feeType,
      fee_month: feeMonth,
      status: nextStatus,
      is_lump_sum: false,
      paid_date: nextStatus === 'PAID' ? getTodayDateStr() : null,
      notes: ''
    };
    list.push(existing);
  }
  renderAccountingAnnualList();
  syncHomeAccountingAlertsCache();

  window.SupabaseService.saveTeamFeePayment({
    fiscalYear,
    memberId,
    feeType,
    feeMonth,
    status: nextStatus,
    isLumpSum: !!existing.is_lump_sum,
    paidDate: existing.paid_date || '',
    notes: existing.notes || ''
  }, actorId).catch(err => {
    console.error('saveTeamFeePayment error:', err);
    if (prevClone) {
      Object.assign(existing, prevClone);
    } else {
      const idx = list.indexOf(existing);
      if (idx >= 0) list.splice(idx, 1);
    }
    renderAccountingAnnualList();
    setAccStatusMsg('支払い状況の更新に失敗しました。', 'error');
  });
}

function handleToggleAnnualLumpSum(member, isCurrentlyLump) {
  if (!isAccountingAdminUser()) return;
  setAccStatusMsg('');
  const fiscalYear = window.accountingState.fiscalYear;
  const actorId = getAccountingActorMemberId();
  const nextStatus = isCurrentlyLump ? 'UNPAID' : 'PAID';
  const nextLump = !isCurrentlyLump;
  const nextNotes = nextLump ? '年間一括' : '';

  const prevSnapshot = JSON.parse(JSON.stringify(window.accountingState.feePayments || []));
  const list = window.accountingState.feePayments;
  const nonNaMonths = [];
  for (let mo = 1; mo <= 12; mo++) {
    const rec = list.find(p => p.member_id === member.memberId && p.fee_type === 'MONTHLY' && Number(p.fee_month) === mo);
    if (getEffectiveStatus(rec) !== 'NA') nonNaMonths.push(mo);
  }
  const monthsToUpdate = nonNaMonths.length > 0 ? nonNaMonths : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

  monthsToUpdate.forEach(mo => {
    let rec = list.find(p => p.member_id === member.memberId && p.fee_type === 'MONTHLY' && Number(p.fee_month) === mo);
    if (rec) {
      rec.status = nextStatus;
      rec.is_lump_sum = nextLump;
      rec.paid_date = nextStatus === 'PAID' ? getTodayDateStr() : null;
      rec.notes = nextNotes;
    } else {
      list.push({
        payment_id: `FEE-${fiscalYear}-${member.memberId}-M${String(mo).padStart(2, '0')}`,
        fiscal_year: fiscalYear,
        member_id: member.memberId,
        fee_type: 'MONTHLY',
        fee_month: mo,
        status: nextStatus,
        is_lump_sum: nextLump,
        paid_date: nextStatus === 'PAID' ? getTodayDateStr() : null,
        notes: nextNotes
      });
    }
  });
  renderAccountingAnnualList();
  syncHomeAccountingAlertsCache();

  window.SupabaseService.saveAnnualLumpSumPayments({
    fiscalYear,
    memberId: member.memberId,
    months: monthsToUpdate,
    status: nextStatus,
    isLumpSum: nextLump,
    notes: nextNotes
  }, actorId).catch(err => {
    console.error('saveAnnualLumpSumPayments error:', err);
    window.accountingState.feePayments = prevSnapshot;
    renderAccountingAnnualList();
    setAccStatusMsg('一括更新に失敗しました。', 'error');
  });
}

function updateAccLumpMonthlyHint() {
  const input = document.getElementById('accSetLumpAmount');
  const hint = document.getElementById('accSetLumpMonthlyHint');
  if (!input || !hint) return;
  const val = Number(input.value || 0);
  if (!val || val <= 0) {
    hint.textContent = '';
    hint.classList.add('hidden');
    return;
  }
  if (val >= 15000) {
    const rawMonthly = val / 12;
    const rounded = Math.round(rawMonthly);
    const prefix = Number.isInteger(rawMonthly) ? '' : '約';
    hint.textContent = `1ヶ月あたり：${prefix}${rounded.toLocaleString()}円（途中加入時は残り月×${prefix}${rounded.toLocaleString()}円）`;
  } else {
    hint.textContent = `※年額入力推奨（1ヶ月あたり ${val.toLocaleString()}円 の場合は年額 ${(val * 12).toLocaleString()}円）`;
  }
  hint.classList.remove('hidden');
}

// --- 年度料金設定モーダル ---
function openAnnualFeeSettingsModal() {
  if (!isAccountingAdminUser()) return;
  const s = window.accountingState.yearSettings || {};
  const year = window.accountingState.fiscalYear;
  document.getElementById('accFeeSettingsModalTitle').textContent = `${year}年 料金設定`;
  document.getElementById('accSetYear').value = String(year);
  document.getElementById('accSetMonthlyAmount').value = s.monthly_amount ? String(s.monthly_amount) : '';
  document.getElementById('accSetLumpAmount').value = s.annual_lump_amount ? String(s.annual_lump_amount) : '';
  document.getElementById('accSetLeagueAmount').value = s.league_fee_amount ? String(s.league_fee_amount) : '';
  updateAccLumpMonthlyHint();
  const statusEl = document.getElementById('accFeeSettingsStatus');
  if (statusEl) statusEl.className = 'form-status-msg hidden';
  openModalById('accFeeSettingsModal');
}

function handleSaveAnnualFeeSettings() {
  if (!isAccountingAdminUser()) return;
  const fiscalYear = Number(document.getElementById('accSetYear').value);
  const monthlyAmount = Number(document.getElementById('accSetMonthlyAmount').value) || 0;
  const annualLumpAmount = Number(document.getElementById('accSetLumpAmount').value) || 0;
  const leagueFeeAmount = Number(document.getElementById('accSetLeagueAmount').value) || 0;

  const btn = document.getElementById('btnSaveAccSettings');
  const statusEl = document.getElementById('accFeeSettingsStatus');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '保存中...';
  }

  window.SupabaseService.saveAnnualFeeSettings({
    fiscalYear,
    monthlyAmount,
    annualLumpAmount,
    leagueFeeAmount,
    notes: ''
  }, getAccountingActorMemberId())
    .then(res => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '保存';
      }
      if (res && res.settings) {
        window.accountingState.yearSettings = res.settings;
        renderAccountingRateHeader();
        syncHomeAccountingAlertsCache();
        closeModalById('accFeeSettingsModal');
      }
    })
    .catch(err => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '保存';
      }
      if (statusEl) {
        statusEl.textContent = '設定の保存に失敗しました。';
        statusEl.className = 'form-status-msg error';
      }
      console.error('saveAnnualFeeSettings error:', err);
    });
}

// --- メンバー別年間費詳細編集モーダル ---
function openAnnualMemberEditModal(member) {
  if (!isAccountingAdminUser() || !member) return;
  const year = window.accountingState.fiscalYear;
  document.getElementById('accAnnualMemberModalTitle').textContent = `${year}年 年間費編集（${member.name}）`;
  document.getElementById('accMemEditMemberId').value = member.memberId;
  document.getElementById('accMemEditYear').value = String(year);

  const pMap = buildMemberPaymentMap(member.memberId);
  const grid = document.getElementById('accMemEditGrid');
  grid.replaceChildren();

  const hasExistingRefund = Object.values(pMap.months || {}).some(r => r && r.status === 'REFUND')
    || (pMap.league && pMap.league.status === 'REFUND');
  const options = [
    { v: 'PAID', l: '支払済' },
    { v: 'UNPAID', l: '未払' },
    ...(member.isSuspended || hasExistingRefund ? [{ v: 'REFUND', l: '要返金（休部による返金待ち）' }] : []),
    { v: 'NA', l: '対象外（加入前・休部等）' }
  ];

  const addCell = (key, labelText, initialStatus) => {
    const wrap = document.createElement('div');
    wrap.className = 'acc-mem-cell-edit';
    const lbl = document.createElement('label');
    lbl.textContent = labelText;
    const sel = document.createElement('select');
    sel.className = 'form-input';
    sel.dataset.feeKey = key;
    options.forEach(o => {
      const opt = document.createElement('option');
      opt.value = o.v;
      opt.textContent = o.l;
      if (o.v === initialStatus) opt.selected = true;
      sel.appendChild(opt);
    });
    wrap.appendChild(lbl);
    wrap.appendChild(sel);
    grid.appendChild(wrap);
  };

  let initialNote = '';
  for (let mo = 1; mo <= 12; mo++) {
    const rec = pMap.months[mo];
    if (rec && rec.notes && !initialNote) initialNote = rec.notes;
    addCell('M-' + mo, `${mo}月`, getEffectiveStatus(rec));
  }
  if (pMap.league && pMap.league.notes && !initialNote) initialNote = pMap.league.notes;
  addCell('LEAGUE', 'リーグ参加費', getEffectiveStatus(pMap.league));

  document.getElementById('accMemEditNotes').value = initialNote;
  const statusEl = document.getElementById('accAnnualMemberStatus');
  if (statusEl) statusEl.className = 'form-status-msg hidden';

  openModalById('accAnnualMemberModal');
}

function applyModalLumpSumAll() {
  document.querySelectorAll('#accMemEditGrid select[data-fee-key^="M-"]').forEach(sel => {
    sel.value = 'PAID';
  });
  const noteInput = document.getElementById('accMemEditNotes');
  if (noteInput && !noteInput.value.trim()) noteInput.value = '年間一括';
}

function applyModalRangeStartPaid() {
  const startMonth = Number(document.getElementById('accMemStartMonth')?.value || 1);
  document.querySelectorAll('#accMemEditGrid select[data-fee-key^="M-"]').forEach(sel => {
    const m = Number(sel.dataset.feeKey.replace('M-', ''));
    if (m >= startMonth) sel.value = 'PAID';
  });
}

function applyModalPreJoinNa() {
  const startMonth = Number(document.getElementById('accMemStartMonth')?.value || 1);
  document.querySelectorAll('#accMemEditGrid select[data-fee-key^="M-"]').forEach(sel => {
    const m = Number(sel.dataset.feeKey.replace('M-', ''));
    if (m < startMonth) sel.value = 'NA';
  });
}

function applyModalClearAllUnpaid() {
  document.querySelectorAll('#accMemEditGrid select[data-fee-key^="M-"]').forEach(sel => {
    sel.value = 'UNPAID';
  });
  const noteInput = document.getElementById('accMemEditNotes');
  if (noteInput && noteInput.value.trim() === '年間一括') noteInput.value = '';
}

function handleSaveAnnualMemberDetail() {
  if (!isAccountingAdminUser()) return;
  const memberId = document.getElementById('accMemEditMemberId').value;
  const fiscalYear = Number(document.getElementById('accMemEditYear').value);
  const notes = document.getElementById('accMemEditNotes').value.trim();
  const actorId = getAccountingActorMemberId();

  const monthSelects = Array.from(document.querySelectorAll('#accMemEditGrid select[data-fee-key^="M-"]'));
  const leagueSel = document.querySelector('#accMemEditGrid select[data-fee-key="LEAGUE"]');

  const allMonthsPaid = monthSelects.length === 12 && monthSelects.every(s => s.value === 'PAID');
  const isLump = allMonthsPaid && notes.includes('一括');

  const btn = document.getElementById('btnSaveAccAnnualMember');
  const statusEl = document.getElementById('accAnnualMemberStatus');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '保存中...';
  }

  const promises = monthSelects.map(sel => {
    const mo = Number(sel.dataset.feeKey.replace('M-', ''));
    return window.SupabaseService.saveTeamFeePayment({
      fiscalYear,
      memberId,
      feeType: 'MONTHLY',
      feeMonth: mo,
      status: sel.value,
      isLumpSum: isLump,
      notes
    }, actorId);
  });

  if (leagueSel) {
    promises.push(window.SupabaseService.saveTeamFeePayment({
      fiscalYear,
      memberId,
      feeType: 'LEAGUE',
      feeMonth: 0,
      status: leagueSel.value,
      isLumpSum: false,
      notes
    }, actorId));
  }

  Promise.all(promises)
    .then(results => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '保存';
      }
      results.forEach(r => {
        if (r && r.payment) {
          const p = r.payment;
          const list = window.accountingState.feePayments;
          const idx = list.findIndex(x => x.member_id === p.member_id && x.fee_type === p.fee_type && Number(x.fee_month) === Number(p.fee_month));
          if (idx >= 0) list[idx] = p;
          else list.push(p);
        }
      });
      renderAccountingAnnualList();
      syncHomeAccountingAlertsCache();
      closeModalById('accAnnualMemberModal');
    })
    .catch(err => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '保存';
      }
      if (statusEl) {
        statusEl.textContent = '保存に失敗しました。通信環境をご確認ください。';
        statusEl.className = 'form-status-msg error';
      }
      console.error('handleSaveAnnualMemberDetail error:', err);
    });
}

// =========================================
// 2. 臨時集金タブ
// =========================================
function renderAccountingOrdersList() {
  const container = document.getElementById('accOrdersList');
  const emptyEl = document.getElementById('accOrdersEmptyState');
  if (!container) return;

  const myId = getAccountingActorMemberId();

  const orders = (window.accountingState.orders || [])
    .slice()
    .sort((a, b) => Number(Boolean(a.is_closed)) - Number(Boolean(b.is_closed)));

  container.replaceChildren();
  if (orders.length === 0) {
    if (emptyEl) emptyEl.classList.remove('hidden');
    return;
  }
  if (emptyEl) emptyEl.classList.add('hidden');

  const allItems = window.accountingState.orderItems || [];

  orders.forEach(ord => {
    const items = allItems.filter(it => it.order_id === ord.order_id);
    const payTargetItems = items.filter(it => it.payment_status !== 'EXEMPT');
    const paidCount = payTargetItems.filter(it => it.payment_status === 'PAID').length;
    const deliveredCount = items.filter(it => it.delivery_status === 'DELIVERED').length;

    const card = document.createElement('div');
    card.className = 'acc-order-card' + (ord.is_closed ? ' is-closed' : '');
    card.onclick = () => openAccountingOrderDetailModal(ord.order_id);

    const top = document.createElement('div');
    top.className = 'acc-order-card-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'acc-order-title-wrap';

    if (ord.is_closed) {
      const closedBadge = document.createElement('span');
      closedBadge.className = 'category-badge badge-other';
      closedBadge.textContent = '完了';
      titleWrap.appendChild(closedBadge);
    }

    const titleEl = document.createElement('span');
    titleEl.className = 'acc-order-title';
    titleEl.textContent = ord.title;
    titleWrap.appendChild(titleEl);

    const distinctAmounts = Array.from(new Set(items.map(it => Number(it.amount || 0)))).sort((a, b) => a - b);
    const amtEl = document.createElement('span');
    amtEl.className = 'acc-order-amount';
    if (distinctAmounts.length > 1) {
      amtEl.textContent = `${distinctAmounts[0].toLocaleString()}〜${distinctAmounts[distinctAmounts.length - 1].toLocaleString()}円`;
    } else if (distinctAmounts.length === 1) {
      amtEl.textContent = distinctAmounts[0].toLocaleString() + '円';
    } else {
      amtEl.textContent = ord.default_amount > 0 ? ord.default_amount.toLocaleString() + '円' : '個別金額';
    }

    top.appendChild(titleWrap);
    top.appendChild(amtEl);
    card.appendChild(top);

    const metaRow = document.createElement('div');
    metaRow.className = 'acc-order-meta-row';

    const payProg = document.createElement('span');
    payProg.textContent = `支払: ${paidCount}/${payTargetItems.length}名`;
    metaRow.appendChild(payProg);

    if (ord.track_delivery) {
      const delProg = document.createElement('span');
      delProg.textContent = `受渡: ${deliveredCount}/${items.length}名`;
      metaRow.appendChild(delProg);
    }

    if (ord.due_date) {
      const dueSpan = document.createElement('span');
      dueSpan.textContent = `期限: ${ord.due_date}`;
      metaRow.appendChild(dueSpan);
    }

    const myItem = myId ? items.find(it => it.member_id === myId) : null;
    if (myItem) {
      const payLabel = myItem.payment_status === 'PAID' ? '支払済' : (myItem.payment_status === 'EXEMPT' ? '免除' : '未払');
      const payCls = myItem.payment_status === 'PAID' ? 'acc-status-paid' : (myItem.payment_status === 'EXEMPT' ? 'acc-status-exempt' : 'acc-status-unpaid');
      const myPill = document.createElement('span');
      myPill.className = 'acc-my-status-pill ' + payCls;
      let text = 'あなた: ' + payLabel;
      if (ord.track_delivery && myItem.payment_status !== 'EXEMPT') {
        text += ' / ' + (myItem.delivery_status === 'DELIVERED' ? '受取済' : '未受取');
      }
      myPill.textContent = text;
      metaRow.appendChild(myPill);
    }

    card.appendChild(metaRow);
    container.appendChild(card);
  });
}

function openAccountingOrderEditModal(orderId) {
  if (!isAccountingAdminUser()) return;
  const orders = window.accountingState.orders || [];
  const ord = orderId ? orders.find(o => o.order_id === orderId) : null;
  const isEdit = !!ord;

  document.getElementById('accOrderEditModalTitle').textContent = isEdit ? '支払い依頼を編集' : '支払い依頼の作成';
  document.getElementById('accOrderIdInput').value = ord ? ord.order_id : '';
  document.getElementById('accOrderAmountInput').value = ord ? String(ord.default_amount || 0) : '';
  document.getElementById('accOrderTitleInput').value = ord ? (ord.title || '') : '';
  setAccDateInputValue(document.getElementById('accOrderDueDateInput'), ord ? ord.due_date : '');
  document.getElementById('accOrderTrackDeliverySelect').value = (ord && ord.track_delivery) ? '1' : '0';
  document.getElementById('accOrderNotesInput').value = ord ? (ord.notes || '') : '';
  document.getElementById('accOrderClosedCheck').checked = ord ? Boolean(ord.is_closed) : false;

  const closedRow = document.getElementById('accOrderClosedRow');
  if (closedRow) closedRow.classList.toggle('hidden', !isEdit);

  const delBtn = document.getElementById('btnDeleteAccOrder');
  if (delBtn) delBtn.classList.toggle('hidden', !isEdit);

  const statusEl = document.getElementById('accOrderEditStatus');
  if (statusEl) statusEl.className = 'form-status-msg hidden';

  const existingItemByMember = {};
  if (ord) {
    (window.accountingState.orderItems || [])
      .filter(it => it.order_id === ord.order_id)
      .forEach(it => { existingItemByMember[it.member_id] = it; });
  }

  const existingItemsArr = Object.values(existingItemByMember);
  const distinctSavedAmts = Array.from(new Set(existingItemsArr.map(it => Number(it.amount ?? 0))));
  const isIndividualInit = Boolean(
    ord && (
      distinctSavedAmts.length > 1 ||
      existingItemsArr.some(it => Number(it.amount ?? 0) !== Number(ord.default_amount || 0))
    )
  );

  const checklist = document.getElementById('accOrderMembersChecklist');
  checklist.replaceChildren();
  const members = getOrderedAccountingMembers().filter(m => !m.isPast || Boolean(existingItemByMember[m.memberId]));
  const baseAmtStr = ord ? String(ord.default_amount ?? '') : '';

  members.forEach(m => {
    const existingItem = existingItemByMember[m.memberId] || null;
    const isChecked = isEdit ? Boolean(existingItem) : false;

    const itemWrap = document.createElement('div');
    itemWrap.className = 'acc-member-check-item' + (isChecked ? ' is-checked' : '');
    itemWrap.dataset.memberId = m.memberId;

    const label = document.createElement('label');
    label.className = 'acc-member-check-label';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = m.memberId;
    cb.dataset.isActive = (!m.isPast && !m.isSuspended) ? '1' : '0';
    cb.checked = isChecked;

    const span = document.createElement('span');
    span.className = 'acc-member-check-name';
    span.textContent = (m.number != null && Number(m.number) !== 999 ? '#' + m.number + ' ' : '') + m.name;
    label.appendChild(cb);
    label.appendChild(span);

    const amtWrap = document.createElement('div');
    amtWrap.className = 'acc-member-amount-wrap';

    const amtInput = document.createElement('input');
    amtInput.type = 'number';
    amtInput.min = '0';
    amtInput.step = '1';
    amtInput.className = 'form-input acc-member-amount-input';
    amtInput.placeholder = '0';
    amtInput.disabled = !isChecked;
    amtInput.setAttribute('aria-label', `${m.name}の金額`);

    if (existingItem) {
      const savedAmt = Number(existingItem.amount ?? 0);
      amtInput.value = String(savedAmt);
      amtInput.dataset.customized = (savedAmt !== Number(ord.default_amount || 0)) ? '1' : '0';
    } else {
      amtInput.value = isChecked ? baseAmtStr : '';
      amtInput.dataset.customized = '0';
    }

    cb.onchange = () => {
      itemWrap.classList.toggle('is-checked', cb.checked);
      amtInput.disabled = !cb.checked;
      if (cb.checked) {
        if (amtInput.value === '') {
          const defVal = document.getElementById('accOrderAmountInput').value;
          amtInput.value = defVal !== '' ? defVal : '0';
          amtInput.dataset.customized = '0';
        }
      }
    };

    amtInput.oninput = () => {
      const defVal = document.getElementById('accOrderAmountInput').value;
      amtInput.dataset.customized = (amtInput.value !== '' && amtInput.value !== defVal) ? '1' : '0';
    };

    const unitSpan = document.createElement('span');
    unitSpan.className = 'acc-member-amount-unit';
    unitSpan.textContent = '円';

    amtWrap.appendChild(amtInput);
    amtWrap.appendChild(unitSpan);
    itemWrap.appendChild(label);
    itemWrap.appendChild(amtWrap);
    checklist.appendChild(itemWrap);
  });

  setAccOrderAmountMode(isIndividualInit ? 'individual' : 'flat');
  openModalById('accOrderEditModal');
}

function setAccOrderAmountMode(mode) {
  const nextMode = mode === 'individual' ? 'individual' : 'flat';
  window.accountingState.orderEditAmountMode = nextMode;

  const btnFlat = document.getElementById('btnAccOrderModeFlat');
  const btnInd = document.getElementById('btnAccOrderModeIndividual');
  if (btnFlat) btnFlat.classList.toggle('active', nextMode === 'flat');
  if (btnInd) btnInd.classList.toggle('active', nextMode === 'individual');

  const checklist = document.getElementById('accOrderMembersChecklist');
  if (checklist) checklist.classList.toggle('is-individual-mode', nextMode === 'individual');

  const amtLabel = document.getElementById('accOrderAmountLabel');
  const amtInput = document.getElementById('accOrderAmountInput');
  const amtHelp = document.getElementById('accOrderAmountHelp');
  if (amtLabel) {
    amtLabel.innerHTML = nextMode === 'individual'
      ? '基準金額（円） <span class="text-xs text-muted font-normal">（任意）</span>'
      : '金額（円） <span class="text-danger">*</span>';
  }
  if (amtInput) {
    amtInput.required = (nextMode === 'flat');
  }
  if (amtHelp) {
    amtHelp.classList.toggle('hidden', nextMode !== 'individual');
  }
}

function syncAccOrderDefaultAmountToMembers() {
  const defVal = document.getElementById('accOrderAmountInput').value;
  document.querySelectorAll('#accOrderMembersChecklist .acc-member-check-item').forEach(row => {
    const cb = row.querySelector('input[type="checkbox"]');
    const amtInput = row.querySelector('.acc-member-amount-input');
    if (cb && cb.checked && amtInput && amtInput.dataset.customized !== '1') {
      amtInput.value = defVal;
    }
  });
}

function selectAccountingOrderMembers(mode) {
  const defVal = document.getElementById('accOrderAmountInput').value;
  document.querySelectorAll('#accOrderMembersChecklist .acc-member-check-item').forEach(row => {
    const cb = row.querySelector('input[type="checkbox"]');
    const amtInput = row.querySelector('.acc-member-amount-input');
    if (!cb) return;
    cb.checked = (mode === 'active') ? (cb.dataset.isActive === '1') : false;
    row.classList.toggle('is-checked', cb.checked);
    if (amtInput) {
      amtInput.disabled = !cb.checked;
      if (cb.checked && amtInput.value === '') {
        amtInput.value = defVal !== '' ? defVal : '0';
        amtInput.dataset.customized = '0';
      }
    }
  });
}

function handleSaveAccountingOrder() {
  if (!isAccountingAdminUser()) return;
  const orderId = document.getElementById('accOrderIdInput').value.trim();
  const existingOrd = orderId ? (window.accountingState.orders || []).find(o => o.order_id === orderId) : null;
  const category = (existingOrd && existingOrd.category) ? existingOrd.category : '臨時集金';
  const defaultAmountRaw = document.getElementById('accOrderAmountInput').value;
  const title = document.getElementById('accOrderTitleInput').value.trim();
  const dueDate = document.getElementById('accOrderDueDateInput').value;
  const trackDelivery = document.getElementById('accOrderTrackDeliverySelect').value === '1';
  const notes = document.getElementById('accOrderNotesInput').value.trim();
  const isClosed = document.getElementById('accOrderClosedCheck').checked;

  const statusEl = document.getElementById('accOrderEditStatus');
  const showErr = (msg) => {
    if (statusEl) {
      statusEl.textContent = msg;
      statusEl.className = 'form-status-msg error';
    }
  };

  const amountMode = window.accountingState.orderEditAmountMode === 'individual' ? 'individual' : 'flat';

  if (!title) {
    showErr('件名を入力してください。');
    return;
  }
  if (amountMode === 'flat') {
    if (defaultAmountRaw === '' || isNaN(Number(defaultAmountRaw)) || Number(defaultAmountRaw) < 0) {
      showErr('金額を入力してください（0円以上）。');
      return;
    }
  } else if (defaultAmountRaw !== '' && (isNaN(Number(defaultAmountRaw)) || Number(defaultAmountRaw) < 0)) {
    showErr('基準金額を正しく入力してください（0円以上）。');
    return;
  }

  const flatAmount = Math.max(0, Number(defaultAmountRaw) || 0);
  const memberIds = [];
  const memberDetailsMap = {};
  let hasInvalidMemberAmt = false;
  document.querySelectorAll('#accOrderMembersChecklist .acc-member-check-item').forEach(row => {
    const cb = row.querySelector('input[type="checkbox"]');
    const amtInput = row.querySelector('.acc-member-amount-input');
    if (!cb || !cb.checked || !cb.value) return;

    if (amountMode === 'flat') {
      memberIds.push(cb.value);
      memberDetailsMap[cb.value] = { amount: flatAmount };
      return;
    }

    const rawAmt = amtInput ? amtInput.value.trim() : defaultAmountRaw;
    if (rawAmt === '' || isNaN(Number(rawAmt)) || Number(rawAmt) < 0) {
      hasInvalidMemberAmt = true;
      return;
    }
    memberIds.push(cb.value);
    memberDetailsMap[cb.value] = { amount: Math.max(0, Number(rawAmt)) };
  });

  if (hasInvalidMemberAmt) {
    showErr('選択したメンバーの金額を正しく入力してください（0円以上）。');
    return;
  }

  if (memberIds.length === 0) {
    showErr('対象メンバーを1名以上選択してください。');
    return;
  }

  const resolvedDefaultAmount = amountMode === 'flat'
    ? flatAmount
    : (defaultAmountRaw !== '' ? flatAmount : Math.max(0, Number(memberDetailsMap[memberIds[0]].amount) || 0));

  const btn = document.getElementById('btnSaveAccOrder');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '保存中...';
  }

  window.SupabaseService.saveMerchandiseOrder({
    orderId,
    category,
    title,
    defaultAmount: resolvedDefaultAmount,
    dueDate,
    trackDelivery,
    notes,
    isClosed,
    memberIds,
    memberDetailsMap
  }, getAccountingActorMemberId())
    .then(res => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '保存';
      }
      if (res && res.order) {
        const ord = res.order;
        const idx = window.accountingState.orders.findIndex(o => o.order_id === ord.order_id);
        if (idx >= 0) window.accountingState.orders[idx] = ord;
        else window.accountingState.orders.unshift(ord);

        window.accountingState.orderItems = (window.accountingState.orderItems || []).filter(it => it.order_id !== ord.order_id);
        (res.items || []).forEach(it => window.accountingState.orderItems.push(it));

        renderAccountingOrdersList();
        syncHomeAccountingAlertsCache();
        closeModalById('accOrderEditModal');
        if (window.accountingState.currentDetailOrderId === ord.order_id) {
          const detailModal = document.getElementById('accOrderDetailModal');
          if (detailModal && detailModal.classList.contains('active')) {
            renderAccountingOrderDetailModal(ord.order_id);
          }
        }
      }
    })
    .catch(err => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '保存';
      }
      showErr('保存に失敗しました。しばらく経ってから再度お試しください。');
      console.error('saveMerchandiseOrder error:', err);
    });
}

function handleDeleteAccountingOrder() {
  if (!isAccountingAdminUser()) return;
  const orderId = document.getElementById('accOrderIdInput').value.trim();
  if (!orderId) return;

  const execDelete = () => {
    window.SupabaseService.deleteMerchandiseOrder(orderId)
      .then(() => {
        window.accountingState.orders = (window.accountingState.orders || []).filter(o => o.order_id !== orderId);
        window.accountingState.orderItems = (window.accountingState.orderItems || []).filter(it => it.order_id !== orderId);
        renderAccountingOrdersList();
        syncHomeAccountingAlertsCache();
        closeModalById('accOrderEditModal');
        if (window.accountingState.currentDetailOrderId === orderId) {
          closeModalById('accOrderDetailModal');
        }
      })
      .catch(err => {
        console.error('deleteMerchandiseOrder error:', err);
        const editStatus = document.getElementById('accOrderEditStatus');
        if (editStatus) {
          editStatus.textContent = '案件の削除に失敗しました。';
          editStatus.className = 'form-status-msg error';
        } else {
          setAccStatusMsg('案件の削除に失敗しました。', 'error');
        }
      });
  };

  if (typeof showAppConfirm === 'function') {
    showAppConfirm({
      title: '案件を削除',
      message: 'この支払い依頼と全員分の明細を削除しますか？この操作は取り消せません。',
      okText: '削除する',
      isDanger: true
    }).then(ok => {
      if (ok) execDelete();
    });
  } else {
    execDelete();
  }
}

function openAccountingOrderDetailModal(orderId) {
  window.accountingState.currentDetailOrderId = orderId;
  setAccOrderDetailStatusMsg('');
  renderAccountingOrderDetailModal(orderId);
  openModalById('accOrderDetailModal');
}

function openEditOrderFromDetail() {
  if (!window.accountingState.currentDetailOrderId) return;
  openAccountingOrderEditModal(window.accountingState.currentDetailOrderId);
}

function renderAccountingOrderDetailModal(orderId) {
  const ord = (window.accountingState.orders || []).find(o => o.order_id === orderId);
  if (!ord) return;

  const isAdmin = isAccountingAdminUser();
  document.getElementById('accDetailTitle').textContent = ord.title || '';

  const metaItems = (window.accountingState.orderItems || []).filter(it => it.order_id === orderId);
  const metaAmounts = Array.from(new Set(metaItems.map(it => Number(it.amount || 0)))).sort((a, b) => a - b);

  const metaEl = document.getElementById('accDetailMeta');
  metaEl.replaceChildren();
  const addMeta = (text) => {
    const s = document.createElement('span');
    s.textContent = text;
    metaEl.appendChild(s);
  };
  if (metaAmounts.length > 1) {
    addMeta(`金額: ${metaAmounts[0].toLocaleString()}〜${metaAmounts[metaAmounts.length - 1].toLocaleString()}円`);
  } else if (metaAmounts.length === 1) {
    addMeta(`金額: ${metaAmounts[0].toLocaleString()}円`);
  } else {
    addMeta('金額: ' + (ord.default_amount > 0 ? ord.default_amount.toLocaleString() + '円' : '個別'));
  }
  if (ord.due_date) addMeta('支払期限: ' + ord.due_date);
  addMeta(ord.track_delivery ? '受渡管理あり' : '支払いのみ管理');
  if (ord.is_closed) addMeta('ステータス: 完了');

  const notesEl = document.getElementById('accDetailNotes');
  if (ord.notes) {
    notesEl.textContent = ord.notes;
    notesEl.classList.remove('hidden');
  } else {
    notesEl.classList.add('hidden');
  }

  const editBtn = document.getElementById('btnEditOrderFromDetail');
  if (editBtn) editBtn.classList.toggle('hidden', !isAdmin);

  const memberMap = {};
  (window.accountingState.members || []).forEach(m => { memberMap[m.memberId] = m; });

  const items = (window.accountingState.orderItems || [])
    .filter(it => it.order_id === orderId)
    .slice()
    .sort((a, b) => {
      const mA = memberMap[a.member_id] || {};
      const mB = memberMap[b.member_id] || {};
      const numA = (mA.number != null && Number(mA.number) !== 999) ? Number(mA.number) : 9999;
      const numB = (mB.number != null && Number(mB.number) !== 999) ? Number(mB.number) : 9999;
      if (numA !== numB) return numA - numB;
      return String(mA.name || '').localeCompare(String(mB.name || ''), 'ja');
    });

  const payTarget = items.filter(it => it.payment_status !== 'EXEMPT');
  const paidCnt = payTarget.filter(it => it.payment_status === 'PAID').length;
  const delCnt = items.filter(it => it.delivery_status === 'DELIVERED').length;

  const progEl = document.getElementById('accDetailProgress');
  progEl.replaceChildren();
  const pillPay = document.createElement('div');
  pillPay.className = 'stat-pill';
  pillPay.innerHTML = `<span class="stat-pill-label">支払済</span><span class="stat-pill-val">${paidCnt}/${payTarget.length}名</span>`;
  progEl.appendChild(pillPay);

  if (ord.track_delivery) {
    const pillDel = document.createElement('div');
    pillDel.className = 'stat-pill';
    pillDel.innerHTML = `<span class="stat-pill-label">受渡済</span><span class="stat-pill-val">${delCnt}/${items.length}名</span>`;
    progEl.appendChild(pillDel);
  }

  const listEl = document.getElementById('accDetailItemsList');
  listEl.replaceChildren();

  items.forEach(item => {
    const m = memberMap[item.member_id] || { memberId: item.member_id, name: '部員', number: 999 };
    const row = document.createElement('div');
    row.className = 'acc-detail-item-row';

    const left = document.createElement('div');
    left.className = 'acc-detail-item-left';
    left.appendChild(createAccountingAvatarElement(m));

    const info = document.createElement('div');
    info.className = 'acc-detail-item-info';

    const nameLine = document.createElement('div');
    nameLine.className = 'holder-info-group';
    if (m.number != null && Number(m.number) !== 999) {
      const nSpan = document.createElement('span');
      nSpan.className = 'holder-number-text';
      nSpan.textContent = '#' + m.number;
      nameLine.appendChild(nSpan);
    }
    const nmSpan = document.createElement('span');
    nmSpan.className = 'holder-name';
    nmSpan.textContent = m.name;
    nameLine.appendChild(nmSpan);
    info.appendChild(nameLine);

    const subParts = [];
    subParts.push((item.amount || 0).toLocaleString() + '円');
    if (item.item_detail) subParts.push(item.item_detail);
    if (item.paid_date && item.payment_status === 'PAID') subParts.push('支払:' + item.paid_date);
    if (ord.track_delivery && item.delivered_date && item.delivery_status === 'DELIVERED') subParts.push('受渡:' + item.delivered_date);
    if (item.notes) subParts.push(item.notes);

    const subEl = document.createElement('div');
    subEl.className = 'acc-detail-item-sub';
    subEl.textContent = subParts.join(' / ');
    info.appendChild(subEl);

    left.appendChild(info);
    row.appendChild(left);

    const right = document.createElement('div');
    right.className = 'acc-detail-item-right';

    // 支払ステータスバッジ
    const payCls = item.payment_status === 'PAID' ? 'acc-status-paid' : (item.payment_status === 'EXEMPT' ? 'acc-status-exempt' : 'acc-status-unpaid');
    const payTxt = item.payment_status === 'PAID' ? '支払済' : (item.payment_status === 'EXEMPT' ? '免除' : '未払');
    const payBtn = document.createElement(isAdmin ? 'button' : 'span');
    if (isAdmin) payBtn.type = 'button';
    payBtn.className = 'acc-status-badge-btn ' + payCls + (isAdmin ? ' is-clickable' : '');
    payBtn.textContent = payTxt;
    if (isAdmin) {
      payBtn.title = 'タップで支払済 ⇄ 未払を切替';
      payBtn.onclick = () => quickToggleOrderItemStatus(ord, item, 'payment');
    }
    right.appendChild(payBtn);

    // 受渡ステータスバッジ（受渡管理ありの場合のみ）
    if (ord.track_delivery) {
      const delCls = item.delivery_status === 'DELIVERED' ? 'acc-status-paid' : 'acc-status-unpaid';
      const delTxt = item.delivery_status === 'DELIVERED' ? '受渡済' : '未受取';
      const delBtn = document.createElement(isAdmin ? 'button' : 'span');
      if (isAdmin) delBtn.type = 'button';
      delBtn.className = 'acc-status-badge-btn ' + delCls + (isAdmin ? ' is-clickable' : '');
      delBtn.textContent = delTxt;
      if (isAdmin) {
        delBtn.title = 'タップで受渡済 ⇄ 未受取を切替';
        delBtn.onclick = () => quickToggleOrderItemStatus(ord, item, 'delivery');
      }
      right.appendChild(delBtn);
    }

    row.appendChild(right);
    listEl.appendChild(row);
  });
}

function quickToggleOrderItemStatus(ord, item, mode) {
  if (!isAccountingAdminUser()) return;
  setAccOrderDetailStatusMsg('');
  const prevClone = Object.assign({}, item);

  if (mode === 'payment') {
    item.payment_status = item.payment_status === 'PAID' ? 'UNPAID' : 'PAID';
    item.paid_date = item.payment_status === 'PAID' ? getTodayDateStr() : null;
  } else {
    item.delivery_status = item.delivery_status === 'DELIVERED' ? 'PENDING' : 'DELIVERED';
    item.delivered_date = item.delivery_status === 'DELIVERED' ? getTodayDateStr() : null;
  }

  renderAccountingOrderDetailModal(ord.order_id);
  renderAccountingOrdersList();
  syncHomeAccountingAlertsCache();

  window.SupabaseService.saveMerchandiseOrderItem({
    itemId: item.item_id,
    orderId: item.order_id,
    memberId: item.member_id,
    itemDetail: item.item_detail || '',
    amount: item.amount || 0,
    paymentStatus: item.payment_status,
    paidDate: item.paid_date,
    deliveryStatus: ord.track_delivery ? item.delivery_status : 'NA',
    deliveredDate: ord.track_delivery ? item.delivered_date : null,
    notes: item.notes || ''
  }).catch(err => {
    console.error('quickToggleOrderItemStatus error:', err);
    Object.assign(item, prevClone);
    renderAccountingOrderDetailModal(ord.order_id);
    renderAccountingOrdersList();
    setAccOrderDetailStatusMsg('明細の更新に失敗しました。', 'error');
  });
}

function openOrderItemDetailEditModal(ord, item, member) {
  if (!isAccountingAdminUser()) return;
  document.getElementById('accOrderItemModalTitle').textContent = `明細編集（${member.name}）`;
  document.getElementById('accItemEditId').value = item.item_id;
  document.getElementById('accItemEditOrderId').value = ord.order_id;
  document.getElementById('accItemEditMemberId').value = item.member_id;
  document.getElementById('accItemDetailInput').value = item.item_detail || '';
  document.getElementById('accItemAmountInput').value = String(item.amount || 0);
  document.getElementById('accItemPayStatusSelect').value = item.payment_status || 'UNPAID';
  setAccDateInputValue(document.getElementById('accItemPaidDateInput'), item.paid_date);
  document.getElementById('accItemDelStatusSelect').value = item.delivery_status === 'DELIVERED' ? 'DELIVERED' : 'PENDING';
  setAccDateInputValue(document.getElementById('accItemDelDateInput'), item.delivered_date);
  document.getElementById('accItemNotesInput').value = item.notes || '';

  const delRow = document.getElementById('accItemDeliveryRow');
  if (delRow) delRow.classList.toggle('hidden', !ord.track_delivery);

  const statusMsg = document.getElementById('accOrderItemStatusMsg');
  if (statusMsg) statusMsg.className = 'form-status-msg hidden';

  openModalById('accOrderItemModal');
}

function handleSaveOrderItemDetail() {
  if (!isAccountingAdminUser()) return;
  const itemId = document.getElementById('accItemEditId').value;
  const orderId = document.getElementById('accItemEditOrderId').value;
  const memberId = document.getElementById('accItemEditMemberId').value;
  const ord = (window.accountingState.orders || []).find(o => o.order_id === orderId);
  const trackDelivery = ord ? Boolean(ord.track_delivery) : false;

  const paymentStatus = document.getElementById('accItemPayStatusSelect').value;
  const paidDateRaw = document.getElementById('accItemPaidDateInput').value;
  const deliveryStatus = trackDelivery ? document.getElementById('accItemDelStatusSelect').value : 'NA';
  const delDateRaw = trackDelivery ? document.getElementById('accItemDelDateInput').value : '';

  const btn = document.getElementById('btnSaveAccOrderItem');
  const statusMsg = document.getElementById('accOrderItemStatusMsg');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '保存中...';
  }

  window.SupabaseService.saveMerchandiseOrderItem({
    itemId,
    orderId,
    memberId,
    itemDetail: document.getElementById('accItemDetailInput').value.trim(),
    amount: Number(document.getElementById('accItemAmountInput').value) || 0,
    paymentStatus,
    paidDate: paidDateRaw ? paidDateRaw.replace(/-/g, '/') : null,
    deliveryStatus,
    deliveredDate: delDateRaw ? delDateRaw.replace(/-/g, '/') : null,
    notes: document.getElementById('accItemNotesInput').value.trim()
  })
    .then(res => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '保存';
      }
      if (res && res.item) {
        const list = window.accountingState.orderItems;
        const idx = list.findIndex(x => x.item_id === res.item.item_id);
        if (idx >= 0) list[idx] = res.item;
        else list.push(res.item);
        renderAccountingOrderDetailModal(orderId);
        renderAccountingOrdersList();
        syncHomeAccountingAlertsCache();
        closeModalById('accOrderItemModal');
      }
    })
    .catch(err => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '保存';
      }
      if (statusMsg) {
        statusMsg.textContent = '保存に失敗しました。';
        statusMsg.className = 'form-status-msg error';
      }
      console.error('handleSaveOrderItemDetail error:', err);
    });
}

function closeAccModalOnBackdrop(e, modalId) {
  if (e && e.target && e.target.id === modalId) {
    closeModalById(modalId);
  }
}

function copyAccountingPaymentText(text, btn) {
  if (!text) return;
  const markCopied = () => {
    if (!btn) return;
    const labelEl = btn.querySelector('span:last-child');
    btn.classList.add('is-copied');
    if (labelEl) labelEl.textContent = 'コピー済';
    setTimeout(() => {
      btn.classList.remove('is-copied');
      if (labelEl) labelEl.textContent = 'コピー';
    }, 1500);
  };

  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(text).then(markCopied).catch(() => {});
  }
}

function resetAccountingState() {
  window.accountingState.subTab = 'annual';
  window.accountingState.fiscalYear = new Date().getFullYear();
  window.accountingState.availableYears = [];
  window.accountingState.yearSettings = null;
  window.accountingState.feePayments = [];
  window.accountingState.orders = [];
  window.accountingState.orderItems = [];
  window.accountingState.members = [];
  window.accountingState.currentDetailOrderId = '';
  window.accountingState.isLoaded = false;
  setAccStatusMsg('');
  setAccOrderDetailStatusMsg('');
  switchAccountingSubTab('annual');
}

window.initAccountingView = initAccountingView;
window.resetAccountingState = resetAccountingState;
window.switchAccountingSubTab = switchAccountingSubTab;
window.onAccountingYearChange = onAccountingYearChange;
window.openAnnualFeeSettingsModal = openAnnualFeeSettingsModal;
window.handleSaveAnnualFeeSettings = handleSaveAnnualFeeSettings;
window.openAnnualMemberEditModal = openAnnualMemberEditModal;
window.applyModalLumpSumAll = applyModalLumpSumAll;
window.applyModalRangeStartPaid = applyModalRangeStartPaid;
window.applyModalPreJoinNa = applyModalPreJoinNa;
window.applyModalClearAllUnpaid = applyModalClearAllUnpaid;
window.handleSaveAnnualMemberDetail = handleSaveAnnualMemberDetail;
window.openAccountingOrderEditModal = openAccountingOrderEditModal;
window.selectAccountingOrderMembers = selectAccountingOrderMembers;
window.syncAccOrderDefaultAmountToMembers = syncAccOrderDefaultAmountToMembers;
window.setAccOrderAmountMode = setAccOrderAmountMode;
window.handleSaveAccountingOrder = handleSaveAccountingOrder;
window.handleDeleteAccountingOrder = handleDeleteAccountingOrder;
window.openAccountingOrderDetailModal = openAccountingOrderDetailModal;
window.openEditOrderFromDetail = openEditOrderFromDetail;
window.handleSaveOrderItemDetail = handleSaveOrderItemDetail;
window.closeAccModalOnBackdrop = closeAccModalOnBackdrop;
window.copyAccountingPaymentText = copyAccountingPaymentText;
window.updateAccLumpMonthlyHint = updateAccLumpMonthlyHint;
window.onAccDatePickerChange = onAccDatePickerChange;
window.clearAccDateField = clearAccDateField;
