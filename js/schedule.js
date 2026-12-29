// =========================================
// 予定・カレンダー機能 (Schedule View)
// =========================================

// カレンダー表示中の年月を保持
window.calYear = new Date().getFullYear();
window.calMonth = new Date().getMonth(); // 0-indexed (0: 1月, 11: 12月)
window.selectedCalDate = null;
window.currentViewingEvent = null; // 現在詳細モーダルで閲覧中のイベント
window.scheduleCurrentFilter = 'all'; // 予定リストの絞り込み状態 ('all' | 'unanswered' | 'yes' | 'no' | 'maybe')
window.eventsData = window.eventsData || []; // ⚡ 初期状態でも空配列を保証（カレンダー枠の即時描画をブロックしない）

// ⚡ 過去のモック用ローカルストレージを完全消去（実データと同期）
try {
  localStorage.removeItem('fcb_mock_attend');
} catch (e) {}

// セッション中の一時的操作キャッシュ（メモリのみ）
window.sessionAttendance = {};


/**
 * 説明文から出欠メタデータタグを除去
 */
function cleanDescriptionText(description) {
  if (!description) return '';
  return String(description).replace(/\n?\[FCB_ATTEND:[^\]]+\]/g, '').trim();
}

/**
 * 予定の出欠ステータスを取得（Googleカレンダー実データと照合）
 * 戻り値: 'yes' | 'no' | 'maybe' | 'unanswered'
 */
function getMyEventStatus(ev) {
  if (!ev) return 'unanswered';
  const key = String(ev.id || (normalizeDateStr(ev.date) + '_' + (ev.title || ''))).trim();

  // 1. 直前の操作によるセッション中の一時状態があれば反映
  if (window.sessionAttendance && window.sessionAttendance[key]) {
    return window.sessionAttendance[key];
  }

  // 2. ログインユーザー情報を取得
  let userEmail = '';
  let userName = '';

  if (window.currentUser) {
    userEmail = String(window.currentUser.email || '').trim().toLowerCase();
    userName = String(window.currentUser.name || '').trim();
  }

  if (!userName) {
    const headerNameBtn = document.getElementById('headerUserNameBtn');
    if (headerNameBtn && headerNameBtn.textContent) {
      userName = headerNameBtn.textContent.trim();
    }
  }

  if (!userName) {
    try {
      const savedUser = JSON.parse(localStorage.getItem('fcb_current_user') || '{}');
      if (savedUser.name) userName = savedUser.name;
      if (savedUser.email && !userEmail) userEmail = String(savedUser.email).trim().toLowerCase();
    } catch (e) {}
  }

  const details = ev.attendeesDetail || {};

  // ⚡ 2-1. メールアドレスによる完全一致判定（最優先・100% 確実）
  if (userEmail) {
    const yesEmails = Array.isArray(details.yesEmails) ? details.yesEmails.map(e => String(e).toLowerCase().trim()) : [];
    const noEmails = Array.isArray(details.noEmails) ? details.noEmails.map(e => String(e).toLowerCase().trim()) : [];
    const maybeEmails = Array.isArray(details.maybeEmails) ? details.maybeEmails.map(e => String(e).toLowerCase().trim()) : [];
    const unansweredEmails = Array.isArray(details.unansweredEmails) ? details.unansweredEmails.map(e => String(e).toLowerCase().trim()) : [];

    if (yesEmails.includes(userEmail)) return 'yes';
    if (noEmails.includes(userEmail)) return 'no';
    if (maybeEmails.includes(userEmail)) return 'maybe';
    if (unansweredEmails.includes(userEmail)) return 'unanswered';
  }

  // 2-2. 選手名による完全一致判定（フォールバック）
  if (userName) {
    const userNorm = normalizePersonName(userName);

    /**
     * リスト内の選手名と正規化完全一致するか判定する
     * @param {string[]} list - 出欠者名リスト
     * @returns {boolean} 一致するかどうか
     */
    const checkListExact = (list) => {
      if (!Array.isArray(list)) return false;
      return list.some(item => {
        const itemNorm = normalizePersonName(item);
        return userNorm && itemNorm === userNorm;
      });
    };

    if (checkListExact(details.yes)) return 'yes';
    if (checkListExact(details.no)) return 'no';
    if (checkListExact(details.maybe)) return 'maybe';
  }

  return 'unanswered';
}

/**
 * 出欠状態を更新（0秒即時反映 ＋ Googleカレンダー非同期本番同期）
 */
function setMyAttendance(evOrKey, status) {
  if (!evOrKey) return;

  let ev = null;
  let eventKey = '';

  if (typeof evOrKey === 'object') {
    ev = evOrKey;
    eventKey = String(ev.id || (normalizeDateStr(ev.date) + '_' + (ev.title || ''))).trim();
  } else {
    eventKey = String(evOrKey).trim();
    if (window.eventsData) {
      ev = window.eventsData.find(e => String(e.id || (normalizeDateStr(e.date) + '_' + (e.title || ''))).trim() === eventKey);
    }
  }

  const user = window.currentUser || {};
  let myName = user.name || '';
  let myEmail = String(user.email || '').trim().toLowerCase();

  if (!myName) {
    const headerNameBtn = document.getElementById('headerUserNameBtn');
    if (headerNameBtn && headerNameBtn.textContent) {
      myName = headerNameBtn.textContent.trim();
    }
  }

  if (!myName) {
    try {
      const savedUser = JSON.parse(localStorage.getItem('fcb_current_user') || '{}');
      if (savedUser.name) myName = savedUser.name;
      if (savedUser.email && !myEmail) myEmail = String(savedUser.email).trim().toLowerCase();
    } catch (e) {}
  }

  if (!myName && myEmail) {
    myName = myEmail.split('@')[0];
  }

  const myNorm = normalizePersonName(myName);

  // ⚡ 1. 楽観的UI更新（画面上は 0.0 秒で即座にボタン・色・人数・リストを反映！）
  const previousSessionStatus = window.sessionAttendance[eventKey] || null;
  window.sessionAttendance[eventKey] = status;

  const syncDetailModalDisplay = (targetEv, targetStatus) => {
    const overlay = document.getElementById('eventDetailModalOverlay');
    if (!overlay || !overlay.classList.contains('active') || !targetEv) return;

    const yesBtn = document.getElementById('edmMockYesBtn');
    const noBtn = document.getElementById('edmMockNoBtn');
    const maybeBtn = document.getElementById('edmMockMaybeBtn');
    if (yesBtn) yesBtn.classList.toggle('active', targetStatus === 'yes');
    if (noBtn) noBtn.classList.toggle('active', targetStatus === 'no');
    if (maybeBtn) maybeBtn.classList.toggle('active', targetStatus === 'maybe');

    const detail = targetEv.attendeesDetail || {};
    const setPair = (cid, nid, list) => {
      const cEl = document.getElementById(cid);
      const nEl = document.getElementById(nid);
      if (cEl && nEl) {
        cEl.textContent = (list || []).length;
        nEl.textContent = (list || []).length > 0 ? list.join(', ') : 'なし';
      }
    };
    setPair('edmYesCount', 'edmYesNames', detail.yes);
    setPair('edmNoCount', 'edmNoNames', detail.no);
    setPair('edmMaybeCount', 'edmMaybeNames', detail.maybe);
    setPair('edmUnansweredCount', 'edmUnansweredNames', detail.unanswered);
  };

  let backupEvStr = null;
  if (ev) {
    backupEvStr = JSON.stringify(ev);
    if (!ev.attendeesDetail) {
      ev.attendeesDetail = { yes: [], no: [], maybe: [], unanswered: [], yesEmails: [], noEmails: [], maybeEmails: [], unansweredEmails: [] };
    }
    // 既存リストから自分（名前・メール・「私」）を完全に除去
    ['yes', 'no', 'maybe', 'unanswered'].forEach(k => {
      if (Array.isArray(ev.attendeesDetail[k])) {
        ev.attendeesDetail[k] = ev.attendeesDetail[k].filter(n => {
          const norm = normalizePersonName(n);
          if (norm === '私' || norm === 'me') return false;
          if (myNorm && norm === myNorm) return false;
          if (myEmail && String(n).toLowerCase().includes(myEmail)) return false;
          return true;
        });
      }
      const emailKey = k + 'Emails';
      if (Array.isArray(ev.attendeesDetail[emailKey]) && myEmail) {
        ev.attendeesDetail[emailKey] = ev.attendeesDetail[emailKey].filter(e => String(e).toLowerCase().trim() !== myEmail);
      }
    });

    // 選んだステータスに自分を追加
    if (status && ev.attendeesDetail[status] && myName) {
      if (!ev.attendeesDetail[status].includes(myName)) {
        ev.attendeesDetail[status].push(myName);
      }
      const targetEmailKey = status + 'Emails';
      if (Array.isArray(ev.attendeesDetail[targetEmailKey]) && myEmail) {
        if (!ev.attendeesDetail[targetEmailKey].includes(myEmail)) {
          ev.attendeesDetail[targetEmailKey].push(myEmail);
        }
      }
    }
    ev.calendarAttended = (ev.attendeesDetail.yes || []).join(', ');
    if (myEmail) {
      if (!Array.isArray(ev.googleGuests)) ev.googleGuests = [];
      const guestStatusCode = status === 'yes' ? 'YES' : (status === 'no' ? 'NO' : (status === 'maybe' ? 'MAYBE' : 'UNKNOWN'));
      const existingGuest = ev.googleGuests.find(g => String(g.email || '').trim().toLowerCase() === myEmail);
      if (existingGuest) {
        existingGuest.status = guestStatusCode;
        if (myName && !existingGuest.name) existingGuest.name = myName;
      } else {
        ev.googleGuests.push({ email: myEmail, name: myName || '', status: guestStatusCode });
      }
    }

    syncDetailModalDisplay(ev, status);
  }

  // 画面即時再描画（カレンダーマス・予定リストの色を即時更新）
  renderCalendar(window.calYear, window.calMonth);
  renderAgendaList();
  updateUnansweredBadges();

  const rollbackUiState = () => {
    if (previousSessionStatus) {
      window.sessionAttendance[eventKey] = previousSessionStatus;
    } else if (window.sessionAttendance) {
      delete window.sessionAttendance[eventKey];
    }
    if (backupEvStr && ev) {
      try {
        const restoredEv = JSON.parse(backupEvStr);
        Object.keys(ev).forEach(k => delete ev[k]);
        Object.assign(ev, restoredEv);
        if (window.currentViewingEvent === ev) {
          window.currentViewingEvent = ev;
        }
        syncDetailModalDisplay(ev, getMyEventStatus(ev));
      } catch (e) {}
    }
    renderCalendar(window.calYear, window.calMonth);
    renderAgendaList();
    updateUnansweredBadges();
  };

  const handleAttendanceFailure = (errOrRes) => {
    rollbackUiState();
    console.error('Calendar update failed on backend:', errOrRes);
    if (typeof reportSystemError === 'function') {
      reportSystemError('スケジュール画面', errOrRes, { actionName: '出欠更新' });
    }
    const displayMsg = (typeof getSafeErrorMessage === 'function')
      ? getSafeErrorMessage(errOrRes, '出欠の更新に失敗しました。しばらく経ってから再度お試しください。', 'スケジュール画面')
      : '出欠の更新に失敗しました。しばらく経ってから再度お試しください。';
    if (typeof showAppAlert === 'function') {
      showAppAlert({ title: '出欠更新エラー', message: displayMsg, isError: true });
    } else {
      alert(displayMsg);
    }
  };

  // ⚡ 2. バックエンド (GAS) 経由で Google カレンダーを同期更新
  const myMemberId = user.memberId || user.id || '';
  const payload = {
    eventId: ev ? (ev.id || '') : (eventKey.length > 15 ? eventKey : ''),
    originalDate: ev ? ev.date : '',
    originalTitle: ev ? ev.title : '',
    category: ev ? (ev.category || 'その他') : 'その他',
    status: status,
    memberId: myMemberId,
    userEmail: myEmail || '',
    userName: myName || ''
  };

  if (window.SupabaseService && typeof window.SupabaseService.updateEventAttendance === 'function') {
    window.SupabaseService.updateEventAttendance(payload)
      .then(res => {
        if (res && res.success) {
          if (window.sessionAttendance) {
            delete window.sessionAttendance[eventKey];
          }
          if (res.event && window.eventsData) {
            const targetCleanId = String(res.event.id || '').split('@')[0];
            const idx = window.eventsData.findIndex(e => (targetCleanId && String(e.id || '').split('@')[0] === targetCleanId) || (e.date === res.event.date && e.title === res.event.title));
            if (idx >= 0) {
              window.eventsData[idx] = Object.assign({}, window.eventsData[idx], res.event, {
                id: targetCleanId || window.eventsData[idx].id
              });
            }
            try { localStorage.setItem('fcb_cached_events', JSON.stringify(window.eventsData)); } catch (e) {}
            updateUnansweredBadges();
          }
        } else {
          handleAttendanceFailure(res || '出欠の更新に失敗しました');
        }
      })
      .catch(err => {
        handleAttendanceFailure(err);
      });
  }
}

// 後方互換性のためエイリアス
window.setMyAttendanceMock = setMyAttendance;
window.setMyAttendance = setMyAttendance;

/**
 * 未入力バッジの更新（予定リストの未入力ボタン、およびスマホ用予定リストサブタブ）
 */
function updateUnansweredBadges() {
  try {
    // ログイン中のユーザーが休部中の場合は、スケジュール催促バッジを完全に非表示
    const u = window.currentUser || {};
    if (u.isSuspended) {
      const filterBadge = document.getElementById('unansweredCountBadge');
      if (filterBadge) filterBadge.classList.add('hidden');
      const subtabAlertBadge = document.getElementById('subtabListAlertBadge');
      if (subtabAlertBadge) subtabAlertBadge.classList.add('hidden');
      return;
    }

    const allItems = (window.eventsData && Array.isArray(window.eventsData)) ? window.eventsData : [];
    const now = new Date();
    const todayStr = formatDateStr(now.getFullYear(), now.getMonth() + 1, now.getDate());

    let unansweredCount = 0;
    allItems.forEach(ev => {
      if (!ev || !ev.date) return;
      const evDateStr = normalizeDateStr(ev.date);
      if (evDateStr >= todayStr) {
        if (getMyEventStatus(ev) === 'unanswered') {
          unansweredCount++;
        }
      }
    });

    // 1. 予定リストの「未入力」フィルターボタン右上のバッジ（未入力件数を表示）
    const filterBadge = document.getElementById('unansweredCountBadge');
    if (filterBadge) {
      if (unansweredCount > 0) {
        filterBadge.textContent = unansweredCount;
        filterBadge.classList.remove('hidden');
      } else {
        filterBadge.textContent = '0';
        filterBadge.classList.add('hidden');
      }
    }

    // 2. スマホ用サブタブ「予定リスト」の未入力警告バッジ（丸囲み!）
    const subtabAlertBadge = document.getElementById('subtabListAlertBadge');
    if (subtabAlertBadge) {
      if (unansweredCount > 0) {
        subtabAlertBadge.classList.remove('hidden');
      } else {
        subtabAlertBadge.classList.add('hidden');
      }
    }

    // 3. ホーム画面のお知らせバナーおよび次回活動カードもリアルタイム同期更新
    if (typeof renderHomeNoticeArea === 'function') {
      try { renderHomeNoticeArea(); } catch (errNotice) {}
    }
    if (typeof renderHomeNextEvent === 'function') {
      try { renderHomeNextEvent(); } catch (errNext) {}
    }
  } catch (e) {
    console.error('Error updating unanswered badges:', e);
  }
}

/**
 * サブタブ切り替え（カレンダー / 予定リスト）
 */
function switchScheduleSubTab(tabName) {
  const calView = document.getElementById('scheduleCalendarView');
  const listView = document.getElementById('scheduleListView');
  const calTabBtn = document.getElementById('subtab-calendar');
  const listTabBtn = document.getElementById('subtab-list');

  if (tabName === 'calendar') {
    if (calView) calView.classList.add('active');
    if (listView) listView.classList.remove('active');
    if (calTabBtn) calTabBtn.classList.add('active');
    if (listTabBtn) listTabBtn.classList.remove('active');
    updateUnansweredBadges();
  } else {
    if (calView) calView.classList.remove('active');
    if (listView) listView.classList.add('active');
    if (calTabBtn) calTabBtn.classList.remove('active');
    if (listTabBtn) listTabBtn.classList.add('active');
    renderAgendaList();
  }
  if (typeof updateMobileHeaderHeight === 'function') {
    updateMobileHeaderHeight();
  }
}

/**
 * 予定リストの絞り込みフィルター切り替え
 */
function setScheduleFilter(filterType, btnEl) {
  window.scheduleCurrentFilter = filterType;
  const bar = btnEl ? btnEl.closest('.schedule-filter-bar') : document.querySelector('#tab-schedule .schedule-filter-bar');
  if (bar) {
    bar.querySelectorAll('.filter-pill-btn').forEach(el => el.classList.remove('active'));
  }
  if (btnEl) btnEl.classList.add('active');
  renderAgendaList();
}

/**
 * 予定タイトル先頭の「Benten 」プレフィックスを除去する
 */
function stripBentenPrefix(title) {
  return String(title || '').trim().replace(/^Benten[\s　]+/i, '').trim();
}

/**
 * Googleカレンダー保存用にタイトル先頭へ「Benten 」を付与する（重複付与防止）
 */
function ensureBentenCalendarTitle(title) {
  const clean = stripBentenPrefix(title);
  if (!clean) return '';
  return 'Benten ' + clean;
}

/**
 * 予定カテゴリの安全な判定ヘルパー
 */
function resolveEventCategory(ev) {
  if (!ev) return { category: 'その他', isMatch: false, opponent: '', catClass: 'other' };

  const rawTitle = stripBentenPrefix(ev.title);
  const rawEvOpp = stripBentenPrefix(ev.opponent);
  const titleUpper = rawTitle.toUpperCase();

  // 1. 公式戦（都リーグ、リーグ、公式戦、選手権、カップ等）
  if (titleUpper.includes('公式戦') || titleUpper.includes('都リーグ') || titleUpper.includes('リーグ') || titleUpper.includes('選手権') || titleUpper.includes('カップ') || titleUpper.includes('大会')) {
    const opp = rawEvOpp || rawTitle.replace(/(公式戦|都リーグ|区民大会|カップ|選手権|大会|リーグ|vs|VS|\/)/gi, '').trim();
    return { category: '公式戦', isMatch: true, opponent: opp, catClass: 'official' };
  }
  
  // 2. TRM・練習試合
  if (titleUpper.includes('TRM') || titleUpper.includes('練習試合') || titleUpper.includes(' VS ') || titleUpper.startsWith('VS ') || titleUpper.includes('VS')) {
    const opp = rawEvOpp || rawTitle.replace(/(TRM|練習試合|vs|VS|\/)/gi, '').trim();
    return { category: 'TRM', isMatch: true, opponent: opp, catClass: 'trm' };
  }
  
  // 3. TR・練習・トレーニング
  if (titleUpper === 'TR' || titleUpper.startsWith('TR ') || titleUpper.endsWith(' TR') || titleUpper.includes('トレーニング') || (titleUpper.includes('練習') && !titleUpper.includes('練習試合'))) {
    return { category: 'TR', isMatch: false, opponent: '', catClass: 'tr' };
  }
  
  // 4. その他（「イベント」区分は廃止し、すべて「その他」に統一）
  const fallbackCat = (ev.category && ev.category !== 'イベント') ? ev.category : 'その他';
  return { category: fallbackCat, isMatch: Boolean(ev.isMatch), opponent: rawEvOpp || '', catClass: 'other' };
}

/**
 * カレンダーマス表示用の時間とタイトル情報を分離して取得
 */
function getCalEventDisplayParts(ev, catInfo) {
  let timeStr = '';
  if (ev.timeRange && ev.timeRange !== '終日') {
    const match = String(ev.timeRange).match(/^(\d{1,2}:\d{2})/);
    if (match) {
      timeStr = match[1];
    }
  }

  let titleStr = '';
  if (catInfo.isMatch && catInfo.opponent) {
    titleStr = (catInfo.category ? catInfo.category + ' ' : '') + 'vs ' + catInfo.opponent;
  } else {
    titleStr = stripBentenPrefix(ev.title) || catInfo.category || '予定';
  }

  return { timeStr, titleStr };
}

/**
 * カレンダーマス表示用のサマリーテキストを生成
 * 例: "17:00 都リーグ vs sala", "19:00 TR"
 */
function formatCalEventSummary(ev, catInfo) {
  const parts = getCalEventDisplayParts(ev, catInfo);
  return (parts.timeStr ? parts.timeStr + ' ' : '') + parts.titleStr;
}

/**
 * 予定編集モーダルのゲスト候補datalist要素を名簿データで更新する
 * @param {Array<Object>} roster - 名簿部員一覧
 * @returns {void}
 */
function getScheduleRosterPool() {
  const seen = new Set();
  const merged = [];
  const pools = [
    window.scheduleRoster,
    window.adminMemberList,
    window.initialFullData && window.initialFullData.roster
  ];
  pools.forEach(list => {
    if (!Array.isArray(list)) return;
    list.forEach(m => {
      if (!m || !m.name) return;
      const key = m.memberId || m.id || String(m.email || '').trim().toLowerCase() || m.name;
      if (seen.has(key)) {
        const existing = merged.find(x => (x.memberId || x.id || String(x.email || '').trim().toLowerCase() || x.name) === key);
        if (existing && !existing.email && m.email) existing.email = String(m.email).trim();
        if (existing && !existing.avatarUrl && m.avatarUrl) existing.avatarUrl = m.avatarUrl;
        return;
      }
      seen.add(key);
      merged.push(Object.assign({}, m));
    });
  });
  return merged;
}

function resolveScheduleMemberByEmail(email) {
  const cleanLower = String(email || '').trim().toLowerCase();
  if (!cleanLower) return null;
  const pool = getScheduleRosterPool();
  return pool.find(m => m && m.email && String(m.email).trim().toLowerCase() === cleanLower) || null;
}

function getActiveGuestMembersForEvent() {
  const sourceList = (Array.isArray(window.scheduleRoster) && window.scheduleRoster.some(m => m && m.email))
    ? window.scheduleRoster
    : getScheduleRosterPool();
  return sourceList
    .filter(m => {
      if (!m) return false;
      const isSpecial = m.memberType === 'SPECIAL' || ['助っ人', 'OG', 'なし'].includes(m.name);
      const isPast = Boolean(m.isPast) || m.memberType === 'PAST' || m.role === 'OB';
      const isSuspended = Boolean(m.isSuspended) || m.memberType === 'SUSPENDED';
      const email = String(m.email || '').trim();
      return !isSpecial && !isPast && !isSuspended && email.includes('@');
    })
    .sort((a, b) => (Number(a.number) || 999) - (Number(b.number) || 999));
}

function parseGuestInputValue(rawVal) {
  const val = String(rawVal || '').trim();
  if (!val) return { name: '', email: '' };

  // 「名前 (email)」 / 「名前(email)」 / 「名前 <email>」 形式を抽出
  const bracketMatch = val.match(/^(.+?)\s*[(<（]\s*([^()\s<>（）]+@[^()\s<>（）]+)\s*[)>）]\s*$/);
  if (bracketMatch) {
    return {
      name: String(bracketMatch[1] || '').trim(),
      email: String(bracketMatch[2] || '').trim()
    };
  }

  const pool = getScheduleRosterPool();
  const lowerVal = val.toLowerCase();
  const normVal = val.replace(/[\s\u3000]+/g, '').toLowerCase();
  const member = pool.find(m => {
    const mEmail = String(m.email || '').trim().toLowerCase();
    const mName = String(m.name || '').trim();
    const mNormName = mName.replace(/[\s\u3000]+/g, '').toLowerCase();
    return (mEmail && mEmail === lowerVal) || (mName && (mName === val || mNormName === normVal));
  });

  if (member) {
    return {
      name: member.name || '',
      email: String(member.email || '').trim(),
      member: member
    };
  }

  if (val.includes('@')) {
    return { name: '', email: val };
  }
  return { name: val, email: '', notInRoster: true };
}

function mergeActiveMembersIntoEditGuests() {
  if (!Array.isArray(window.currentEditGuests)) {
    window.currentEditGuests = [];
  }
  const activeMembers = getActiveGuestMembersForEvent();
  activeMembers.forEach(m => {
    const cleanEm = String(m.email || '').trim();
    const lowerEm = cleanEm.toLowerCase();
    const existing = window.currentEditGuests.find(g => String(g.email || '').trim().toLowerCase() === lowerEm);
    if (!existing) {
      window.currentEditGuests.push({
        email: cleanEm,
        name: m.name || '',
        photoUrl: m.avatarUrl || '',
        status: 'UNKNOWN'
      });
    } else {
      if (!existing.name && m.name) existing.name = m.name;
      if (!existing.photoUrl && m.avatarUrl) existing.photoUrl = m.avatarUrl;
    }
  });
}

function updateScheduleMemberListOptions(roster) {
  if (!roster || !Array.isArray(roster)) return;
  window.scheduleRoster = roster;
  const dataList = document.getElementById('memberListOptions');
  if (dataList) {
    dataList.replaceChildren();
    roster.forEach(member => {
      if (member.email && String(member.email).includes('@')) {
        const opt = document.createElement('option');
        opt.value = member.name ? `${member.name} (${member.email})` : member.email;
        opt.textContent = member.email;
        dataList.appendChild(opt);
      }
    });
  }
}

/**
 * 予定画面の初期化
 */
function initScheduleView(events, initialRoster) {
  try {
    window.eventsData = Array.isArray(events) ? events : (window.eventsData || []);
    const now = new Date();
    window.calYear = now.getFullYear();
    window.calMonth = now.getMonth();
    window.selectedCalDate = formatDateStr(now.getFullYear(), now.getMonth() + 1, now.getDate());
    
    renderCalendar(window.calYear, window.calMonth);
    renderAgendaList();
    updateUnansweredBadges();

    // スケジュールタブ初期表示時の意図しないスクロールを最上部にリセット
    try {
      const scheduleTab = document.getElementById('tab-schedule');
      if (scheduleTab && scheduleTab.classList.contains('active')) {
        window.scrollTo(0, 0);
        if (document.documentElement) document.documentElement.scrollTop = 0;
        if (document.body) document.body.scrollTop = 0;
        const mainContent = document.querySelector('.main-content');
        if (mainContent) mainContent.scrollTop = 0;
      }
    } catch (e) {}
    
    const roster = initialRoster || window.scheduleRoster;
    if (roster && Array.isArray(roster) && roster.length > 0 && roster.some(m => m && m.email)) {
      // ⚡ 初期データに同封されている名簿（メールアドレス付き）を即座に利用
      updateScheduleMemberListOptions(roster);
    } else if (window.SupabaseService && typeof window.SupabaseService.getScheduleGuestDirectory === 'function') {
      if (roster && Array.isArray(roster) && roster.length > 0) {
        updateScheduleMemberListOptions(roster);
      }
      window.SupabaseService.getScheduleGuestDirectory()
        .then(r => { if (Array.isArray(r) && r.length > 0) updateScheduleMemberListOptions(r); })
        .catch(err => console.warn('getScheduleGuestDirectory warning:', err));
    } else if (window.SupabaseService && typeof window.SupabaseService.getMemberListForLogin === 'function') {
      window.SupabaseService.getMemberListForLogin()
        .then(r => updateScheduleMemberListOptions(r))
        .catch(err => console.warn('getMemberListForLogin warning:', err));
    }

  } catch (err) {
    console.error('initScheduleView Error:', err);
  }
}

/**
 * ページ読み込み完了時に即座にカレンダー枠と今後の予定リストを初期描画する
 * @returns {void}
 */
function setupScheduleOnReady() {
  try {
    const now = new Date();
    window.calYear = window.calYear || now.getFullYear();
    window.calMonth = (window.calMonth !== undefined) ? window.calMonth : now.getMonth();
    window.selectedCalDate = formatDateStr(window.calYear, window.calMonth + 1, now.getDate());
    renderCalendar(window.calYear, window.calMonth);
    renderAgendaList();
  } catch (err) {
    console.error('setupScheduleOnReady Error:', err);
  }
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupScheduleOnReady);
} else {
  setupScheduleOnReady();
}

/**
 * 今後の予定リスト（アジェンダ）を描画する
 * 直近の予定が先頭に来るよう昇順ソート
 */

/**
 * 予定リストやモーダルで表示するタイトルを生成
 * カテゴリタグ（バッジ）と同一の内容や重複するプレフィックスを排除し、
 * タイトルとして表示すべき内容がない場合は空文字を返す（タイトル非表示）
 */
function getDisplayTitle(ev, catInfo) {
  let displayTitle = stripBentenPrefix(ev && ev.title ? ev.title : '');
  if (!displayTitle || displayTitle === '予定') {
    return '';
  }

  const categoryName = (catInfo && catInfo.category ? String(catInfo.category) : '').trim();

  // プレフィックス候補（カッコ付き・なし両方）
  const prefixes = [
    '【TRM】', '【TR】', '【都リーグ】', '【公式戦】', '【練習試合】', '【練習】',
    'TRM', 'TR', '都リーグ', '公式戦', '練習試合', '練習'
  ];

  for (const p of prefixes) {
    if (displayTitle.toUpperCase().startsWith(p.toUpperCase())) {
      displayTitle = displayTitle.substring(p.length).replace(/^[:：\s\-\/]+/, '').trim();
      break;
    }
  }

  // 対戦相手がある試合の場合、vs Opponent を付与
  if (catInfo && catInfo.isMatch && catInfo.opponent) {
    const opp = String(catInfo.opponent).trim();
    if (displayTitle.toLowerCase().includes('vs')) {
      // 既にvsが含まれている
    } else if (displayTitle) {
      displayTitle = displayTitle + ' vs ' + opp;
    } else {
      displayTitle = 'vs ' + opp;
    }
  }

  // カテゴリタグ（バッジ）と完全に同義または空になった場合は重複するためタイトル非表示
  if (categoryName) {
    const normCategory = categoryName.toUpperCase();
    const normTitle = displayTitle.toUpperCase();
    if (!normTitle || normTitle === normCategory || normTitle === '【' + normCategory + '】') {
      return '';
    }
    // 同義語チェック（タグがTRでタイトルが「練習」など）
    if (normCategory === 'TR' && (normTitle === '練習' || normTitle === 'トレーニング')) {
      return '';
    }
    if (normCategory === 'TRM' && (normTitle === '練習試合' || normTitle === 'TRM')) {
      return '';
    }
    if (normCategory === '公式戦' && (normTitle === '都リーグ' || normTitle === '公式戦' || normTitle === 'リーグ戦')) {
      return '';
    }
  }

  if (!displayTitle || displayTitle === '予定') {
    return '';
  }
  return displayTitle;
}

/**
 * 今日以降の予定データ（アジェンダリスト）を生成し、未入力バッジとともに描画する
 * @returns {void}
 */
function renderAgendaList() {
  try {
    updateUnansweredBadges();
    const container = document.getElementById('scheduleAgendaList');
    if (!container) return;

    // カレンダーの予定データのみを使用
    const allItems = (window.eventsData && Array.isArray(window.eventsData)) ? [...window.eventsData] : [];

    // 今日以降の予定（今日を含む未来の予定）のみを抽出
    const now = new Date();
    const todayStr = formatDateStr(now.getFullYear(), now.getMonth() + 1, now.getDate());

    const futureItems = allItems.filter(ev => {
      if (!ev || !ev.date) return false;
      const evDateStr = normalizeDateStr(ev.date);
      return evDateStr >= todayStr;
    });

    // 直近の予定から順に昇順ソート（同日は開始時刻の早い順）
    futureItems.sort((a, b) => {
      if (typeof window.compareEventsAsc === 'function') {
        return window.compareEventsAsc(a, b);
      }
      const strA = normalizeDateStr(a.date);
      const strB = normalizeDateStr(b.date);
      if (!strA) return 1;
      if (!strB) return -1;
      return strA.localeCompare(strB);
    });

    // フィルター適用
    const currentFilter = window.scheduleCurrentFilter || 'all';
    const filteredItems = futureItems.filter(ev => {
      const status = getMyEventStatus(ev);
      if (currentFilter === 'unanswered') return status === 'unanswered';
      if (currentFilter === 'yes') return status === 'yes';
      if (currentFilter === 'no') return status === 'no';
      if (currentFilter === 'maybe') return status === 'maybe';
      return true; // 'all'
    });

    if (filteredItems.length === 0) {
      let emptyMsg = '該当する予定はありません';
      if (currentFilter === 'unanswered') emptyMsg = '未入力の予定はありません';
      else if (currentFilter === 'yes') emptyMsg = '出席予定はありません';
      else if (currentFilter === 'no') emptyMsg = '欠席予定はありません';
      else if (currentFilter === 'maybe') emptyMsg = '未定の予定はありません';

      container.replaceChildren();
      const tplEmpty = document.getElementById('tpl-schedule-empty');
      if (tplEmpty) {
        const clone = tplEmpty.content.cloneNode(true);
        const msgEl = clone.querySelector('.schedule-empty-msg');
        if (msgEl) msgEl.textContent = emptyMsg;
        container.appendChild(clone);
      } else {
        container.textContent = emptyMsg;
      }
      return;
    }

    container.replaceChildren();
    filteredItems.forEach(ev => {
      try {
        const cardNode = createScheduleAgendaCardElement(ev, { showAttendanceButtons: true });
        container.appendChild(cardNode);
      } catch (cardErr) {
        console.error('Error rendering schedule card:', cardErr);
      }
    });
  } catch (err) {
    console.error('renderAgendaList Error:', err);
  }
}

/**
 * 予定データから共通のアジェンダカードDOMを生成（他画面でも再利用可能）
 * @param {Object} ev - イベントオブジェクト
 * @param {Object} [options] - オプション（showAttendanceButtons: boolean）
 * @returns {HTMLElement|DocumentFragment}
 */
function createScheduleAgendaCardElement(ev, options = {}) {
  const tpl = document.getElementById('tpl-schedule-card');
  if (!tpl) return document.createElement('div');

  const catInfo = resolveEventCategory(ev);
  const myStatus = getMyEventStatus(ev); // 'unanswered' | 'yes' | 'no' | 'maybe'

  const clone = tpl.content.cloneNode(true);
  const cardEl = clone.querySelector('.schedule-agenda-card');
  
  // 出欠ステータスに応じたカラーリング
  if (cardEl) {
    cardEl.classList.add('card-' + myStatus);
    cardEl.onclick = () => openEventDetailModal(ev);
  }

  // カテゴリバッジ
  const badgeEl = clone.querySelector('.schedule-agenda-badge');
  if (badgeEl) {
    badgeEl.textContent = catInfo.category;
    badgeEl.className = 'schedule-agenda-badge category-badge badge-' + (catInfo.catClass || 'other');
  }

  // 日付（曜日付き）
  const dateEl = clone.querySelector('.schedule-agenda-date');
  if (dateEl) dateEl.textContent = formatDisplayDateWithDay(ev.date);

  // タイトル
  const titleEl = clone.querySelector('.schedule-agenda-title');
  if (titleEl) {
    const finalTitle = getDisplayTitle(ev, catInfo);
    titleEl.textContent = finalTitle || '';
    titleEl.classList.toggle('hidden', !finalTitle);
  }

  // 時間
  const timeEl = clone.querySelector('.schedule-agenda-time');
  if (timeEl) {
    timeEl.textContent = (ev.timeRange && ev.timeRange !== '終日') ? ev.timeRange : '終日';
  }

  // 場所（カード一覧・ホームは施設名のみ表示）
  const locRow = clone.querySelector('.loc-row');
  const locText = clone.querySelector('.schedule-agenda-loc');
  if (locRow && locText) {
    const venueName = (typeof parseLocationDisplayParts === 'function')
      ? parseLocationDisplayParts(ev.location).name
      : String(ev.location || '').trim();
    if (venueName) {
      locRow.classList.remove('hidden');
      locText.textContent = venueName;
    } else {
      locRow.classList.add('hidden');
    }
  }

  // 出欠ボタンの表示制御
  const footerEl = clone.querySelector('.schedule-agenda-footer');
  if (options && options.showAttendanceButtons === false) {
    if (footerEl) footerEl.remove();
  } else {
    const countTextEl = clone.querySelector('.schedule-agenda-count-text');
    if (countTextEl) {
      const details = ev.attendeesDetail || {};
      const yesCount = Array.isArray(details.yes)
        ? details.yes.length
        : (ev.calendarAttended ? String(ev.calendarAttended).split(',').map(s => s.trim()).filter(Boolean).length : 0);
      const noCount = Array.isArray(details.no) ? details.no.length : 0;
      const maybeCount = Array.isArray(details.maybe) ? details.maybe.length : 0;
      const unansweredCount = Array.isArray(details.unanswered) ? details.unanswered.length : 0;
      countTextEl.replaceChildren();

      const addCountItem = (label, num) => {
        const span = document.createElement('span');
        span.className = 'schedule-agenda-count-item';
        span.appendChild(document.createTextNode(label + ' '));
        const strong = document.createElement('strong');
        strong.className = 'schedule-agenda-count';
        strong.textContent = String(num);
        span.appendChild(strong);
        countTextEl.appendChild(span);
      };
      addCountItem('出席', yesCount);
      addCountItem('欠席', noCount);
      addCountItem('未定', maybeCount);
      addCountItem('未入力', unansweredCount);
    }

    // 出欠ボタン（インライン）のアクティブ化＆クリックイベント
    const yesBtn = clone.querySelector('.btn-inline-yes');
    const noBtn = clone.querySelector('.btn-inline-no');
    const maybeBtn = clone.querySelector('.btn-inline-maybe');

    if (myStatus === 'yes' && yesBtn) yesBtn.classList.add('active');
    if (myStatus === 'no' && noBtn) noBtn.classList.add('active');
    if (myStatus === 'maybe' && maybeBtn) maybeBtn.classList.add('active');

    if (yesBtn) {
      yesBtn.onclick = (e) => {
        e.stopPropagation();
        setMyAttendance(ev, 'yes');
      };
    }
    if (noBtn) {
      noBtn.onclick = (e) => {
        e.stopPropagation();
        setMyAttendance(ev, 'no');
      };
    }
    if (maybeBtn) {
      maybeBtn.onclick = (e) => {
        e.stopPropagation();
        setMyAttendance(ev, 'maybe');
      };
    }
  }

  return clone;
}

window.createScheduleAgendaCardElement = createScheduleAgendaCardElement;

/**
 * 月間カレンダーを描画する
 * 
 * @param {number} year - 表示する年 (例: 2026)
 * @param {number} month - 表示する月 (0-11)
 */
function renderCalendar(year, month) {
  try {
    const monthTitle = document.getElementById('calMonthTitle');
    const grid = document.getElementById('calGrid');
    if (!monthTitle || !grid) return;

    monthTitle.textContent = year + '年 ' + (month + 1) + '月';
    grid.innerHTML = '';

    const today = new Date();
    const todayStr = formatDateStr(today.getFullYear(), today.getMonth() + 1, today.getDate());

    // 月初日の曜日 (0: 日曜, 1: 月曜, ..., 6: 土曜)
    const firstDayOfWeek = new Date(year, month, 1).getDay();
    // 当月の日数
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // 前月の日数
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    // 1. 前月の日付埋め
    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      const dayNum = daysInPrevMonth - i;
      const prevMonthDate = new Date(year, month - 1, dayNum);
      const dateStr = formatDateStr(prevMonthDate.getFullYear(), prevMonthDate.getMonth() + 1, dayNum);
      
      grid.appendChild(createDayCell(dayNum, dateStr, true, prevMonthDate.getDay()));
    }

    // 2. 当月の日付
    for (let d = 1; d <= daysInMonth; d++) {
      const curDate = new Date(year, month, d);
      const dateStr = formatDateStr(year, month + 1, d);
      const isToday = (dateStr === todayStr);

      grid.appendChild(createDayCell(d, dateStr, false, curDate.getDay(), isToday));
    }

    // 3. 次月の日付埋め
    const totalCells = firstDayOfWeek + daysInMonth;
    const remainingCells = (7 - (totalCells % 7)) % 7;
    for (let d = 1; d <= remainingCells; d++) {
      const nextMonthDate = new Date(year, month + 1, d);
      const dateStr = formatDateStr(nextMonthDate.getFullYear(), nextMonthDate.getMonth() + 1, d);

      grid.appendChild(createDayCell(d, dateStr, true, nextMonthDate.getDay()));
    }
  } catch (err) {
    console.error('renderCalendar Error:', err);
  }
}

/**
 * 1日分のカレンダーマス（セル）を生成（Googleカレンダー風のテキストリスト表示）
 */
function createDayCell(dayNum, dateStr, isOtherMonth, dayOfWeek, isToday = false) {
  const cell = document.createElement('div');
  cell.className = 'cal-day-cell';
  
  if (isOtherMonth) cell.classList.add('other-month');
  if (isToday) cell.classList.add('today');
  if (dayOfWeek === 0) cell.classList.add('sun');
  if (dayOfWeek === 6) cell.classList.add('sat');
  if (window.selectedCalDate === dateStr) cell.classList.add('selected');

  // 日付数字
  const numSpan = document.createElement('span');
  numSpan.className = 'cal-day-num';
  numSpan.textContent = dayNum;
  cell.appendChild(numSpan);

  // その日のイベント（試合・練習）を抽出してテキストリスト表示
  const dayEvents = getEventsForDate(dateStr);
  if (dayEvents.length > 0) {
    const listContainer = document.createElement('div');
    listContainer.className = 'cal-events-list';

    dayEvents.forEach(ev => {
      const catInfo = resolveEventCategory(ev);
      const myStatus = getMyEventStatus(ev); // 'unanswered' | 'yes' | 'no' | 'maybe'

      const itemEl = document.createElement('div');
      itemEl.className = 'cal-event-item status-' + myStatus;

      const { titleStr } = getCalEventDisplayParts(ev, catInfo);

      const titleEl = document.createElement('span');
      titleEl.className = 'cal-event-title';
      titleEl.textContent = titleStr;
      itemEl.appendChild(titleEl);

      // 📌 既存予定アイテムをクリックしたときは、その予定の詳細・編集モーダルを開く
      itemEl.onclick = (e) => {
        if (e) e.stopPropagation();
        openEventDetailModal(ev);
      };

      listContainer.appendChild(itemEl);
    });

    cell.appendChild(listContainer);
  }

  // 📌 カレンダーの空白部分・日付数字:
  // 1タップ目は対象日付に選択カーソル（.selected）を合わせるのみ
  // 既に選択中のセルを再タップ（2タップ目）した場合に新規予定追加モーダルを開く
  cell.onclick = () => {
    const isAlreadySelected = (window.selectedCalDate === dateStr) && cell.classList.contains('selected');
    if (isAlreadySelected) {
      openNewEventModal(dateStr);
      return;
    }
    window.selectedCalDate = dateStr;
    document.querySelectorAll('.cal-day-cell').forEach(el => el.classList.remove('selected'));
    cell.classList.add('selected');
  };

  return cell;
}

/**
 * 日付（"YYYY/MM/DD"）に一致するイベント一覧を取得
 */
function getEventsForDate(dateStr) {
  try {
    const normalizedTarget = normalizeDateStr(dateStr);
    const events = [];

    // カレンダーから取得した予定のみを抽出
    if (window.eventsData && Array.isArray(window.eventsData)) {
      window.eventsData.forEach(e => {
        if (e && e.date && normalizeDateStr(e.date) === normalizedTarget) {
          events.push(e);
        }
      });
    }
    
    if (typeof window.compareEventsAsc === 'function') {
      events.sort(window.compareEventsAsc);
    }

    return events;
  } catch (err) {
    console.error('getEventsForDate Error:', err);
    return [];
  }
}

/**
 * 予定の詳細モーダルを開く
 * 
 * @param {Object} ev - カレンダーイベントオブジェクト
 */
function openEventDetailModal(ev) {
  if (!ev) return;
  window.currentViewingEvent = ev; // 編集・複製用に保持

  try {
    const catInfo = resolveEventCategory(ev);

    // カテゴリバッジ（色分けクラス適用）
    const catBadge = document.getElementById('edmCategoryBadge');
    if (catBadge) {
      catBadge.textContent = catInfo.category;
      catBadge.className = 'category-badge badge-' + catInfo.catClass;
    }

    // タイトル / 対戦相手の重複排除
      const titleEl = document.getElementById('edmTitle');
      if (titleEl) {
        const finalTitle = getDisplayTitle(ev, catInfo);
        titleEl.textContent = finalTitle || '';
        titleEl.classList.toggle('hidden', !finalTitle);
      }

      // 日付（曜日付き）
    const dateEl = document.getElementById('edmDate');
    if (dateEl) {
      dateEl.textContent = formatDisplayDateWithDay(ev.date);
    }

    // 時間
    const timeEl = document.getElementById('edmTime');
    if (timeEl) {
      timeEl.textContent = ev.timeRange || '終日';
    }

    // 場所 (Google Map連携・施設名＋住所の2段構え)
    const locRow = document.getElementById('edmLocationRow');
    const locText = document.getElementById('edmLocationText');
    const locAddr = document.getElementById('edmLocationAddress');
    const mapLink = document.getElementById('edmMapLink');
    if (locRow && locText && mapLink) {
      const parts = (typeof parseLocationDisplayParts === 'function')
        ? parseLocationDisplayParts(ev.location)
        : { name: String(ev.location || '').trim(), address: '', full: String(ev.location || '').trim() };
      if (parts.full) {
        locRow.classList.remove('hidden');
        locText.textContent = parts.name || parts.full;
        locText.classList.remove('is-empty');
        if (locAddr) {
          if (parts.address) {
            locAddr.textContent = parts.address;
            locAddr.classList.remove('hidden');
          } else {
            locAddr.textContent = '';
            locAddr.classList.add('hidden');
          }
        }
        mapLink.href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(parts.full);
        mapLink.classList.remove('hidden');
      } else {
        locRow.classList.remove('hidden');
        locText.textContent = '未設定';
        locText.classList.add('is-empty');
        if (locAddr) {
          locAddr.textContent = '';
          locAddr.classList.add('hidden');
        }
        mapLink.classList.add('hidden');
      }
    }

    // 説明（場所と同様、未入力時も「未設定」として常時表示）
    const descRow = document.getElementById('edmDescriptionRow');
    const descText = document.getElementById('edmDescriptionText');
    if (descRow && descText) {
      const cleanedDesc = cleanDescriptionText(ev.description);
      descRow.classList.remove('hidden');
      if (cleanedDesc) {
        descText.textContent = cleanedDesc;
        descText.classList.remove('is-empty');
      } else {
        descText.textContent = '未設定';
        descText.classList.add('is-empty');
      }
    }

    // 出欠状況
    const attendedStr = String(ev.calendarAttended || '');
    const details = ev.attendeesDetail || {
      yes: attendedStr ? attendedStr.split(',').map(s => s.trim()).filter(Boolean) : [],
      no: [],
      maybe: []
    };

    const yesCount = document.getElementById('edmYesCount');
    const yesNames = document.getElementById('edmYesNames');
    const noCount = document.getElementById('edmNoCount');
    const noNames = document.getElementById('edmNoNames');
    const maybeCount = document.getElementById('edmMaybeCount');
    const maybeNames = document.getElementById('edmMaybeNames');
    const unansweredCount = document.getElementById('edmUnansweredCount');
    const unansweredNames = document.getElementById('edmUnansweredNames');

    if (yesCount && yesNames) {
      const yList = Array.isArray(details.yes) ? details.yes : [];
      yesCount.textContent = yList.length;
      yesNames.textContent = yList.length > 0 ? yList.join(', ') : 'なし';
    }
    if (noCount && noNames) {
      const nList = Array.isArray(details.no) ? details.no : [];
      noCount.textContent = nList.length;
      noNames.textContent = nList.length > 0 ? nList.join(', ') : 'なし';
    }
    if (maybeCount && maybeNames) {
      const mList = Array.isArray(details.maybe) ? details.maybe : [];
      maybeCount.textContent = mList.length;
      maybeNames.textContent = mList.length > 0 ? mList.join(', ') : 'なし';
    }
    if (unansweredCount && unansweredNames) {
      const uList = Array.isArray(details.unanswered) ? details.unanswered : [];
      unansweredCount.textContent = uList.length;
      unansweredNames.textContent = uList.length > 0 ? uList.join(', ') : 'なし';
    }

    // ⚡ モーダル内の「あなたの出欠」ボタン状態をセット
    const myStatus = getMyEventStatus(ev);
    const yesBtn = document.getElementById('edmMockYesBtn');
    const noBtn = document.getElementById('edmMockNoBtn');
    const maybeBtn = document.getElementById('edmMockMaybeBtn');
    if (yesBtn) {
      yesBtn.classList.remove('active');
      if (myStatus === 'yes') yesBtn.classList.add('active');
    }
    if (noBtn) {
      noBtn.classList.remove('active');
      if (myStatus === 'no') noBtn.classList.add('active');
    }
    if (maybeBtn) {
      maybeBtn.classList.remove('active');
      if (myStatus === 'maybe') maybeBtn.classList.add('active');
    }

    // 備品持参状況を描画
    renderModalEquipmentStatus(ev);

    // 活動記録の連携状況を描画
    renderModalBulletinStatus(ev);

    // モーダルを表示
    const overlay = document.getElementById('eventDetailModalOverlay');
    if (overlay) {
      overlay.classList.add('active');
      const bodyEl = overlay.querySelector('.modal-body');
      if (bodyEl) bodyEl.scrollTop = 0;
      if (typeof lockBodyScroll === 'function') lockBodyScroll();
      else document.body.classList.add('no-scroll');
    }
  } catch (modalErr) {
    console.error('Error opening event detail modal:', modalErr);
  }
}

/**
 * 予定詳細モーダル内の備品持参状況を描画
 * @param {Object} ev
 */
function renderModalEquipmentStatus(ev) {
  const rowEl = document.getElementById('edmEquipmentRow');
  const contentEl = document.getElementById('edmEquipmentContent');
  if (!rowEl || !contentEl) return;

  if (!ev) {
    rowEl.classList.add('hidden');
    return;
  }

  // 区分が「その他」等の場合は備品欄を表示しない
  const catInfo = (typeof resolveEventCategory === 'function')
    ? resolveEventCategory(ev)
    : { category: (ev.category && ev.category !== 'イベント') ? ev.category : 'その他' };
  if (catInfo.category !== '公式戦' && catInfo.category !== 'TRM' && catInfo.category !== 'TR') {
    rowEl.classList.add('hidden');
    contentEl.replaceChildren();
    return;
  }

  const upcoming = (window.equipmentState && window.equipmentState.upcomingEquipment && window.equipmentState.upcomingEquipment.length > 0)
    ? window.equipmentState.upcomingEquipment
    : (window.initialFullData && window.initialFullData.equipmentData && window.initialFullData.equipmentData.upcomingEquipment ? window.initialFullData.equipmentData.upcomingEquipment : []);

  const cleanEvId = String(ev.id || '').split('@')[0];
  const evDateStr = String(ev.date || '').replace(/-/g, '/');
  const evEq = (cleanEvId
    ? upcoming.find(item => item && String(item.eventId || '').split('@')[0] === cleanEvId)
    : null)
    || upcoming.find(item => {
      if (!item) return false;
      const cleanItemId = String(item.eventId || '').split('@')[0];
      if (cleanEvId && cleanItemId) return false;
      const itemDateStr = String(item.eventDate || '').replace(/-/g, '/');
      return Boolean(evDateStr && itemDateStr && evDateStr === itemDateStr && (!item.eventCategory || item.eventCategory === catInfo.category));
    });

  if (!evEq || !evEq.equipmentStatus || evEq.equipmentStatus.length === 0) {
    rowEl.classList.add('hidden');
    return;
  }

  rowEl.classList.remove('hidden');
  contentEl.replaceChildren();

  const chipsContainer = document.createElement('div');
  chipsContainer.className = 'edm-equipment-chips-container';

  // 備品項目の統合と整理（ボールはチーム所有・個人所有を合算して「ボール: X球」に統一）
  const displayStatusList = [];
  let combinedBallStatus = null;

  (evEq.equipmentStatus || []).forEach(st => {
    const isBall = st.code === 'BALL_TEAM' || st.code === 'BALL_PERSONAL' || (st.ruleType === 'COUNT' && String(st.name || '').includes('ボール'));
    if (isBall) {
      if (!combinedBallStatus) {
        combinedBallStatus = {
          code: 'BALL_TEAM',
          name: 'ボール',
          ruleType: 'COUNT',
          count: st.count || 0,
          isAlert: !!st.isAlert,
          alertLevel: st.alertLevel || 'NONE',
          isResolved: !!st.isResolved,
          assignedMemberId: st.assignedMemberId || null,
          assignedMemberName: st.assignedMemberName || null
        };
      } else {
        if (st.code === 'BALL_PERSONAL' && combinedBallStatus.count === 0) {
          combinedBallStatus.count += (st.count || 0);
        } else if (st.code !== 'BALL_PERSONAL') {
          combinedBallStatus.count = Math.max(combinedBallStatus.count, st.count || 0);
        }
        if (st.isResolved) {
          combinedBallStatus.isResolved = true;
          if (st.assignedMemberName) combinedBallStatus.assignedMemberName = st.assignedMemberName;
        }
        if (st.isAlert && !combinedBallStatus.isResolved) {
          combinedBallStatus.isAlert = true;
          if (st.alertLevel === 'RED') combinedBallStatus.alertLevel = 'RED';
        }
      }
    } else {
      displayStatusList.push(st);
    }
  });

  if (combinedBallStatus) {
    displayStatusList.unshift(combinedBallStatus);
  }

  displayStatusList.forEach(st => {
    const chip = document.createElement('div');

    let chipClass = 'edm-gear-chip';
    if (st.isResolved) {
      chipClass += ' gear-resolved';
    } else if (st.isAlert) {
      chipClass += (st.alertLevel === 'RED' ? ' gear-alert-red' : ' gear-alert-yellow');
    } else {
      chipClass += ' gear-normal';
    }
    chip.className = chipClass;

    const labelSpan = document.createElement('span');
    labelSpan.className = 'gear-chip-title';
    labelSpan.textContent = st.name + ': ';
    chip.appendChild(labelSpan);

    const valSpan = document.createElement('span');
    valSpan.className = 'gear-chip-holder';

    if (st.ruleType === 'COUNT') {
      if (st.isResolved) {
        const proxyText = (st.assignedMemberName && st.assignedMemberName !== '代理' && st.assignedMemberName !== '代理指定済')
          ? `代理: ${st.assignedMemberName}`
          : '代理';
        valSpan.textContent = `${st.count}球 (${proxyText})`;
      } else {
        valSpan.textContent = `${st.count}球` + (st.isAlert ? ' (要持参)' : '');
      }
    } else {
      if (st.isResolved) {
        const proxyText = (st.assignedMemberName && st.assignedMemberName !== '代理' && st.assignedMemberName !== '代理指定済')
          ? `代理: ${st.assignedMemberName}`
          : '代理';
        valSpan.textContent = proxyText;
      } else if (st.assignedMemberName && st.assignedMemberName !== '不在') {
        valSpan.textContent = st.assignedMemberName + (st.isManual ? '（手動）' : '');
      } else {
        valSpan.textContent = '不在';
      }
    }
    chip.appendChild(valSpan);

    // 不在アラートかつ未解決の場合は「解決」ボタンを表示
    if (st.isAlert && !st.isResolved) {
      const resolveBtn = document.createElement('button');
      resolveBtn.type = 'button';
      resolveBtn.className = 'btn-edm-resolve';
      resolveBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size: 12px; line-height: 1;">task_alt</span><span>解決</span>';
      resolveBtn.title = `${st.name}の持参を「代理」として解決`;
      resolveBtn.onclick = function(e) {
        e.stopPropagation();
        if (typeof openEquipmentResolveModal === 'function') {
          openEquipmentResolveModal(evEq.eventId, evEq.eventDate, st.code, st.name, evEq.eventTitle || (evEq.eventDate + ' ' + evEq.eventCategory), resolveBtn);
        }
      };
      chip.appendChild(resolveBtn);
    }

    // ボール（COUNT）以外は手動で担当を変更できる「変更」ボタンを表示
    if (st.ruleType !== 'COUNT') {
      const changeBtn = document.createElement('button');
      changeBtn.type = 'button';
      changeBtn.className = 'btn-edm-change';
      changeBtn.innerHTML = '<span class="material-symbols-outlined">edit</span><span>変更</span>';
      changeBtn.title = `${st.name}の担当を手動で変更`;
      changeBtn.onclick = function(e) {
        e.stopPropagation();
        openEquipmentDutyAssignModal(ev, evEq, st);
      };
      chip.appendChild(changeBtn);
    }

    chipsContainer.appendChild(chip);
  });

  contentEl.appendChild(chipsContainer);
}

let _currentDutyAssignContext = null;

function setEquipmentDutyAssignStatus(msg, type) {
  const el = document.getElementById('edmDutyAssignStatus');
  if (!el) return;
  if (!msg) {
    el.textContent = '';
    el.className = 'form-status-msg hidden';
    return;
  }
  el.textContent = msg;
  el.className = 'form-status-msg ' + (type === 'error' ? 'is-error' : 'is-success');
}

function clearEquipmentDutyAssignStatus() {
  setEquipmentDutyAssignStatus('', '');
}

function getDutyMemberAttendanceStatus(ev, member) {
  if (!ev || !member) return 'unknown';
  const details = ev.attendeesDetail || {};
  const email = String(member.email || '').trim().toLowerCase();
  const normName = String(member.name || '').replace(/[\s\u3000]+/g, '').trim().toLowerCase();
  const matchList = (emails, names) => {
    if (email && Array.isArray(emails) && emails.some(e => String(e || '').trim().toLowerCase() === email)) return true;
    if (normName && Array.isArray(names) && names.some(n => String(n || '').replace(/[\s\u3000]+/g, '').trim().toLowerCase() === normName)) return true;
    return false;
  };
  if (matchList(details.yesEmails, details.yes)) return 'yes';
  if (matchList(details.noEmails, details.no)) return 'no';
  if (matchList(details.maybeEmails, details.maybe)) return 'maybe';
  return 'unknown';
}

function openEquipmentDutyAssignModal(ev, evEq, st) {
  const overlay = document.getElementById('equipmentDutyAssignModalOverlay');
  const evLabelEl = document.getElementById('edmDutyAssignEventLabel');
  const itemNameEl = document.getElementById('edmDutyAssignItemName');
  const holderEl = document.getElementById('edmDutyAssignCurrentHolder');
  const sel = document.getElementById('edmDutyAssignMemberSelect');
  const resetBtn = document.getElementById('edmDutyResetAutoBtn');
  const saveBtn = document.getElementById('edmDutySaveBtn');
  if (!overlay || !sel || !evEq || !st) return;

  _currentDutyAssignContext = { ev, evEq, st };

  const formattedDate = (typeof formatDisplayDateWithDay === 'function')
    ? formatDisplayDateWithDay(evEq.eventDate)
    : evEq.eventDate;
  const evName = evEq.eventTitle || evEq.eventCategory || '活動';
  if (evLabelEl) evLabelEl.textContent = `${formattedDate} ${evName}`.trim();
  if (itemNameEl) itemNameEl.textContent = st.name || '';
  if (holderEl) {
    let curLabel = st.assignedMemberName || '不在';
    if (st.isResolved) curLabel = st.assignedMemberName && st.assignedMemberName !== '代理' ? `代理: ${st.assignedMemberName}` : '代理';
    else if (st.isManual) curLabel = `${curLabel}（手動変更中）`;
    holderEl.textContent = `現在の担当: ${curLabel}`;
  }

  if (resetBtn) {
    const canReset = Boolean(st.isManual || st.isResolved);
    resetBtn.classList.toggle('hidden', !canReset);
    resetBtn.disabled = false;
  }
  if (saveBtn) {
    saveBtn.disabled = false;
    saveBtn.textContent = '変更を保存';
  }
  clearEquipmentDutyAssignStatus();

  const ctx = (window.SupabaseService && typeof window.SupabaseService.getEquipmentDutyContext === 'function')
    ? window.SupabaseService.getEquipmentDutyContext()
    : { rawItems: [] };
  const slotCodesSet = new Set(Array.isArray(st.slotCodes) && st.slotCodes.length > 0 ? st.slotCodes : [st.code]);
  const holderMemberIds = new Set(
    (ctx.rawItems || [])
      .filter(it => it && slotCodesSet.has(it.equipment_code) && it.member_id)
      .map(it => it.member_id)
  );

  const holderPool = getScheduleRosterPool()
    .filter(m => {
      if (!m || !m.name) return false;
      const mId = m.memberId || m.id || '';
      if (!mId || !holderMemberIds.has(mId)) return false;
      if (m.isPast || m.memberType === 'PAST' || m.memberType === 'SPECIAL' || m.isSuspended) return false;
      return true;
    })
    .slice()
    .sort((a, b) => {
      const nA = (a.number != null && a.number !== '' && Number(a.number) !== 999 && !isNaN(Number(a.number))) ? Number(a.number) : 9999;
      const nB = (b.number != null && b.number !== '' && Number(b.number) !== 999 && !isNaN(Number(b.number))) ? Number(b.number) : 9999;
      if (nA !== nB) return nA - nB;
      return String(a.memberId || a.id).localeCompare(String(b.memberId || b.id));
    });

  const groups = {
    holderYes: [],
    holderOther: []
  };
  const attLabelMap = { yes: '出席', no: '欠席', maybe: '未定', unknown: '未回答' };

  holderPool.forEach(m => {
    const mId = m.memberId || m.id;
    const att = getDutyMemberAttendanceStatus(ev, m);
    const numPrefix = (m.number != null && m.number !== '' && Number(m.number) !== 999 && !isNaN(Number(m.number))) ? `#${m.number} ` : '';
    const optionLabel = att === 'yes'
      ? `${numPrefix}${m.name}`
      : `${numPrefix}${m.name}（${attLabelMap[att] || '未回答'}）`;
    const entry = { memberId: mId, label: optionLabel };
    if (att === 'yes') groups.holderYes.push(entry);
    else groups.holderOther.push(entry);
  });

  sel.replaceChildren();
  const hasHolders = groups.holderYes.length > 0 || groups.holderOther.length > 0;
  const placeholderOpt = document.createElement('option');
  placeholderOpt.value = '';
  placeholderOpt.textContent = hasHolders ? '担当者を選択してください...' : '保管者が登録されていません';
  sel.appendChild(placeholderOpt);

  const appendGroup = (groupTitle, items) => {
    if (!items || items.length === 0) return;
    const grp = document.createElement('optgroup');
    grp.label = groupTitle;
    items.forEach(item => {
      const opt = document.createElement('option');
      opt.value = item.memberId;
      opt.textContent = item.label;
      grp.appendChild(opt);
    });
    sel.appendChild(grp);
  };

  appendGroup('出席中の保管者', groups.holderYes);
  appendGroup('その他の保管者', groups.holderOther);

  if (saveBtn) {
    saveBtn.disabled = !hasHolders;
  }

  if (st.assignedMemberId && st.assignedMemberId !== '代理' && holderMemberIds.has(st.assignedMemberId)) {
    sel.value = st.assignedMemberId;
  } else {
    sel.value = '';
  }

  const detailOverlay = document.getElementById('eventDetailModalOverlay');
  if (detailOverlay) detailOverlay.classList.add('is-submodal-open');
  overlay.classList.add('active');
}

function closeEquipmentDutyAssignModal(e) {
  const overlay = document.getElementById('equipmentDutyAssignModalOverlay');
  if (!overlay) return;
  if (e && e.target !== overlay && !e.target.closest('.modal-close') && !e.target.closest('.btn-cancel-action')) {
    return;
  }
  if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
  overlay.classList.remove('active');
  const detailOverlay = document.getElementById('eventDetailModalOverlay');
  if (detailOverlay) detailOverlay.classList.remove('is-submodal-open');
  _currentDutyAssignContext = null;
}

async function executeEquipmentDutyChange(assignedMemberId) {
  if (!_currentDutyAssignContext || !window.SupabaseService || typeof window.SupabaseService.updateEventEquipmentDuty !== 'function') {
    return;
  }
  const { evEq, st } = _currentDutyAssignContext;
  const saveBtn = document.getElementById('edmDutySaveBtn');
  const resetBtn = document.getElementById('edmDutyResetAutoBtn');
  const isReset = assignedMemberId === '__AUTO__';

  if (saveBtn) {
    saveBtn.disabled = true;
    if (!isReset) saveBtn.textContent = '保存中...';
  }
  if (resetBtn) {
    resetBtn.disabled = true;
  }
  clearEquipmentDutyAssignStatus();

  try {
    const res = await window.SupabaseService.updateEventEquipmentDuty({
      eventId: evEq.eventId,
      eventDate: evEq.eventDate,
      itemCode: st.code,
      slotCodes: st.slotCodes,
      slotKey: st.slotKey,
      assignedMemberId
    });

    if (!res || !res.success) {
      setEquipmentDutyAssignStatus((res && res.error) || '備品担当の変更に失敗しました。', 'error');
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = '変更を保存';
      }
      if (resetBtn) resetBtn.disabled = false;
      return;
    }

    if (typeof window.updateScheduleModalEquipmentStatus === 'function') {
      window.updateScheduleModalEquipmentStatus();
    }
    if (typeof window.updateHomeEquipmentNotice === 'function') {
      window.updateHomeEquipmentNotice();
    }
    if (typeof refreshEquipmentData === 'function') {
      refreshEquipmentData(true, true);
    }
    closeEquipmentDutyAssignModal();
  } catch (err) {
    console.error('updateEventEquipmentDuty error:', err);
    const msg = (typeof getSafeErrorMessage === 'function')
      ? getSafeErrorMessage(err, '備品担当の変更に失敗しました。しばらく経ってから再度お試しください。')
      : '備品担当の変更に失敗しました。';
    setEquipmentDutyAssignStatus(msg, 'error');
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = '変更を保存';
    }
    if (resetBtn) resetBtn.disabled = false;
  }
}

function submitEquipmentDutyAssignForm(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  const sel = document.getElementById('edmDutyAssignMemberSelect');
  const val = sel ? String(sel.value || '').trim() : '';
  if (!val) {
    setEquipmentDutyAssignStatus('新しい担当者を選択してください。', 'error');
    return;
  }
  executeEquipmentDutyChange(val);
}

function resetEquipmentDutyToAuto() {
  executeEquipmentDutyChange('__AUTO__');
}

window.openEquipmentDutyAssignModal = openEquipmentDutyAssignModal;
window.closeEquipmentDutyAssignModal = closeEquipmentDutyAssignModal;
window.submitEquipmentDutyAssignForm = submitEquipmentDutyAssignForm;
window.resetEquipmentDutyToAuto = resetEquipmentDutyToAuto;
window.clearEquipmentDutyAssignStatus = clearEquipmentDutyAssignStatus;

window.updateScheduleModalEquipmentStatus = function() {
  if (window.currentViewingEvent) {
    renderModalEquipmentStatus(window.currentViewingEvent);
  }
};

/**
 * 予定詳細モーダル内の活動記録連携状況を描画
 * @param {Object} ev
 */
function renderModalBulletinStatus(ev) {
  const rowEl = document.getElementById('edmBulletinRow');
  const contentEl = document.getElementById('edmBulletinContent');
  if (!rowEl || !contentEl) return;

  if (!ev) {
    rowEl.classList.add('hidden');
    return;
  }

  const post = (typeof window.getBulletinPostForEvent === 'function')
    ? window.getBulletinPostForEvent(ev.id)
    : null;

  if (post) {
    const updatedBy = post.updatedByName || post.authorName || 'メンバー';
    const postDate = typeof formatDisplayDateWithDay === 'function' ? formatDisplayDateWithDay(post.createdAt) : (post.createdAt ? String(post.createdAt).split(' ')[0] : '');
    contentEl.innerHTML = `
      <div class="edm-bulletin-row-inner">
        <div class="edm-bulletin-info">
          <div class="edm-bulletin-title">
            ${typeof escapeHtml === 'function' ? escapeHtml(post.title) : post.title}
          </div>
          <div class="edm-bulletin-meta">
            ${typeof escapeHtml === 'function' ? escapeHtml(updatedBy) : updatedBy} ・ ${postDate}
          </div>
        </div>
        <button type="button" class="map-link-btn" onclick="closeEventDetailModal(); if(typeof openBulletinDetailModal==='function') openBulletinDetailModal('${post.id}')">
          記録を見る
        </button>
      </div>
    `;
    rowEl.classList.remove('hidden');
  } else {
    contentEl.innerHTML = `
      <div class="edm-bulletin-row-inner">
        <span class="edm-bulletin-empty">まだ記録はありません</span>
        <button type="button" class="map-link-btn" onclick="closeEventDetailModal(); if(typeof openBulletinCreateModalForEvent==='function') { openBulletinCreateModalForEvent('${ev.id}'); } else if(typeof switchTab==='function') { switchTab('bulletin'); }">
          + 記録を書く
        </button>
      </div>
    `;
    rowEl.classList.remove('hidden');
  }
}

window.renderModalBulletinStatus = renderModalBulletinStatus;
window.updateScheduleEventBulletinButton = function() {
  if (window.currentViewingEvent) {
    renderModalBulletinStatus(window.currentViewingEvent);
  }
};

/**
 * 詳細モーダルから直接出欠を変更する
 */
function onModalSetAttendance(status) {
  if (!window.currentViewingEvent) return;
  const ev = window.currentViewingEvent;
  
  setMyAttendance(ev, status);

  const yesBtn = document.getElementById('edmMockYesBtn');
  const noBtn = document.getElementById('edmMockNoBtn');
  const maybeBtn = document.getElementById('edmMockMaybeBtn');
  if (yesBtn) yesBtn.classList.toggle('active', status === 'yes');
  if (noBtn) noBtn.classList.toggle('active', status === 'no');
  if (maybeBtn) maybeBtn.classList.toggle('active', status === 'maybe');
}

/**
 * 予定詳細モーダルを閉じる
 */
function closeEventDetailModal(e) {
  if (e && e.target && e.target.closest('.modal-content') && !e.target.closest('.modal-close')) {
    return;
  }
  closeEventDetailMenu();
  const overlay = document.getElementById('eventDetailModalOverlay');
  if (overlay) {
    overlay.classList.remove('active', 'is-submodal-open');
    if (typeof unlockBodyScroll === 'function') unlockBodyScroll();
    else document.body.classList.remove('no-scroll');
  }
}

/**
 * 詳細モーダルの3点メニューの開閉
 */
function toggleEventDetailMenu(e) {
  if (e) {
    e.preventDefault();
    e.stopPropagation();
  }
  const menu = document.getElementById('eventDetailDropdownMenu');
  if (menu) {
    menu.classList.toggle('hidden');
  }
}

/**
 * 予定詳細モーダルの3点リーダーメニューを閉じる
 * @returns {void}
 */
function closeEventDetailMenu() {
  const menu = document.getElementById('eventDetailDropdownMenu');
  if (menu) menu.classList.add('hidden');
}

/**
 * 3点リーダーメニューから「複製」を選択した際、メニューを閉じて複製モーダルを開く
 * @param {Event} [e] - イベントオブジェクト
 * @returns {void}
 */
function onDetailMenuDuplicate(e) {
  if (e) {
    e.preventDefault();
    e.stopPropagation();
  }
  closeEventDetailMenu();
  onDuplicateEventClick();
}

/**
 * 3点リーダーメニューから「削除」を選択した際、メニューを閉じて削除確認モーダルを開く
 * @param {Event} [e] - イベントオブジェクト
 * @returns {void}
 */
function onDetailMenuDelete(e) {
  if (e) {
    e.preventDefault();
    e.stopPropagation();
  }
  closeEventDetailMenu();
  onDeleteEventClick();
}

/**
 * 詳細モーダルから「編集」ボタンをクリックした時の処理
 */
function onEditEventClick() {
  if (!window.currentViewingEvent) return;
  // 詳細モーダルを閉じて編集モーダルを開く
  closeEventDetailModal();
  openEventEditModal(window.currentViewingEvent, false);
}

/**
 * 詳細モーダルから「複製」ボタンをクリックした時の処理
 */
function onDuplicateEventClick() {
  if (!window.currentViewingEvent) return;
  // 詳細モーダルを閉じて複製（新規）モーダルを開く
  closeEventDetailModal();
  openEventEditModal(window.currentViewingEvent, true);
}

window.pendingDeletePayload = null;
window.pendingDeleteIsFromDetail = false;

/**
 * 削除確認モーダルを開く
 */
function openDeleteConfirmModal(payload, isFromDetailModal, displayText) {
  window.pendingDeletePayload = payload;
  window.pendingDeleteIsFromDetail = isFromDetailModal;

  const targetTextEl = document.getElementById('deleteConfirmTargetText');
  if (targetTextEl) {
    targetTextEl.textContent = '「' + displayText + '」を削除しますか？';
  }

  const overlay = document.getElementById('eventDeleteConfirmModalOverlay');
  if (overlay) {
    overlay.classList.add('active');
    if (typeof lockBodyScroll === 'function') lockBodyScroll();
    else document.body.classList.add('no-scroll');
  }
}

/**
 * 削除確認モーダルを閉じる
 */
function closeDeleteConfirmModal(e) {
  if (e && e.target && e.target.closest('.modal-content') && !e.target.closest('.modal-close')) {
    return;
  }
  window.pendingDeletePayload = null;
  const overlay = document.getElementById('eventDeleteConfirmModalOverlay');
  if (overlay) {
    overlay.classList.remove('active');
    if (typeof unlockBodyScroll === 'function') {
      unlockBodyScroll();
    } else {
      const editModal = document.getElementById('eventEditModalOverlay');
      const detailModal = document.getElementById('eventDetailModalOverlay');
      if ((!editModal || !editModal.classList.contains('active')) && (!detailModal || !detailModal.classList.contains('active'))) {
        document.body.classList.remove('no-scroll');
      }
    }
  }
}

/**
 * 詳細モーダルから「削除」ボタンをクリックした時の処理
 */
function onDeleteEventClick() {
  if (!window.currentViewingEvent) return;
  const ev = window.currentViewingEvent;
  const title = ev.title || 'この予定';
  const date = ev.date || '';

  openDeleteConfirmModal({
    eventId: ev.id || null,
    originalDate: ev.date || '',
    originalTitle: ev.title || ''
  }, true, date + ' ' + title);
}

/**
 * 編集モーダルから「削除」ボタンをクリックした時の処理
 */
function onDeleteFromEditModal() {
  const eventId = document.getElementById('eeEventId') ? document.getElementById('eeEventId').value : '';
  const originalDate = document.getElementById('eeOriginalDate') ? document.getElementById('eeOriginalDate').value : '';
  const originalTitle = document.getElementById('eeOriginalTitle') ? document.getElementById('eeOriginalTitle').value : '';
  const title = document.getElementById('eeTitle') ? document.getElementById('eeTitle').value : 'この予定';

  openDeleteConfirmModal({
    eventId: eventId || null,
    originalDate: originalDate,
    originalTitle: originalTitle
  }, false, title);
}

/**
 * 確認モーダルで「削除する」ボタンを押したときの処理
 */
function executeConfirmedDelete() {
  if (!window.pendingDeletePayload) return;

  const payload = window.pendingDeletePayload;
  const isFromDetailModal = window.pendingDeleteIsFromDetail;

  const execBtn = document.getElementById('deleteConfirmExecuteBtn');
  if (execBtn) {
    execBtn.disabled = true;
    execBtn.textContent = '削除中...';
  }


  window.GasApi.deleteCalendarEvent(payload)
    .then(res => {
      if (execBtn) {
        execBtn.disabled = false;
        execBtn.textContent = '削除';
      }

      if (res && res.success) {
        if (window.eventsData && Array.isArray(window.eventsData)) {
          // 📌 IDが存在する場合は ID でピンポイントに1件だけ削除
          if (res.deletedId) {
            const targetId = String(res.deletedId).split('@')[0];
            window.eventsData = window.eventsData.filter(cur => {
              const curId = String(cur.id || '').split('@')[0];
              return curId !== targetId;
            });
          } else {
            // IDがない場合のみ、最初に見つかった1件だけを削除（同日同タイトルの全消しを防止）
            const normDelDate = normalizeDateStr(res.originalDate);
            let removed = false;
            window.eventsData = window.eventsData.filter(cur => {
              if (!removed && normDelDate && normalizeDateStr(cur.date) === normDelDate && String(cur.title || '').trim() === String(res.originalTitle || '').trim()) {
                removed = true;
                return false;
              }
              return true;
            });
          }
        }
        renderCalendar(window.calYear, window.calMonth);
        renderAgendaList();

        if (window.SupabaseNotificationService && typeof window.SupabaseNotificationService.emitAppEvent === 'function') {
          const actorId = (window.currentUser && (window.currentUser.memberId || window.currentUser.id)) || null;
          window.SupabaseNotificationService.emitAppEvent({
            ruleKey: 'schedule_delete',
            title: '予定が削除されました',
            body: `${res.originalDate || payload.originalDate || ''} ${res.originalTitle || payload.originalTitle || ''}`.trim(),
            targetTab: 'schedule',
            targetMemberId: null,
            actorMemberId: actorId
          });
        }

        closeDeleteConfirmModal();
        if (isFromDetailModal) {
          closeEventDetailModal();
        } else {
          closeEventEditModal();
        }
      } else {
        closeDeleteConfirmModal();
        console.error('deleteCalendarEvent error:', res);
        showAppAlert({ title: '削除エラー', message: getSafeErrorMessage(res, '予定の削除に失敗しました。しばらく経ってから再度お試しください。'), isError: true });
      }
    })
    .catch(err => {
      if (execBtn) {
        execBtn.disabled = false;
        execBtn.textContent = '削除';
      }
      closeDeleteConfirmModal();
      console.error('deleteCalendarEvent failure:', err);
      showAppAlert({ title: '通信エラー', message: getSafeErrorMessage(err, '通信エラーが発生しました。通信環境をご確認の上、再度お試しください。'), isError: true });
    });
}

/**
 * 新規予定作成モーダルを開く
 * 
 * @param {string} [defaultDate] - 初期設定する日付 ("YYYY/MM/DD" or "YYYY-MM-DD")
 */
function openNewEventModal(defaultDate) {
  openEventEditModal(null, true, defaultDate);
}

/**
 * 同日予定選択モーダルから新規予定を追加する
 */
function onAddEventFromDaySelectModal() {
  const targetDate = window.currentDaySelectDate;
  closeDayEventsSelectModal();
  openNewEventModal(targetDate);
}

/**
 * 予定編集・新規作成（複製）モーダルを開く
 * 
 * @param {Object|null} ev - カレンダーイベントデータ（nullの場合は完全な新規作成）
 * @param {boolean} isDuplicate - 複製または新規モードかどうか (true: 新規作成, false: 既存上書き)
 * @param {string} [defaultDate] - 新規作成時の初期日付
 */
function openEventEditModal(ev, isDuplicate, defaultDate) {
  const modalTitle = document.getElementById('eventEditModalTitle');
  const eventIdInput = document.getElementById('eeEventId');
  const duplicateInput = document.getElementById('eeIsDuplicate');
  const origDateInput = document.getElementById('eeOriginalDate');
  const origTitleInput = document.getElementById('eeOriginalTitle');
  const titleInput = document.getElementById('eeTitle');
  const dateInput = document.getElementById('eeDate');
  const allDayCheck = document.getElementById('eeIsAllDay');
  const startTimeInput = document.getElementById('eeStartTime');
  const endTimeInput = document.getElementById('eeEndTime');
  const locInput = document.getElementById('eeLocation');
  const descInput = document.getElementById('eeDescription');
  const submitBtn = document.getElementById('eeSubmitBtn');
  const deleteBtn = document.getElementById('eeDeleteBtn');

  if (!modalTitle || !titleInput || !dateInput) return;

  clearFieldError('eeTitle');
  clearFieldError('eeDate');
  clearFieldError('eeGuestInput');

  const isNew = !ev;
  if (duplicateInput) duplicateInput.value = (isDuplicate || isNew) ? '1' : '0';
  if (origDateInput) origDateInput.value = (ev && ev.date) ? ev.date : '';
  if (origTitleInput) origTitleInput.value = (ev && ev.title) ? ev.title : '';

  if (deleteBtn) {
    deleteBtn.classList.toggle('hidden', Boolean(isDuplicate || isNew));
  }

  if (isNew) {
    modalTitle.textContent = '新規予定の作成';
    if (eventIdInput) eventIdInput.value = '';
    if (submitBtn) submitBtn.textContent = '新規予定として作成';
  } else if (isDuplicate) {
    modalTitle.textContent = '予定の複製 (新規作成)';
    if (eventIdInput) eventIdInput.value = '';
    if (submitBtn) submitBtn.textContent = '新規予定として作成';
  } else {
    modalTitle.textContent = '予定の編集';
    if (eventIdInput) eventIdInput.value = ev.id || '';
    if (submitBtn) submitBtn.textContent = 'カレンダーを更新';
  }

  // フォームに値をセット（「Benten 」プレフィックスは編集欄では省略し、保存時に自動付与）
  titleInput.value = (ev && ev.title) ? stripBentenPrefix(ev.title) : '';
  
  // 日付の正規化 (YYYY-MM-DD)
  const dateToUse = (ev && ev.date) ? ev.date : (defaultDate || new Date().toISOString().split('T')[0]);
  const dParts = String(dateToUse).replace(/\//g, '-').split('-');
  if (dParts.length >= 3) {
    dateInput.value = dParts[0] + '-' + dParts[1].padStart(2, '0') + '-' + dParts[2].padStart(2, '0');
  } else {
    dateInput.value = dateToUse;
  }

  // 終日・時刻の正確なパース
  const isAllDay = Boolean(ev && (ev.isAllDay || ev.timeRange === '終日'));
  if (allDayCheck) allDayCheck.checked = isAllDay;
  
  let sTime = '09:00';
  let eTime = '12:00';
  if (ev) {
    if (ev.timeRange && ev.timeRange !== '終日') {
      const m = String(ev.timeRange).match(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/);
      if (m) {
        sTime = m[1].padStart(5, '0');
        eTime = m[2].padStart(5, '0');
      }
    } else if (ev.startTimeStr && ev.endTimeStr) {
      sTime = ev.startTimeStr;
      eTime = ev.endTimeStr;
    }
  }

  if (startTimeInput) startTimeInput.value = sTime;
  if (endTimeInput) endTimeInput.value = eTime;
  toggleAllDayInputs();

  // 場所・説明（編集画面は施設名＋住所のフル表記をそのまま扱う）
  if (locInput) locInput.value = (ev && ev.location) ? ev.location : '';
  if (descInput) descInput.value = (ev && ev.description) ? ev.description : '';
  if (typeof initLocationAutocomplete === 'function') initLocationAutocomplete();
  if (typeof resetLocationAutocompleteState === 'function') resetLocationAutocompleteState();
  if (window.SupabaseService && typeof window.SupabaseService.warmupPlacesSearch === 'function') {
    window.SupabaseService.warmupPlacesSearch();
  }
  
  window.currentEditGuests = [];
  window.currentEditRemovedGuests = [];
  window._editGuestsManuallyModified = false;
  if (!isNew && !isDuplicate) {
    if (ev && ev.googleGuests) {
      window.currentEditGuests = JSON.parse(JSON.stringify(ev.googleGuests));
    }
    if (ev && ev.attendeesDetail) {
      const emailGroups = [
        { emails: ev.attendeesDetail.yesEmails, names: ev.attendeesDetail.yes, status: 'YES' },
        { emails: ev.attendeesDetail.noEmails, names: ev.attendeesDetail.no, status: 'NO' },
        { emails: ev.attendeesDetail.maybeEmails, names: ev.attendeesDetail.maybe, status: 'MAYBE' },
        { emails: ev.attendeesDetail.unansweredEmails, names: ev.attendeesDetail.unanswered, status: 'UNKNOWN' }
      ];
      emailGroups.forEach(grp => {
        (grp.emails || []).forEach((em, idx) => {
          const cleanEm = String(em || '').trim().toLowerCase();
          if (!cleanEm || !cleanEm.includes('@')) return;
          const found = window.currentEditGuests.find(g => String(g.email || '').trim().toLowerCase() === cleanEm);
          if (!found) {
            window.currentEditGuests.push({ email: cleanEm, name: (grp.names && grp.names[idx]) || '', status: grp.status });
          }
        });
      });
    }
    // 既存ゲストの名前・アバターを名簿情報で補完
    window.currentEditGuests.forEach(g => {
      const matched = resolveScheduleMemberByEmail(g.email);
      if (matched) {
        if (!g.name || String(g.name).trim().toLowerCase() === String(g.email || '').trim().toLowerCase()) {
          g.name = matched.name || '';
        }
        if (!g.photoUrl && matched.avatarUrl) {
          g.photoUrl = matched.avatarUrl;
        }
      }
    });
  } else {
    // 新規作成・複製時は複製元のゲストを引き継がず、最新の現役メンバー全員で開始
    mergeActiveMembersIntoEditGuests();
    if (window.SupabaseService && typeof window.SupabaseService.getScheduleGuestDirectory === 'function') {
      window.SupabaseService.getScheduleGuestDirectory()
        .then(dir => {
          if (!Array.isArray(dir) || dir.length === 0) return;
          updateScheduleMemberListOptions(dir);
          const editOverlay = document.getElementById('eventEditModalOverlay');
          const dupVal = document.getElementById('eeIsDuplicate');
          if (editOverlay && editOverlay.classList.contains('active') && dupVal && dupVal.value === '1') {
            if (!window._editGuestsManuallyModified) {
              window.currentEditGuests = [];
            }
            mergeActiveMembersIntoEditGuests();
            renderEditGuestList();
          }
        })
        .catch(err => console.warn('getScheduleGuestDirectory error:', err));
    }
  }
  renderEditGuestList();

  // モーダル表示
  const overlay = document.getElementById('eventEditModalOverlay');
  if (overlay) {
    overlay.classList.add('active');
    const bodyEl = overlay.querySelector('.modal-body');
    if (bodyEl) bodyEl.scrollTop = 0;
    if (typeof lockBodyScroll === 'function') lockBodyScroll();
    else document.body.classList.add('no-scroll');
  }
}

/**
 * 終日チェックボックス切り替え時の入力欄制御
 */
function toggleAllDayInputs() {
  const allDayCheck = document.getElementById('eeIsAllDay');
  const timeGroup = document.getElementById('eeTimeGroup');
  if (allDayCheck && timeGroup) {
    timeGroup.classList.toggle('hidden', allDayCheck.checked);
  }
}

/**
 * 予定編集モーダルを閉じる
 */
function closeEventEditModal(e) {
  if (e && e.target) {
    const isOverlay = e.target.id === 'eventEditModalOverlay';
    const isCloseBtn = Boolean(e.target.closest('.modal-close') || e.target.closest('.btn-cancel-action'));
    if (!isOverlay && !isCloseBtn) {
      return;
    }
  }
  const overlay = document.getElementById('eventEditModalOverlay');
  if (overlay) {
    overlay.classList.remove('active');
    if (typeof unlockBodyScroll === 'function') unlockBodyScroll();
    else document.body.classList.remove('no-scroll');
    clearFieldError('eeTitle');
    clearFieldError('eeDate');
    clearFieldError('eeGuestInput');
    if (typeof resetLocationAutocompleteState === 'function') resetLocationAutocompleteState();
  }
}

window.currentEditGuests = [];
window.currentEditRemovedGuests = [];

  /**
   * 予定編集モーダルで入力された名前またはメールアドレスをゲスト一覧に追加する
   * @returns {void}
   */
  function addGuestToEditList() {
    const input = document.getElementById('eeGuestInput');
    if (!input) return;
    const val = input.value.trim();
    if (!val) return;

    const parsed = parseGuestInputValue(val);
    if (parsed.notInRoster) {
      const msg = getScheduleRosterPool().length > 0
        ? '名簿にない名前です。メールアドレスを入力してください。'
        : '有効なメールアドレスを入力してください。';
      setFieldError('eeGuestInput', msg);
      return;
    }

    const targetEmail = String(parsed.email || '').trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      setFieldError('eeGuestInput', '有効なメールアドレスを入力してください。');
      return;
    }

    const matchedMember = parsed.member || resolveScheduleMemberByEmail(targetEmail);
    const resolvedName = (matchedMember && matchedMember.name)
      ? matchedMember.name
      : (parsed.name && parsed.name.toLowerCase() !== targetEmail.toLowerCase() ? parsed.name : '');
    const resolvedPhoto = (matchedMember && matchedMember.avatarUrl) ? matchedMember.avatarUrl : '';

    clearFieldError('eeGuestInput');
    const cleanLower = targetEmail.toLowerCase();
    if (Array.isArray(window.currentEditRemovedGuests)) {
      window.currentEditRemovedGuests = window.currentEditRemovedGuests.filter(e => String(e || '').trim().toLowerCase() !== cleanLower);
    }
    const existing = window.currentEditGuests.find(g => String(g.email || '').trim().toLowerCase() === cleanLower);
    if (!existing) {
      window.currentEditGuests.push({
        email: targetEmail,
        name: resolvedName,
        photoUrl: resolvedPhoto,
        status: 'UNKNOWN'
      });
    } else {
      if (!existing.name && resolvedName) existing.name = resolvedName;
      if (!existing.photoUrl && resolvedPhoto) existing.photoUrl = resolvedPhoto;
    }
    window._editGuestsManuallyModified = true;
    renderEditGuestList();
    input.value = '';
  }

  /**
   * 予定編集モーダルのゲスト一覧から指定されたメールアドレスのゲストを除外する
   * @param {string} email - 除外対象のメールアドレス
   * @returns {void}
   */
  function removeGuestFromEditList(email) {
    const cleanLower = String(email || '').trim().toLowerCase();
    if (cleanLower) {
      if (!Array.isArray(window.currentEditRemovedGuests)) window.currentEditRemovedGuests = [];
      if (!window.currentEditRemovedGuests.includes(cleanLower)) {
        window.currentEditRemovedGuests.push(cleanLower);
      }
    }
    window._editGuestsManuallyModified = true;
    window.currentEditGuests = window.currentEditGuests.filter(g => String(g.email || '').trim().toLowerCase() !== cleanLower);
    renderEditGuestList();
  }

  /**
   * 予定編集モーダル内のゲスト一覧・招待返答ステータスおよび合計サマリーを描画する
   * @returns {void}
   */
  function renderEditGuestList() {
    const container = document.getElementById('eeGuestList');
    const summary = document.getElementById('eeGuestSummary');
    if (!container || !summary) return;
    
    container.replaceChildren();
    
    const count = window.currentEditGuests.length;
    summary.classList.toggle('hidden', count === 0);
    if (count > 0) {
      // ゲストステータスの集計
      const waitingCount = window.currentEditGuests.filter(g => g.status === 'INVITED' || g.status === 'UNKNOWN').length;
      let summaryText = count + '人のゲスト';
      if (waitingCount > 0) summaryText += ' (返答待ち: ' + waitingCount + '人)';
      summary.textContent = summaryText;
    }

    const tplGuest = document.getElementById('tpl-guest-item');
    window.currentEditGuests.forEach(guest => {
      const cleanEmail = String(guest.email || '').trim().toLowerCase();
      const matchedMember = resolveScheduleMemberByEmail(cleanEmail);
      const rawName = String(guest.name || '').trim();
      const resolvedName = (matchedMember && matchedMember.name)
        ? matchedMember.name
        : (rawName && rawName.toLowerCase() !== cleanEmail ? rawName : '');
      const photoUrl = guest.photoUrl || (matchedMember && matchedMember.avatarUrl) || '';

      let statusText = '';
      if (guest.status === 'YES') statusText = '出席';
      else if (guest.status === 'NO') statusText = '欠席';
      else if (guest.status === 'MAYBE') statusText = '未定';

      const displayName = resolvedName ? `${resolvedName} (${guest.email})` : guest.email;

      if (tplGuest) {
        const clone = tplGuest.content.cloneNode(true);
        const avatarEl = clone.querySelector('.guest-avatar');
        const emailEl = clone.querySelector('.guest-email');
        const statusEl = clone.querySelector('.guest-status');
        const removeBtn = clone.querySelector('.btn-remove-guest');

        if (avatarEl) {
          if (photoUrl) {
            avatarEl.innerHTML = `<img src="${photoUrl}" alt="" class="guest-avatar-img">`;
          } else {
            avatarEl.innerHTML = `<span class="material-symbols-outlined guest-avatar-icon">person</span>`;
          }
        }
        if (emailEl) emailEl.textContent = displayName;
        if (statusEl) {
          if (statusText) {
            statusEl.textContent = statusText;
            statusEl.classList.remove('hidden');
          } else {
            statusEl.classList.add('hidden');
          }
        }
        if (removeBtn) {
          removeBtn.onclick = () => removeGuestFromEditList(guest.email);
        }
        container.appendChild(clone);
      }
    });
  }

  /**
   * 予定編集・作成フォーム送信処理
   */
  function submitEventEditForm(e) {
  if (e) {
    try {
      e.preventDefault();
      e.stopPropagation();
    } catch (err) {}
  }

  const eventId = document.getElementById('eeEventId').value;
  const isDuplicate = document.getElementById('eeIsDuplicate') ? document.getElementById('eeIsDuplicate').value === '1' : false;
  const originalDate = document.getElementById('eeOriginalDate') ? document.getElementById('eeOriginalDate').value : '';
  const originalTitle = document.getElementById('eeOriginalTitle') ? document.getElementById('eeOriginalTitle').value : '';
  const rawInputTitle = document.getElementById('eeTitle').value.trim();
  const cleanTitleBody = stripBentenPrefix(rawInputTitle);
  const title = ensureBentenCalendarTitle(cleanTitleBody);
  const date = document.getElementById('eeDate').value;
  const isAllDay = document.getElementById('eeIsAllDay').checked;
  const startTime = document.getElementById('eeStartTime').value;
  const endTime = document.getElementById('eeEndTime').value;
  const location = document.getElementById('eeLocation').value.trim();
  const description = document.getElementById('eeDescription').value.trim();
  const guests = window.currentEditGuests ? window.currentEditGuests.map(g => g.email) : [];
  const removedGuests = Array.isArray(window.currentEditRemovedGuests) ? window.currentEditRemovedGuests.slice() : [];

  clearFieldError('eeTitle');
  clearFieldError('eeDate');
  let hasScheduleFormError = false;
  if (!cleanTitleBody) {
    setFieldError('eeTitle', 'タイトルを入力してください。');
    hasScheduleFormError = true;
  }
  if (!date) {
    setFieldError('eeDate', '日付を選択してください。');
    hasScheduleFormError = true;
  }
  if (hasScheduleFormError) return;

  const payload = {
    eventId: eventId || null,
    isDuplicate: isDuplicate,
    originalDate: originalDate,
    originalTitle: originalTitle,
    title: title,
    date: date,
    isAllDay: isAllDay,
    startTime: startTime,
    endTime: endTime,
    location: location,
    description: description,
    guests: guests,
    removedGuests: removedGuests
  };

  const submitBtn = document.getElementById('eeSubmitBtn');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = '保存中...';
  }

  window.GasApi.saveCalendarEvent(payload)
    .then(res => {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = isDuplicate ? '新規予定として作成' : 'カレンダーを更新';
      }

      if (res && res.success) {
        if (!window.eventsData) window.eventsData = [];

        if (res.event) {
          res.event.date = normalizeDateStr(res.event.date);

          if (res.isNew) {
            window.eventsData.unshift(res.event);
          } else {
            const normOrigDate = normalizeDateStr(payload.originalDate);
            let foundIndex = -1;

            for (let i = 0; i < window.eventsData.length; i++) {
              const cur = window.eventsData[i];
              const isIdMatch = (res.event.id && cur.id && String(cur.id).split('@')[0] === String(res.event.id).split('@')[0]);
              const isInfoMatch = (normOrigDate && normalizeDateStr(cur.date) === normOrigDate && String(cur.title || '').trim() === String(payload.originalTitle || '').trim());
              const isRefMatch = (window.currentViewingEvent && cur === window.currentViewingEvent);

              if (isIdMatch || isInfoMatch || isRefMatch) {
                foundIndex = i;
                break;
              }
            }

            if (foundIndex >= 0) {
              window.eventsData[foundIndex] = Object.assign({}, window.eventsData[foundIndex], res.event);
              window.currentViewingEvent = window.eventsData[foundIndex];
            } else {
              window.eventsData.unshift(res.event);
              window.currentViewingEvent = res.event;
            }
          }
        }
        
        // カレンダーと今後の予定・キャッシュを即時更新
        try { localStorage.setItem('fcb_cached_events', JSON.stringify(window.eventsData)); } catch (e) {}
        renderCalendar(window.calYear, window.calMonth);
        renderAgendaList();
        updateUnansweredBadges();

        if (window.SupabaseNotificationService && typeof window.SupabaseNotificationService.emitAppEvent === 'function') {
          const actorId = (window.currentUser && (window.currentUser.memberId || window.currentUser.id)) || null;
          const isNewEv = Boolean(res.isNew || payload.isDuplicate);
          const resolvedEvId = (res.event && res.event.id) ? res.event.id : (payload.eventId || null);
          window.SupabaseNotificationService.emitAppEvent({
            ruleKey: isNewEv ? 'schedule_create' : 'schedule_update',
            title: isNewEv ? '新しい予定が作成されました' : '予定が更新されました',
            body: `${res.event ? res.event.date : date} ${cleanTitleBody} (${isAllDay ? '終日' : startTime + ' - ' + endTime})`,
            targetTab: 'schedule',
            targetId: resolvedEvId,
            targetMemberId: null,
            actorMemberId: actorId
          });
        }

        closeEventEditModal();
      } else {
        console.error('saveCalendarEvent error:', res);
        showAppAlert({ title: '保存エラー', message: getSafeErrorMessage(res, '予定の保存に失敗しました。しばらく経ってから再度お試しください。'), isError: true });
      }
    })
    .catch(err => {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = isDuplicate ? '新規予定として作成' : 'カレンダーを更新';
      }
      console.error('saveCalendarEvent failure:', err);
      showAppAlert({ title: '通信エラー', message: getSafeErrorMessage(err, '通信エラーが発生しました。通信環境をご確認の上、再度お試しください。'), isError: true });
    });
}

/**
 * 月を変更する (delta: -1 または 1)
 */
function changeCalMonth(delta) {
  window.calMonth = (window.calMonth !== undefined ? window.calMonth : new Date().getMonth()) + delta;
  if (window.calMonth < 0) {
    window.calMonth = 11;
    window.calYear = (window.calYear || new Date().getFullYear()) - 1;
  } else if (window.calMonth > 11) {
    window.calMonth = 0;
    window.calYear = (window.calYear || new Date().getFullYear()) + 1;
  }
  renderCalendar(window.calYear, window.calMonth);
}

/**
 * 今日の月にジャンプする（今日の日付マスを選択＆フォーカス）
 */
function jumpCalToday() {
  const now = new Date();
  window.calYear = now.getFullYear();
  window.calMonth = now.getMonth();
  const todayStr = formatDateStr(now.getFullYear(), now.getMonth() + 1, now.getDate());
  window.selectedCalDate = todayStr;
  
  renderCalendar(window.calYear, window.calMonth);

  // 今日のマスにハイライトとフォーカスを適用
  setTimeout(() => {
    const todayCell = document.querySelector('.cal-day-cell.today');
    if (todayCell) {
      document.querySelectorAll('.cal-day-cell').forEach(el => el.classList.remove('selected'));
      todayCell.classList.add('selected');
    }
  }, 10);
}

/**
 * 日付フォーマット補助関数 (YYYY/MM/DD)
 */
function formatDateStr(y, m, d) {
  const mm = String(m).padStart(2, '0');
  const dd = String(d).padStart(2, '0');
  return y + '/' + mm + '/' + dd;
}



// グローバル関数として登録
window.initScheduleView = initScheduleView;
window.renderCalendar = renderCalendar;
window.renderAgendaList = renderAgendaList;
window.changeCalMonth = changeCalMonth;
window.jumpCalToday = jumpCalToday;
window.openEventDetailModal = openEventDetailModal;
window.closeEventDetailModal = closeEventDetailModal;
window.onEditEventClick = onEditEventClick;
window.onDuplicateEventClick = onDuplicateEventClick;
window.onDeleteEventClick = onDeleteEventClick;
window.onDeleteFromEditModal = onDeleteFromEditModal;
window.openDeleteConfirmModal = openDeleteConfirmModal;
window.closeDeleteConfirmModal = closeDeleteConfirmModal;
window.executeConfirmedDelete = executeConfirmedDelete;
window.openNewEventModal = openNewEventModal;
window.openEventEditModal = openEventEditModal;
window.closeEventEditModal = closeEventEditModal;
window.toggleAllDayInputs = toggleAllDayInputs;
window.submitEventEditForm = submitEventEditForm;
window.switchScheduleSubTab = switchScheduleSubTab;
window.setScheduleFilter = setScheduleFilter;
window.onModalSetAttendance = onModalSetAttendance;
window.getMyEventStatus = getMyEventStatus;
window.toggleEventDetailMenu = toggleEventDetailMenu;
window.closeEventDetailMenu = closeEventDetailMenu;
window.onDetailMenuDuplicate = onDetailMenuDuplicate;
window.onDetailMenuDelete = onDetailMenuDelete;
window.updateUnansweredBadges = updateUnansweredBadges;

document.addEventListener('click', function (e) {
  const menuWrap = document.querySelector('.event-detail-menu-wrap');
  if (menuWrap && !menuWrap.contains(e.target)) {
    closeEventDetailMenu();
  }
});

// =========================================
// 📍 予定「場所」オートコンプリート（過去履歴 + Google Places）
// =========================================
(function () {
  let _bound = false;
  let _isComposing = false;
  let _debounceTimer = null;
  let _abortController = null;
  let _requestSeq = 0;
  let _activeIndex = -1;
  let _renderedItems = [];
  let _sessionToken = '';
  const _remoteCache = new Map();

  function createSessionToken() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'places-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  }

  function getParts(raw) {
    if (typeof parseLocationDisplayParts === 'function') {
      return parseLocationDisplayParts(raw);
    }
    const full = String(raw || '').trim();
    return { name: full, address: '', full };
  }

  function formatFull(name, address) {
    if (typeof formatLocationFullString === 'function') {
      return formatLocationFullString(name, address);
    }
    return address ? `${name}, ${address}` : name;
  }

  function collectLocationHistoryCandidates() {
    const rawEntries = [];
    const pushRaw = (loc, dateStr) => {
      const parts = getParts(loc);
      if (!parts.name) return;
      rawEntries.push({
        name: parts.name,
        address: parts.address,
        fullText: formatFull(parts.name, parts.address),
        dateSort: String(dateStr || '').replace(/-/g, '/')
      });
    };

    const events = Array.isArray(window.eventsData) ? [...window.eventsData] : [];
    events.sort((a, b) => String((b && b.date) || '').localeCompare(String((a && a.date) || '')));
    events.forEach(ev => { if (ev && ev.location) pushRaw(ev.location, ev.date); });

    const matches = Array.isArray(window.allMatchResults) ? [...window.allMatchResults] : [];
    matches.sort((a, b) => String((b && b.date) || '').localeCompare(String((a && a.date) || '')));
    matches.forEach(m => { if (m && m.location) pushRaw(m.location, m.date); });

    // 同名施設で「住所あり」と「住所なし」がある場合は住所ありを優先して重複排除
    const byNameHasAddr = new Set(
      rawEntries.filter(e => e.address).map(e => e.name.toLowerCase())
    );
    const seen = new Set();
    const result = [];
    for (const entry of rawEntries) {
      const nameKey = entry.name.toLowerCase();
      if (!entry.address && byNameHasAddr.has(nameKey)) continue;
      const dedupeKey = `${nameKey}|${entry.address.toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      result.push({
        source: 'history',
        name: entry.name,
        address: entry.address,
        fullText: entry.fullText
      });
    }
    return result;
  }

  function filterLocationHistory(query, limit) {
    const all = collectLocationHistoryCandidates();
    const clean = String(query || '').trim().toLowerCase();
    if (!clean) return all.slice(0, limit);
    const tokens = clean.split(/[\s\u3000]+/).filter(Boolean);
    return all
      .filter(item => {
        const hay = `${item.name} ${item.address}`.toLowerCase();
        return tokens.every(t => hay.includes(t));
      })
      .slice(0, limit);
  }

  function closeDropdown() {
    const dropdown = document.getElementById('eeLocationDropdown');
    if (dropdown) {
      dropdown.classList.add('hidden');
      dropdown.replaceChildren();
    }
    _activeIndex = -1;
    _renderedItems = [];
  }

  function abortInflightSearch() {
    if (_abortController) {
      try { _abortController.abort(); } catch (_e) {}
      _abortController = null;
    }
  }

  function resetLocationAutocompleteState() {
    if (_debounceTimer) {
      clearTimeout(_debounceTimer);
      _debounceTimer = null;
    }
    abortInflightSearch();
    _requestSeq += 1;
    _sessionToken = '';
    closeDropdown();
  }

  function selectCandidate(item) {
    const input = document.getElementById('eeLocation');
    if (input && item) {
      input.value = item.fullText || formatFull(item.name, item.address);
    }
    _sessionToken = '';
    closeDropdown();
  }

  function updateActiveHighlight() {
    const dropdown = document.getElementById('eeLocationDropdown');
    if (!dropdown) return;
    const buttons = dropdown.querySelectorAll('.location-suggest-item');
    buttons.forEach((btn, idx) => {
      const active = idx === _activeIndex;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) {
        btn.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function buildItemElement(item, index) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'location-suggest-item' + (item.source === 'history' ? ' is-history' : '');
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', 'false');

    const icon = document.createElement('span');
    icon.className = 'material-symbols-outlined location-suggest-icon';
    icon.textContent = item.source === 'history' ? 'history' : 'location_on';

    const body = document.createElement('div');
    body.className = 'location-suggest-body';

    const mainRow = document.createElement('div');
    mainRow.className = 'location-suggest-main';

    const nameEl = document.createElement('span');
    nameEl.className = 'location-suggest-name';
    nameEl.textContent = item.name;
    mainRow.appendChild(nameEl);

    if (item.source === 'history') {
      const badge = document.createElement('span');
      badge.className = 'location-suggest-badge';
      badge.textContent = '履歴';
      mainRow.appendChild(badge);
    }

    body.appendChild(mainRow);

    if (item.address) {
      const addrEl = document.createElement('div');
      addrEl.className = 'location-suggest-addr';
      addrEl.textContent = item.address;
      body.appendChild(addrEl);
    }

    btn.appendChild(icon);
    btn.appendChild(body);

    btn.addEventListener('mousedown', function (e) {
      e.preventDefault();
      selectCandidate(item);
    });
    btn.addEventListener('mouseenter', function () {
      _activeIndex = index;
      updateActiveHighlight();
    });

    return btn;
  }

  function renderDropdown(historyItems, remoteItems, statusMessage) {
    const dropdown = document.getElementById('eeLocationDropdown');
    if (!dropdown) return;

    const historyKeys = new Set(
      historyItems.map(h => `${h.name.toLowerCase()}|${(h.address || '').toLowerCase()}`)
    );
    const dedupedRemote = (remoteItems || []).filter(r => {
      const k = `${String(r.name || '').toLowerCase()}|${String(r.address || '').toLowerCase()}`;
      if (historyKeys.has(k)) return false;
      // 同一施設名かつ双方同住所、または履歴側が既に住所持ちで一致する場合も除外
      return !historyItems.some(h => h.name.toLowerCase() === String(r.name || '').toLowerCase() && h.address && h.address === r.address);
    });

    dropdown.replaceChildren();
    _renderedItems = [];
    _activeIndex = -1;

    if (historyItems.length > 0) {
      const label = document.createElement('div');
      label.className = 'location-suggest-section-label';
      label.textContent = '過去の場所';
      dropdown.appendChild(label);
      historyItems.forEach(item => {
        const idx = _renderedItems.length;
        _renderedItems.push(item);
        dropdown.appendChild(buildItemElement(item, idx));
      });
    }

    if (dedupedRemote.length > 0) {
      const label = document.createElement('div');
      label.className = 'location-suggest-section-label';
      label.textContent = 'Google マップ候補';
      dropdown.appendChild(label);
      dedupedRemote.forEach(item => {
        const normalized = {
          source: 'places',
          name: item.name,
          address: item.address || '',
          fullText: item.fullText || formatFull(item.name, item.address)
        };
        const idx = _renderedItems.length;
        _renderedItems.push(normalized);
        dropdown.appendChild(buildItemElement(normalized, idx));
      });
    }

    if (statusMessage) {
      const statusEl = document.createElement('div');
      statusEl.className = 'location-suggest-status';
      statusEl.textContent = statusMessage;
      dropdown.appendChild(statusEl);
    }

    if (_renderedItems.length === 0 && !statusMessage) {
      dropdown.classList.add('hidden');
    } else {
      dropdown.classList.remove('hidden');
    }
  }

  function triggerSuggestionUpdate(allowRemote) {
    const input = document.getElementById('eeLocation');
    if (!input) return;

    const query = input.value.trim();
    const historyHits = filterLocationHistory(query, query.length >= 2 ? 4 : 6);

    if (_debounceTimer) {
      clearTimeout(_debounceTimer);
      _debounceTimer = null;
    }
    abortInflightSearch();

    if (!allowRemote || query.length < 2) {
      _requestSeq += 1;
      renderDropdown(historyHits, [], '');
      return;
    }

    // キャッシュヒット時は即表示
    if (_remoteCache.has(query)) {
      const cached = _remoteCache.get(query) || [];
      renderDropdown(historyHits, cached, '');
      return;
    }

    renderDropdown(historyHits, [], historyHits.length === 0 ? '候補を検索中...' : '');

    const seq = ++_requestSeq;
    _debounceTimer = setTimeout(async function () {
      if (!window.SupabaseService || typeof window.SupabaseService.searchPlaces !== 'function') {
        if (seq === _requestSeq) renderDropdown(historyHits, [], '');
        return;
      }
      if (!_sessionToken) _sessionToken = createSessionToken();
      _abortController = (typeof AbortController !== 'undefined') ? new AbortController() : null;

      const res = await window.SupabaseService.searchPlaces(
        query,
        _sessionToken,
        _abortController ? _abortController.signal : undefined
      );
      if (seq !== _requestSeq || (res && res.aborted)) return;
      if (document.activeElement !== input) return;

      const latestHistory = filterLocationHistory(input.value.trim(), 4);
      const suggestions = (res && Array.isArray(res.suggestions)) ? res.suggestions : [];
      const isLimited = Boolean(res && res.rateLimited);
      if (res && res.success && !isLimited) {
        if (_remoteCache.size >= 80) {
          const oldestKey = _remoteCache.keys().next().value;
          if (oldestKey !== undefined) _remoteCache.delete(oldestKey);
        }
        _remoteCache.set(query, suggestions);
      }

      const limitMsg = isLimited ? '本日の外部検索上限に達したため履歴のみ表示しています' : '';
      renderDropdown(latestHistory, suggestions, limitMsg);
    }, 180);
  }

  function initLocationAutocomplete() {
    if (_bound) return;
    const input = document.getElementById('eeLocation');
    if (!input) return;
    _bound = true;

    input.addEventListener('focus', function () {
      if (!_isComposing) {
        triggerSuggestionUpdate(input.value.trim().length >= 2);
      }
    });

    input.addEventListener('compositionstart', function () {
      _isComposing = true;
    });

    input.addEventListener('compositionend', function () {
      _isComposing = false;
      triggerSuggestionUpdate(true);
    });

    input.addEventListener('input', function () {
      if (_isComposing) return;
      triggerSuggestionUpdate(true);
    });

    input.addEventListener('keydown', function (e) {
      const dropdown = document.getElementById('eeLocationDropdown');
      const isOpen = dropdown && !dropdown.classList.contains('hidden') && _renderedItems.length > 0;

      if (e.key === 'ArrowDown') {
        if (!isOpen) {
          triggerSuggestionUpdate(true);
          return;
        }
        e.preventDefault();
        _activeIndex = (_activeIndex + 1) % _renderedItems.length;
        updateActiveHighlight();
      } else if (e.key === 'ArrowUp') {
        if (!isOpen) return;
        e.preventDefault();
        _activeIndex = _activeIndex <= 0 ? (_renderedItems.length - 1) : (_activeIndex - 1);
        updateActiveHighlight();
      } else if (e.key === 'Enter' && isOpen && _activeIndex >= 0 && _renderedItems[_activeIndex]) {
        e.preventDefault();
        selectCandidate(_renderedItems[_activeIndex]);
      } else if (e.key === 'Escape') {
        if (isOpen) {
          e.preventDefault();
          e.stopPropagation();
          closeDropdown();
        }
      }
    });

    input.addEventListener('blur', function () {
      setTimeout(function () {
        const dropdown = document.getElementById('eeLocationDropdown');
        if (document.activeElement !== input && (!dropdown || !dropdown.contains(document.activeElement))) {
          closeDropdown();
        }
      }, 150);
    });

    document.addEventListener('click', function (e) {
      const wrap = input.closest('.location-autocomplete-wrap');
      if (wrap && !wrap.contains(e.target)) {
        closeDropdown();
      }
    });
  }

  window.initLocationAutocomplete = initLocationAutocomplete;
  window.resetLocationAutocompleteState = resetLocationAutocompleteState;
})();

/**
 * 今後の活動予定（TR・TRM・公式戦）をSNS投稿用フォーマットに整形
 */
function formatEventDateForSns(dateStr) {
  const norm = normalizeDateStr(dateStr);
  const m = norm.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (!m) return norm;
  const yy = m[1].slice(-2);
  const mm = m[2].padStart(2, '0');
  const dd = m[3].padStart(2, '0');
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const weekDays = ['日', '月', '火', '水', '木', '金', '土'];
  const w = !isNaN(dt.getTime()) ? weekDays[dt.getDay()] : '';
  return w ? `${yy}/${mm}/${dd}(${w})` : `${yy}/${mm}/${dd}`;
}

function formatEventTimeForSns(ev) {
  if (!ev || ev.isAllDay || ev.timeRange === '終日') return '終日';
  const raw = String(ev.timeRange || '').trim();
  if (raw) {
    return raw.replace(/\s*[-〜～]\s*/g, '-');
  }
  if (ev.startTimeStr && ev.endTimeStr) {
    return `${ev.startTimeStr}-${ev.endTimeStr}`;
  }
  return '終日';
}

function buildUpcomingScheduleSnsText() {
  const allItems = (window.eventsData && Array.isArray(window.eventsData)) ? [...window.eventsData] : [];
  const now = new Date();
  const todayStr = formatDateStr(now.getFullYear(), now.getMonth() + 1, now.getDate());

  const targetItems = allItems
    .filter(ev => {
      if (!ev || !ev.date) return false;
      if (normalizeDateStr(ev.date) < todayStr) return false;
      const cat = resolveEventCategory(ev).category;
      return cat === 'TR' || cat === 'TRM' || cat === '公式戦';
    })
    .sort((a, b) => {
      if (typeof window.compareEventsAsc === 'function') {
        return window.compareEventsAsc(a, b);
      }
      return normalizeDateStr(a.date).localeCompare(normalizeDateStr(b.date));
    });

  if (targetItems.length === 0) return '';

  const lines = targetItems.map(ev => {
    const datePart = formatEventDateForSns(ev.date);
    const timePart = formatEventTimeForSns(ev);
    const cat = resolveEventCategory(ev).category;
    const venueName = (typeof parseLocationDisplayParts === 'function')
      ? parseLocationDisplayParts(ev.location).name
      : String(ev.location || '').trim();
    const locPart = venueName ? ` @${venueName}` : '';
    return `${datePart} ${timePart} ${cat}${locPart}`;
  });

  return `【活動予定】\n${lines.join('\n')}`;
}

function fallbackCopyTextToClipboard(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-9999px';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (e) {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

function copyUpcomingScheduleForSns(btn) {
  const text = buildUpcomingScheduleSnsText();
  if (!text) {
    if (typeof showAppAlert === 'function') {
      showAppAlert({ title: 'コピー対象なし', message: 'コピーできる今後の活動予定（TR・TRM・公式戦）がありません。' });
    } else {
      alert('コピーできる今後の活動予定がありません。');
    }
    return;
  }

  const markCopied = () => {
    if (!btn) return;
    const iconEl = btn.querySelector('.material-symbols-outlined');
    const labelEl = btn.querySelector('span:last-child');
    btn.classList.add('is-copied');
    if (iconEl) iconEl.textContent = 'check';
    if (labelEl) labelEl.textContent = 'コピーしました';
    clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(() => {
      btn.classList.remove('is-copied');
      if (iconEl) iconEl.textContent = 'content_copy';
      if (labelEl) labelEl.textContent = 'SNS用コピー';
    }, 1800);
  };

  const handleFailure = () => {
    if (typeof showAppAlert === 'function') {
      showAppAlert({ title: 'コピー失敗', message: 'クリップボードへのコピーに失敗しました。ブラウザの権限設定をご確認ください。', isError: true });
    }
  };

  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(text)
      .then(markCopied)
      .catch(() => {
        if (fallbackCopyTextToClipboard(text)) markCopied();
        else handleFailure();
      });
  } else {
    if (fallbackCopyTextToClipboard(text)) markCopied();
    else handleFailure();
  }
}

window.buildUpcomingScheduleSnsText = buildUpcomingScheduleSnsText;
window.copyUpcomingScheduleForSns = copyUpcomingScheduleForSns;
