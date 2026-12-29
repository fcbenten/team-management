// =========================================
// ホーム画面（ダッシュボード）制御ロジック
// =========================================

window.homeNextEvent = null;
window.homeInitialData = null;

/**
 * ホーム画面の全要素を初期化・描画
 * @param {Object} [data] - getInitialData から渡されたデータオブジェクト
 */
function initHomeView(data) {
  if (data) {
    window.homeInitialData = data;
  } else {
    data = window.homeInitialData || {};
  }

  renderHomeGenericAlerts();
  renderHomeNoticeArea(data);
  renderHomeEquipmentNotice(data);
  if (typeof renderHomePinnedAnnouncements === 'function') {
    renderHomePinnedAnnouncements();
  }
  if (typeof renderHomeRecentBulletins === 'function') {
    renderHomeRecentBulletins();
  }
  renderHomeSeasonStats(data);
  renderHomeNextEvent(data);
  renderHomeRecentMatch(data);
}

/**
 * ホーム最上部の汎用警告バナー状態管理・描画
 * @param {Object} alertConfig - { id, level: 'urgent'|'warning'|'info', icon, title, subtitle, actionLabel, onAction, dismissible }
 */
window.homeGenericAlerts = window.homeGenericAlerts || [];

function setHomeAlert(alertConfig) {
  if (!alertConfig || !alertConfig.id) return;
  const idx = window.homeGenericAlerts.findIndex(a => a.id === alertConfig.id);
  const item = Object.assign({ level: 'warning', dismissible: false }, alertConfig);
  if (idx >= 0) {
    window.homeGenericAlerts[idx] = item;
  } else {
    window.homeGenericAlerts.push(item);
  }
  renderHomeGenericAlerts();
}

function removeHomeAlert(id) {
  if (!id || !Array.isArray(window.homeGenericAlerts)) return;
  window.homeGenericAlerts = window.homeGenericAlerts.filter(a => a.id !== id);
  renderHomeGenericAlerts();
}

function clearHomeAlerts() {
  window.homeGenericAlerts = [];
  renderHomeGenericAlerts();
}

function renderHomeGenericAlerts() {
  const container = document.getElementById('homeGenericAlertArea');
  if (!container) return;
  container.replaceChildren();

  const list = Array.isArray(window.homeGenericAlerts) ? window.homeGenericAlerts : [];
  if (list.length === 0) return;

  const order = { urgent: 0, warning: 1, info: 2 };
  const sorted = [...list].sort((a, b) => (order[a.level] ?? 1) - (order[b.level] ?? 1));

  sorted.forEach(item => {
    const levelClass = item.level === 'urgent'
      ? 'notice-urgent'
      : (item.level === 'info' ? 'notice-info' : '');
    const banner = document.createElement('div');
    banner.className = ('app-notice-banner ' + levelClass).trim();
    banner.setAttribute('role', 'alert');
    banner.setAttribute('data-alert-id', String(item.id));

    const leftWrap = document.createElement('div');
    leftWrap.className = 'notice-banner-left';

    const iconEl = document.createElement('span');
    iconEl.className = 'material-symbols-outlined notice-banner-icon' + (item.level === 'urgent' ? '' : ' text-muted');
    iconEl.textContent = item.icon || (item.level === 'urgent' ? 'priority_high' : (item.level === 'info' ? 'info' : 'warning'));
    leftWrap.appendChild(iconEl);

    const textWrap = document.createElement('div');
    textWrap.className = 'notice-banner-text-wrap';

    const titleEl = document.createElement('span');
    titleEl.className = 'notice-banner-text';
    titleEl.textContent = item.title || '';
    textWrap.appendChild(titleEl);

    if (item.subtitle) {
      const subEl = document.createElement('span');
      subEl.className = 'notice-banner-subtext';
      subEl.textContent = item.subtitle;
      textWrap.appendChild(subEl);
    }

    leftWrap.appendChild(textWrap);
    banner.appendChild(leftWrap);

    if (item.actionLabel && typeof item.onAction === 'function') {
      const actionLink = document.createElement('a');
      actionLink.className = 'notice-banner-action-link';
      actionLink.textContent = item.actionLabel;
      actionLink.addEventListener('click', function(e) {
        e.preventDefault();
        item.onAction(item);
      });
      banner.appendChild(actionLink);
    } else if (item.dismissible) {
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'notice-banner-dismiss-btn';
      closeBtn.textContent = '閉じる';
      closeBtn.addEventListener('click', function() {
        removeHomeAlert(item.id);
      });
      banner.appendChild(closeBtn);
    }

    container.appendChild(banner);
  });
}

window.setHomeAlert = setHomeAlert;
window.removeHomeAlert = removeHomeAlert;
window.clearHomeAlerts = clearHomeAlerts;
window.renderHomeGenericAlerts = renderHomeGenericAlerts;

/**
 * 1. 自分の未対応アラート統合カードを描画（A案・ラベルなし）
 * - 出欠未回答 / 活動費未払 / 臨時集金未払 を1枚にまとめて表示し、完了すると自動非表示
 * @param {Object} [data]
 */
function renderHomeNoticeArea(data) {
  const events = (data && data.events) || window.eventsData || [];
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayStr = (typeof normalizeDateStr === 'function')
    ? normalizeDateStr(now)
    : `${now.getFullYear()}/${('0' + (now.getMonth() + 1)).slice(-2)}/${('0' + now.getDate()).slice(-2)}`;

  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowStr = `${tomorrow.getFullYear()}/${('0' + (tomorrow.getMonth() + 1)).slice(-2)}/${('0' + tomorrow.getDate()).slice(-2)}`;

  const oneWeekLater = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
  const oneWeekLaterStr = (typeof normalizeDateStr === 'function')
    ? normalizeDateStr(oneWeekLater)
    : `${oneWeekLater.getFullYear()}/${('0' + (oneWeekLater.getMonth() + 1)).slice(-2)}/${('0' + oneWeekLater.getDate()).slice(-2)}`;

  const urgentUnansweredEvents = [];
  const normalUnansweredEvents = [];

  events.forEach(ev => {
    if (!ev || !ev.date) return;
    const evDateStr = (typeof normalizeDateStr === 'function') ? normalizeDateStr(ev.date) : ev.date;
    if (evDateStr >= todayStr) {
      if (typeof getMyEventStatus === 'function' && getMyEventStatus(ev) === 'unanswered') {
        if (evDateStr <= oneWeekLaterStr) {
          urgentUnansweredEvents.push(ev);
        } else {
          normalUnansweredEvents.push(ev);
        }
      }
    }
  });

  const sortEventsFn = (typeof window.compareEventsAsc === 'function')
    ? window.compareEventsAsc
    : ((a, b) => new Date(a.date || a.eventDate).getTime() - new Date(b.date || b.eventDate).getTime());

  urgentUnansweredEvents.sort(sortEventsFn);
  normalUnansweredEvents.sort(sortEventsFn);

  window.homeUrgentUnansweredEvents = urgentUnansweredEvents;
  window.homeNormalUnansweredEvents = normalUnansweredEvents;

  const todoRows = [];
  const totalUnanswered = urgentUnansweredEvents.length + normalUnansweredEvents.length;

  if (urgentUnansweredEvents.length > 0) {
    const nearestEv = urgentUnansweredEvents[0];
    const dateFormatted = (typeof formatDisplayDateWithDay === 'function')
      ? formatDisplayDateWithDay(nearestEv.date)
      : nearestEv.date;
    const cat = (typeof resolveEventCategory === 'function')
      ? resolveEventCategory(nearestEv).category
      : (nearestEv.title || '活動');

    if (urgentUnansweredEvents.length === 1) {
      todoRows.push({
        isUrgent: true,
        title: `1週間以内の予定（${dateFormatted} ${cat}）の出欠が未回答です`,
        subtext: normalUnansweredEvents.length > 0
          ? `その他の未回答予定が ${normalUnansweredEvents.length}件 あります`
          : '開催直前です。出欠の登録をお願いします',
        actionLabel: '回答する →',
        onAction: () => { if (typeof switchTab === 'function') switchTab('schedule'); }
      });
    } else {
      todoRows.push({
        isUrgent: true,
        title: `1週間以内の予定で出欠未回答が ${urgentUnansweredEvents.length}件 あります`,
        subtext: `直近: ${dateFormatted}（全未回答 ${totalUnanswered}件）`,
        actionLabel: '回答する →',
        onAction: () => { if (typeof switchTab === 'function') switchTab('schedule'); }
      });
    }
  } else if (normalUnansweredEvents.length > 0) {
    const nearestEv = normalUnansweredEvents[0];
    const dateFormatted = (typeof formatDisplayDateWithDay === 'function')
      ? formatDisplayDateWithDay(nearestEv.date)
      : nearestEv.date;
    todoRows.push({
      isUrgent: false,
      title: `出欠未回答の予定が ${normalUnansweredEvents.length}件 あります`,
      subtext: `直近: ${dateFormatted}`,
      actionLabel: '回答する →',
      onAction: () => { if (typeof switchTab === 'function') switchTab('schedule'); }
    });
  }

  // 会計未払いアラート（活動費・臨時集金）※現役かつ休部中でないレギュラー部員のみ
  const u = window.currentUser || {};
  const myMemberId = String(u.memberId || u.id || '').trim();
  const isRegularActive = myMemberId && !u.isPast && !u.isSuspended && u.memberType !== 'PAST' && u.memberType !== 'SPECIAL' && u.memberType !== 'SUSPENDED';

  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;
  const curDay = now.getDate();

  const accSource = (window.accountingState && window.accountingState.isLoaded && Number(window.accountingState.fiscalYear) === curYear)
    ? window.accountingState
    : ((data && data.accountingAlertsData) || (window.initialFullData && window.initialFullData.accountingAlertsData) || null);

  if (accSource && isRegularActive) {
    // 1. 活動費（月額）
    const monthlyAmt = Number((accSource.yearSettings && accSource.yearSettings.monthly_amount) || 0);
    if (monthlyAmt > 0) {
      const monthRecMap = {};
      (accSource.feePayments || []).forEach(p => {
        if (p && p.member_id === myMemberId && p.fee_type === 'MONTHLY' && Number(p.fiscal_year || curYear) === curYear) {
          monthRecMap[Number(p.fee_month)] = p;
        }
      });
      const isMonthUnpaid = (mo) => {
        const rec = monthRecMap[mo];
        if (!rec || !rec.status) return true;
        return rec.status === 'UNPAID' || rec.status === 'EXEMPT';
      };

      const overdueMonths = [];
      const currentMonthPending = [];
      const nextMonthPending = [];

      for (let mo = 1; mo <= curMonth; mo++) {
        if (!isMonthUnpaid(mo)) continue;
        if (curMonth === 1) {
          currentMonthPending.push(mo);
        } else if (mo < curMonth || (mo === curMonth && curDay >= 2)) {
          overdueMonths.push(mo);
        } else {
          currentMonthPending.push(mo);
        }
      }

      // 来月分: 12月は1月リマインドしない。それ以外は1日の7日前から表示
      if (curMonth >= 1 && curMonth <= 11) {
        const nextMo = curMonth + 1;
        const nextFirst = new Date(curYear, nextMo - 1, 1);
        const sevenDaysBefore = new Date(nextFirst.getFullYear(), nextFirst.getMonth(), nextFirst.getDate() - 7);
        if (todayMidnight >= sevenDaysBefore && isMonthUnpaid(nextMo)) {
          nextMonthPending.push(nextMo);
        }
      }

      const allUnpaidMonths = [...overdueMonths, ...currentMonthPending, ...nextMonthPending];
      if (allUnpaidMonths.length > 0) {
        const monthText = allUnpaidMonths.map(m => `${m}月分`).join('・');
        let subtext = '毎月1日までにお支払いをお願いします';
        if (overdueMonths.length > 0) {
          subtext = '支払い期限を過ぎている月があります';
        } else if (curMonth === 1 && currentMonthPending.includes(1)) {
          subtext = '月毎払いは1日まで、年間一括払いの期限は1月の初回活動日までとなります';
        } else if (nextMonthPending.length > 0 && currentMonthPending.length === 0) {
          subtext = `${curMonth + 1}月1日までにお支払いをお願いします`;
        }
        todoRows.push({
          isUrgent: overdueMonths.length > 0,
          title: `活動費（${monthText}）が未払いです`,
          subtext,
          actionLabel: '会計 →',
          onAction: () => {
            if (typeof switchTab === 'function') switchTab('accounting');
            if (typeof switchAccountingSubTab === 'function') switchAccountingSubTab('annual');
          }
        });
      }
    }

    // 2. 臨時集金（締切前の案件で未払のもの）
    const openOrders = (accSource.orders || []).filter(o => o && !o.is_closed);
    const myItemsByOrder = {};
    (accSource.orderItems || []).forEach(it => {
      if (it && it.member_id === myMemberId) {
        myItemsByOrder[it.order_id] = it;
      }
    });

    openOrders.forEach(ord => {
      const myItem = myItemsByOrder[ord.order_id];
      if (!myItem) return;
      const pStatus = myItem.payment_status || 'UNPAID';
      if (pStatus !== 'UNPAID') return;

      const dueStr = ord.due_date ? String(ord.due_date).replace(/-/g, '/').trim() : '';
      const isOverdue = Boolean(dueStr && dueStr < todayStr);
      const isDueSoon = Boolean(dueStr && dueStr <= tomorrowStr);

      let subtext = '';
      if (dueStr) {
        if (isOverdue) subtext = `支払期限（${dueStr}）を過ぎています`;
        else if (dueStr === todayStr) subtext = `支払期限は本日（${dueStr}）です`;
        else if (dueStr === tomorrowStr) subtext = `支払期限は明日（${dueStr}）です`;
        else subtext = `支払期限: ${dueStr}`;
      } else if (Number(myItem.amount || 0) > 0) {
        subtext = `金額: ${Number(myItem.amount).toLocaleString()}円`;
      } else {
        subtext = 'お支払いをお願いします';
      }

      todoRows.push({
        isUrgent: isOverdue || isDueSoon,
        title: `臨時集金「${ord.title || '集金'}」が未払いです`,
        subtext,
        actionLabel: '確認 →',
        onAction: () => {
          if (typeof switchTab === 'function') switchTab('accounting');
          if (typeof switchAccountingSubTab === 'function') switchAccountingSubTab('orders');
          if (typeof openAccountingOrderDetailModal === 'function') {
            if (window.accountingState && window.accountingState.isLoaded) {
              openAccountingOrderDetailModal(ord.order_id);
            } else if (window.accountingState) {
              window.accountingState.pendingOpenOrderId = ord.order_id;
            }
          }
        }
      });
    });
  }

  // 自分の備品持参当番（直近1週間以内）
  const myName = String(u.name || '').trim();
  const eqUpcoming = (window.equipmentState && window.equipmentState.upcomingEquipment && window.equipmentState.upcomingEquipment.length > 0)
    ? window.equipmentState.upcomingEquipment
    : (data && data.equipmentData && data.equipmentData.upcomingEquipment ? data.equipmentData.upcomingEquipment : []);

  if (myMemberId && Array.isArray(eqUpcoming) && eqUpcoming.length > 0) {
    const dutyEvents = eqUpcoming
      .filter(ev => {
        if (!ev || ev.isWithinOneWeek === false) return false;
        const evDateStr = (typeof normalizeDateStr === 'function') ? normalizeDateStr(ev.eventDate) : String(ev.eventDate || '');
        return evDateStr >= todayStr;
      })
      .sort((typeof window.compareEventsAsc === 'function')
        ? window.compareEventsAsc
        : ((a, b) => new Date(a.eventDate).getTime() - new Date(b.eventDate).getTime()));

    dutyEvents.forEach(ev => {
      const myDutyItemNames = [];
      (ev.equipmentStatus || []).forEach(st => {
        if (!st || st.isAlert) return;
        const isAssignedById = st.assignedMemberId && String(st.assignedMemberId) === myMemberId;
        const isAssignedByName = !st.assignedMemberId && myName && st.assignedMemberName &&
          String(st.assignedMemberName).split(',').map(s => s.trim()).includes(myName);
        if (isAssignedById || isAssignedByName) {
          const itemLabel = String(st.name || st.code || '').trim();
          if (itemLabel && !myDutyItemNames.includes(itemLabel)) {
            myDutyItemNames.push(itemLabel);
          }
        }
      });

      if (myDutyItemNames.length === 0) return;

      const evDateStr = (typeof normalizeDateStr === 'function') ? normalizeDateStr(ev.eventDate) : String(ev.eventDate || '');
      const dateFormatted = (typeof formatDisplayDateWithDay === 'function')
        ? formatDisplayDateWithDay(ev.eventDate)
        : ev.eventDate;
      const dayLabel = evDateStr === todayStr
        ? '本日'
        : (evDateStr === tomorrowStr ? '明日' : dateFormatted);
      const rawTitle = String(ev.eventTitle || '').trim().replace(/^Benten[\s　]+/i, '').trim();
      const catText = String(ev.eventCategory || '').trim();
      const evLabel = rawTitle || catText || '活動';

      todoRows.push({
        isUrgent: evDateStr <= tomorrowStr,
        isDutyInfo: true,
        title: `${dayLabel}の備品当番になっています（${myDutyItemNames.join('・')}）`,
        subtext: `${dateFormatted} ${evLabel}`.trim(),
        actionLabel: '予定を見る →',
        onAction: () => {
          const cleanId = String(ev.eventId || '').split('@')[0];
          const fullEv = (window.eventsData || []).find(e => e && String(e.id || '').split('@')[0] === cleanId);
          if (fullEv && typeof window.openEventDetailModal === 'function') {
            window.openEventDetailModal(fullEv);
          } else if (typeof switchTab === 'function') {
            switchTab('schedule');
          }
        }
      });
    });
  }

  const noticeEl = document.getElementById('homeNoticeArea');
  const textEl = document.getElementById('homeNoticeText');
  const subtextEl = document.getElementById('homeNoticeSubtext');
  const iconEl = document.getElementById('homeNoticeIcon');
  const listEl = document.getElementById('homeTodoAlertList');

  if (!noticeEl || !listEl) return;

  listEl.replaceChildren();

  if (todoRows.length === 0) {
    noticeEl.classList.add('hidden');
    noticeEl.classList.remove('notice-urgent', 'notice-info');
    if (textEl) textEl.textContent = '';
    if (subtextEl) subtextEl.textContent = '';
    return;
  }

  const anyUrgent = todoRows.some(r => r.isUrgent);
  const hasDutyRows = todoRows.some(r => r.isDutyInfo);
  const hasTaskRows = todoRows.some(r => !r.isDutyInfo);
  noticeEl.classList.remove('hidden', 'notice-info');
  noticeEl.classList.toggle('notice-urgent', anyUrgent);

  if (iconEl) {
    iconEl.textContent = anyUrgent ? 'priority_high' : 'notifications';
    iconEl.classList.toggle('text-muted', !anyUrgent);
  }
  if (textEl) {
    if (hasDutyRows && hasTaskRows) {
      textEl.textContent = `あなたの確認・未対応（${todoRows.length}件）`;
    } else if (hasDutyRows) {
      textEl.textContent = `あなたの備品当番（${todoRows.length}件）`;
    } else {
      textEl.textContent = `あなたの未対応（${todoRows.length}件）`;
    }
  }
  if (subtextEl) {
    subtextEl.textContent = (hasDutyRows && !hasTaskRows)
      ? '当日の持参をご確認ください'
      : '完了・開催後に更新されます';
    subtextEl.classList.remove('hidden');
  }

  todoRows.forEach(item => {
    const row = document.createElement('div');
    row.className = 'home-todo-row' + (item.isUrgent ? ' is-row-urgent' : '');

    const main = document.createElement('div');
    main.className = 'home-todo-row-main';

    const titleEl = document.createElement('div');
    titleEl.className = 'home-todo-title';
    titleEl.textContent = item.title;
    main.appendChild(titleEl);

    if (item.subtext) {
      const subEl = document.createElement('div');
      subEl.className = 'home-todo-subtext';
      subEl.textContent = item.subtext;
      main.appendChild(subEl);
    }

    const actionEl = document.createElement('a');
    actionEl.className = 'home-todo-action';
    actionEl.textContent = item.actionLabel;
    actionEl.addEventListener('click', function(e) {
      e.preventDefault();
      if (typeof item.onAction === 'function') item.onAction();
    });

    row.appendChild(main);
    row.appendChild(actionEl);
    listEl.appendChild(row);
  });
}

/**
 * 備品不在・持参警告カードを描画（1週間以内の全対象イベントを1枚のカードに統合表示）
 * @param {Object} [data]
 */
function renderHomeEquipmentNotice(data) {
  const container = document.getElementById('homeEquipmentNoticeArea');
  if (!container) return;

  const eqUpcoming = (window.equipmentState && window.equipmentState.upcomingEquipment && window.equipmentState.upcomingEquipment.length > 0)
    ? window.equipmentState.upcomingEquipment
    : (data && data.equipmentData && data.equipmentData.upcomingEquipment ? data.equipmentData.upcomingEquipment : []);

  container.replaceChildren();

  if (!eqUpcoming || eqUpcoming.length === 0) {
    return;
  }

  // 1週間以内の活動でアラートがあるイベントを抽出
  const alertEvents = eqUpcoming.filter(ev => {
    if (ev.isWithinOneWeek === false) return false;
    return (ev.equipmentStatus || []).some(st => st.isAlert);
  });

  if (alertEvents.length === 0) {
    return;
  }

  // 直近開催日・開始時刻順（昇順）にソート
  alertEvents.sort((typeof window.compareEventsAsc === 'function')
    ? window.compareEventsAsc
    : ((a, b) => new Date(a.eventDate).getTime() - new Date(b.eventDate).getTime()));

  const anyRed = alertEvents.some(ev =>
    (ev.equipmentStatus || []).some(st => st.isAlert && st.alertLevel === 'RED')
  );

  const card = document.createElement('div');
  card.className = 'app-notice-banner home-todo-alert-card equipment-notice-banner ' + (anyRed ? 'notice-urgent' : '');
  card.setAttribute('role', 'alert');

  // ヘッダー行
  const header = document.createElement('div');
  header.className = 'home-todo-header';

  const headerLeft = document.createElement('div');
  headerLeft.className = 'home-todo-header-left';

  const iconSpan = document.createElement('span');
  iconSpan.className = 'material-symbols-outlined notice-banner-icon' + (anyRed ? '' : ' text-muted');
  iconSpan.textContent = anyRed ? 'priority_high' : 'notifications';
  headerLeft.appendChild(iconSpan);

  const headerTitle = document.createElement('span');
  headerTitle.className = 'notice-banner-text';
  headerTitle.textContent = `備品の担当者不在（${alertEvents.length}件）`;
  headerLeft.appendChild(headerTitle);

  const headerNote = document.createElement('span');
  headerNote.className = 'home-todo-header-note';
  headerNote.textContent = '解決すると消えます';

  header.appendChild(headerLeft);
  header.appendChild(headerNote);
  card.appendChild(header);

  // 各日程の行
  const listWrap = document.createElement('div');
  listWrap.className = 'home-todo-list';

  alertEvents.forEach(ev => {
    const alertItems = (ev.equipmentStatus || []).filter(st => st.isAlert);
    if (alertItems.length === 0) return;

    const hasRed = alertItems.some(st => st.alertLevel === 'RED');

    const row = document.createElement('div');
    row.className = 'home-todo-row equipment-todo-row' + (hasRed ? ' is-row-urgent' : '');

    const rowMain = document.createElement('div');
    rowMain.className = 'home-todo-row-main';

    const titleEl = document.createElement('div');
    titleEl.className = 'home-todo-title';

    const formattedDate = (typeof formatDisplayDateWithDay === 'function')
      ? formatDisplayDateWithDay(ev.eventDate)
      : ev.eventDate;
    const catText = String(ev.eventCategory || '').trim();
    const rawTitle = String(ev.eventTitle || '').trim().replace(/^Benten[\s　]+/i, '').trim();
    const catUpper = catText.toUpperCase();
    const titleUpper = rawTitle.toUpperCase();
    const titleHasCatPrefix = Boolean(
      catUpper && (
        titleUpper === catUpper ||
        titleUpper.startsWith(catUpper + ' ') ||
        titleUpper.startsWith(catUpper + '　') ||
        titleUpper.startsWith(catUpper + ':') ||
        titleUpper.startsWith(catUpper + '：')
      )
    );
    let eventLabel = '';
    if (!rawTitle) {
      eventLabel = catText;
    } else if (!catText || titleHasCatPrefix) {
      eventLabel = rawTitle;
    } else {
      eventLabel = `${catText}（${rawTitle}）`;
    }

    titleEl.textContent = `${formattedDate} ${eventLabel}`.trim();
    rowMain.appendChild(titleEl);

    const badgesWrap = document.createElement('div');
    badgesWrap.className = 'notice-gear-badges-wrap';

    alertItems.forEach(st => {
      const pill = document.createElement('div');
      pill.className = 'notice-gear-item-pill';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'notice-gear-item-name';
      if (st.ruleType === 'COUNT') {
        const dName = String(st.name || '').includes('ボール') ? 'ボール' : st.name;
        nameSpan.textContent = `${dName}: ${st.count}球 (要持参)`;
      } else {
        nameSpan.textContent = `${st.name}: 不在`;
      }
      pill.appendChild(nameSpan);

      const resolveBtn = document.createElement('button');
      resolveBtn.type = 'button';
      resolveBtn.className = 'btn-banner-resolve';
      resolveBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size: 12px; line-height: 1;">task_alt</span><span>解決</span>';
      resolveBtn.title = `${st.name}の持参を「代理」として解決`;
      resolveBtn.onclick = function(e) {
        e.stopPropagation();
        if (typeof openEquipmentResolveModal === 'function') {
          openEquipmentResolveModal(ev.eventId, ev.eventDate, st.code, st.name, ev.eventTitle || (ev.eventDate + ' ' + ev.eventCategory), resolveBtn);
        }
      };
      pill.appendChild(resolveBtn);

      badgesWrap.appendChild(pill);
    });

    rowMain.appendChild(badgesWrap);
    row.appendChild(rowMain);
    listWrap.appendChild(row);
  });

  card.appendChild(listWrap);
  container.appendChild(card);
}

window.updateHomeEquipmentNotice = function() {
  renderHomeNoticeArea(window.homeInitialData);
  renderHomeEquipmentNotice(window.homeInitialData);
};

/**
 * 2. チーム現在年度の成績（KPIダッシュボード）を描画
 * @param {Object} data
 */
function renderHomeSeasonStats(data) {
  const matches = (data && data.history && data.history.matches) || window.allMatchResults || [];
  const currentYear = new Date().getFullYear().toString();

  // シーズンタイトルの設定
  const titleEl = document.getElementById('homeSeasonTitle');
  if (titleEl) {
    titleEl.textContent = `${currentYear}年度 チーム戦績`;
  }

  // 今シーズンの試合を対象
  const seasonMatches = matches.filter(m => m.year === currentYear || (m.date && m.date.startsWith(currentYear)));
  const targetMatches = seasonMatches.length > 0 ? seasonMatches : matches;

  let wins = 0, draws = 0, losses = 0, totalGoals = 0, totalConceded = 0;
  targetMatches.forEach(m => {
    if (m.result === '勝利') wins++;
    else if (m.result === '敗北') losses++;
    else draws++;
    totalGoals += Number(m.myScore || 0);
    totalConceded += Number(m.oppScore || 0);
  });

  const totalMatches = wins + draws + losses;
  const winRate = totalMatches > 0 ? ((wins / totalMatches) * 100).toFixed(1) : '0.0';
  const goalDiff = totalGoals - totalConceded;
  const goalDiffStr = (goalDiff > 0) ? `+${goalDiff}` : (goalDiff === 0 ? '±0' : `${goalDiff}`);

  // 1. チーム通算勝率カード
  const winRateEl = document.getElementById('homeSeasonWinRate');
  const recordTextEl = document.getElementById('homeSeasonRecordText');
  if (winRateEl) winRateEl.textContent = `${winRate}%`;
  if (recordTextEl) recordTextEl.textContent = `${totalMatches}戦 ${wins}勝 ${draws}分 ${losses}敗`;

  // 直近5戦フォームの描画（時系列の古い順に並べ、一番右が最新試合）
  const dotsEl = document.getElementById('homeRecentFormDots');
  if (dotsEl) {
    dotsEl.replaceChildren();
    const recent5 = targetMatches.slice(0, 5).reverse();
    recent5.forEach(m => {
      const dot = document.createElement('span');
      dot.className = 'kpi-form-dot';
      if (m.result === '勝利') {
        dot.classList.add('dot-win');
        dot.title = `${m.date} 勝利 (${m.myScore}-${m.oppScore})`;
      } else if (m.result === '敗北') {
        dot.classList.add('dot-loss');
        dot.title = `${m.date} 敗北 (${m.myScore}-${m.oppScore})`;
      } else {
        dot.classList.add('dot-draw');
        dot.title = `${m.date} 引分 (${m.myScore}-${m.oppScore})`;
      }
      dotsEl.appendChild(dot);
    });
  }

  // 2. 得失点差 / 総得点カード
  const goalDiffEl = document.getElementById('homeGoalDiff');
  const avgGoalsEl = document.getElementById('homeAvgGoals');
  const totalGoalsEl = document.getElementById('homeTotalGoals');
  const totalConcededEl = document.getElementById('homeTotalConceded');
  const avgConcededEl = document.getElementById('homeAvgConceded');

  const avgGoals = totalMatches > 0 ? (totalGoals / totalMatches).toFixed(1) : '0.0';
  const avgConceded = totalMatches > 0 ? (totalConceded / totalMatches).toFixed(1) : '0.0';

  if (goalDiffEl) {
    goalDiffEl.textContent = goalDiffStr;
    goalDiffEl.classList.remove('kpi-diff-positive', 'kpi-diff-negative');
    if (goalDiff > 0) goalDiffEl.classList.add('kpi-diff-positive');
    else if (goalDiff < 0) goalDiffEl.classList.add('kpi-diff-negative');
  }
  if (avgGoalsEl) avgGoalsEl.textContent = `${avgGoals}点`;
  if (totalGoalsEl) totalGoalsEl.textContent = `${totalGoals}得点`;
  if (totalConcededEl) totalConcededEl.textContent = `${totalConceded}失点`;
  if (avgConcededEl) avgConcededEl.textContent = `${avgConceded}点`;

  // 3. チーム出席率（年間・月間・先月分を表示、皆勤選手は不要）
  const attData = (data && data.calendarAttendance) || window.calendarAttendanceData;
  const events = (data && data.events) || window.eventsData || [];
  const now = new Date();
  const curYearNum = now.getFullYear();
  const curMonthNum = now.getMonth() + 1;
  const curMonthPrefix = `${curYearNum}/${('0' + curMonthNum).slice(-2)}`;

  const prevDate = new Date(curYearNum, now.getMonth() - 1, 1);
  const prevYearNum = prevDate.getFullYear();
  const prevMonthNum = prevDate.getMonth() + 1;
  const prevMonthPrefix = `${prevYearNum}/${('0' + prevMonthNum).slice(-2)}`;

  const todayStr = `${curYearNum}/${('0' + curMonthNum).slice(-2)}/${('0' + now.getDate()).slice(-2)}`;

  let annualRate = null;
  let curMonthRate = null;
  let prevMonthRate = null;

  // 日次バッチ集計データ（teamSummary）が存在する場合は最優先で直接使用
  if (attData && attData.teamSummary) {
    const ts = attData.teamSummary;
    if (ts.annual && typeof ts.annual.rate === 'number') {
      annualRate = ts.annual.rate;
    }
    if (ts.currentMonth && typeof ts.currentMonth.rate === 'number') {
      curMonthRate = ts.currentMonth.rate;
    }
    if (ts.prevMonth && typeof ts.prevMonth.rate === 'number') {
      prevMonthRate = ts.prevMonth.rate;
    }
  } else {
    // フォールバック: バッチ未集計時の動的算出
    let annualInvited = 0, annualAttended = 0;
    if (attData && attData.players) {
      Object.values(attData.players).forEach(p => {
        if (p && p.all) {
          annualInvited += Number(p.all.invited || 0);
          annualAttended += Number(p.all.attended || 0);
        }
      });
    }
    annualRate = annualInvited > 0 ? Math.round((annualAttended / annualInvited) * 100) : null;

    // 当月出席率（本日以前のイベント）
    let curInvited = 0, curAttended = 0;
    events.forEach(e => {
      if (!e || !e.date) return;
      const dStr = (typeof normalizeDateStr === 'function') ? normalizeDateStr(e.date) : e.date;
      if (dStr.startsWith(curMonthPrefix) && dStr <= todayStr) {
        const yes = Array.isArray(e.yesList) ? e.yesList.length : 0;
        const no = Array.isArray(e.noList) ? e.noList.length : 0;
        const maybe = Array.isArray(e.maybeList) ? e.maybeList.length : 0;
        const unans = Array.isArray(e.unansweredList) ? e.unansweredList.length : 0;
        curInvited += (yes + no + maybe + unans);
        curAttended += yes;
      }
    });
    curMonthRate = curInvited > 0 ? Math.round((curAttended / curInvited) * 100) : null;

    // 先月出席率
    let prevInvited = 0, prevAttended = 0;
    events.forEach(e => {
      if (!e || !e.date) return;
      const dStr = (typeof normalizeDateStr === 'function') ? normalizeDateStr(e.date) : e.date;
      if (dStr.startsWith(prevMonthPrefix)) {
        const yes = Array.isArray(e.yesList) ? e.yesList.length : 0;
        const no = Array.isArray(e.noList) ? e.noList.length : 0;
        const maybe = Array.isArray(e.maybeList) ? e.maybeList.length : 0;
        const unans = Array.isArray(e.unansweredList) ? e.unansweredList.length : 0;
        prevInvited += (yes + no + maybe + unans);
        prevAttended += yes;
      }
    });
    prevMonthRate = prevInvited > 0 ? Math.round((prevAttended / prevInvited) * 100) : null;
  }

  // 出席率要素の描画
  const monthAttRateEl = document.getElementById('homeMonthAttRate');
  const prevMonthAttTextEl = document.getElementById('homePrevMonthAttText');
  const yearAttRateEl = document.getElementById('homeYearAttRate');

  if (monthAttRateEl) {
    monthAttRateEl.textContent = (curMonthRate != null) ? `${curMonthRate}%` : ((annualRate != null) ? `${annualRate}%` : '--%');
  }
  if (prevMonthAttTextEl) {
    prevMonthAttTextEl.textContent = (prevMonthRate != null) ? `前月 ${prevMonthRate}%` : '前月 --%';
  }
  if (yearAttRateEl) {
    yearAttRateEl.textContent = (annualRate != null) ? `${annualRate}%` : '--%';
  }

  // 4. 個人タイトル争い（得点王・アシスト王）※OBは集計対象外
  const playerGoalMap = {};
  const playerAssistMap = {};

  targetMatches.forEach(m => {
    if (m.logs && Array.isArray(m.logs)) {
      m.logs.forEach(l => {
        if (l.type === '得点') {
          if (l.player && l.player !== 'OG' && l.player !== '助っ人' && l.player !== '-' && l.player !== '不明') {
            const p = l.player.trim();
            if (typeof isPastMember !== 'function' || !isPastMember(p)) {
              playerGoalMap[p] = (playerGoalMap[p] || 0) + 1;
            }
          }
          if (l.assist && l.assist !== 'OG' && l.assist !== '助っ人' && l.assist !== '-' && l.assist !== 'なし' && l.assist !== '不明') {
            const a = l.assist.trim();
            if (typeof isPastMember !== 'function' || !isPastMember(a)) {
              playerAssistMap[a] = (playerAssistMap[a] || 0) + 1;
            }
          }
        }
      });
    }
  });

  // ログが空の場合のフォールバック: data.stats
  if (Object.keys(playerGoalMap).length === 0 && data && data.stats && Array.isArray(data.stats)) {
    data.stats.forEach(p => {
      if (p.name && p.name !== 'OG' && p.name !== '助っ人' && (typeof isPastMember !== 'function' || !isPastMember(p.name))) {
        if (p.goals > 0) playerGoalMap[p.name] = p.goals;
        if (p.assists > 0) playerAssistMap[p.name] = p.assists;
      }
    });
  }

  let topScorer = { name: '-', goals: 0 };
  const sortedGoals = Object.entries(playerGoalMap).sort((a, b) => b[1] - a[1]);
  if (sortedGoals.length > 0 && sortedGoals[0][1] > 0) {
    topScorer = { name: sortedGoals[0][0], goals: sortedGoals[0][1] };
  }

  let topAssister = { name: '-', assists: 0 };
  const sortedAssists = Object.entries(playerAssistMap).sort((a, b) => b[1] - a[1]);
  if (sortedAssists.length > 0 && sortedAssists[0][1] > 0) {
    topAssister = { name: sortedAssists[0][0], assists: sortedAssists[0][1] };
  }

  const topScorerNameEl = document.getElementById('homeTopScorerName');
  const topScorerValEl = document.getElementById('homeTopScorerVal');
  const topAssisterNameEl = document.getElementById('homeTopAssisterName');
  const topAssisterValEl = document.getElementById('homeTopAssisterVal');

  if (topScorerNameEl) topScorerNameEl.textContent = topScorer.name;
  if (topScorerValEl) topScorerValEl.textContent = `${topScorer.goals} 点`;
  if (topAssisterNameEl) topAssisterNameEl.textContent = topAssister.name;
  if (topAssisterValEl) topAssisterValEl.textContent = `${topAssister.assists} A`;
}

/**
 * 3. 活動予定を描画（次回の活動 ＆ 次の公式戦）
 * - 次回の活動: 直近の全予定（練習、TRM、公式戦など）から1件
 * - 次の公式戦: 公式戦カテゴリーの直近1件。未定の場合は「次節未定」を表示
 * @param {Object} [data]
 */
function renderHomeNextEvent(data) {
  const events = (data && data.events) || window.eventsData || [];
  const contentEl = document.getElementById('homeNextEventContent');
  const mountEl = document.getElementById('homeNextEventMount');
  const emptyEl = document.getElementById('homeNoNextEventMsg');

  const offContentEl = document.getElementById('homeNextOfficialContent');
  const offMountEl = document.getElementById('homeNextOfficialMount');
  const offEmptyEl = document.getElementById('homeNoNextOfficialMsg');

  if (!events || events.length === 0) {
    if (contentEl) contentEl.classList.add('hidden');
    if (emptyEl) emptyEl.classList.remove('hidden');
    if (offContentEl) offContentEl.classList.add('hidden');
    if (offEmptyEl) offEmptyEl.classList.remove('hidden');
    return;
  }

  // 今日以降の直近予定を探索（今日を含む未来の予定）
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const upcomingEvents = events.filter(e => {
    if (!e || !e.date) return false;
    const d = new Date(e.date);
    if (isNaN(d.getTime())) return false;
    d.setHours(0, 0, 0, 0);
    return d.getTime() >= today.getTime();
  }).sort((typeof window.compareEventsAsc === 'function')
    ? window.compareEventsAsc
    : ((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()));

  // 1. 次回の活動（直近の全活動）
  const nextEv = upcomingEvents.length > 0 ? upcomingEvents[0] : null;
  window.homeNextEvent = nextEv;

  if (!nextEv) {
    if (contentEl) contentEl.classList.add('hidden');
    if (emptyEl) emptyEl.classList.remove('hidden');
  } else {
    if (contentEl) contentEl.classList.remove('hidden');
    if (emptyEl) emptyEl.classList.add('hidden');
    if (mountEl) {
      mountEl.replaceChildren();
      if (typeof createScheduleAgendaCardElement === 'function') {
        const cardNode = createScheduleAgendaCardElement(nextEv, { showAttendanceButtons: false });
        mountEl.appendChild(cardNode);
      }
    }
  }

  // 2. 次の公式戦（公式戦カテゴリーの直近1件）
  const upcomingOfficialMatches = upcomingEvents.filter(e => {
    const catInfo = (typeof resolveEventCategory === 'function')
      ? resolveEventCategory(e)
      : { category: 'その他' };
    return catInfo.category === '公式戦';
  });

  const nextOfficial = upcomingOfficialMatches.length > 0 ? upcomingOfficialMatches[0] : null;
  window.homeNextOfficialMatch = nextOfficial;

  if (!nextOfficial) {
    if (offContentEl) offContentEl.classList.add('hidden');
    if (offEmptyEl) offEmptyEl.classList.remove('hidden');
  } else {
    if (offContentEl) offContentEl.classList.remove('hidden');
    if (offEmptyEl) offEmptyEl.classList.add('hidden');
    if (offMountEl) {
      offMountEl.replaceChildren();
      if (typeof createScheduleAgendaCardElement === 'function') {
        const offCardNode = createScheduleAgendaCardElement(nextOfficial, { showAttendanceButtons: false });
        offMountEl.appendChild(offCardNode);
      }
    }
  }
}

/**
 * 4. 直近の試合結果を描画（共通 match-card を流用）
 * @param {Object} data
 */
function renderHomeRecentMatch(data) {
  const matches = (data && data.history && data.history.matches) || window.allMatchResults || [];
  const contentEl = document.getElementById('homeRecentMatchContent');
  const mountEl = document.getElementById('homeRecentMatchMount');
  const emptyEl = document.getElementById('homeNoRecentMatchMsg');

  if (!matches || matches.length === 0) {
    if (contentEl) contentEl.classList.add('hidden');
    if (emptyEl) emptyEl.classList.remove('hidden');
    return;
  }

  if (contentEl) contentEl.classList.remove('hidden');
  if (emptyEl) emptyEl.classList.add('hidden');

  // 最新の試合（配列先頭）を取得
  const latest = matches[0];
  if (mountEl) {
    mountEl.replaceChildren();
    if (typeof createMatchCardElement === 'function') {
      const cardNode = createMatchCardElement(latest);
      mountEl.appendChild(cardNode);
    }
  }
}

// グローバル公開
window.initHomeView = initHomeView;
window.renderHomeNoticeArea = renderHomeNoticeArea;
window.renderHomeSeasonStats = renderHomeSeasonStats;
window.renderHomeNextEvent = renderHomeNextEvent;
window.renderHomeRecentMatch = renderHomeRecentMatch;
window.renderHomePlayerHeader = function() {};
