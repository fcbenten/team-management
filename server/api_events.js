/**
 * 人物の名前を正規化（全角・半角スペースを除去して比較用にする）
 */
function normalizePersonName(name) {
  return String(name || '').replace(/[\s\u3000]+/g, '').trim().toLowerCase();
}

/**
 * イベントの説明文から過去のアプリ出欠メタデータタグを除去して純粋なテキストを返す
 */
function cleanDescriptionText(description) {
  if (!description) return '';
  return String(description)
    .replace(/\[FCB_ATTEND:[^\]]*\]/gi, '')
    .replace(/\n\s*\n\s*\n/g, '\n\n')
    .trim();
}

/**
 * カレンダー予定タイトル先頭の「Benten 」プレフィックスを除去する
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
 * 予定タイトルからカテゴリ・試合フラグ・対戦相手を統一判定する
 */
function classifyCalendarEventTitle(rawTitle) {
  const cleanTitle = stripBentenPrefix(rawTitle);
  const titleUpper = cleanTitle.toUpperCase();

  if (titleUpper.includes('公式戦') || titleUpper.includes('都リーグ') || titleUpper.includes('リーグ') || titleUpper.includes('選手権') || titleUpper.includes('カップ') || titleUpper.includes('大会')) {
    return {
      category: '公式戦',
      isMatch: true,
      opponent: cleanTitle.replace(/(公式戦|都リーグ|区民大会|カップ|選手権|大会|リーグ|vs|VS|\/)/gi, '').trim()
    };
  }
  if (titleUpper.includes('TRM') || titleUpper.includes('練習試合') || titleUpper.includes(' VS ') || titleUpper.startsWith('VS ') || titleUpper.includes('VS')) {
    return {
      category: 'TRM',
      isMatch: true,
      opponent: cleanTitle.replace(/(TRM|練習試合|vs|VS|\/)/gi, '').trim()
    };
  }
  if (titleUpper === 'TR' || titleUpper.startsWith('TR ') || titleUpper.endsWith(' TR') || titleUpper.includes('トレーニング') || (titleUpper.includes('練習') && !titleUpper.includes('練習試合'))) {
    return {
      category: 'TR',
      isMatch: false,
      opponent: ''
    };
  }
  return {
    category: 'その他',
    isMatch: false,
    opponent: ''
  };
}

/**
/**
 * Calendar API v3 の予定オブジェクトから画面用イベント情報を構築
 */
function parseEventItemDetails(item, memberMap, teamCalEmail) {
  const title = item.summary || '';
  const isAllDay = !!(item.start && item.start.date && !item.start.dateTime);
  let startTime, endTime, date, timeRange, startH, endH;

  if (isAllDay) {
    date = String(item.start.date).replace(/-/g, '/');
    startTime = new Date(item.start.date + 'T00:00:00+09:00');
    endTime = new Date(item.start.date + 'T23:59:59+09:00');
    timeRange = '終日';
    startH = '09:00';
    endH = '12:00';
  } else {
    startTime = new Date(item.start.dateTime);
    endTime = new Date(item.end.dateTime);
    date = Utilities.formatDate(startTime, 'Asia/Tokyo', 'yyyy/MM/dd');
    startH = Utilities.formatDate(startTime, 'Asia/Tokyo', 'HH:mm');
    endH = Utilities.formatDate(endTime, 'Asia/Tokyo', 'HH:mm');
    timeRange = `${startH} - ${endH}`;
  }

  const location = item.location || '';
  const description = cleanDescriptionText(item.description || '');
  const googleCalendarUrl = item.htmlLink || 'https://calendar.google.com/calendar/u/0/r';

  const yesList = [];
  const noList = [];
  const maybeList = [];
  const unansweredList = [];
  const yesEmails = [];
  const noEmails = [];
  const maybeEmails = [];
  const unansweredEmails = [];

  const attendees = item.attendees || [];
  attendees.forEach(g => {
    const email = String(g.email || '').trim().toLowerCase();
    if (!email || email === teamCalEmail) return;

    let mappedName = memberMap[email] || g.displayName || email;
    if (mappedName === '私' || mappedName === 'me') {
      mappedName = memberMap[email] || (email ? email.split('@')[0] : '');
    }
    if (!mappedName) return;

    const resp = String(g.responseStatus || '').toLowerCase();
    if (resp === 'accepted') {
      if (!yesList.includes(mappedName)) yesList.push(mappedName);
      if (email && !yesEmails.includes(email)) yesEmails.push(email);
    } else if (resp === 'declined') {
      if (!noList.includes(mappedName)) noList.push(mappedName);
      if (email && !noEmails.includes(email)) noEmails.push(email);
    } else if (resp === 'tentative') {
      if (!maybeList.includes(mappedName)) maybeList.push(mappedName);
      if (email && !maybeEmails.includes(email)) maybeEmails.push(email);
    } else {
      if (!unansweredList.includes(mappedName)) unansweredList.push(mappedName);
      if (email && !unansweredEmails.includes(email)) unansweredEmails.push(email);
    }
  });

  const calendarAttended = yesList.join(', ');

  // カテゴリと対戦相手の自動判定（「Benten 」プレフィックスを除外して判定）
  const catMeta = classifyCalendarEventTitle(title);
  const category = catMeta.category;
  const opponent = catMeta.opponent;
  const isMatch = catMeta.isMatch;

  const googleGuests = [];
  /**
   * ゲストのメール・名前配列と回答ステータスを受け取り、オブジェクト配列に追加する
   * @param {Array<string>} emails - メールアドレス配列
   * @param {Array<string>} names - 表示名配列
   * @param {string} status - 参加ステータス ('YES' | 'NO' | 'MAYBE' | 'UNKNOWN')
   * @returns {void}
   */
  const addGuestData = (emails, names, status) => {
    if (!emails) return;
    for (let i = 0; i < emails.length; i++) {
      googleGuests.push({ email: emails[i], name: names[i] || '', status: status });
    }
  };
  addGuestData(yesEmails, yesList, 'YES');
  addGuestData(noEmails, noList, 'NO');
  addGuestData(maybeEmails, maybeList, 'MAYBE');
  addGuestData(unansweredEmails, unansweredList, 'UNKNOWN');

  return {
    id: item.id,
    title: title,
    date: date,
    timeRange: timeRange,
    isAllDay: isAllDay,
    startTimeStr: isAllDay ? '09:00' : startH,
    endTimeStr: isAllDay ? '12:00' : endH,
    location: location,
    description: description,
    googleCalendarUrl: googleCalendarUrl,
    calendarUpdatedAt: item.updated || '',
    category: category,
    isMatch: isMatch,
    opponent: opponent,
    calendarAttended: calendarAttended,
    attendeesDetail: {
      yes: yesList,
      no: noList,
      maybe: maybeList,
      unanswered: unansweredList,
      yesEmails: yesEmails,
      noEmails: noEmails,
      maybeEmails: maybeEmails,
      unansweredEmails: unansweredEmails
    },
    googleGuests: googleGuests
  };
}

/**
 * Googleカレンダーから直近のイベントを取得する
 * ⚡ Advanced Calendar API (v3) を優先して一括取得し、同期通信オーバーヘッドを劇的削減！
 *
 * @param {Object} [memberMap] - キャッシュされた名簿の連想配列
 * @returns {Array} カレンダーイベントのリスト
 */
function getCalendarEvents(memberMap) {
  try {
    const now = new Date();
    // ⚡ 初期読み込み高速化: 過去期間を60日→30日（1ヶ月）に短縮、未来期間は90日（3ヶ月）維持
    const startTime = new Date(now.getTime() - (30 * 24 * 60 * 60 * 1000));
    const endTime = new Date(now.getTime() + (90 * 24 * 60 * 60 * 1000));
    memberMap = memberMap || {};
    const teamCalEmail = Config.CALENDAR_ID.toLowerCase();

    // ⚡ 高速化: Calendar API v3 (一括取得) を優先使用
    try {
      if (typeof Calendar !== 'undefined' && Calendar.Events && Calendar.Events.list) {
        const calRes = Calendar.Events.list(Config.CALENDAR_ID, {
          timeMin: startTime.toISOString(),
          timeMax: endTime.toISOString(),
          singleEvents: true,
          orderBy: 'startTime',
          maxResults: 250
        });

        if (calRes && Array.isArray(calRes.items)) {
          const result = calRes.items.map(item => parseEventItemDetails(item, memberMap, teamCalEmail));
          return result;
        }
      }
    } catch (apiErr) {
      SystemLogger.info("Calendar API v3 一括取得スキップ（CalendarAppフォールバック使用）: " + apiErr.toString());
    }

    // フォールバック: 従来の CalendarApp による個別取得
    const calendar = CalendarService.getTeamCalendar();
    const events = calendar ? calendar.getEvents(startTime, endTime) : [];
    const result = [];

    events.forEach(event => {
      const title = event.getTitle();
      const startTime = event.getStartTime();
      const endTime = event.getEndTime();
      const isAllDay = event.isAllDayEvent();
      
      const date = Utilities.formatDate(startTime, 'Asia/Tokyo', 'yyyy/MM/dd');
      const timeRange = isAllDay ? '終日' : `${Utilities.formatDate(startTime, 'Asia/Tokyo', 'HH:mm')} - ${Utilities.formatDate(endTime, 'Asia/Tokyo', 'HH:mm')}`;
      const location = event.getLocation() || '';
      let description = event.getDescription() || '';

      if (description && description.includes('[FCB_ATTEND:')) {
        try {
          const repaired = cleanDescriptionText(description);
          event.setDescription(repaired);
          description = repaired;
        } catch (repErr) {}
      }

      let googleCalendarUrl = 'https://calendar.google.com/calendar/u/0/r';
      try {
        const rawId = String(event.getId() || '').split('@')[0];
        if (rawId) {
          const eid = Utilities.base64Encode(rawId + ' ' + Config.CALENDAR_ID).replace(/=/g, '');
          googleCalendarUrl = `https://calendar.google.com/calendar/r/eventedit/${eid}`;
        }
      } catch (eidErr) {
        SystemLogger.error('eid generation error: ' + eidErr.toString());
      }
      
      const yesList = [];
      const noList = [];
      const maybeList = [];
      const unansweredList = [];
      const yesEmails = [];
      const noEmails = [];
      const maybeEmails = [];
      const unansweredEmails = [];

      try {
        const guests = event.getGuestList(true);
        guests.forEach(g => {
          const status = g.getGuestStatus();
          const email = String(g.getEmail() || '').trim().toLowerCase();
          if (!email || email === teamCalEmail) return;

          let mappedName = memberMap[email] || g.getName() || email;
          if (mappedName === '私' || mappedName === 'me') {
            mappedName = memberMap[email] || (email ? email.split('@')[0] : '');
          }
          if (!mappedName) return;

          if (status === CalendarApp.GuestStatus.YES) {
            if (!yesList.includes(mappedName)) yesList.push(mappedName);
            if (email && !yesEmails.includes(email)) yesEmails.push(email);
          } else if (status === CalendarApp.GuestStatus.NO) {
            if (!noList.includes(mappedName)) noList.push(mappedName);
            if (email && !noEmails.includes(email)) noEmails.push(email);
          } else if (status === CalendarApp.GuestStatus.MAYBE) {
            if (!maybeList.includes(mappedName)) maybeList.push(mappedName);
            if (email && !maybeEmails.includes(email)) maybeEmails.push(email);
          } else {
            if (!unansweredList.includes(mappedName)) unansweredList.push(mappedName);
            if (email && !unansweredEmails.includes(email)) unansweredEmails.push(email);
          }
        });
      } catch (guestErr) {
        SystemLogger.error('Guest list error: ' + guestErr.toString());
      }

      const calendarAttended = yesList.join(', ');

      const catMeta = classifyCalendarEventTitle(title);
      const category = catMeta.category;
      const opponent = catMeta.opponent;
      const isMatch = catMeta.isMatch;

      const startH = Utilities.formatDate(startTime, 'Asia/Tokyo', 'HH:mm');
      const endH = Utilities.formatDate(endTime, 'Asia/Tokyo', 'HH:mm');
      
      const googleGuests = [];
      /**
       * ゲストのメール・名前配列と回答ステータスを受け取り、オブジェクト配列に追加する
       * @param {Array<string>} emails - メールアドレス配列
       * @param {Array<string>} names - 表示名配列
       * @param {string} status - 参加ステータス ('YES' | 'NO' | 'MAYBE' | 'UNKNOWN')
       * @returns {void}
       */
      const addGuestData = (emails, names, status) => {
        if (!emails) return;
        for (let i = 0; i < emails.length; i++) {
          googleGuests.push({ email: emails[i], name: names[i] || '', status: status });
        }
      };
      addGuestData(yesEmails, yesList, 'YES');
      addGuestData(noEmails, noList, 'NO');
      addGuestData(maybeEmails, maybeList, 'MAYBE');
      addGuestData(unansweredEmails, unansweredList, 'UNKNOWN');

      result.push({
        id: event.getId(),
        title: title,
        date: date,
        timeRange: timeRange,
        isAllDay: isAllDay,
        startTimeStr: isAllDay ? '09:00' : startH,
        endTimeStr: isAllDay ? '12:00' : endH,
        location: location,
        description: cleanDescriptionText(description),
        googleCalendarUrl: googleCalendarUrl,
        calendarUpdatedAt: (typeof event.getLastUpdated === 'function' && event.getLastUpdated()) ? event.getLastUpdated().toISOString() : '',
        category: category,
        isMatch: isMatch,
        opponent: opponent,
        calendarAttended: calendarAttended,
        attendeesDetail: {
          yes: yesList,
          no: noList,
          maybe: maybeList,
          unanswered: unansweredList,
          yesEmails: yesEmails,
          noEmails: noEmails,
          maybeEmails: maybeEmails,
          unansweredEmails: unansweredEmails
        },
        googleGuests: googleGuests
      });
    });

    return result.reverse();
  } catch (e) {
    SystemLogger.error("Error in getCalendarEvents: " + e.toString());
    // 権限エラーなどが起きた際、画面に意図的にエラー用の予定を表示させてユーザー（開発者）に気づかせる
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return [{
      id: 'error_debug',
      title: '⚠️カレンダー取得エラー',
      date: `${yyyy}/${mm}/${dd}`,
      timeRange: '終日',
      isAllDay: true,
      startTimeStr: '00:00',
      endTimeStr: '23:59',
      location: '',
      description: '【システムエラー】\nカレンダーの取得に失敗しました。\nエラー詳細: ' + e.toString() + '\n\n【原因】\nデプロイ時のアカウント紐付けバグにより、裏側の実行者が「チームアカウント」ではなく「個人アカウント」にすり替わっている可能性が高いです。\n\n【解決策】\n・シークレットウィンドウで fc.benten.tokyo@gmail.com のみにログインした状態で開き、再度「新バージョン」としてデプロイしてください。\n・または、fc.benten.tokyo@gmail.com のカレンダー設定から個人アカウントへ閲覧権限を付与してください。',
      category: 'その他',
      isMatch: false,
      opponent: '',
      calendarAttended: '',
      attendeesDetail: { yes: [], no: [], maybe: [], unanswered: [], yesEmails: [], noEmails: [], maybeEmails: [], unansweredEmails: [] }
    }];
  }
}

/**
 * CalendarApp イベントのゲスト一覧から画面互換の出欠詳細・ゲスト配列を構築する
 * @param {GoogleAppsScript.Calendar.CalendarEvent} event
 * @param {Object} [memberMap]
 * @returns {Object} { calendarAttended, attendeesDetail, googleGuests }
 */
function buildCalendarAppGuestSummary(event, memberMap) {
  memberMap = memberMap || {};
  const teamCalEmail = Config.CALENDAR_ID.toLowerCase();
  const yesList = [];
  const noList = [];
  const maybeList = [];
  const unansweredList = [];
  const yesEmails = [];
  const noEmails = [];
  const maybeEmails = [];
  const unansweredEmails = [];
  const googleGuests = [];

  if (!event) {
    return {
      calendarAttended: '',
      attendeesDetail: {
        yes: yesList, no: noList, maybe: maybeList, unanswered: unansweredList,
        yesEmails: yesEmails, noEmails: noEmails, maybeEmails: maybeEmails, unansweredEmails: unansweredEmails
      },
      googleGuests: googleGuests
    };
  }

  try {
    const guestList = event.getGuestList(true) || [];
    guestList.forEach(g => {
      const email = String(g.getEmail() || '').trim().toLowerCase();
      if (!email || email === teamCalEmail) return;

      let mappedName = memberMap[email] || g.getName() || email;
      if (mappedName === '私' || mappedName === 'me') {
        mappedName = memberMap[email] || (email ? email.split('@')[0] : '');
      }
      if (!mappedName) return;

      const gStatus = g.getGuestStatus();
      let statusCode = 'UNKNOWN';
      if (gStatus === CalendarApp.GuestStatus.YES) {
        statusCode = 'YES';
        if (!yesList.includes(mappedName)) yesList.push(mappedName);
        if (!yesEmails.includes(email)) yesEmails.push(email);
      } else if (gStatus === CalendarApp.GuestStatus.NO) {
        statusCode = 'NO';
        if (!noList.includes(mappedName)) noList.push(mappedName);
        if (!noEmails.includes(email)) noEmails.push(email);
      } else if (gStatus === CalendarApp.GuestStatus.MAYBE) {
        statusCode = 'MAYBE';
        if (!maybeList.includes(mappedName)) maybeList.push(mappedName);
        if (!maybeEmails.includes(email)) maybeEmails.push(email);
      } else {
        if (!unansweredList.includes(mappedName)) unansweredList.push(mappedName);
        if (!unansweredEmails.includes(email)) unansweredEmails.push(email);
      }

      if (!googleGuests.some(gg => gg.email === email)) {
        googleGuests.push({ email: email, name: mappedName, status: statusCode });
      }
    });
  } catch (guestErr) {
    SystemLogger.error('buildCalendarAppGuestSummary error: ' + guestErr.toString());
  }

  return {
    calendarAttended: yesList.join(', '),
    attendeesDetail: {
      yes: yesList,
      no: noList,
      maybe: maybeList,
      unanswered: unansweredList,
      yesEmails: yesEmails,
      noEmails: noEmails,
      maybeEmails: maybeEmails,
      unansweredEmails: unansweredEmails
    },
    googleGuests: googleGuests
  };
}

/**
 * Googleカレンダーのイベントを保存（新規作成・複製・編集）する
 * 
 * @param {Object} payload - イベント情報
 * @returns {Object} 処理結果と最新のイベントリスト
 */
function saveCalendarEvent(payload) {
  try {
    const calendar = CalendarService.getTeamCalendar();
    if (!calendar) {
      return { success: false, error: 'Googleカレンダーが見つかりません。Config.CALENDAR_IDを確認してください。' };
    }

    const title = ensureBentenCalendarTitle(payload.title);
    if (!title) {
      return { success: false, error: 'タイトルを入力してください。' };
    }

    const dateStr = String(payload.date || '').trim().replace(/-/g, '/'); // YYYY/MM/DD
    if (!dateStr) {
      return { success: false, error: '日付を入力してください。' };
    }

    const isAllDay = Boolean(payload.isAllDay);
    const startTimeStr = payload.startTime || '09:00'; // HH:mm
    const endTimeStr = payload.endTime || '12:00';     // HH:mm
    const location = String(payload.location || '').trim();
    const description = String(payload.description || '').trim();
    const guests = Array.isArray(payload.guests) ? payload.guests : [];

    const isDuplicate = Boolean(payload.isDuplicate);
    const eventId = payload.eventId ? String(payload.eventId).trim() : null;

    let event = null;

    if (!isDuplicate) {
      // 📌 編集モード: 既存の予定を確実に特定して上書き更新する
      if (eventId) {
        event = calendar.getEventById(eventId);
        if (!event && eventId.includes('@')) {
          event = calendar.getEventById(eventId.split('@')[0]);
        }
        if (!event && !eventId.includes('@')) {
          event = calendar.getEventById(eventId + '@google.com');
        }
      }

      // IDで見つからない場合、元の予定の日時とタイトルで検索
      if (!event && payload.originalDate) {
        const origParts = String(payload.originalDate).replace(/-/g, '/').split('/');
        if (origParts.length >= 3) {
          const sDay = new Date(Number(origParts[0]), Number(origParts[1]) - 1, Number(origParts[2]), 0, 0, 0);
          const eDay = new Date(Number(origParts[0]), Number(origParts[1]) - 1, Number(origParts[2]), 23, 59, 59);
          const dayEvs = calendar.getEvents(sDay, eDay);
          event = dayEvs.find(e => e.getTitle() === payload.originalTitle) || (dayEvs.length === 1 ? dayEvs[0] : null);
        }
      }

      if (!event) {
        return { success: false, error: '編集対象の既存予定がカレンダーに見つかりませんでした。画面を再読み込みして最新の予定をご確認ください。' };
      }

      // 既存予定を上書き更新
      event.setTitle(title);
      event.setLocation(location);
      event.setDescription(description);

      const parts = dateStr.split('/');
      if (isAllDay) {
        const allDayDate = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        event.setAllDayDate(allDayDate);
      } else {
        const sParts = startTimeStr.split(':');
        const eParts = endTimeStr.split(':');
        const startDt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), Number(sParts[0]), Number(sParts[1]));
        const endDt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), Number(eParts[0]), Number(eParts[1]));
        event.setTime(startDt, endDt);
      }
    } else {
      // 📌 複製（新規作成）モード: 新規に予定を作成
      const parts = dateStr.split('/');
      if (isAllDay) {
        const allDayDate = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        event = calendar.createAllDayEvent(title, allDayDate, {
          location: location,
          description: description
        });
      } else {
        const sParts = startTimeStr.split(':');
        const eParts = endTimeStr.split(':');
        const startDt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), Number(sParts[0]), Number(sParts[1]));
        const endDt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), Number(eParts[0]), Number(eParts[1]));
        event = calendar.createEvent(title, startDt, endDt, {
          location: location,
          description: description
        });
      }
    }

    // ゲスト（参加者）の追加・削除の同期
    if (event) {
      const existingGuestsRaw = event.getGuestList().map(g => String(g.getEmail() || '').trim()).filter(Boolean);
      const existingLowerMap = {};
      existingGuestsRaw.forEach(em => {
        existingLowerMap[em.toLowerCase()] = em;
      });

      const submittedMap = {};
      guests.forEach(g => {
        const trimmed = String(g || '').trim();
        if (trimmed && trimmed.includes('@')) {
          submittedMap[trimmed.toLowerCase()] = trimmed;
        }
      });

      // 追加すべきゲスト（大文字小文字を無視して既存と照合）
      const toAdd = Object.keys(submittedMap)
        .filter(lowerEm => !existingLowerMap[lowerEm])
        .map(lowerEm => submittedMap[lowerEm]);

      // 削除すべきゲスト: 明示的に削除リスト (removedGuests) が送信された場合はその対象のみ削除し、
      // クライアント側の古いキャッシュにより他ユーザーの招待を意図せず削除してしまう事故を防止する
      const hasExplicitRemoved = Array.isArray(payload.removedGuests);
      let toRemove = [];
      if (hasExplicitRemoved) {
        const removedLowerSet = new Set(
          payload.removedGuests.map(g => String(g || '').trim().toLowerCase()).filter(Boolean)
        );
        toRemove = Object.keys(existingLowerMap)
          .filter(lowerEm => removedLowerSet.has(lowerEm) && !submittedMap[lowerEm])
          .map(lowerEm => existingLowerMap[lowerEm]);
      } else {
        toRemove = Object.keys(existingLowerMap)
          .filter(lowerEm => !submittedMap[lowerEm])
          .map(lowerEm => existingLowerMap[lowerEm]);
      }

      toAdd.forEach(em => {
        try {
          event.addGuest(em);
        } catch (gErr) {
          SystemLogger.error('Guest add error (' + em + '): ' + gErr.toString());
        }
      });

      toRemove.forEach(em => {
        try {
          event.removeGuest(em);
        } catch (gErr) {
          SystemLogger.error('Guest remove error (' + em + '): ' + gErr.toString());
        }
      });
    }

    // 🚀 キャッシュの即時破棄（分割キャッシュも含め完全消去）
    clearAppCache();

    // ⚡ 超高速化: 1件の整形済みイベントデータのみを即座に返却（重い全スキャンを完全撤廃）
    const timeRange = isAllDay ? '終日' : (startTimeStr + ' - ' + endTimeStr);
    const catMeta = classifyCalendarEventTitle(title);
    const category = catMeta.category;
    const isMatch = catMeta.isMatch;
    const opponent = catMeta.opponent;

    const memberMap = GasSupabaseService.getMemberMap();
    const guestSummary = buildCalendarAppGuestSummary(event, memberMap);

    const eventResult = {
      id: CalendarService.getCleanEventId(event ? event.getId() : (eventId || '')),
      title: title,
      date: dateStr,
      timeRange: timeRange,
      isAllDay: isAllDay,
      startTimeStr: startTimeStr,
      endTimeStr: endTimeStr,
      location: location,
      description: description,
      category: category,
      isMatch: isMatch,
      opponent: opponent,
      calendarAttended: guestSummary.calendarAttended,
      attendeesDetail: guestSummary.attendeesDetail,
      googleGuests: guestSummary.googleGuests,
      isRegistered: false
    };

    return {
      success: true,
      event: eventResult,
      isNew: isDuplicate,
      message: isDuplicate ? '予定を作成しました' : '予定を更新しました'
    };

  } catch (e) {
    SystemLogger.error('saveCalendarEvent Error: ' + e.toString());
    return { success: false, error: 'カレンダー保存中にエラーが発生しました: ' + e.toString() };
  }
}

/**
 * Googleカレンダーのイベントを削除する
 * 
 * @param {Object} payload - { eventId, originalDate, originalTitle }
 * @returns {Object} 処理結果
 */
function deleteCalendarEvent(payload) {
  try {
    const calendar = CalendarService.getTeamCalendar();
    if (!calendar) {
      return { success: false, error: 'Googleカレンダーが見つかりません。Config.CALENDAR_IDを確認してください。' };
    }

    const eventId = payload.eventId ? String(payload.eventId).trim() : null;
    let event = null;

    if (eventId) {
      event = calendar.getEventById(eventId);
      if (!event && eventId.includes('@')) {
        event = calendar.getEventById(eventId.split('@')[0]);
      }
      if (!event && !eventId.includes('@')) {
        event = calendar.getEventById(eventId + '@google.com');
      }
    }

    // IDで見つからない場合、元の予定の日時とタイトルで検索
    if (!event && payload.originalDate) {
      const origParts = String(payload.originalDate).replace(/-/g, '/').split('/');
      if (origParts.length >= 3) {
        const sDay = new Date(Number(origParts[0]), Number(origParts[1]) - 1, Number(origParts[2]), 0, 0, 0);
        const eDay = new Date(Number(origParts[0]), Number(origParts[1]) - 1, Number(origParts[2]), 23, 59, 59);
        const dayEvs = calendar.getEvents(sDay, eDay);
        event = dayEvs.find(e => e.getTitle() === payload.originalTitle) || (dayEvs.length === 1 ? dayEvs[0] : null);
      }
    }

    if (!event) {
      return { success: false, error: '削除対象の予定がカレンダーに見つかりませんでした。' };
    }

    // Googleカレンダーから削除
    event.deleteEvent();

    // 🚀 キャッシュの即時破棄（分割キャッシュも含め完全消去）
    clearAppCache();

    return {
      success: true,
      deletedId: eventId,
      originalDate: payload.originalDate,
      originalTitle: payload.originalTitle,
      message: '予定を削除しました'
    };

  } catch (e) {
    SystemLogger.error('deleteCalendarEvent Error: ' + e.toString());
    return { success: false, error: 'カレンダー予定の削除中にエラーが発生しました: ' + e.toString() };
  }
}

/**
 * ログインユーザー自身の Google カレンダー出欠ステータス（RSVP）を更新
 * （USER_ACCESSING 権限でアクセス中の本人としてカレンダーを更新）
 * 
 * @param {Object} payload - { eventId, originalDate, originalTitle, status: 'yes'|'no'|'maybe', userEmail, userName }
 * @returns {Object} { success: boolean, event: Object, message: string }
 */
function updateEventAttendance(payload) {
  try {
    if (!payload) return { success: false, error: 'リクエストデータがありません' };

    const eventId = String(payload.eventId || '').trim();
    const originalDate = String(payload.originalDate || '').trim();
    const originalTitle = String(payload.originalTitle || '').trim();
    const status = String(payload.status || '').trim().toLowerCase(); // 'yes' | 'no' | 'maybe'

    const reqUser = (typeof GasSupabaseService.getRequestUser === 'function') ? GasSupabaseService.getRequestUser() : null;
    const verifiedEmail = reqUser
      ? String((reqUser.user && reqUser.user.email) || (reqUser.member && reqUser.member.email) || '').trim().toLowerCase()
      : '';
    let userEmail = verifiedEmail;
    if (!userEmail) {
      userEmail = String(payload.userEmail || '').trim().toLowerCase();
    }
    if (!userEmail) {
      return { success: false, error: 'ユーザーメールアドレスを特定できませんでした' };
    }

    const memberMap = GasSupabaseService.getMemberMap();
    const userName = (reqUser && reqUser.member && reqUser.member.name) || memberMap[userEmail] || payload.userName || userEmail.split('@')[0];

    // CalendarApp.GuestStatus のマッピング
    let targetGuestStatus = CalendarApp.GuestStatus.MAYBE;
    if (status === 'yes') targetGuestStatus = CalendarApp.GuestStatus.YES;
    else if (status === 'no') targetGuestStatus = CalendarApp.GuestStatus.NO;

    const calendar = CalendarService.getTeamCalendar();
    if (!calendar) return { success: false, error: 'カレンダーが見つかりませんでした' };

    let targetEvent = null;
    if (eventId) {
      try {
        targetEvent = calendar.getEventById(eventId);
        if (!targetEvent && eventId.includes('@')) {
          targetEvent = calendar.getEventById(eventId.split('@')[0]);
        }
        if (!targetEvent && !eventId.includes('@')) {
          targetEvent = calendar.getEventById(eventId + '@google.com');
        }
      } catch (e) {}
    }

    if (!targetEvent && originalDate) {
      const origParts = originalDate.replace(/-/g, '/').split('/');
      if (origParts.length >= 3) {
        const sDay = new Date(Number(origParts[0]), Number(origParts[1]) - 1, Number(origParts[2]), 0, 0, 0);
        const eDay = new Date(Number(origParts[0]), Number(origParts[1]) - 1, Number(origParts[2]), 23, 59, 59);
        const dayEvs = calendar.getEvents(sDay, eDay);
        targetEvent = dayEvs.find(e => String(e.getTitle() || '').trim() === originalTitle) || (dayEvs.length === 1 ? dayEvs[0] : null);
      }
    }

    if (!targetEvent) {
      return { success: false, error: 'カレンダーの予定が見つかりませんでした' };
    }

    const actualEventId = targetEvent.getId();

    // 1. チームカレンダー上のゲスト確認
    const guests = targetEvent.getGuestList(true);
    let guestObj = null;
    for (let i = 0; i < guests.length; i++) {
      if (String(guests[i].getEmail() || '').trim().toLowerCase() === userEmail) {
        guestObj = guests[i];
        break;
      }
    }

    const targetStatusStr = (status === 'yes' ? 'accepted' : (status === 'no' ? 'declined' : 'tentative'));
    const wasNewlyInvited = !guestObj && Boolean(userEmail);
    let personalSyncOk = false;
    let patchOk = false;
    let patchErrDetail = '';
    let refreshToken = null;
    try {
      refreshToken = GasSupabaseService.getMemberToken(userEmail);
    } catch (tokErr) {}

    // 2. 既に招待済みで本人カレンダー連携がある場合は、まず本人の OAuth トークンで正規の RSVP 更新を実行
    if (refreshToken && !wasNewlyInvited) {
      try {
        personalSyncOk = CalendarService.updateMemberCalendarAttendanceViaToken(refreshToken, actualEventId, userEmail, status, false);
      } catch (tokenErr) {
        SystemLogger.warn(`[CalendarSync] Personal calendar sync skipped or failed for ${userEmail}: ` + tokenErr.toString());
      }
    }

    // 3. 未招待ゲストの追加、未連携メンバー、または個人カレンダー更新ができなかった場合はチームカレンダー側もパッチ
    if (wasNewlyInvited || !personalSyncOk) {
      try {
        patchOk = CalendarService.patchEventAttendance(Config.CALENDAR_ID, actualEventId, userEmail, userName, targetStatusStr);
        if (patchOk) {
          SystemLogger.info(`[CalendarSync] patchEventAttendance success for ${userEmail} -> ${targetStatusStr}`);
        } else {
          patchErrDetail = `patchEventAttendance returned false for ${userEmail} (${actualEventId}) -> ${targetStatusStr}`;
          SystemLogger.warn(`[CalendarSync] ${patchErrDetail}`);
        }
      } catch (patchErr) {
        patchErrDetail = patchErr.toString();
        SystemLogger.warn(`[CalendarSync] patchEventAttendance exception: ` + patchErrDetail);
      }

      if (refreshToken && wasNewlyInvited && !personalSyncOk) {
        try {
          personalSyncOk = CalendarService.updateMemberCalendarAttendanceViaToken(refreshToken, actualEventId, userEmail, status, true);
        } catch (tokenErr) {
          SystemLogger.warn(`[CalendarSync] Personal calendar sync skipped or failed for ${userEmail}: ` + tokenErr.toString());
        }
      }
    }

    if (!patchOk && !personalSyncOk) {
      // patchOk 失敗かつ個人カレンダー同期も失敗した場合のみ正式エラーとして通知・中断
      SystemLogger.error(`[CalendarSync] Both team and personal calendar updates failed for ${userEmail} (${actualEventId}) -> ${targetStatusStr}` + (patchErrDetail ? ` | ${patchErrDetail}` : ''));
      return {
        success: false,
        error: 'Googleカレンダーへの出欠反映に失敗しました。しばらく経ってから再度お試しください。'
      };
    }

    clearAppCache();

    // 3. 最新の出欠状況リストを生成して返却
    const yesList = [];
    const noList = [];
    const maybeList = [];
    const unansweredList = [];
    const yesEmails = [];
    const noEmails = [];
    const maybeEmails = [];
    const unansweredEmails = [];

    const updatedGuests = targetEvent.getGuestList(true);
    let userIncluded = false;
    updatedGuests.forEach(g => {
      const gEmail = String(g.getEmail() || '').trim().toLowerCase();
      if (gEmail === Config.CALENDAR_ID.toLowerCase()) return;

      const name = memberMap[gEmail] || g.getName() || gEmail;
      let gStatus = g.getGuestStatus();

      if (gEmail === userEmail) {
        gStatus = targetGuestStatus;
        userIncluded = true;
      }

      if (gStatus === CalendarApp.GuestStatus.YES) {
        yesList.push(name);
        if (gEmail) yesEmails.push(gEmail);
      } else if (gStatus === CalendarApp.GuestStatus.NO) {
        noList.push(name);
        if (gEmail) noEmails.push(gEmail);
      } else if (gStatus === CalendarApp.GuestStatus.MAYBE) {
        maybeList.push(name);
        if (gEmail) maybeEmails.push(gEmail);
      } else {
        unansweredList.push(name);
        if (gEmail) unansweredEmails.push(gEmail);
      }
    });

    // ⚡ 招待直後で updatedGuests にまだ反映されていない場合でも、自分を確実に適切なリストに追加
    if (!userIncluded && userEmail) {
      if (status === 'yes') {
        yesList.push(userName);
        yesEmails.push(userEmail);
      } else if (status === 'no') {
        noList.push(userName);
        noEmails.push(userEmail);
      } else if (status === 'maybe') {
        maybeList.push(userName);
        maybeEmails.push(userEmail);
      }
    }

    const sTime = targetEvent.getStartTime();
    const eTime = targetEvent.getEndTime();
    const isAllDay = targetEvent.isAllDayEvent();

    const startH = Utilities.formatDate(sTime, 'Asia/Tokyo', 'HH:mm');
    const endH = Utilities.formatDate(eTime, 'Asia/Tokyo', 'HH:mm');
    const evTitle = targetEvent.getTitle();
    const catMeta = classifyCalendarEventTitle(evTitle);
    const guestSummary = buildCalendarAppGuestSummary(targetEvent, memberMap);
    const guestStatusCode = status === 'yes' ? 'YES' : (status === 'no' ? 'NO' : (status === 'maybe' ? 'MAYBE' : 'UNKNOWN'));
    const mergedGoogleGuests = Array.isArray(guestSummary.googleGuests) ? guestSummary.googleGuests.slice() : [];
    const existingGuest = mergedGoogleGuests.find(gg => String(gg.email || '').trim().toLowerCase() === userEmail);
    if (existingGuest) {
      existingGuest.status = guestStatusCode;
      if (userName) existingGuest.name = userName;
    } else if (userEmail) {
      mergedGoogleGuests.push({ email: userEmail, name: userName || userEmail, status: guestStatusCode });
    }

    const updatedEventData = {
      id: CalendarService.getCleanEventId(targetEvent.getId()),
      title: evTitle,
      date: Utilities.formatDate(sTime, 'Asia/Tokyo', 'yyyy/MM/dd'),
      timeRange: isAllDay ? '終日' : `${startH} - ${endH}`,
      isAllDay: isAllDay,
      startTimeStr: isAllDay ? '09:00' : startH,
      endTimeStr: isAllDay ? '12:00' : endH,
      location: targetEvent.getLocation() || '',
      description: cleanDescriptionText(targetEvent.getDescription()),
      calendarUpdatedAt: new Date().toISOString(),
      category: catMeta.category,
      isMatch: catMeta.isMatch,
      opponent: catMeta.opponent,
      calendarAttended: yesList.join(', '),
      googleGuests: mergedGoogleGuests,
      attendeesDetail: {
        yes: yesList,
        no: noList,
        maybe: maybeList,
        unanswered: unansweredList,
        yesEmails: yesEmails,
        noEmails: noEmails,
        maybeEmails: maybeEmails,
        unansweredEmails: unansweredEmails
      }
    };

    return {
      success: true,
      patchOk: patchOk,
      message: 'Googleカレンダーに出欠を保存しました',
      event: updatedEventData,
      status: status,
      userName: userName,
      userEmail: userEmail
    };

  } catch (err) {
    SystemLogger.error('updateEventAttendance Error: ' + err.toString());
    return { success: false, error: '出欠更新エラー: ' + err.toString() };
  }
}

/**
 * 1月以降（2027/01/01〜）の既存予定に対し、未招待の現役メンバーのみをゲスト追加する（プレビュー）
 */
function previewAddMissingActiveMembersFromJan2027() {
  return _syncMissingActiveMembersFromDate('2027-01-01T00:00:00+09:00', true);
}

/**
 * 1月以降（2027/01/01〜）の既存予定に対し、未招待の現役メンバーのみをゲスト追加する（本番実行）
 */
function runAddMissingActiveMembersFromJan2027() {
  return _syncMissingActiveMembersFromDate('2027-01-01T00:00:00+09:00', false);
}

/**
 * 指定日時以降のチームカレンダー予定へ、未招待の現役メンバーをゲスト追加する共通ヘルパー
 * 既存のゲストおよび回答済みステータスは維持し、未追加メンバーのみを追加する
 *
 * @param {string} timeMinIso - 検索開始日時 (ISO 8601)
 * @param {boolean} dryRun - true の場合は変更せず対象のみログ出力
 * @returns {Object} 実行結果サマリー
 */
function _syncMissingActiveMembersFromDate(timeMinIso, dryRun) {
  const activeMembers = GasSupabaseService.getActiveRegularMembersWithEmail();
  if (!activeMembers || activeMembers.length === 0) {
    throw new Error('現役メンバーの取得に失敗しました（0件）');
  }

  // Supabase 側の回答済み出欠も照合し、万一カレンダー未登録のまま回答済みだった場合もステータスを保持する
  const sbStatusByEventMember = {};
  try {
    const attUrl = `${Config.SUPABASE.URL}/rest/v1/attendance?event_date=gte.2027/01/01&select=event_id,member_id,status`;
    const attRes = UrlFetchApp.fetch(attUrl, {
      method: 'get',
      headers: GasSupabaseService.getHeaders(),
      muteHttpExceptions: true
    });
    if (attRes.getResponseCode() === 200) {
      const attRows = JSON.parse(attRes.getContentText()) || [];
      attRows.forEach(r => {
        const cleanId = CalendarService.getCleanEventId(r.event_id);
        if (cleanId && r.member_id && r.status) {
          sbStatusByEventMember[`${cleanId}::${r.member_id}`] = String(r.status).toLowerCase();
        }
      });
    }
  } catch (e) {
    SystemLogger.warn('[GuestBackfill] Supabase attendance lookup skipped: ' + e.toString());
  }

  const teamCalLower = String(Config.CALENDAR_ID || '').trim().toLowerCase();
  const events = [];
  let pageToken = null;
  do {
    const params = {
      timeMin: timeMinIso,
      singleEvents: true,
      orderBy: 'startTime',
      maxResults: 250
    };
    if (pageToken) params.pageToken = pageToken;
    const calRes = Calendar.Events.list(Config.CALENDAR_ID, params);
    if (calRes && Array.isArray(calRes.items)) {
      events.push.apply(events, calRes.items);
    }
    pageToken = calRes && calRes.nextPageToken ? calRes.nextPageToken : null;
  } while (pageToken);

  const summary = {
    dryRun: !!dryRun,
    activeMemberCount: activeMembers.length,
    scannedEvents: events.length,
    updatedEvents: 0,
    addedGuestsTotal: 0,
    details: []
  };

  events.forEach(item => {
    if (!item || item.status === 'cancelled') return;
    const cleanId = CalendarService.getCleanEventId(item.id);
    const existingAttendees = Array.isArray(item.attendees) ? item.attendees.slice() : [];
    const existingEmails = new Set(
      existingAttendees
        .map(a => String((a && a.email) || '').trim().toLowerCase())
        .filter(Boolean)
    );

    const addedNames = [];
    const nextAttendees = existingAttendees.slice();

    activeMembers.forEach(mem => {
      const em = String(mem.email || '').trim().toLowerCase();
      if (!em || em === teamCalLower || existingEmails.has(em)) return;

      const sbSt = sbStatusByEventMember[`${cleanId}::${mem.member_id}`] || '';
      let respStatus = 'needsAction';
      if (sbSt === 'yes') respStatus = 'accepted';
      else if (sbSt === 'no') respStatus = 'declined';
      else if (sbSt === 'maybe') respStatus = 'tentative';

      nextAttendees.push({
        email: em,
        displayName: mem.name || em,
        responseStatus: respStatus
      });
      existingEmails.add(em);
      addedNames.push(`${mem.name}(${respStatus})`);
    });

    if (addedNames.length === 0) return;

    const dateLabel = (item.start && (item.start.date || item.start.dateTime)) || '';
    if (!dryRun) {
      let patched = false;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          Calendar.Events.patch({ attendees: nextAttendees }, Config.CALENDAR_ID, item.id, { sendUpdates: 'none' });
          patched = true;
          break;
        } catch (err) {
          if (/Rate Limit Exceeded|Quota|429|403/i.test(err.toString()) && attempt < 3) {
            Utilities.sleep(attempt * 800);
            continue;
          }
          throw err;
        }
      }
      if (patched) Utilities.sleep(300);
    }

    summary.updatedEvents++;
    summary.addedGuestsTotal += addedNames.length;
    const entry = {
      id: item.id,
      date: dateLabel,
      title: item.summary || '',
      addedCount: addedNames.length,
      added: addedNames
    };
    summary.details.push(entry);
    SystemLogger.info(`[GuestBackfill${dryRun ? ':DRY' : ''}] ${dateLabel} ${item.summary || ''} -> +${addedNames.length} (${addedNames.join(', ')})`);
  });

  if (!dryRun && summary.updatedEvents > 0) {
    clearAppCache();
  }

  Logger.log(JSON.stringify(summary, null, 2));
  return summary;
}