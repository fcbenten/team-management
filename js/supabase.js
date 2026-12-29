(function () {
  'use strict';

  // 1. Supabase 設定
  const SUPABASE_URL = 'https://pkufnywvnuicragvobaq.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_Ryi3mETQr8QfgwSGyAcD-A_fiQe_abr';
  const GAS_ENDPOINT_URL = 'https://script.google.com/macros/s/AKfycbwhp8W6iNNXy8kdZsIsT4RyPb6B7s9e0Q-plumcst0ChfjG8ck3XJ6irlGlx0c_GpLS/exec';

  let client = null;
  function getClient() {
    if (!client) {
      if (typeof window.supabase !== 'undefined' && typeof window.supabase.createClient === 'function') {
        client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false
          }
        });
      } else {
        console.error('Supabase JS library is not loaded.');
      }
    }
    return client;
  }

  function formatMemberProfileToUser(p) {
    if (!p || !p.member_id) return null;
    const numVal = (p.number !== null && p.number !== undefined && p.number !== '' && !isNaN(p.number))
      ? Number(p.number)
      : 999;
    return {
      id: p.member_id,
      memberId: p.member_id,
      name: p.name || '',
      number: numVal,
      email: p.email || '',
      role: p.role || '',
      position: p.position || '',
      avatarUrl: p.avatar_url || '',
      hasCalendarLink: !!p.has_calendar_link,
      notificationType: p.notification_type || 'none',
      lineLinked: !!p.line_linked,
      pushLinked: !!p.push_linked,
      pushEndpoints: Array.isArray(p.push_endpoints) ? p.push_endpoints : [],
      pushDeviceCount: Number(p.push_device_count || 0)
    };
  }

  function hasCachedAuthSession() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
          const raw = localStorage.getItem(k);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          if (parsed && parsed.access_token) return true;
        }
      }
    } catch (e) {}
    return false;
  }

  async function getAccessToken() {
    const sb = getClient();
    if (!sb || !sb.auth) return '';
    try {
      const { data } = await sb.auth.getSession();
      return (data && data.session && data.session.access_token) || '';
    } catch (e) {
      return '';
    }
  }

  async function ensureActiveAuthSession() {
    const sb = getClient();
    if (!sb || !sb.auth) return null;
    const token = await getAccessToken();
    if (!token) return null;
    try {
      const { data: profile, error } = await sb.rpc('get_my_member_profile');
      if (error || !profile || !profile.member_id) {
        await sb.auth.signOut().catch(() => {});
        return null;
      }
      return formatMemberProfileToUser(profile);
    } catch (e) {
      return null;
    }
  }

  async function signOutAuth() {
    const sb = getClient();
    if (!sb || !sb.auth) return;
    try {
      await sb.auth.signOut();
    } catch (e) {}
  }

  // 2. ユーティリティ
  function normalizeDateStr(d) {
    if (!d) return '';
    return String(d).replace(/-/g, '/').trim();
  }

  function formatSlashDateToday() {
    const dt = new Date();
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const day = String(dt.getDate()).padStart(2, '0');
    return `${y}/${m}/${day}`;
  }

  let _cachedEquipmentContext = {
    rawMaster: [],
    rawItems: [],
    rawEqLogs: [],
    idToMember: {}
  };

  function classifyScheduleEventCategory(ev) {
    if (!ev) return 'その他';
    const rawTitle = String(ev.title || '').trim().replace(/^Benten[\s　]+/i, '').trim();
    const titleUpper = rawTitle.toUpperCase();
    if (titleUpper.includes('公式戦') || titleUpper.includes('都リーグ') || titleUpper.includes('リーグ') || titleUpper.includes('選手権') || titleUpper.includes('カップ') || titleUpper.includes('大会')) {
      return '公式戦';
    }
    if (titleUpper.includes('TRM') || titleUpper.includes('練習試合') || titleUpper.includes(' VS ') || titleUpper.startsWith('VS ') || titleUpper.includes('VS')) {
      return 'TRM';
    }
    if (titleUpper === 'TR' || titleUpper.startsWith('TR ') || titleUpper.endsWith(' TR') || titleUpper.includes('トレーニング') || (titleUpper.includes('練習') && !titleUpper.includes('練習試合'))) {
      return 'TR';
    }
    return (ev.category && ev.category !== 'イベント') ? ev.category : 'その他';
  }

  function normalizePersonKey(val) {
    return String(val || '').replace(/[\s\u3000]+/g, '').trim().toLowerCase();
  }

  function buildDutyHashId(prefix, cleanEvId, slotKey) {
    const input = `${cleanEvId}::${slotKey}`;
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= ch;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
    const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
    return `${prefix}_${hex1}${hex2}`;
  }

  function normalizeEqMemberNumber(mem) {
    if (!mem || mem.number === null || mem.number === undefined || mem.number === '') return 9999;
    const n = Number(mem.number);
    return (!isNaN(n) && n !== 999) ? n : 9999;
  }

  function compareLex(a, b) {
    const sa = String(a || '');
    const sb = String(b || '');
    if (sa < sb) return -1;
    if (sa > sb) return 1;
    return 0;
  }

  function bumpEquipmentDutyStat(statsByYear, yearStr, memberId, dateStr) {
    if (!yearStr || !memberId || memberId === '代理') return;
    if (!statsByYear[yearStr]) statsByYear[yearStr] = {};
    if (!statsByYear[yearStr][memberId]) {
      statsByYear[yearStr][memberId] = { count: 0, lastDate: '' };
    }
    const rec = statsByYear[yearStr][memberId];
    rec.count += 1;
    if (dateStr && (!rec.lastDate || compareLex(dateStr, rec.lastDate) > 0)) {
      rec.lastDate = dateStr;
    }
  }

  function getEventStartMinutesSafe(ev) {
    if (!ev) return 9999;
    if (typeof window !== 'undefined' && typeof window.getEventStartMinutes === 'function') {
      return window.getEventStartMinutes(ev);
    }
    const raw = String(ev.timeRange || ev.startTimeStr || '').trim();
    if (raw === '終日') return -1;
    const m = raw.match(/^(\d{1,2}):(\d{2})/);
    if (!m) return 9999;
    return (Number(m[1]) * 60) + Number(m[2]);
  }

  /**
   * 今後の活動予定に対する備品持参状況・アラート一覧を組み立てる
   * - ボール（COUNT）以外は出席している保管者から「今年度の担当回数が少ない人優先（同数は前回担当が古い人優先）」で1人に割り振る
   * - 確定ログ（代理済・割当済）がある場合はそれを優先表示（ただし割当済の本人が欠席・非出席になった場合は再割当）
   */
  function buildUpcomingEquipment(events, rawMaster, rawItems, rawEqLogs, idToMember) {
    if (!Array.isArray(events) || events.length === 0 || !Array.isArray(rawMaster) || rawMaster.length === 0) {
      return [];
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayMs = today.getTime();
    const todayStr = `${today.getFullYear()}/${('0' + (today.getMonth() + 1)).slice(-2)}/${('0' + today.getDate()).slice(-2)}`;

    const sortedMasters = rawMaster.slice().sort((a, b) => {
      const sa = (a.sort_order !== null && a.sort_order !== undefined) ? Number(a.sort_order) : 999;
      const sb = (b.sort_order !== null && b.sort_order !== undefined) ? Number(b.sort_order) : 999;
      if (sa !== sb) return sa - sb;
      return compareLex(a.equipment_code, b.equipment_code);
    });
    const masterByCode = {};
    sortedMasters.forEach(m => {
      masterByCode[m.equipment_code] = m;
    });

    const sortedItems = (rawItems || []).slice().sort((a, b) => compareLex(a.item_id, b.item_id));
    const itemById = {};
    const itemsByCode = {};
    sortedItems.forEach(it => {
      itemById[it.item_id] = it;
      const code = it.equipment_code;
      if (!itemsByCode[code]) itemsByCode[code] = [];
      itemsByCode[code].push(it);
    });

    const validLogs = (rawEqLogs || [])
      .filter(l => l && (l.item_id || l.assigned_member_id))
      .slice()
      .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

    const sortedUpcoming = events
      .map(ev => {
        const dStr = normalizeDateStr(ev && ev.date);
        const m = dStr.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
        if (!m) return null;
        const normDate = `${m[1]}/${('0' + m[2]).slice(-2)}/${('0' + m[3]).slice(-2)}`;
        const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
        const diffDays = Math.round((dt.getTime() - todayMs) / 86400000);
        if (diffDays < 0) return null;
        const category = classifyScheduleEventCategory(ev);
        if (category !== '公式戦' && category !== 'TRM' && category !== 'TR') return null;
        const startMin = getEventStartMinutesSafe(ev);
        const cleanEvId = cleanEventId(ev.id);
        return { ev, dStr: normDate, timeMs: dt.getTime(), startMin, diffDays, category, cleanEvId };
      })
      .filter(Boolean)
      .sort((a, b) => (a.timeMs - b.timeMs) || (a.startMin - b.startMin) || compareLex(a.cleanEvId, b.cleanEvId));

    const upcomingEvIdSet = new Set(sortedUpcoming.map(x => x.cleanEvId).filter(Boolean));

    // 過去イベント等（sortedUpcoming に含まれない確定実績）の今年度累計を先に集計（同一イベント・同一品目は1回分として集計）
    const dutyStatsByYear = {};
    const historicalLogGroups = {};
    validLogs.forEach(log => {
      const cleanLogEvId = cleanEventId(log.event_id);
      const logDate = normalizeDateStr(log.event_date);
      if (cleanLogEvId && upcomingEvIdSet.has(cleanLogEvId)) return;
      if (!cleanLogEvId && logDate && compareLex(logDate, todayStr) >= 0) return;

      const linkedItem = log.item_id ? itemById[log.item_id] : null;
      const eqCode = linkedItem ? linkedItem.equipment_code : '';
      if (!eqCode) return;
      const mInfo = masterByCode[eqCode];
      if (mInfo && mInfo.rule_type === 'COUNT') return;

      const groupKey = `${cleanLogEvId || ('DATE:' + logDate)}::${eqCode}`;
      if (!historicalLogGroups[groupKey]) historicalLogGroups[groupKey] = [];
      historicalLogGroups[groupKey].push(log);
    });

    Object.values(historicalLogGroups).forEach(logs => {
      const winner = logs.find(l => {
        const st = String(l.status || '').trim();
        return st === '代理済' || st === '手動割当';
      }) || logs[0];
      if (!winner || !winner.assigned_member_id || winner.assigned_member_id === '代理') return;
      const logDate = normalizeDateStr(winner.event_date);
      const yearStr = logDate.slice(0, 4);
      if (/^\d{4}$/.test(yearStr)) {
        bumpEquipmentDutyStat(dutyStatsByYear, yearStr, winner.assigned_member_id, logDate);
      }
    });

    const results = sortedUpcoming.map(({ ev, dStr, diffDays, category, cleanEvId }) => {
      const eventYear = dStr.slice(0, 4);
      const details = ev.attendeesDetail || {};
      const yesNameSet = new Set((details.yes || []).map(normalizePersonKey).filter(Boolean));
      const noNameSet = new Set((details.no || []).map(normalizePersonKey).filter(Boolean));
      const yesEmailSet = new Set((details.yesEmails || []).map(e => String(e || '').trim().toLowerCase()).filter(Boolean));
      const noEmailSet = new Set((details.noEmails || []).map(e => String(e || '').trim().toLowerCase()).filter(Boolean));

      const getMemberAttStatus = (memberId) => {
        if (!memberId) return 'unknown';
        const mem = idToMember ? idToMember[memberId] : null;
        if (!mem) return 'unknown';
        const email = String(mem.email || '').trim().toLowerCase();
        const nameKey = normalizePersonKey(mem.name);
        if ((email && yesEmailSet.has(email)) || (nameKey && yesNameSet.has(nameKey))) return 'yes';
        if ((email && noEmailSet.has(email)) || (nameKey && noNameSet.has(nameKey))) return 'no';
        return 'unknown';
      };

      // このイベントに紐づく保存済みログを抽出
      const eventLogs = validLogs.filter(log => {
        const cleanLogId = cleanEventId(log.event_id);
        const logDate = normalizeDateStr(log.event_date);
        return (cleanEvId && cleanLogId)
          ? (cleanEvId === cleanLogId)
          : (dStr && logDate && dStr === logDate);
      });

      const formatProxyName = (log) => {
        if (log.assigned_member_id && log.assigned_member_id !== '代理') {
          const proxyMem = idToMember ? idToMember[log.assigned_member_id] : null;
          return proxyMem ? proxyMem.name : log.assigned_member_id;
        }
        return '代理';
      };

      // 必要備品マスタをカテゴリ別に判定
      const activeEntries = sortedMasters.map(master => {
        const reqLevel = category === '公式戦'
          ? master.req_official
          : (category === 'TRM' ? master.req_trm : (category === 'TR' ? master.req_tr : 'NONE'));
        if (!reqLevel || reqLevel === 'NONE') return null;
        return { master, reqLevel };
      }).filter(Boolean);

      const eitherEntries = activeEntries.filter(e => e.reqLevel === 'REQUIRED_EITHER');
      let eitherGroupHandled = false;

      // ボール合算カウント（チーム所有＋個人所有）
      const ballCodes = ['BALL_TEAM', 'BALL_PERSONAL'];
      const totalAttendingBalls = ballCodes.reduce((sum, code) => {
        return sum + (itemsByCode[code] || []).filter(it => getMemberAttStatus(it.member_id) === 'yes').length;
      }, 0);

      const slots = [];
      activeEntries.forEach(({ master, reqLevel }) => {
        if (reqLevel === 'REQUIRED_EITHER') {
          if (eitherGroupHandled) return;
          eitherGroupHandled = true;
          const preferredEntry = eitherEntries.find(e => (itemsByCode[e.master.equipment_code] || []).length > 0) || eitherEntries[0];
          const allBibs = eitherEntries.every(e => String(e.master.equipment_code || '').startsWith('BIBS_') || String(e.master.name || '').includes('ビブス'));
          const sortedCodes = eitherEntries.map(e => e.master.equipment_code).sort();
          slots.push({
            code: preferredEntry.master.equipment_code,
            slotKey: allBibs ? 'GROUP_BIBS' : `GROUP_${sortedCodes.join('+')}`,
            name: allBibs ? 'ビブス' : eitherEntries.map(e => e.master.name).join(' / '),
            ruleType: preferredEntry.master.rule_type || 'ROTATION',
            reqLevel: 'REQUIRED_EITHER',
            slotCodes: sortedCodes
          });
          return;
        }
        slots.push({
          code: master.equipment_code,
          slotKey: master.equipment_code,
          name: master.name,
          ruleType: master.rule_type || 'ROTATION',
          reqLevel,
          slotCodes: [master.equipment_code]
        });
      });

      const equipmentStatus = [];
      slots.forEach(slot => {
        const slotCodeSet = new Set(slot.slotCodes);
        const matchingLogs = eventLogs.filter(log => {
          const linkedItem = log.item_id ? itemById[log.item_id] : null;
          return Boolean(linkedItem && slotCodeSet.has(linkedItem.equipment_code));
        });
        const overrideLog = matchingLogs.find(l => {
          const st = String(l.status || '').trim();
          return st === '代理済' || st === '手動割当';
        }) || null;
        const assignedLog = matchingLogs.find(l => {
          const st = String(l.status || '').trim();
          return st !== '代理済' && st !== '手動割当';
        }) || null;

        // 1. ボール（COUNT）：保管している出席者全員で球数カウント
        if (slot.ruleType === 'COUNT') {
          const codeItems = itemsByCode[slot.code] || [];
          const attendingNames = [];
          codeItems.forEach(it => {
            const st = getMemberAttStatus(it.member_id);
            const mem = idToMember && it.member_id ? idToMember[it.member_id] : null;
            if (st === 'yes' && mem && mem.name && !attendingNames.includes(mem.name)) {
              attendingNames.push(mem.name);
            }
          });
          const count = attendingNames.length;
          const totalCovered = (slot.code === 'BALL_TEAM' || slot.code === 'BALL_PERSONAL') ? totalAttendingBalls : count;
          const resolved = overrideLog || assignedLog;
          let isAlert = false;
          let alertLevel = 'NONE';
          if (slot.reqLevel === 'REQUIRED' && !resolved && totalCovered === 0) {
            isAlert = true;
            alertLevel = 'RED';
          } else if (slot.reqLevel === 'RECOMMENDED' && !resolved && totalCovered === 0) {
            isAlert = true;
            alertLevel = 'YELLOW';
          }
          equipmentStatus.push({
            code: slot.code,
            slotKey: slot.slotKey,
            slotCodes: slot.slotCodes,
            name: slot.name,
            ruleType: slot.ruleType,
            count,
            isAlert,
            alertLevel,
            isResolved: Boolean(resolved),
            isManual: false,
            assignedMemberId: resolved ? (resolved.assigned_member_id || null) : null,
            assignedMemberName: resolved ? formatProxyName(resolved) : (attendingNames.length > 0 ? attendingNames.join(', ') : null)
          });
          return;
        }

        // 2. 非COUNT（ビブス・三脚・マーカー・作戦ボード・審判道具等）：1人に絞る
        // 2-a. 手動変更（手動割当）または「解決（代理済）」がある場合は最優先
        if (overrideLog) {
          const overrideStatus = String(overrideLog.status || '').trim();
          const isManualOverride = overrideStatus === '手動割当';
          const overrideMemberId = (overrideLog.assigned_member_id && overrideLog.assigned_member_id !== '代理')
            ? overrideLog.assigned_member_id
            : null;
          if (overrideMemberId && idToMember && idToMember[overrideMemberId]) {
            bumpEquipmentDutyStat(dutyStatsByYear, eventYear, overrideMemberId, dStr);
          }
          equipmentStatus.push({
            code: slot.code,
            slotKey: slot.slotKey,
            slotCodes: slot.slotCodes,
            name: slot.name,
            ruleType: slot.ruleType,
            count: 0,
            isAlert: false,
            alertLevel: 'NONE',
            isResolved: !isManualOverride,
            isManual: isManualOverride,
            assignmentMode: isManualOverride ? 'manual' : 'proxy',
            assignedMemberId: overrideLog.assigned_member_id || null,
            assignedMemberName: formatProxyName(overrideLog)
          });
          return;
        }

        // 2-b. 確定済みの「割当済」ログがあり、その人が現在も「出席」ならそのまま採用
        if (assignedLog && assignedLog.assigned_member_id && assignedLog.assigned_member_id !== '代理') {
          const savedMemberId = assignedLog.assigned_member_id;
          const savedMem = idToMember ? idToMember[savedMemberId] : null;
          if (savedMem && getMemberAttStatus(savedMemberId) === 'yes') {
            bumpEquipmentDutyStat(dutyStatsByYear, eventYear, savedMemberId, dStr);
            equipmentStatus.push({
              code: slot.code,
              slotKey: slot.slotKey,
              slotCodes: slot.slotCodes,
              name: slot.name,
              ruleType: slot.ruleType,
              count: 0,
              isAlert: false,
              alertLevel: 'NONE',
              isResolved: false,
              isManual: false,
              assignmentMode: 'locked',
              assignedMemberId: savedMemberId,
              assignedMemberName: savedMem.name
            });
            return;
          }
        }

        // 2-c. 未確定（または確定者が非出席になった）場合：出席中の保管者から今年度累計最小・前回最古の1人を選定
        const seenMemberIds = new Set();
        const candidates = [];
        let hasExplicitNoHolder = false;
        let totalSlotItems = 0;

        slot.slotCodes.forEach(eCode => {
          const eItems = itemsByCode[eCode] || [];
          totalSlotItems += eItems.length;
          eItems.forEach(it => {
            const st = getMemberAttStatus(it.member_id);
            const mem = idToMember && it.member_id ? idToMember[it.member_id] : null;
            if (st === 'yes' && mem && mem.name && !seenMemberIds.has(it.member_id)) {
              seenMemberIds.add(it.member_id);
              candidates.push({ memberId: it.member_id, member: mem, itemId: it.item_id });
            } else if (st === 'no') {
              hasExplicitNoHolder = true;
            }
          });
        });

        if (candidates.length > 0) {
          const yearStats = dutyStatsByYear[eventYear] || {};
          candidates.sort((a, b) => {
            const statA = yearStats[a.memberId] || { count: 0, lastDate: '' };
            const statB = yearStats[b.memberId] || { count: 0, lastDate: '' };
            if (statA.count !== statB.count) return statA.count - statB.count;
            const dateCmp = compareLex(statA.lastDate, statB.lastDate);
            if (dateCmp !== 0) return dateCmp;
            const numCmp = normalizeEqMemberNumber(a.member) - normalizeEqMemberNumber(b.member);
            if (numCmp !== 0) return numCmp;
            return compareLex(a.memberId, b.memberId);
          });
          const chosen = candidates[0];
          bumpEquipmentDutyStat(dutyStatsByYear, eventYear, chosen.memberId, dStr);
          equipmentStatus.push({
            code: slot.code,
            slotKey: slot.slotKey,
            slotCodes: slot.slotCodes,
            name: slot.name,
            ruleType: slot.ruleType,
            count: 0,
            isAlert: false,
            alertLevel: 'NONE',
            isResolved: false,
            isManual: false,
            assignmentMode: 'auto',
            assignedMemberId: chosen.memberId,
            assignedMemberName: chosen.member.name
          });
          return;
        }

        // 2-d. 出席する保管者が誰もいない場合は不在
        let isAlert = false;
        let alertLevel = 'NONE';
        if (slot.reqLevel === 'REQUIRED' || slot.reqLevel === 'REQUIRED_EITHER') {
          isAlert = true;
          alertLevel = (hasExplicitNoHolder || totalSlotItems === 0) ? 'RED' : 'YELLOW';
        } else if (slot.reqLevel === 'RECOMMENDED') {
          isAlert = true;
          alertLevel = 'YELLOW';
        }

        equipmentStatus.push({
          code: slot.code,
          slotKey: slot.slotKey,
          slotCodes: slot.slotCodes,
          name: slot.name,
          ruleType: slot.ruleType,
          count: 0,
          isAlert,
          alertLevel,
          isResolved: false,
          isManual: false,
          assignmentMode: 'absent',
          assignedMemberId: null,
          assignedMemberName: '不在'
        });
      });

      return {
        eventId: ev.id || cleanEvId,
        eventDate: dStr,
        eventTimeRange: ev.timeRange || '',
        startTimeStr: ev.startTimeStr || '',
        isAllDay: Boolean(ev.isAllDay || ev.timeRange === '終日'),
        eventTitle: String(ev.title || '').trim().replace(/^Benten[\s　]+/i, '').trim(),
        eventCategory: category,
        isWithinOneWeek: diffDays >= 0 && diffDays <= 7,
        hasAlert: equipmentStatus.some(st => st.isAlert),
        equipmentStatus
      };
    }).filter(item => item && item.equipmentStatus && item.equipmentStatus.length > 0);

    if (typeof _cachedEquipmentContext !== 'undefined' && _cachedEquipmentContext && typeof _cachedEquipmentContext === 'object') {
      _cachedEquipmentContext.dutyStatsByYear = dutyStatsByYear;
    }
    return results;
  }

  function syncUpcomingEquipmentToUI(events) {
    const targetEvents = Array.isArray(events) ? events : (window.eventsData || []);
    const upcoming = buildUpcomingEquipment(
      targetEvents,
      _cachedEquipmentContext.rawMaster,
      _cachedEquipmentContext.rawItems,
      _cachedEquipmentContext.rawEqLogs,
      _cachedEquipmentContext.idToMember
    );
    if (window.equipmentState) {
      window.equipmentState.upcomingEquipment = upcoming;
    }
    if (window.initialFullData && window.initialFullData.equipmentData) {
      window.initialFullData.equipmentData.upcomingEquipment = upcoming;
    }
    if (window.homeInitialData && window.homeInitialData.equipmentData) {
      window.homeInitialData.equipmentData.upcomingEquipment = upcoming;
    }
    if (typeof window.updateHomeEquipmentNotice === 'function') {
      window.updateHomeEquipmentNotice();
    }
    if (typeof window.updateScheduleModalEquipmentStatus === 'function') {
      window.updateScheduleModalEquipmentStatus();
    }
    return upcoming;
  }

  let _cachedIdToMember = {};

  function cleanEventId(eid) {
    return String(eid || '').trim().split('@')[0];
  }

  function normalizeAttendanceName(name) {
    return String(name || '').replace(/[\s\u3000]+/g, '').trim().toLowerCase();
  }

  /**
   * カレンダーイベントと Supabase 出欠データを高速マージ
   */
  function mergeEventsWithAttendance(events, rawAttendance, idToMember) {
    const resolvedIdToMember = (idToMember && Object.keys(idToMember).length > 0) ? idToMember : (_cachedIdToMember || {});
    const attendanceByEvent = {};
    (rawAttendance || []).forEach(att => {
      const eid = cleanEventId(att.event_id);
      if (!eid) return;
      if (!attendanceByEvent[eid]) attendanceByEvent[eid] = [];
      const existingIdx = attendanceByEvent[eid].findIndex(a => a.member_id === att.member_id);
      if (existingIdx >= 0) {
        const prevTs = new Date(attendanceByEvent[eid][existingIdx].updated_at || 0).getTime();
        const curTs = new Date(att.updated_at || 0).getTime();
        if (curTs >= prevTs) attendanceByEvent[eid][existingIdx] = att;
      } else {
        attendanceByEvent[eid].push(att);
      }
    });

    return (events || []).map(ev => {
      const cleanEvId = cleanEventId(ev.id);
      const eventAtts = attendanceByEvent[cleanEvId] || attendanceByEvent[ev.id] || [];

      const yesNames = [];
      const noNames = [];
      const maybeNames = [];
      const yesEmails = [];
      const noEmails = [];
      const maybeEmails = [];
      const overriddenNames = new Set();
      const overriddenEmails = new Set();

      eventAtts.forEach(att => {
        const mem = resolvedIdToMember[att.member_id];
        const mName = mem ? mem.name : (att.member_id || '');
        const mEmail = mem ? (mem.email || '').trim().toLowerCase() : '';
        const st = String(att.status || '').toLowerCase();

        if (st === 'yes' || st === 'no' || st === 'maybe') {
          const normName = normalizeAttendanceName(mName);
          if (normName) overriddenNames.add(normName);
          if (mEmail) overriddenEmails.add(mEmail);
        }

        if (st === 'yes') {
          yesNames.push(mName);
          if (mEmail) yesEmails.push(mEmail);
        } else if (st === 'no') {
          noNames.push(mName);
          if (mEmail) noEmails.push(mEmail);
        } else if (st === 'maybe') {
          maybeNames.push(mName);
          if (mEmail) maybeEmails.push(mEmail);
        }
      });

      const existingDetail = ev.attendeesDetail || { yes: [], no: [], maybe: [], unanswered: [], yesEmails: [], noEmails: [], maybeEmails: [], unansweredEmails: [] };
      const keepName = (n) => {
        const norm = normalizeAttendanceName(n);
        return norm && !overriddenNames.has(norm);
      };
      const keepEmail = (e) => {
        const norm = String(e || '').trim().toLowerCase();
        return norm && !overriddenEmails.has(norm);
      };

      const finalYes = Array.from(new Set([...yesNames, ...(existingDetail.yes || []).filter(keepName)]));
      const finalNo = Array.from(new Set([...noNames, ...(existingDetail.no || []).filter(keepName)]));
      const finalMaybe = Array.from(new Set([...maybeNames, ...(existingDetail.maybe || []).filter(keepName)]));
      const finalUnanswered = Array.from(new Set((existingDetail.unanswered || []).filter(keepName)));

      const finalYesEmails = Array.from(new Set([...yesEmails, ...(existingDetail.yesEmails || []).filter(keepEmail)]));
      const finalNoEmails = Array.from(new Set([...noEmails, ...(existingDetail.noEmails || []).filter(keepEmail)]));
      const finalMaybeEmails = Array.from(new Set([...maybeEmails, ...(existingDetail.maybeEmails || []).filter(keepEmail)]));
      const finalUnansweredEmails = Array.from(new Set((existingDetail.unansweredEmails || []).filter(keepEmail)));

      const mergedGoogleGuests = Array.isArray(ev.googleGuests) ? ev.googleGuests.map(g => Object.assign({}, g)) : [];
      eventAtts.forEach(att => {
        const mem = resolvedIdToMember[att.member_id];
        const mEmail = mem && mem.email ? String(mem.email).trim().toLowerCase() : '';
        if (!mEmail) return;
        const st = String(att.status || '').toLowerCase();
        const stCode = st === 'yes' ? 'YES' : (st === 'no' ? 'NO' : (st === 'maybe' ? 'MAYBE' : 'UNKNOWN'));
        const existingG = mergedGoogleGuests.find(g => String(g.email || '').trim().toLowerCase() === mEmail);
        if (existingG) {
          existingG.status = stCode;
          if (mem.name && !existingG.name) existingG.name = mem.name;
        } else {
          mergedGoogleGuests.push({ email: mEmail, name: mem.name || '', status: stCode });
        }
      });

      return {
        ...ev,
        id: cleanEvId || ev.id,
        calendarAttended: finalYes.join(', '),
        googleGuests: mergedGoogleGuests,
        attendeesDetail: {
          ...existingDetail,
          yes: finalYes,
          no: finalNo,
          maybe: finalMaybe,
          unanswered: finalUnanswered,
          yesEmails: finalYesEmails,
          noEmails: finalNoEmails,
          maybeEmails: finalMaybeEmails,
          unansweredEmails: finalUnansweredEmails
        }
      };
    });
  }

  /**
   * Google カレンダー側の最新出欠ステータスを Supabase へ一括同期し、最新出欠配列を返す
   */
  async function syncCalendarAttendanceToSupabase(sb, rawEvents, rawAttendance, baseIdToMember) {
    const latestAttendance = Array.isArray(rawAttendance) ? rawAttendance.map(a => Object.assign({}, a)) : [];
    const idToMember = Object.assign({}, _cachedIdToMember, baseIdToMember || {});
    const emailToMember = {};
    const nameToMemberLocal = {};

    const registerMember = (m) => {
      if (!m) return;
      const mId = m.id || m.memberId;
      if (!mId) return;
      if (!idToMember[mId]) idToMember[mId] = m;
      if (m.email) emailToMember[String(m.email).trim().toLowerCase()] = m;
      if (m.name) {
        const cleanN = normalizeAttendanceName(m.name);
        if (cleanN) nameToMemberLocal[cleanN] = m;
      }
    };

    Object.keys(idToMember).forEach(mid => registerMember(idToMember[mid]));
    try {
      const cachedRoster = localStorage.getItem('fcb_cached_roster');
      if (cachedRoster) {
        (JSON.parse(cachedRoster) || []).forEach(registerMember);
      }
    } catch (e) { }

    if (!sb || !Array.isArray(rawEvents) || rawEvents.length === 0) {
      return { latestAttendance, idToMember };
    }

    const attendanceByEvent = {};
    latestAttendance.forEach(att => {
      const eid = cleanEventId(att.event_id);
      if (!eid) return;
      if (!attendanceByEvent[eid]) attendanceByEvent[eid] = [];
      attendanceByEvent[eid].push(att);
    });

    const myMemberId = (window.currentUser && (window.currentUser.memberId || window.currentUser.id)) || '';
    const hasEmailMap = Object.keys(emailToMember).length > 0;
    const upsertBatch = [];

    for (const ev of rawEvents) {
      const cleanEvId = cleanEventId(ev.id);
      const detail = ev.attendeesDetail || {};
      const eventAtts = attendanceByEvent[cleanEvId] || attendanceByEvent[ev.id] || [];

      const pushUpsert = (mem, status) => {
        if (!mem) return;
        const mId = mem.id || mem.memberId;
        if (!mId) return;
        // 通信中の操作や直近5秒以内のアプリ更新は古いカレンダー状態で上書きしない
        if (myMemberId && mId === myMemberId && window.sessionAttendance && (window.sessionAttendance[cleanEvId] || window.sessionAttendance[ev.id])) {
          return;
        }
        const existing = eventAtts.find(a => a.member_id === mId);
        if (existing && existing.updated_at) {
          const dbUpdatedMs = new Date(existing.updated_at).getTime();
          const ageMs = Date.now() - dbUpdatedMs;
          if (!isNaN(ageMs) && ageMs >= 0 && ageMs < 5000) return;
          if (myMemberId && mId === myMemberId && !isNaN(ageMs) && ageMs >= 0 && ageMs < 60000) return;

          // Googleカレンダーの最終更新時刻がSupabase側より古い（または30秒以内の差）場合は、
          // カレンダー側未反映や主催者変更の巻き戻しによる古いステータスでアプリ側の回答を上書きしない
          if (existing.status !== status && ev.calendarUpdatedAt) {
            const calUpdatedMs = new Date(ev.calendarUpdatedAt).getTime();
            if (!isNaN(calUpdatedMs) && !isNaN(dbUpdatedMs) && calUpdatedMs <= dbUpdatedMs + 30000) {
              return;
            }
          }
        }
        if (!existing || existing.status !== status) {
          const rec = {
            event_id: cleanEvId,
            member_id: mId,
            event_date: ev.date || null,
            event_title: ev.title || null,
            category: ev.category || 'その他',
            status: status,
            updated_at: new Date().toISOString()
          };
          upsertBatch.push(rec);
          const lIdx = latestAttendance.findIndex(a => cleanEventId(a.event_id) === cleanEvId && a.member_id === mId);
          if (lIdx >= 0) latestAttendance[lIdx] = rec;
          else latestAttendance.push(rec);
        }
      };

      const processEmailList = (emails, status) => {
        (emails || []).forEach(em => {
          pushUpsert(emailToMember[String(em).toLowerCase().trim()], status);
        });
      };
      const processNameList = (names, status) => {
        (names || []).forEach(nm => {
          const cleanN = normalizeAttendanceName(nm);
          pushUpsert(nameToMemberLocal[cleanN], status);
        });
      };

      if (hasEmailMap) {
        processEmailList(detail.yesEmails, 'yes');
        processEmailList(detail.noEmails, 'no');
        processEmailList(detail.maybeEmails, 'maybe');
      } else {
        processNameList(detail.yes, 'yes');
        processNameList(detail.no, 'no');
        processNameList(detail.maybe, 'maybe');
      }
    }

    if (upsertBatch.length > 0) {
      console.log(`⚡ [CalendarSync] Syncing ${upsertBatch.length} calendar attendance changes to Supabase...`);
      await sb.from('attendance').upsert(upsertBatch, { onConflict: 'event_id,member_id' });
    }

    return { latestAttendance, idToMember };
  }

  /**
   * バックグラウンドで Google カレンダーの最新イベントを取得し、画面を更新 (初期描画を一切ブロックしない)
   */
  async function fetchLatestEventsInBackground(idToMember, rawAttendance) {
    try {
      const res = await GasApi.getCalendarEvents().catch(() => null);
      if (res && res.success && Array.isArray(res.events)) {
        const sb = getClient();
        let latestRawAttendance = rawAttendance;
        if (sb) {
          try {
            const { data: freshAtt } = await sb.from('attendance').select('*');
            if (Array.isArray(freshAtt)) latestRawAttendance = freshAtt;
          } catch (e) { }
        }
        const synced = await syncCalendarAttendanceToSupabase(sb, res.events, latestRawAttendance, idToMember);
        const merged = mergeEventsWithAttendance(res.events, synced.latestAttendance, synced.idToMember);
        try { localStorage.setItem('fcb_cached_events', JSON.stringify(merged)); } catch (e) { }
        window.eventsData = merged;
        syncUpcomingEquipmentToUI(merged);
        if (typeof renderCalendar === 'function') {
          renderCalendar(window.calYear || new Date().getFullYear(), (window.calMonth !== undefined) ? window.calMonth : new Date().getMonth());
        }
        if (typeof renderAgendaList === 'function') {
          renderAgendaList();
        }
        if (typeof updateUnansweredBadges === 'function') {
          updateUnansweredBadges();
        }
        if (typeof window.refreshAnnouncementBell === 'function') {
          window.refreshAnnouncementBell();
        }
        console.log(`⚡ [CalendarBackground] Successfully refreshed ${res.events.length} events in background.`);
      }

      // バックグラウンドでカレンダー出欠統計を最新化（Supabase View）
      try {
        const calData = await SupabaseService.getCalendarAttendance(String(new Date().getFullYear()));
        if (calData) {
          try { localStorage.setItem('fcb_cached_cal_attendance', JSON.stringify(calData)); } catch (e) { }
          window.calendarAttendanceCache = window.calendarAttendanceCache || {};
          window.calendarAttendanceCache[calData.year || String(new Date().getFullYear())] = calData;
          window.calendarAttendanceData = calData;
          if (typeof filterAndRenderRankings === 'function') {
            filterAndRenderRankings();
          }
        }
      } catch (e) {
        console.warn('[CalendarBackground] Attendance fetch warning:', e);
      }

    } catch (e) {
      console.warn('[CalendarBackground] Error in background fetch:', e);
    }
  }

  /**
   * 試合一覧・シーズン配列を構築する共通ヘルパー
   */
  function buildMatchesHistoryPayload(rawMatches, rawScoreLogs, idToMember) {
    const logMap = {};
    (rawScoreLogs || []).forEach(l => {
      if (!logMap[l.match_id]) logMap[l.match_id] = [];
      const pMem = idToMember[l.member_id];
      const aMem = idToMember[l.assist_member_id];
      logMap[l.match_id].push({
        logId: l.log_id,
        period: l.period || '',
        min: l.minute || 0,
        type: l.log_type,
        player: pMem ? pMem.name : '不明',
        memberId: l.member_id,
        assist: aMem ? aMem.name : (l.assist_member_id ? '不明' : ''),
        assistMemberId: l.assist_member_id
      });
    });

    const seasonSet = new Set();
    const matches = (rawMatches || []).map(m => {
      const dateStr = normalizeDateStr(m.match_date);
      const matchYear = dateStr.match(/^(\d{4})/);
      const yearStr = matchYear ? matchYear[1] : '';
      if (yearStr) seasonSet.add(yearStr);

      const mLogs = logMap[m.match_id] || [];
      const halfScores = { my1st: 0, opp1st: 0, my2nd: 0, opp2nd: 0, myExt: 0, oppExt: 0 };
      mLogs.forEach(l => {
        if (l.type === '得点') {
          if (l.period === '前半') halfScores.my1st++;
          else if (l.period === '後半') halfScores.my2nd++;
          else if (l.period === '延長') halfScores.myExt++;
        } else if (l.type === '相手得点') {
          if (l.period === '前半') halfScores.opp1st++;
          else if (l.period === '後半') halfScores.opp2nd++;
          else if (l.period === '延長') halfScores.oppExt++;
        }
      });

      const momMem = idToMember[m.mom_member_id];
      return {
        matchId: m.match_id,
        date: dateStr,
        year: yearStr,
        category: m.category || 'TRM',
        opponent: m.opponent || '未設定',
        myScore: m.my_score || 0,
        oppScore: m.opp_score || 0,
        result: m.result || '引き分け',
        attended: m.attended_players || '',
        location: m.location || '',
        mom: momMem ? momMem.name : (m.mom_member_id ? '不明' : 'なし'),
        momMemberId: m.mom_member_id,
        halfScores: halfScores,
        logs: mLogs
      };
    });

    const seasons = Array.from(seasonSet).sort((a, b) => b - a);
    return { matches: matches, seasons: seasons };
  }

  /**
   * カレンダー出欠集計オブジェクトを構築する共通ヘルパー
   */
  function buildCalendarAttendancePayload(roster, rawAttStats, rawAttendance, seasonYear) {
    const targetYear = String(seasonYear || new Date().getFullYear());
    const currentYearStr = String(new Date().getFullYear());
    const calPlayers = {};
    const emptyCat = () => ({ invited: 0, attended: 0, rate: 0 });
    const ensurePlayer = (name) => {
      if (!calPlayers[name]) {
        calPlayers[name] = {
          name: name,
          all: emptyCat(),
          '公式戦': emptyCat(),
          'TRM': emptyCat(),
          'TR': emptyCat(),
          'その他': emptyCat()
        };
      }
      return calPlayers[name];
    };

    (roster || []).forEach(m => { if (m && m.name) ensurePlayer(m.name); });

    const seasonAttRows = (rawAttendance || []).filter(a => {
      const y = String(a.event_date || '').replace(/-/g, '/').slice(0, 4);
      return y === targetYear;
    });

    if (targetYear !== currentYearStr || !Array.isArray(rawAttStats)) {
      const idToName = {};
      (roster || []).forEach(m => { if (m && (m.memberId || m.id)) idToName[m.memberId || m.id] = m.name; });
      const classifyTitle = (title) => {
        const t = String(title || '');
        if (t.includes('公式') || t.includes('リーグ') || t.includes('大会')) return '公式戦';
        if (t.toUpperCase().includes('TRM') || t.includes('練習試合')) return 'TRM';
        if (t.toUpperCase().includes('TR') || t.includes('練習')) return 'TR';
        return 'その他';
      };
      seasonAttRows.forEach(a => {
        const pName = idToName[a.member_id];
        if (!pName) return;
        const p = ensurePlayer(pName);
        const cat = classifyTitle(a.event_title);
        p.all.invited++;
        p[cat].invited++;
        if (String(a.status || '').toLowerCase() === 'yes') {
          p.all.attended++;
          p[cat].attended++;
        }
      });
      Object.values(calPlayers).forEach(p => {
        ['all', '公式戦', 'TRM', 'TR', 'その他'].forEach(k => {
          p[k].rate = p[k].invited > 0 ? Math.round((p[k].attended / p[k].invited) * 100) : 0;
        });
      });
    } else {
      (rawAttStats || []).forEach(st => {
        const mName = st.member_name;
        if (!mName) return;
        const p = ensurePlayer(mName);
        const tot = Number(st.total_events || 0);
        const att = Number(st.attended_events || 0);
        p.all = { invited: tot, attended: att, rate: tot > 0 ? Math.round((att / tot) * 100) : 0 };
        const pairs = [
          ['公式戦', 'invited_official', 'attended_official'],
          ['TRM', 'invited_trm', 'attended_trm'],
          ['TR', 'invited_tr', 'attended_tr'],
          ['その他', 'invited_other', 'attended_other']
        ];
        pairs.forEach(([key, invCol, attCol]) => {
          const inv = Number(st[invCol] || 0);
          const atc = Number(st[attCol] || 0);
          p[key] = { invited: inv, attended: atc, rate: inv > 0 ? Math.round((atc / inv) * 100) : 0 };
        });
      });
    }

    return {
      year: targetYear,
      updatedAt: new Date().toISOString(),
      players: calPlayers
    };
  }

  /**
   * 掲示板一覧ペイロード（posts / pinnedPosts / activeMemberCount）を構築する共通ヘルパー
   */
  function buildBulletinDataPayload(rawBulletin, rawComments, rawReads, roster, idToMember) {
    const activeMembersList = (roster || []).filter(m => {
      if (!m) return false;
      const mName = String(m.name || '').trim();
      const mId = String(m.memberId || m.id || '').trim();
      const isSpecial = m.memberType === 'SPECIAL' || ['助っ人', 'OG', 'なし'].includes(mName) || mId.includes('SPECIAL');
      const isPast = !!m.isPast || !!m.is_past || m.memberType === 'PAST';
      const isSuspended = !!m.isSuspended || !!m.is_suspended || m.memberType === 'SUSPENDED';
      return !isSpecial && !isPast && !isSuspended;
    });
    const activeMemberIdSet = new Set(activeMembersList.map(m => m.memberId || m.id));

    const readersByPost = {};
    (rawReads || []).forEach(r => {
      if (!r.member_id || !activeMemberIdSet.has(r.member_id)) return;
      const rMember = idToMember[r.member_id];
      if (!rMember || !rMember.name) return;
      if (!readersByPost[r.post_id]) readersByPost[r.post_id] = [];
      readersByPost[r.post_id].push({
        memberId: r.member_id,
        memberName: rMember.name,
        readAt: r.read_at
      });
    });

    const commentsByPost = {};
    (rawComments || []).forEach(c => {
      if (!commentsByPost[c.post_id]) commentsByPost[c.post_id] = [];
      const cAuthor = idToMember[c.author_member_id];
      commentsByPost[c.post_id].push({
        id: c.comment_id,
        postId: c.post_id,
        authorId: c.author_member_id,
        authorName: cAuthor ? cAuthor.name : '不明',
        authorAvatar: cAuthor ? cAuthor.avatarUrl : '',
        content: c.content,
        createdAt: c.created_at
      });
    });

    const bulletinPosts = (rawBulletin || []).map(p => {
      const pAuthor = idToMember[p.author_member_id];
      const postReaders = readersByPost[p.post_id] || [];
      const readMemberIds = new Set(postReaders.map(r => r.memberId));
      const unreadMembers = activeMembersList
        .filter(m => !readMemberIds.has(m.memberId || m.id))
        .map(m => ({
          memberId: m.memberId || m.id,
          memberName: m.name
        }));

      return {
        id: p.post_id,
        category: p.category || '連絡',
        title: p.title,
        content: p.content,
        eventId: p.event_id || '',
        eventTitle: p.event_title || '',
        eventDate: p.event_date || '',
        isPinned: !!p.is_pinned,
        authorId: p.author_member_id,
        authorName: p.author_member_name || (pAuthor ? pAuthor.name : '不明'),
        authorAvatar: p.author_avatar_url || (pAuthor ? pAuthor.avatarUrl : ''),
        createdAt: p.created_at,
        updatedById: p.updated_by_member_id,
        updatedAt: p.updated_at,
        readCount: postReaders.length,
        commentCount: Number(p.comment_count || 0),
        comments: commentsByPost[p.post_id] || [],
        readers: postReaders,
        unreadMembers: unreadMembers
      };
    });

    return {
      success: true,
      posts: bulletinPosts,
      pinnedPosts: bulletinPosts.filter(p => p.isPinned),
      totalUnreadCount: 0,
      activeMemberCount: activeMembersList.length
    };
  }

  // 3. SupabaseService 本体
  const SupabaseService = {
    getClient: getClient,

    /**
     * アプリ初期データを Supabase から並列一括取得 (0.2〜0.4秒)
     */
    async getInitialData(forceRefresh) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが初期化されていません。');

      const t0 = performance.now();

      // カレンダーイベントおよび出欠バッチ集計はキャッシュから即座に同期展開（GASの3〜5秒ブロックを完全排除し0秒描画）
      let initialEvents = [];
      let initialCalAttendance = null;
      try {
        const cached = localStorage.getItem('fcb_cached_events');
        if (cached) initialEvents = JSON.parse(cached);
        const cachedAtt = localStorage.getItem('fcb_cached_cal_attendance');
        if (cachedAtt) initialCalAttendance = JSON.parse(cachedAtt);
      } catch (e) { }

      const curYear = new Date().getFullYear();

      // 14テーブル＋ビューを並列一括フェッチ (Supabase のみ: 0.15〜0.25秒で即時完了)
      const [
        resMyProfile,
        resMembers,
        resGuestDir,
        resMatches,
        resScoreLogs,
        resAttendance,
        resMaster,
        resItems,
        resEqLogs,
        resBulletin,
        resComments,
        resReads,
        resAttStats,
        resFeeSettings,
        resFeePayments,
        resOpenOrders,
        resOrderItems
      ] = await Promise.all([
        sb.rpc('get_my_member_profile'),
        sb.from('members').select('member_id, name, number, role, position, avatar_url, member_type, is_past, is_suspended, has_calendar_link').order('member_id'),
        sb.rpc('get_schedule_guest_directory'),
        sb.from('matches').select('*').order('match_date', { ascending: false }),
        sb.from('score_logs').select('*'),
        sb.from('attendance').select('*'),
        sb.from('equipment_master').select('*').order('sort_order'),
        sb.from('equipment_items').select('*').order('item_id'),
        sb.from('equipment_event_logs').select('*').order('created_at', { ascending: false }),
        sb.from('view_bulletin_summary').select('*').order('is_pinned', { ascending: false }).order('created_at', { ascending: false }),
        sb.from('bulletin_comments').select('*').eq('is_deleted', false).order('created_at', { ascending: true }),
        sb.from('bulletin_reads').select('*'),
        sb.from('view_player_attendance_stats').select('*'),
        sb.from('annual_fee_settings').select('*').eq('fiscal_year', curYear).limit(1),
        sb.from('team_fee_payments').select('fiscal_year, member_id, fee_type, fee_month, status, is_lump_sum').eq('fiscal_year', curYear),
        sb.from('merchandise_orders').select('order_id, title, category, due_date, is_closed').eq('is_closed', false).order('created_at', { ascending: false }),
        sb.from('merchandise_order_items').select('item_id, order_id, member_id, amount, payment_status')
      ]);

      const myProfile = (resMyProfile && !resMyProfile.error && resMyProfile.data) ? resMyProfile.data : null;
      const formattedCurrentUser = formatMemberProfileToUser(myProfile);
      const isCurrentAdmin = !!(myProfile && ['代表', '副代表', '管理者', 'admin'].includes(String(myProfile.role || '').trim()));

      const t1 = performance.now();
      console.log(`[Supabase] Parallel fetch completed in ${(t1 - t0).toFixed(1)} ms.`);

      // メンバー辞書の作成（機微情報を含まない公開ディレクトリ＋予定招待用メール）
      const guestEmailById = {};
      const guestDirRows = (resGuestDir && !resGuestDir.error && Array.isArray(resGuestDir.data)) ? resGuestDir.data : [];
      guestDirRows.forEach(gd => {
        if (gd && gd.member_id && gd.email) {
          guestEmailById[gd.member_id] = String(gd.email).trim();
        }
      });

      const rawMembers = resMembers.data || [];
      const idToMember = {};
      const nameToMember = {};
      const memberMap = {}; // email -> name
      const playerNumbers = {};
      const playerPositions = {};
      const playerAvatars = {};

      const roster = [];
      const adminRoster = [];
      rawMembers.forEach(m => {
        const isSpecial = (m.member_type === 'SPECIAL' || ['MBR-SPECIAL-GUEST', 'MBR-SPECIAL-OG', 'MBR-SPECIAL-NONE'].includes(m.member_id) || ['助っ人', 'OG', 'なし'].includes(m.name));
        const isPast = !!m.is_past || m.member_type === 'PAST';
        const isSuspended = !isPast && (!!m.is_suspended || m.member_type === 'SUSPENDED');

        const numVal = (m.number !== null && m.number !== '' && !isNaN(m.number)) ? Number(m.number) : null;
        const memberEmail = guestEmailById[m.member_id] || '';
        const formatted = {
          memberId: m.member_id,
          id: m.member_id,
          name: m.name,
          number: numVal !== null ? numVal : 999,
          role: m.role || '',
          position: m.position || '',
          email: memberEmail,
          avatarUrl: m.avatar_url || '',
          hasCalendarLink: !!m.has_calendar_link,
          hasToken: !!m.has_calendar_link,
          isPast: isPast,
          isSuspended: isSuspended,
          memberType: isSpecial ? 'SPECIAL' : (isPast ? 'PAST' : 'REGULAR')
        };

        // 全レコードを逆引き用辞書には登録（試合ログや過去スタッツの選手名解決用）
        idToMember[m.member_id] = formatted;
        if (m.name) nameToMember[m.name] = formatted;
        if (memberEmail && m.name) {
          memberMap[memberEmail.toLowerCase()] = m.name;
        }
        if (m.name && numVal !== null) {
          playerNumbers[m.name] = numVal;
          if (m.position) playerPositions[m.name] = m.position;
          playerAvatars[m.name] = m.avatar_url || '';
        }

        // 通常の名簿一覧（roster）には正規の現役メンバー（休部中の部員も含む！くくりは現役）
        if (!isSpecial && !isPast) {
          roster.push(formatted);
        }
      });

      if (isCurrentAdmin) {
        try {
          const adminListRes = await SupabaseService.getAdminMemberList();
          if (adminListRes && adminListRes.success && Array.isArray(adminListRes.roster)) {
            adminRoster.push(...adminListRes.roster);
          }
        } catch (e) { }
      }
      window.nameToMember = nameToMember;

      // 試合記録 & 得点詳細の組み立て
      const rawMatches = resMatches.data || [];
      const rawScoreLogs = resScoreLogs.data || [];
      const history = buildMatchesHistoryPayload(rawMatches, rawScoreLogs, idToMember);
      const matches = history.matches;

      // スタッツ計算 (現役部員のみ対象・OB/特殊枠は完全除外)
      const pastMemberNames = new Set(
        rawMembers
          .filter(m => !!m.is_past || m.member_type === 'PAST' || m.member_type === 'SPECIAL' || ['助っ人', 'OG', 'なし'].includes(m.name))
          .map(m => m.name)
      );

      const statsMap = {};
      roster.forEach(mem => {
        if (!mem.isPast && mem.memberType === 'REGULAR') {
          statsMap[mem.name] = { name: mem.name, games: 0, goals: 0, assists: 0, mom: 0, points: 0 };
        }
      });

      matches.forEach(m => {
        const attendedArr = (m.attended || '').split(',').map(s => s.trim()).filter(Boolean);
        attendedArr.forEach(pName => {
          if (pastMemberNames.has(pName)) return;
          if (!statsMap[pName]) statsMap[pName] = { name: pName, games: 0, goals: 0, assists: 0, mom: 0, points: 0 };
          statsMap[pName].games++;
        });

        if (m.mom && m.mom !== 'なし' && m.mom !== '-' && m.mom !== '不明' && !pastMemberNames.has(m.mom)) {
          if (!statsMap[m.mom]) statsMap[m.mom] = { name: m.mom, games: 0, goals: 0, assists: 0, mom: 0, points: 0 };
          statsMap[m.mom].mom++;
        }

        (m.logs || []).forEach(l => {
          if (l.type === '得点' && l.player && l.player !== '不明' && l.player !== 'OG' && l.player !== '助っ人' && !pastMemberNames.has(l.player)) {
            if (!statsMap[l.player]) statsMap[l.player] = { name: l.player, games: 0, goals: 0, assists: 0, mom: 0, points: 0 };
            statsMap[l.player].goals++;
          }
          if (l.assist && l.assist !== '不明' && l.assist !== '-' && l.assist !== 'なし' && l.assist !== 'OG' && l.assist !== '助っ人' && !pastMemberNames.has(l.assist)) {
            if (!statsMap[l.assist]) statsMap[l.assist] = { name: l.assist, games: 0, goals: 0, assists: 0, mom: 0, points: 0 };
            statsMap[l.assist].assists++;
          }
        });
      });

      const stats = Object.values(statsMap)
        .filter(s => !pastMemberNames.has(s.name))
        .map(s => {
          s.points = s.goals + s.assists;
          return s;
        });

      // 出欠データの構造化
      const rawAttendance = resAttendance.data || [];
      const attendanceByEvent = {};
      rawAttendance.forEach(att => {
        const eid = cleanEventId(att.event_id);
        if (!eid) return;
        if (!attendanceByEvent[eid]) {
          attendanceByEvent[eid] = { yes: [], no: [], maybe: [], unanswered: [], yesEmails: [], noEmails: [], maybeEmails: [], unansweredEmails: [] };
        }
        const mObj = idToMember[att.member_id];
        const mName = mObj ? mObj.name : att.member_id;
        const mEmail = mObj ? mObj.email : '';
        const st = (att.status || '').toLowerCase();
        if (st === 'yes') {
          attendanceByEvent[eid].yes.push(mName);
          if (mEmail) attendanceByEvent[eid].yesEmails.push(mEmail);
        } else if (st === 'no') {
          attendanceByEvent[eid].no.push(mName);
          if (mEmail) attendanceByEvent[eid].noEmails.push(mEmail);
        } else if (st === 'maybe') {
          attendanceByEvent[eid].maybe.push(mName);
          if (mEmail) attendanceByEvent[eid].maybeEmails.push(mEmail);
        }
      });

      const rawMaster = resMaster.data || [];
      const rawItems = resItems.data || [];
      const rawEqLogs = resEqLogs.data || [];
      _cachedEquipmentContext = {
        rawMaster,
        rawItems,
        rawEqLogs,
        idToMember
      };

      const masterList = rawMaster.map(m => ({
        code: m.equipment_code,
        equipmentCode: m.equipment_code,
        name: m.name,
        ruleType: m.rule_type,
        reqTR: m.req_tr,
        reqTRM: m.req_trm,
        reqOfficial: m.req_official,
        notes: m.notes || '',
        sortOrder: m.sort_order
      }));

      const items = rawItems.map(it => {
        const hMem = idToMember[it.member_id];
        const mName = hMem ? hMem.name : (it.member_id ? '不明な部員' : '未割当');
        const mNum = (hMem && hMem.number != null && hMem.number !== '' && Number(hMem.number) !== 999) ? hMem.number : null;
        const mAvatar = hMem ? (hMem.avatarUrl || '') : '';
        return {
          id: it.item_id,
          itemId: it.item_id,
          code: it.equipment_code,
          itemCode: it.equipment_code,
          equipmentCode: it.equipment_code,
          name: it.item_name,
          holderId: it.member_id,
          memberId: it.member_id,
          holderName: mName,
          memberName: mName,
          holderNumber: mNum,
          memberNumber: mNum,
          memberAvatarUrl: mAvatar,
          status: it.status || '保管中',
          notes: it.notes || '',
          updatedAt: it.updated_at ? normalizeDateStr(it.updated_at) : ''
        };
      });

      // 7. キャッシュイベントと Supabase 出欠を即時同期マージ (0ms で画面描画を即時解放)
      _cachedIdToMember = idToMember;
      const mergedEvents = mergeEventsWithAttendance(initialEvents, resAttendance.data || [], idToMember);
      const upcomingEquipment = buildUpcomingEquipment(
        mergedEvents,
        rawMaster,
        rawItems,
        rawEqLogs,
        idToMember
      );

      const equipmentData = {
        success: true,
        masterList: masterList,
        itemsList: items,
        items: items,
        logs: rawEqLogs,
        upcomingEquipment: upcomingEquipment,
        isAdmin: true
      };

      // 掲示板データの構造化
      const bulletinData = buildBulletinDataPayload(
        resBulletin.data || [],
        resComments.data || [],
        resReads ? (resReads.data || []) : [],
        roster,
        idToMember
      );

      // 8. Supabase 集計ビュー (view_player_attendance_stats) からカレンダー出欠オブジェクトをリアルタイム構築 (0ms)
      const currentYearStr = new Date().getFullYear().toString();
      const calendarAttendancePayload = buildCalendarAttendancePayload(
        roster,
        resAttStats.data || [],
        resAttendance.data || [],
        currentYearStr
      );
      window.calendarAttendanceCache = window.calendarAttendanceCache || {};
      window.calendarAttendanceCache[currentYearStr] = calendarAttendancePayload;
      window.calendarAttendanceData = calendarAttendancePayload;

      // バックグラウンドで Google カレンダーの最新イベントを非同期取得 (初期描画を一切ブロックしない)
      setTimeout(() => {
        fetchLatestEventsInBackground(idToMember, resAttendance.data || []);
      }, 50);

      try {
        if (adminRoster.length > 0) {
          localStorage.setItem('fcb_cached_admin_roster', JSON.stringify(adminRoster));
        } else {
          localStorage.removeItem('fcb_cached_admin_roster');
        }
      } catch (e) { }

      const accountingAlertsData = {
        fiscalYear: curYear,
        yearSettings: (resFeeSettings && resFeeSettings.data && resFeeSettings.data[0]) || null,
        feePayments: (resFeePayments && resFeePayments.data) || [],
        orders: (resOpenOrders && resOpenOrders.data) || [],
        orderItems: (resOrderItems && resOrderItems.data) || []
      };

      // 最終返却ペイロード (既存フロントエンドがそのまま受け取れる完全互換構造)
      return {
        success: true,
        currentUser: formattedCurrentUser,
        roster: roster,
        adminRoster: adminRoster,
        adminMemberList: adminRoster,
        memberMap: memberMap,
        playerNumbers: playerNumbers,
        playerPositions: playerPositions,
        playerAvatars: playerAvatars,
        history: history,
        stats: stats,
        equipmentData: equipmentData,
        bulletinData: bulletinData,
        accountingAlertsData: accountingAlertsData,
        calendarAttendance: calendarAttendancePayload,
        events: mergedEvents
      };
    },

    /**
     * 出欠ステータスの即時更新 (PWA -> Supabase, 非同期でカレンダー同期)
     */
    async updateEventAttendance(payload) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const eventId = cleanEventId(payload.eventId);
      let memberId = payload.memberId;

      // 1. memberId が未指定の場合、名前またはメールから確実に逆引き解決
      const targetName = payload.userName || (window.currentUser ? window.currentUser.name : '');
      const targetEmail = (payload.userEmail || (window.currentUser ? window.currentUser.email : '')).toLowerCase().trim();

      if (!memberId && window.currentUser) {
        memberId = window.currentUser.memberId || window.currentUser.id;
      }

      if (!memberId) {
        try {
          const cachedRoster = localStorage.getItem('fcb_cached_roster');
          if (cachedRoster) {
            const rList = JSON.parse(cachedRoster);
            const found = (rList || []).find(m => {
              if (targetEmail && m.email && String(m.email).toLowerCase().trim() === targetEmail) return true;
              if (targetName && m.name && String(m.name).replace(/[\s\u3000]+/g, '').toLowerCase() === String(targetName).replace(/[\s\u3000]+/g, '').toLowerCase()) return true;
              return false;
            });
            if (found) {
              memberId = found.id || found.memberId;
            }
          }
        } catch (e) { }
      }

      const status = String(payload.status || 'maybe').toLowerCase();
      const comment = payload.comment || null;
      const category = payload.category || payload.originalCategory || 'その他';

      // 2. ロールバック用に既存レコードを取得してから Supabase attendance に UPSERT
      let prevAttRow = null;
      if (eventId && memberId) {
        try {
          const { data: existingRow } = await sb
            .from('attendance')
            .select('*')
            .eq('event_id', eventId)
            .eq('member_id', memberId)
            .maybeSingle();
          if (existingRow) prevAttRow = existingRow;
        } catch (e) { }

        const { error: attError } = await sb.from('attendance').upsert({
          event_id: eventId,
          member_id: memberId,
          event_date: payload.originalDate || null,
          event_title: payload.originalTitle || null,
          category: category,
          status: status,
          comment: comment,
          updated_at: new Date().toISOString()
        }, {
          onConflict: 'event_id,member_id'
        });

        if (attError) {
          console.error('[Supabase] Attendance UPSERT error:', attError);
          throw attError;
        } else {
          console.log(`[Supabase] Attendance updated: ${eventId} -> ${memberId}: ${status}`);
        }
      } else {
        console.warn('[Supabase] Missing eventId or memberId for Supabase UPSERT, proceeding to calendar sync:', { eventId, memberId });
      }

      // 3. 出欠変更をローカル集計データへ即時反映し、ランキング・個人成績を 0 秒リアルタイム再描画
      try {
        const pName = targetName || (window.currentUser ? window.currentUser.name : null);
        if (pName && window.calendarAttendanceData && window.calendarAttendanceData.players) {
          const pRec = window.calendarAttendanceData.players[pName];
          if (pRec) {
            const prevAttended = pRec.all.attended;
            if (status === 'yes') {
              pRec.all.attended++;
              if (pRec[category]) pRec[category].attended++;
            } else if (prevAttended > 0) {
              pRec.all.attended = Math.max(0, pRec.all.attended - 1);
              if (pRec[category] && pRec[category].attended > 0) pRec[category].attended--;
            }
            if (typeof filterAndRenderRankings === 'function') {
              filterAndRenderRankings();
            }
            if (typeof filterAndRenderPersonalStats === 'function') {
              filterAndRenderPersonalStats();
            }
          }
        }
        syncUpcomingEquipmentToUI();
      } catch (uiErr) {
        console.warn('[RealtimeUpdate] UI update warning:', uiErr);
      }

      const rollbackSupabaseAttendance = async () => {
        if (!eventId || !memberId) return;
        try {
          if (prevAttRow) {
            await sb.from('attendance').upsert(prevAttRow, { onConflict: 'event_id,member_id' });
          } else {
            await sb.from('attendance').delete().eq('event_id', eventId).eq('member_id', memberId);
          }
        } catch (rbErr) {
          console.warn('[Supabase] Attendance rollback warning:', rbErr);
        }
      };

      // 4. Google カレンダー同期を Supabase JWT 認可付き GAS RPC で実行
      const calPayload = {
        eventId: eventId,
        originalDate: payload.originalDate || '',
        originalTitle: payload.originalTitle || '',
        status: status,
        userEmail: targetEmail,
        userName: targetName
      };

      try {
        const res = await GasApi.updateEventAttendance(calPayload);
        if (!res || !res.success) {
          await rollbackSupabaseAttendance();
          console.error('❌ [CalendarSync] Google Calendar sync failed:', res ? res.error : 'Unknown error');
          return {
            success: false,
            rolledBack: true,
            error: (res && res.error) || 'Googleカレンダーへの反映に失敗しました'
          };
        }
        console.log('⚡ [CalendarSync] Google Calendar sync response:', res);
        return res;
      } catch (syncErr) {
        await rollbackSupabaseAttendance();
        console.error('❌ [CalendarSync] Google Calendar sync error:', syncErr);
        return {
          success: false,
          rolledBack: true,
          error: syncErr && syncErr.message ? syncErr.message : String(syncErr)
        };
      }
    },

    /**
     * 試合結果・スコア記録の即時保存 (Supabase matches & score_logs, 非同期でGAS同期)
     */
    async saveScoreRecord(payload) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const matchId = payload.matchId || ('M' + Date.now());
      const isNewMatch = !payload.matchId;
      const dateStr = normalizeDateStr(payload.date);
      const logs = Array.isArray(payload.logs) ? payload.logs : [];

      // スコアと勝敗の再計算（安全策）
      let myScore = (payload.myScore !== undefined && payload.myScore !== null) ? Number(payload.myScore) : 0;
      let oppScore = (payload.oppScore !== undefined && payload.oppScore !== null) ? Number(payload.oppScore) : 0;
      if (payload.myScore === undefined || payload.oppScore === undefined) {
        myScore = 0;
        oppScore = 0;
        logs.forEach(l => {
          if (l.type === '得点') myScore++;
          else if (l.type === '相手得点' || l.type === '失点') oppScore++;
        });
      }

      let resultText = payload.result || '引き分け';
      if (!payload.result) {
        if (myScore > oppScore) resultText = '勝利';
        else if (myScore < oppScore) resultText = '敗北';
      }

      // 選手名から member_id を解決するためのマップ
      const nameToId = {};
      try {
        const cachedRoster = localStorage.getItem('fcb_cached_roster');
        if (cachedRoster) {
          const rList = JSON.parse(cachedRoster);
          if (Array.isArray(rList)) {
            rList.forEach(m => {
              if (m.name && m.id) nameToId[m.name.trim()] = m.id;
            });
          }
        }
      } catch (e) { }

      // MOM memberId の解決
      let momMemberId = payload.momMemberId || null;
      if (!momMemberId && payload.mom && payload.mom !== 'なし') {
        momMemberId = nameToId[payload.mom.trim()] || null;
      }

      // 1. matches テーブルの保存 (Supabase Direct: 0.1秒)
      const { error: matchErr } = await sb.from('matches').upsert({
        match_id: matchId,
        match_date: dateStr,
        category: payload.category || 'TRM',
        opponent: payload.opponent || '未設定',
        my_score: myScore,
        opp_score: oppScore,
        result: resultText,
        attended_players: payload.attended || '',
        location: payload.location || '',
        mom_member_id: momMemberId,
        updated_at: new Date().toISOString()
      }, {
        onConflict: 'match_id'
      });

      if (matchErr) throw matchErr;

      // 2. score_logs の再登録 (既存ログ削除後の一括挿入)
      await sb.from('score_logs').delete().eq('match_id', matchId);

      if (logs.length > 0) {
        const insertLogs = logs.map((l, idx) => {
          let mId = l.memberId;
          if (!mId) {
            if (l.type === '相手得点' || l.type === '失点') {
              mId = 'MBR-SPECIAL-NONE';
            } else if (l.player === 'OG') {
              mId = 'MBR-SPECIAL-OG';
            } else if (l.player === '助っ人') {
              mId = 'MBR-SPECIAL-GUEST';
            } else if (l.player) {
              mId = nameToId[l.player.trim()] || 'MBR-SPECIAL-GUEST';
            } else {
              mId = 'MBR-SPECIAL-NONE';
            }
          }

          let aId = l.assistMemberId || null;
          if (!aId && l.assist && l.assist !== '-' && l.assist !== 'なし') {
            if (l.assist === '助っ人') {
              aId = 'MBR-SPECIAL-GUEST';
            } else {
              aId = nameToId[l.assist.trim()] || null;
            }
          }

          return {
            log_id: `L_${matchId}_${idx + 1}`,
            match_id: matchId,
            period: l.period || '',
            minute: Number(l.min || 0),
            log_type: (l.type === '失点') ? '相手得点' : l.type,
            member_id: mId,
            assist_member_id: aId
          };
        });

        const { error: logErr } = await sb.from('score_logs').insert(insertLogs);
        if (logErr) throw logErr;
      }

      console.log(`[Supabase] Score record saved: ${matchId} (${myScore} - ${oppScore})`);
      if (window.SupabaseNotificationService && typeof window.SupabaseNotificationService.emitAppEvent === 'function') {
        const actorId = (window.currentUser && (window.currentUser.memberId || window.currentUser.id)) || null;
        const oppLabel = payload.opponent ? ('vs ' + payload.opponent + ' ') : '';
        window.SupabaseNotificationService.emitAppEvent({
          ruleKey: isNewMatch ? 'match_create' : 'match_update',
          title: isNewMatch ? '新しい試合結果が登録されました' : '試合結果が更新されました',
          body: `${dateStr} ${payload.category || ''} ${oppLabel}(${myScore} - ${oppScore})`.trim(),
          targetTab: 'results',
          targetId: matchId,
          targetMemberId: null,
          actorMemberId: actorId
        });
      }
      return "保存が完了しました！";
    },

    /**
     * 掲示板・活動記録データの最新取得 (0.1s Direct)
     */
    async getBulletinData() {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const [resMembers, resBulletin, resComments, resReads] = await Promise.all([
        sb.from('members').select('member_id, name, avatar_url, member_type, is_past, is_suspended').order('member_id'),
        sb.from('view_bulletin_summary').select('*').order('is_pinned', { ascending: false }).order('created_at', { ascending: false }),
        sb.from('bulletin_comments').select('*').eq('is_deleted', false).order('created_at', { ascending: true }),
        sb.from('bulletin_reads').select('*')
      ]);

      if (resBulletin.error) throw resBulletin.error;
      if (resMembers.error) throw resMembers.error;

      const idToMember = {};
      const roster = (resMembers.data || []).map(m => {
        const isSpecial = (m.member_type === 'SPECIAL' || ['MBR-SPECIAL-GUEST', 'MBR-SPECIAL-OG', 'MBR-SPECIAL-NONE'].includes(m.member_id) || ['助っ人', 'OG', 'なし'].includes(m.name));
        const isPast = !!m.is_past || m.member_type === 'PAST';
        const isSuspended = !isPast && (!!m.is_suspended || m.member_type === 'SUSPENDED');
        const formatted = {
          memberId: m.member_id,
          id: m.member_id,
          name: m.name,
          avatarUrl: m.avatar_url || '',
          isPast: isPast,
          isSuspended: isSuspended,
          memberType: isSpecial ? 'SPECIAL' : (isPast ? 'PAST' : (isSuspended ? 'SUSPENDED' : (m.member_type || 'REGULAR')))
        };
        idToMember[m.member_id] = formatted;
        return formatted;
      });

      return buildBulletinDataPayload(
        resBulletin.data || [],
        resComments.data || [],
        resReads ? (resReads.data || []) : [],
        roster,
        idToMember
      );
    },

    /**
     * 現在ログイン中ユーザーの member_id (MBR-...) を解決する
     * @param {Object} sb - Supabaseクライアント
     * @returns {Promise<string|null>}
     */
    async _resolveCurrentMemberId(sb) {
      const u = window.currentUser || {};
      const existing = u.memberId || u.id || '';
      if (existing && String(existing).startsWith('MBR-')) return String(existing);

      const searchEmail = String(u.email || '').trim().toLowerCase();
      const searchName = String(u.name || '').replace(/[\s\u3000]+/g, '').trim();
      const pools = [window.membersData, window.adminMemberList, window.scheduleRoster];
      for (const pool of pools) {
        if (!Array.isArray(pool)) continue;
        const hit = pool.find(m =>
          (searchEmail && m.email && String(m.email).trim().toLowerCase() === searchEmail) ||
          (searchName && m.name && String(m.name).replace(/[\s\u3000]+/g, '').trim() === searchName)
        );
        const hitId = hit && (hit.memberId || hit.id || hit.member_id);
        if (hitId && String(hitId).startsWith('MBR-')) {
          if (window.currentUser) window.currentUser.memberId = hitId;
          return String(hitId);
        }
      }

      if (sb) {
        try {
          const { data: profile } = await sb.rpc('get_my_member_profile');
          if (profile && profile.member_id) {
            if (window.currentUser) window.currentUser.memberId = profile.member_id;
            return String(profile.member_id);
          }
          if (searchName) {
            const { data: rows } = await sb.from('members').select('member_id, name').eq('is_past', false);
            if (Array.isArray(rows)) {
              const hit = rows.find(m => m.name && String(m.name).replace(/[\s\u3000]+/g, '').trim() === searchName);
              if (hit && hit.member_id) {
                if (window.currentUser) window.currentUser.memberId = hit.member_id;
                return String(hit.member_id);
              }
            }
          }
        } catch (_e) {}
      }
      return null;
    },

    /**
     * 投稿・コメントに対する編集/削除権限（投稿者本人または代表のみ）を検証する
     * @param {Object} sb - Supabaseクライアント
     * @param {'bulletin_posts'|'bulletin_comments'} tableName
     * @param {'post_id'|'comment_id'} idCol
     * @param {string} rowId
     * @returns {Promise<string|null>}
     */
    async _assertBulletinManagePermission(sb, tableName, idCol, rowId) {
      const actorId = await this._resolveCurrentMemberId(sb);
      const u = window.currentUser || {};
      if (u.role === '代表') return actorId;

      const { data: rows, error } = await sb.from(tableName).select('author_member_id').eq(idCol, rowId).limit(1);
      if (error) throw error;
      const targetAuthorId = rows && rows[0] ? rows[0].author_member_id : null;
      if (!actorId || !targetAuthorId || String(actorId) !== String(targetAuthorId)) {
        throw new Error('投稿者本人または代表のみ操作できます。');
      }
      return actorId;
    },

    /**
     * 掲示板投稿の保存
     */
    async saveBulletinPost(payload) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const postId = payload.id || ('BUL-' + Date.now());
      const currentMemberId = payload.id
        ? await this._assertBulletinManagePermission(sb, 'bulletin_posts', 'post_id', payload.id)
        : await this._resolveCurrentMemberId(sb);

      const record = {
        post_id: postId,
        category: payload.category || '連絡',
        title: payload.title,
        content: payload.content || '',
        event_id: payload.eventId || null,
        event_title: payload.eventTitle || null,
        event_date: payload.eventDate || null,
        is_pinned: !!payload.isPinned,
        updated_at: new Date().toISOString()
      };

      if (!payload.id) {
        record.author_member_id = currentMemberId || payload.authorId || null;
      } else {
        record.updated_by_member_id = currentMemberId;
      }

      const { data, error } = await sb.from('bulletin_posts').upsert(record);
      if (error) throw error;
      if (window.SupabaseNotificationService && typeof window.SupabaseNotificationService.emitAppEvent === 'function') {
        const isNewPost = !payload.id;
        window.SupabaseNotificationService.emitAppEvent({
          ruleKey: isNewPost ? 'bulletin_create' : 'bulletin_update',
          title: isNewPost ? '新しい投稿が追加されました' : '投稿が更新されました',
          body: `「${payload.title || ''}」`,
          targetTab: 'bulletin',
          targetId: postId,
          targetMemberId: null,
          actorMemberId: currentMemberId
        });
      }
      return { success: true, post: data };
    },

    /**
     * 掲示板ピン留め状態の更新 (0.1s Direct)
     */
    async togglePinBulletinPost(postId, isPinned) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');
      await this._assertBulletinManagePermission(sb, 'bulletin_posts', 'post_id', postId);
      const { error } = await sb.from('bulletin_posts')
        .update({
          is_pinned: !!isPinned,
          updated_at: new Date().toISOString()
        })
        .eq('post_id', postId);
      if (error) throw error;
      return { success: true };
    },

    /**
     * 掲示板投稿の論理削除 (0.1s Direct)
     */
    async deleteBulletinPost(postId) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');
      const actorId = await this._assertBulletinManagePermission(sb, 'bulletin_posts', 'post_id', postId);
      let postTitle = '';
      try {
        const { data: rows } = await sb.from('bulletin_posts').select('title').eq('post_id', postId).limit(1);
        if (rows && rows[0]) postTitle = rows[0].title || '';
      } catch (e) { }

      const { error } = await sb.from('bulletin_posts')
        .update({
          is_deleted: true,
          updated_at: new Date().toISOString()
        })
        .eq('post_id', postId);
      if (error) throw error;
      if (window.SupabaseNotificationService && typeof window.SupabaseNotificationService.emitAppEvent === 'function') {
        window.SupabaseNotificationService.emitAppEvent({
          ruleKey: 'bulletin_delete',
          title: '投稿が削除されました',
          body: postTitle ? `「${postTitle}」が削除されました` : '投稿が削除されました',
          targetTab: 'bulletin',
          targetMemberId: null,
          actorMemberId: actorId
        });
      }
      return { success: true };
    },

    /**
     * 掲示板既読の登録 (0.1s Direct)
     */
    async markBulletinAsRead(postId, memberId, memberName) {
      const sb = getClient();
      if (!sb || !postId) return;

      let targetMemberId = memberId;
      // memberId が未解決または MBR- 形式でない場合は名簿キャッシュから自動解決
      if (!targetMemberId || !String(targetMemberId).startsWith('MBR-')) {
        const u = window.currentUser || {};
        targetMemberId = u.memberId || null;
        if (!targetMemberId && window.membersData && Array.isArray(window.membersData)) {
          const searchName = (memberName || u.name || '').trim();
          const searchEmail = (u.email || '').trim().toLowerCase();
          const hit = window.membersData.find(m =>
            (searchEmail && m.email && m.email.trim().toLowerCase() === searchEmail) ||
            (searchName && m.name && m.name.trim() === searchName)
          );
          if (hit && hit.memberId) targetMemberId = hit.memberId;
        }
      }
      if (!targetMemberId) {
        console.warn('[Supabase] markBulletinAsRead: メンバーIDを解決できませんでした。', memberId, memberName);
        return;
      }

      const readId = `READ_${postId}_${targetMemberId}`;
      const { error } = await sb.from('bulletin_reads').upsert({
        read_id: readId,
        post_id: postId,
        member_id: targetMemberId,
        read_at: new Date().toISOString()
      }, { onConflict: 'post_id,member_id' });
      if (error) {
        console.error('[Supabase] markBulletinAsRead error:', error);
      } else {
        console.log(`⚡ [Supabase] markBulletinAsRead saved: ${readId}`);
      }
    },

    /**
     * 掲示板コメントの投稿・保存 (0.1s Direct)
     */
    async addBulletinComment(postId, content, memberId, memberName) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const commentId = 'CMT-' + Date.now();
      let authorId = (memberId && String(memberId).startsWith('MBR-'))
        ? memberId
        : await this._resolveCurrentMemberId(sb);
      if (!authorId && memberId) authorId = memberId;

      const { error } = await sb.from('bulletin_comments').insert({
        comment_id: commentId,
        post_id: postId,
        author_member_id: authorId,
        content: content,
        created_at: new Date().toISOString(),
        is_deleted: false
      });

      if (error) throw error;
      if (window.SupabaseNotificationService && typeof window.SupabaseNotificationService.emitAppEvent === 'function') {
        let postTitle = '';
        try {
          const { data: pRows } = await sb.from('bulletin_posts').select('title').eq('post_id', postId).limit(1);
          if (pRows && pRows[0]) postTitle = pRows[0].title || '';
        } catch (e) { }
        const actorName = memberName || (window.currentUser && window.currentUser.name) || 'メンバー';
        window.SupabaseNotificationService.emitAppEvent({
          ruleKey: 'bulletin_comment_create',
          title: '投稿にコメントが追加されました',
          body: `${actorName}: 「${String(content || '').slice(0, 60)}」` + (postTitle ? ` (${postTitle})` : ''),
          targetTab: 'bulletin',
          targetId: postId,
          targetMemberId: null,
          actorMemberId: authorId
        });
      }
      return { success: true, commentId: commentId };
    },

    /**
     * 掲示板コメントの削除 (0.1s Direct)
     */
    async deleteBulletinComment(commentId, actorName, postId) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const actorId = await this._assertBulletinManagePermission(sb, 'bulletin_comments', 'comment_id', commentId);

      let resolvedPostId = postId || null;
      if (!resolvedPostId) {
        try {
          const { data: cRows } = await sb.from('bulletin_comments').select('post_id').eq('comment_id', commentId).limit(1);
          if (cRows && cRows[0]) resolvedPostId = cRows[0].post_id || null;
        } catch (e) {}
      }

      const { error } = await sb.from('bulletin_comments')
        .update({ is_deleted: true })
        .eq('comment_id', commentId);

      if (error) throw error;
      if (window.SupabaseNotificationService && typeof window.SupabaseNotificationService.emitAppEvent === 'function') {
        window.SupabaseNotificationService.emitAppEvent({
          ruleKey: 'bulletin_comment_delete',
          title: '投稿のコメントが削除されました',
          body: `${actorName || (window.currentUser && window.currentUser.name) || 'メンバー'}さんがコメントを削除しました`,
          targetTab: 'bulletin',
          targetId: resolvedPostId,
          targetMemberId: null,
          actorMemberId: actorId
        });
      }
      return { success: true };
    },

    /**
     * 掲示板コメント一覧の取得 (0.1s Direct)
     */
    async getBulletinComments(postId) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const [resComments, resMembers] = await Promise.all([
        sb.from('bulletin_comments').select('*').eq('post_id', postId).eq('is_deleted', false).order('created_at', { ascending: true }),
        sb.from('members').select('member_id, name, avatar_url')
      ]);

      if (resComments.error) throw resComments.error;

      const idToMember = {};
      (resMembers.data || []).forEach(m => {
        idToMember[m.member_id] = m;
      });

      const comments = (resComments.data || []).map(c => {
        const mem = idToMember[c.author_member_id];
        return {
          id: c.comment_id,
          postId: c.post_id,
          authorId: c.author_member_id,
          authorName: mem ? mem.name : '不明',
          authorAvatarUrl: mem ? (mem.avatar_url || '') : '',
          content: c.content,
          createdAt: c.created_at
        };
      });

      return { success: true, comments: comments };
    },

    /**
     * 掲示板既読者・未読者メンバー一覧の取得 (0.1s Direct)
     */
    async getBulletinPostReaders(postId) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const [resReads, resMembers] = await Promise.all([
        sb.from('bulletin_reads').select('*').eq('post_id', postId),
        sb.from('members').select('member_id, name, is_past, is_suspended, member_type')
      ]);

      if (resReads.error) throw resReads.error;

      const idToMember = {};
      const activeMembers = [];
      const activeMemberIds = new Set();
      (resMembers.data || []).forEach(m => {
        idToMember[m.member_id] = m;
        const isSpecial = m.member_type === 'SPECIAL' || ['MBR-SPECIAL-GUEST', 'MBR-SPECIAL-OG', 'MBR-SPECIAL-NONE'].includes(m.member_id) || ['助っ人', 'OG', 'なし'].includes(m.name);
        const isPast = !!m.is_past || m.member_type === 'PAST';
        const isSuspended = !isPast && (!!m.is_suspended || m.member_type === 'SUSPENDED');
        if (!isSpecial && !isPast && !isSuspended) {
          activeMembers.push(m);
          activeMemberIds.add(m.member_id);
        }
      });

      const readers = [];
      const readMemberIds = new Set();
      (resReads.data || []).forEach(r => {
        if (!r.member_id || !activeMemberIds.has(r.member_id)) return;
        const m = idToMember[r.member_id];
        if (m && m.name) {
          readers.push({ memberId: r.member_id, memberName: m.name, readAt: r.read_at });
          readMemberIds.add(r.member_id);
        }
      });

      const unreadMembers = activeMembers
        .filter(m => !readMemberIds.has(m.member_id))
        .map(m => ({ memberId: m.member_id, memberName: m.name }));

      return { success: true, readers: readers, unreadMembers: unreadMembers };
    },

    /**
     * 試合結果一覧の再取得 (0.1s Direct)
     */
    async getMatchHistoryData() {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const [resMembers, resMatches, resScoreLogs] = await Promise.all([
        sb.from('members').select('member_id, name'),
        sb.from('matches').select('*').order('match_date', { ascending: false }),
        sb.from('score_logs').select('*')
      ]);
      if (resMatches.error) throw resMatches.error;
      if (resScoreLogs.error) throw resScoreLogs.error;

      const idToMember = {};
      (resMembers.data || []).forEach(m => {
        idToMember[m.member_id] = { memberId: m.member_id, id: m.member_id, name: m.name };
      });

      const history = buildMatchesHistoryPayload(resMatches.data || [], resScoreLogs.data || [], idToMember);
      return { matches: history.matches, seasons: history.seasons, error: null };
    },

    /**
     * シーズン別カレンダー出欠集計の取得 (0.1s Direct)
     */
    async getCalendarAttendance(season) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const [resMembers, resAttStats, resAttendance] = await Promise.all([
        sb.from('members').select('member_id, name, is_past, member_type').eq('is_past', false),
        sb.from('view_player_attendance_stats').select('*'),
        sb.from('attendance').select('member_id, event_date, event_title, status')
      ]);
      if (resMembers.error) throw resMembers.error;

      const roster = (resMembers.data || [])
        .filter(m => m.member_type !== 'SPECIAL')
        .map(m => ({ memberId: m.member_id, id: m.member_id, name: m.name }));

      return buildCalendarAttendancePayload(
        roster,
        resAttStats.data || [],
        resAttendance.data || [],
        season || String(new Date().getFullYear())
      );
    },

    /**
     * 部員ポジションマップの取得 (0.1s Direct)
     */
    async getPlayerPositions() {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const { data, error } = await sb.from('members').select('name, position').eq('is_past', false);
      if (error) throw error;

      const posMap = {};
      (data || []).forEach(m => {
        if (m.name && m.position) posMap[m.name] = m.position;
      });
      return posMap;
    },

    /**
     * プロフィール写真の保存 (Supabase Storage member-avatars + members.avatar_url 更新)
     */
    async saveProfileImage(userName, base64Data) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');
      if (!base64Data) throw new Error('画像データが指定されていません。');

      const u = window.currentUser || {};
      let memberId = (u.memberId || u.id || '').trim();

      if (!memberId) {
        const { data: profile, error: profErr } = await sb.rpc('get_my_member_profile');
        if (profErr) throw profErr;
        memberId = profile && profile.member_id ? profile.member_id : '';
      }
      if (!memberId) throw new Error('メンバーIDを取得できませんでした。');

      const match = String(base64Data).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      const mimeType = match ? match[1] : 'image/jpeg';
      const rawBase64 = match ? match[2] : String(base64Data);
      const binaryStr = atob(rawBase64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      const ext = mimeType === 'image/png' ? 'png' : 'jpg';
      const filePath = `${memberId}.${ext}`;

      const { error: uploadErr } = await sb.storage
        .from('member-avatars')
        .upload(filePath, new Blob([bytes], { type: mimeType }), { contentType: mimeType, upsert: true });
      if (uploadErr) throw uploadErr;

      const { data: pubData } = sb.storage.from('member-avatars').getPublicUrl(filePath);
      const basePublicUrl = (pubData && pubData.publicUrl)
        ? pubData.publicUrl
        : `${SUPABASE_URL}/storage/v1/object/public/member-avatars/${filePath}`;
      const avatarUrl = `${basePublicUrl}?t=${Date.now()}`;

      const { error: updateErr } = await sb.rpc('update_my_profile_settings', {
        p_avatar_url: avatarUrl
      });
      if (updateErr) throw updateErr;

      return { success: true, avatarUrl: avatarUrl };
    },

    /**
     * プロフィール写真削除 (0.1s Direct)
     */
    async deleteProfileImage(userName) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const { error } = await sb.rpc('update_my_profile_settings', {
        p_clear_avatar: true
      });
      if (error) throw error;
      return { success: true };
    },

    /**
     * 通知設定取得 (0.1s Direct)
     */
    async getNotificationSettings(userName, userEmail) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const { data: row, error } = await sb.rpc('get_my_member_profile');
      if (error) throw error;
      if (!row || !row.member_id) throw new Error('メンバー情報が見つかりません。');

      let parsed = {};
      if (row.notify_settings) {
        try { parsed = JSON.parse(row.notify_settings); } catch (e) { }
      }

      const hasValidCode = !!(parsed.linkCode && Number(parsed.linkCodeExpiresAt || 0) > Date.now());
      return {
        success: true,
        settings: {
          notificationType: row.notification_type || 'none',
          lineLinked: !!row.line_linked,
          pushLinked: !!row.push_linked,
          pushEndpoints: Array.isArray(row.push_endpoints) ? row.push_endpoints : [],
          pushDeviceCount: Number(row.push_device_count || 0),
          linkCode: hasValidCode ? parsed.linkCode : '',
          linkCodeExpiresAt: hasValidCode ? Number(parsed.linkCodeExpiresAt) : 0,
          notifySettings: {
            attendance: parsed.attendance !== false,
            equipment: parsed.equipment !== false,
            general: parsed.general !== false,
            rules: (parsed.rules && typeof parsed.rules === 'object') ? parsed.rules : {}
          }
        }
      };
    },

    /**
     * 通知設定保存 (0.1s Direct)
     */
    async saveNotificationSettings(payload, userName, userEmail) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      let existingParsed = {};
      try {
        const curRes = await this.getNotificationSettings(userName, userEmail);
        if (curRes && curRes.settings && curRes.settings.linkCode) {
          existingParsed.linkCode = curRes.settings.linkCode;
          existingParsed.linkCodeExpiresAt = curRes.settings.linkCodeExpiresAt;
        }
      } catch (e) { }

      const mergedSettings = {
        ...existingParsed,
        ...(payload.settings || payload.notifySettings || {})
      };

      const { data, error } = await sb.rpc('update_my_profile_settings', {
        p_notification_type: payload.type || payload.notificationType || 'none',
        p_notify_settings: JSON.stringify(mergedSettings),
        p_push_subscription: payload.pushSubscription !== undefined ? (payload.pushSubscription || null) : null,
        p_clear_push: payload.pushSubscription === null,
        p_unlink_line: payload.lineUserId === null,
        p_push_endpoint: payload.pushEndpoint || null,
        p_device_label: payload.deviceLabel || null
      });
      if (error) throw error;
      return {
        success: true,
        message: '通知設定を保存しました',
        pushDeviceCount: data && typeof data.push_device_count === 'number' ? data.push_device_count : undefined
      };
    },

    /**
     * Push購読情報のみを保存（複数端末対応・既存設定を保持）
     */
    async savePushSubscription(subscriptionJson, userName, userEmail, pushEndpoint, deviceLabel) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const { data, error } = await sb.rpc('update_my_profile_settings', {
        p_push_subscription: subscriptionJson || null,
        p_clear_push: !subscriptionJson,
        p_push_endpoint: pushEndpoint || null,
        p_device_label: deviceLabel || null
      });
      if (error) throw error;
      return {
        success: true,
        pushDeviceCount: data && typeof data.push_device_count === 'number' ? data.push_device_count : undefined
      };
    },

    /**
     * 備品保管者の引き継ぎ更新
     */
    async updateItemHolder(itemId, newMemberId) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const { data, error } = await sb.from('equipment_items').update({
        member_id: newMemberId,
        updated_at: new Date().toISOString()
      }).eq('item_id', itemId);

      if (error) throw error;
      return { success: true };
    },

    /**
     * 備品データの最新取得 (Supabase Direct: 0.1秒)
     */
    async getEquipmentData() {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const [resMembers, resMaster, resItems, resEqLogs] = await Promise.all([
        sb.from('members').select('member_id, name, number, email, avatar_url'),
        sb.from('equipment_master').select('*').order('sort_order', { ascending: true }),
        sb.from('equipment_items').select('*'),
        sb.from('equipment_event_logs').select('*').order('created_at', { ascending: false })
      ]);

      const idToMember = {};
      (resMembers.data || []).forEach(m => {
        idToMember[m.member_id] = { name: m.name, number: m.number, email: m.email || '', avatarUrl: m.avatar_url };
      });

      const rawMaster = resMaster.data || [];
      const rawItems = resItems.data || [];
      const rawEqLogs = resEqLogs.data || [];
      _cachedEquipmentContext = {
        rawMaster,
        rawItems,
        rawEqLogs,
        idToMember
      };

      const masterList = rawMaster.map(m => ({
        code: m.equipment_code,
        equipmentCode: m.equipment_code,
        name: m.name,
        ruleType: m.rule_type,
        reqTR: m.req_tr,
        reqTRM: m.req_trm,
        reqOfficial: m.req_official,
        notes: m.notes || '',
        sortOrder: m.sort_order
      }));

      const items = rawItems.map(it => {
        const hMem = idToMember[it.member_id];
        const mName = hMem ? hMem.name : (it.member_id ? '不明な部員' : '未割当');
        const mNum = (hMem && hMem.number != null && hMem.number !== '' && Number(hMem.number) !== 999) ? hMem.number : null;
        const mAvatar = hMem ? (hMem.avatarUrl || '') : '';
        return {
          id: it.item_id,
          itemId: it.item_id,
          code: it.equipment_code,
          itemCode: it.equipment_code,
          equipmentCode: it.equipment_code,
          name: it.item_name,
          holderId: it.member_id,
          memberId: it.member_id,
          holderName: mName,
          memberName: mName,
          holderNumber: mNum,
          memberNumber: mNum,
          memberAvatarUrl: mAvatar,
          status: it.status || '保管中',
          notes: it.notes || '',
          updatedAt: it.updated_at ? normalizeDateStr(it.updated_at) : ''
        };
      });

      const upcomingEquipment = buildUpcomingEquipment(
        window.eventsData || [],
        rawMaster,
        rawItems,
        rawEqLogs,
        idToMember
      );

      return {
        success: true,
        masterList: masterList,
        itemsList: items,
        items: items,
        logs: rawEqLogs,
        upcomingEquipment: upcomingEquipment,
        isAdmin: true
      };
    },

    /**
     * 備品現物アイテム保存・保管者変更 (Supabase Direct: 0.1秒)
     */
    async saveEquipmentItem(payload, actorEmail, actorName) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const itCode = String(payload.itemCode || '').trim();
      const mId = String(payload.memberId || '').trim();
      const notes = String(payload.notes || '').trim();
      let itemId = String(payload.itemId || '').trim();
      const isNewEquipment = !itemId;
      let prevMemberId = '';
      let resolvedItemName = '備品';

      if (itemId) {
        try {
          const { data: prevRows } = await sb.from('equipment_items').select('member_id, item_name').eq('item_id', itemId).limit(1);
          if (prevRows && prevRows[0]) {
            prevMemberId = String(prevRows[0].member_id || '').trim();
            resolvedItemName = prevRows[0].item_name || resolvedItemName;
          }
        } catch (e) { }
        // 既存更新
        const updateData = {
          member_id: mId || null,
          notes: notes,
          updated_at: new Date().toISOString()
        };
        if (itCode) updateData.equipment_code = itCode;

        const { error } = await sb.from('equipment_items').update(updateData).eq('item_id', itemId);
        if (error) throw error;
      } else {
        // 新規追加 (EQ-XXX の自動連番採番)
        const { data: allItems, error: fetchErr } = await sb.from('equipment_items').select('item_id');
        if (fetchErr) throw fetchErr;

        let maxNum = 0;
        (allItems || []).forEach(it => {
          const m = String(it.item_id || '').match(/^EQ-(\d+)$/i);
          if (m) {
            const n = parseInt(m[1], 10);
            if (n > maxNum) maxNum = n;
          }
        });
        itemId = 'EQ-' + ('000' + (maxNum + 1)).slice(-3);

        // equipment_master から item_name を取得
        let itemName = '備品';
        if (itCode) {
          const { data: mRows } = await sb.from('equipment_master').select('name').eq('equipment_code', itCode).limit(1);
          if (mRows && mRows.length > 0) itemName = mRows[0].name;
        }
        resolvedItemName = itemName;

        const insertData = {
          item_id: itemId,
          equipment_code: itCode,
          item_name: itemName,
          member_id: mId || null,
          status: '保管中',
          notes: notes,
          updated_at: new Date().toISOString()
        };
        const { error: insErr } = await sb.from('equipment_items').insert(insertData);
        if (insErr) throw insErr;
      }

      if (window.SupabaseNotificationService && typeof window.SupabaseNotificationService.emitAppEvent === 'function') {
        const actorId = (window.currentUser && (window.currentUser.memberId || window.currentUser.id)) || null;
        if (isNewEquipment) {
          window.SupabaseNotificationService.emitAppEvent({
            ruleKey: 'equipment_create',
            title: '備品が追加されました',
            body: `${resolvedItemName} (${itemId}) が備品台帳に追加されました`,
            targetTab: 'equipment',
            targetId: itemId,
            targetMemberId: null,
            actorMemberId: actorId
          });
        }
        if (mId && (isNewEquipment || mId !== prevMemberId)) {
          window.SupabaseNotificationService.emitAppEvent({
            ruleKey: 'equipment_assign',
            title: '備品の保管担当にアサインされました',
            body: `${resolvedItemName} (${itemId}) の保管担当に設定されました`,
            targetTab: 'equipment',
            targetId: itemId,
            targetMemberId: mId,
            actorMemberId: actorId
          });
        }
      }

      const now = new Date();
      const updatedAtStr = `${now.getFullYear()}/${('0' + (now.getMonth() + 1)).slice(-2)}/${('0' + now.getDate()).slice(-2)} ${('0' + now.getHours()).slice(-2)}:${('0' + now.getMinutes()).slice(-2)}`;

      return {
        success: true,
        message: '備品情報を保存しました。',
        itemId: itemId,
        itemCode: itCode,
        memberId: mId,
        notes: notes,
        updatedAt: updatedAtStr
      };
    },

    /**
     * 備品現物アイテム削除 (Supabase Direct: 0.1秒)
     */
    async deleteEquipmentItem(itemId, actorEmail, actorName) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const cleanId = String(itemId || '').trim();
      if (!cleanId) throw new Error('削除対象の備品IDが指定されていません。');

      let deletedItemName = '備品';
      try {
        const { data: rows } = await sb.from('equipment_items').select('item_name').eq('item_id', cleanId).limit(1);
        if (rows && rows[0] && rows[0].item_name) deletedItemName = rows[0].item_name;
      } catch (e) { }

      const { error } = await sb.from('equipment_items').delete().eq('item_id', cleanId);
      if (error) throw error;

      if (window.SupabaseNotificationService && typeof window.SupabaseNotificationService.emitAppEvent === 'function') {
        const actorId = (window.currentUser && (window.currentUser.memberId || window.currentUser.id)) || null;
        window.SupabaseNotificationService.emitAppEvent({
          ruleKey: 'equipment_delete',
          title: '備品が削除されました',
          body: `${deletedItemName} (${cleanId}) が備品台帳から削除されました`,
          targetTab: 'equipment',
          targetMemberId: null,
          actorMemberId: actorId
        });
      }

      return { success: true, message: '備品を削除しました。' };
    },

    /**
     * 不在アラート解決 (Supabase Direct: 0.1秒)
     */
    async resolveEquipmentAlert(payload, actorEmail, actorName) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const evId = String(payload.eventId || '').trim();
      let evDate = String(payload.eventDate || '').replace(/-/g, '/').trim();
      const match = evDate.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
      if (match) {
        evDate = `${match[1]}/${('0' + match[2]).slice(-2)}/${('0' + match[3]).slice(-2)}`;
      }
      const itCode = String(payload.itemCode || '').trim();
      const rawProxyId = String(payload.proxyMemberId || '').trim();
      const currentActorId = (typeof window !== 'undefined' && window.currentUser && (window.currentUser.memberId || window.currentUser.id)) || '';
      const mId = (rawProxyId && rawProxyId !== '代理') ? rawProxyId : (currentActorId || null);

      if (!itCode) {
        return { success: false, error: 'イベント・品目情報が不足しています。' };
      }

      // item_id を検索（itemCode から取得）
      let targetItemId = null;
      if (itCode) {
        const { data: itRows } = await sb.from('equipment_items').select('item_id').eq('equipment_code', itCode).limit(1);
        if (itRows && itRows.length > 0) targetItemId = itRows[0].item_id;
      }

      const logId = `EQL_${Date.now()}`;
      const logData = {
        log_id: logId,
        event_id: evId,
        event_date: evDate,
        item_id: targetItemId,
        assigned_member_id: mId,
        status: '代理済',
        created_at: new Date().toISOString()
      };

      const { error } = await sb.from('equipment_event_logs').upsert(logData);
      if (error) throw error;

      return { success: true, message: '持参担当の解決を記録しました。' };
    },

    /**
     * 備品コンテキスト取得（担当変更モーダル候補生成用）
     */
    getEquipmentDutyContext() {
      return _cachedEquipmentContext || { rawMaster: [], rawItems: [], rawEqLogs: [], idToMember: {}, dutyStatsByYear: {} };
    },

    /**
     * 予定の備品当番を手動変更・または自動割り振りへリセット (Supabase Direct)
     */
    async updateEventEquipmentDuty(payload) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const rawEvId = String((payload && payload.eventId) || '').trim();
      const cleanEvId = cleanEventId(rawEvId);
      const evDate = normalizeDateStr((payload && payload.eventDate) || '');
      const itCode = String((payload && payload.itemCode) || '').trim();
      const slotCodes = (payload && Array.isArray(payload.slotCodes) && payload.slotCodes.length > 0)
        ? payload.slotCodes.map(c => String(c || '').trim()).filter(Boolean)
        : (itCode ? [itCode] : []);
      const slotKey = String((payload && payload.slotKey) || (slotCodes.length > 1 ? `GROUP_${slotCodes.slice().sort().join('+')}` : itCode)).trim();
      const assignedMemberId = String((payload && payload.assignedMemberId) || '').trim();

      if (!cleanEvId || slotCodes.length === 0 || !assignedMemberId) {
        return { success: false, error: '予定・備品・担当者の情報が不足しています。' };
      }

      const [resItems, resLogs] = await Promise.all([
        sb.from('equipment_items').select('item_id, equipment_code, member_id').in('equipment_code', slotCodes).order('item_id', { ascending: true }),
        sb.from('equipment_event_logs').select('log_id, event_id, item_id')
      ]);
      if (resItems.error) throw resItems.error;
      if (resLogs.error) throw resLogs.error;

      const slotItems = resItems.data || [];
      const slotItemIds = new Set(slotItems.map(it => it.item_id));
      const existingLogs = resLogs.data || [];

      const logIdsToDelete = existingLogs
        .filter(l => l && cleanEventId(l.event_id) === cleanEvId && l.item_id && slotItemIds.has(l.item_id))
        .map(l => l.log_id)
        .filter(Boolean);

      if (logIdsToDelete.length > 0) {
        const { error: delErr } = await sb.from('equipment_event_logs').delete().in('log_id', logIdsToDelete);
        if (delErr) throw delErr;
      }

      let nextRawLogs = (_cachedEquipmentContext.rawEqLogs || []).filter(l => !logIdsToDelete.includes(l.log_id));

      if (assignedMemberId !== '__AUTO__') {
        const holderItem = slotItems.find(it => it.member_id === assignedMemberId);
        const targetItemId = holderItem ? holderItem.item_id : (slotItems[0] ? slotItems[0].item_id : null);
        if (!targetItemId) {
          return { success: false, error: '対象の備品アイテムが台帳に見つかりません。' };
        }
        const logId = buildDutyHashId('MAN', cleanEvId, slotKey);
        const logData = {
          log_id: logId,
          event_id: cleanEvId,
          event_date: evDate,
          item_id: targetItemId,
          assigned_member_id: assignedMemberId,
          status: '手動割当',
          created_at: new Date().toISOString()
        };
        const { error: upErr } = await sb.from('equipment_event_logs').upsert(logData, { onConflict: 'log_id' });
        if (upErr) throw upErr;
        nextRawLogs = [logData, ...nextRawLogs.filter(l => l.log_id !== logId)];
      }

      _cachedEquipmentContext.rawEqLogs = nextRawLogs;
      syncUpcomingEquipmentToUI();

      return {
        success: true,
        message: assignedMemberId === '__AUTO__' ? '自動割り振りに戻しました。' : '備品担当を変更しました。'
      };
    },

    /**
     * 管理者用メンバー一覧の取得 (Supabase Direct: 0.1秒)
     */
    async getAdminMemberList() {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const { data: rawMembers, error } = await sb.rpc('get_admin_member_list');
      if (error) throw error;

      const adminRoster = (Array.isArray(rawMembers) ? rawMembers : []).map(m => {
        const numVal = (m.number !== null && m.number !== '' && !isNaN(m.number)) ? Number(m.number) : null;
        const isPast = !!m.is_past || m.member_type === 'PAST';
        const isSuspended = !isPast && (!!m.is_suspended || m.member_type === 'SUSPENDED');
        return {
          memberId: m.member_id,
          id: m.member_id,
          name: m.name,
          number: numVal !== null ? numVal : 999,
          role: m.role || '',
          position: m.position || '',
          email: m.email || '',
          phone: m.phone || '',
          birthday: m.birthday || '',
          avatarUrl: m.avatar_url || '',
          hasCalendarLink: !!m.has_calendar_link,
          hasToken: !!m.has_calendar_link,
          notificationType: m.notification_type || 'none',
          isPast: isPast,
          isSuspended: isSuspended,
          memberType: isPast ? 'PAST' : 'REGULAR'
        };
      });

      try { localStorage.setItem('fcb_cached_admin_roster', JSON.stringify(adminRoster)); } catch (e) { }
      return {
        success: true,
        roster: adminRoster
      };
    },

    /**
     * メンバー新規登録・編集 (Supabase RPC: ロール検証をDB側でも強制)
     */
    async saveMember(payload, actorEmail, actorName) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const isNew = !!payload.isNew;
      const targetName = String(payload.name || '').trim();
      const origName = String(payload.originalName || '').trim();
      const role = payload.role ? String(payload.role).trim() : null;
      const position = payload.position ? String(payload.position).trim() : null;
      const numberVal = (payload.number !== '' && payload.number !== null && !isNaN(payload.number)) ? Number(payload.number) : null;
      const birthday = payload.birthday || null;
      const phone = payload.phone || null;
      const email = payload.email ? String(payload.email).trim().toLowerCase() : null;
      const isPast = !!payload.isPast;
      const isSuspended = !isPast && !!payload.isSuspended;

      let memberId = payload.memberId || null;

      if (!isNew) {
        let prevIsPast = false;
        let findQ = sb.from('members').select('member_id, is_past, is_suspended, member_type');
        findQ = memberId ? findQ.eq('member_id', memberId) : findQ.eq('name', origName || targetName);
        const { data: foundMem } = await findQ.limit(1);
        if (foundMem && foundMem.length > 0) {
          memberId = foundMem[0].member_id;
          prevIsPast = !!foundMem[0].is_past || foundMem[0].member_type === 'PAST';
        }
        if (!prevIsPast && isPast && memberId) {
          const blockers = await this.checkMemberRetirementBlockers(memberId);
          if (blockers.hasBlocker) {
            return {
              success: false,
              blocked: true,
              blockers,
              error: blockers.errorMessage
            };
          }
        }
      }

      const { data: rpcRes, error: rpcErr } = await sb.rpc('admin_save_member', {
        p_payload: {
          isNew,
          memberId,
          originalName: origName,
          name: targetName,
          number: numberVal !== null ? String(numberVal) : null,
          role,
          position,
          birthday,
          phone,
          email,
          isPast,
          isSuspended
        }
      });
      if (rpcErr) throw rpcErr;

      memberId = (rpcRes && rpcRes.member_id) || memberId;
      const prevIsPast = !!(rpcRes && rpcRes.prev_is_past);
      const prevIsSuspended = !!(rpcRes && rpcRes.prev_is_suspended);

      if (isNew && !isPast && memberId) {
        const now = new Date();
        const curYear = now.getFullYear();
        const curMonth = now.getMonth() + 1;
        const nowIso = new Date().toISOString();
        const naRecords = [];

        for (let mo = 1; mo < curMonth; mo++) {
          naRecords.push({
            payment_id: `FEE-${curYear}-${memberId}-M${String(mo).padStart(2, '0')}`,
            fiscal_year: curYear,
            member_id: memberId,
            fee_type: 'MONTHLY',
            fee_month: mo,
            status: 'NA',
            is_lump_sum: false,
            paid_date: null,
            notes: '途中加入のため対象外',
            updated_by_member_id: null,
            updated_at: nowIso
          });
        }
        if (isSuspended) {
          for (let mo = curMonth; mo <= 12; mo++) {
            naRecords.push({
              payment_id: `FEE-${curYear}-${memberId}-M${String(mo).padStart(2, '0')}`,
              fiscal_year: curYear,
              member_id: memberId,
              fee_type: 'MONTHLY',
              fee_month: mo,
              status: 'NA',
              is_lump_sum: false,
              paid_date: null,
              notes: '休部により対象外',
              updated_by_member_id: null,
              updated_at: nowIso
            });
          }
        }
        if (naRecords.length > 0) {
          const { error: naErr } = await sb
            .from('team_fee_payments')
            .upsert(naRecords, { onConflict: 'fiscal_year,member_id,fee_type,fee_month' });
          if (naErr) console.warn('新規メンバー加入前月の対象外自動設定に失敗:', naErr);
        }
      } else if (!isNew && memberId) {
        var suspendedFeeSync = null;
        if (!prevIsSuspended && isSuspended) {
          const now = new Date();
          const curYear = now.getFullYear();
          const curMonth = now.getMonth() + 1;
          const { data: existingPays, error: payReadErr } = await sb
            .from('team_fee_payments')
            .select('*')
            .eq('fiscal_year', curYear)
            .eq('member_id', memberId)
            .eq('fee_type', 'MONTHLY');

          if (!payReadErr) {
            const payMap = {};
            (existingPays || []).forEach(p => { payMap[Number(p.fee_month)] = p; });
            const naMonths = [];
            const refundMonths = [];
            const upsertRecords = [];
            const nowIso = new Date().toISOString();

            for (let mo = curMonth; mo <= 12; mo++) {
              const rec = payMap[mo];
              const st = (rec && rec.status) ? rec.status : 'UNPAID';
              const paymentId = `FEE-${curYear}-${memberId}-M${String(mo).padStart(2, '0')}`;
              if (st === 'PAID') {
                const baseNote = rec && rec.notes ? String(rec.notes).trim() : '';
                const refundNote = baseNote ? (baseNote.includes('返金') ? baseNote : `${baseNote} / 休部返金対象`) : '休部返金対象';
                upsertRecords.push({
                  payment_id: paymentId,
                  fiscal_year: curYear,
                  member_id: memberId,
                  fee_type: 'MONTHLY',
                  fee_month: mo,
                  status: 'REFUND',
                  is_lump_sum: rec ? !!rec.is_lump_sum : false,
                  paid_date: rec ? rec.paid_date : null,
                  notes: refundNote,
                  updated_by_member_id: null,
                  updated_at: nowIso
                });
                refundMonths.push(mo);
              } else if (st === 'UNPAID' || st === 'EXEMPT') {
                upsertRecords.push({
                  payment_id: paymentId,
                  fiscal_year: curYear,
                  member_id: memberId,
                  fee_type: 'MONTHLY',
                  fee_month: mo,
                  status: 'NA',
                  is_lump_sum: false,
                  paid_date: null,
                  notes: (rec && rec.notes) ? String(rec.notes).trim() : '休部により対象外',
                  updated_by_member_id: null,
                  updated_at: nowIso
                });
                naMonths.push(mo);
              }
            }

            if (upsertRecords.length > 0) {
              const { error: syncErr } = await sb
                .from('team_fee_payments')
                .upsert(upsertRecords, { onConflict: 'fiscal_year,member_id,fee_type,fee_month' });
              if (!syncErr) {
                suspendedFeeSync = {
                  year: curYear,
                  startMonth: curMonth,
                  naMonths,
                  refundMonths
                };
              }
            }
          }
        }

        if (!prevIsPast && isPast) {
          const now = new Date();
          const curYear = now.getFullYear();
          const curMonth = now.getMonth() + 1;
          const { data: existingPays, error: payReadErr } = await sb
            .from('team_fee_payments')
            .select('*')
            .eq('fiscal_year', curYear)
            .eq('member_id', memberId)
            .eq('fee_type', 'MONTHLY');

          if (!payReadErr) {
            const payMap = {};
            (existingPays || []).forEach(p => { payMap[Number(p.fee_month)] = p; });
            const naRecords = [];
            const nowIso = new Date().toISOString();
            for (let mo = curMonth; mo <= 12; mo++) {
              const rec = payMap[mo];
              const st = (rec && rec.status) ? rec.status : 'UNPAID';
              if (st === 'UNPAID' || st === 'EXEMPT') {
                naRecords.push({
                  payment_id: `FEE-${curYear}-${memberId}-M${String(mo).padStart(2, '0')}`,
                  fiscal_year: curYear,
                  member_id: memberId,
                  fee_type: 'MONTHLY',
                  fee_month: mo,
                  status: 'NA',
                  is_lump_sum: false,
                  paid_date: null,
                  notes: (rec && rec.notes) ? String(rec.notes).trim() : '退団により対象外',
                  updated_by_member_id: null,
                  updated_at: nowIso
                });
              }
            }
            if (naRecords.length > 0) {
              await sb
                .from('team_fee_payments')
                .upsert(naRecords, { onConflict: 'fiscal_year,member_id,fee_type,fee_month' });
            }
          }
        }
      }

      const latestRosterRes = await this.getAdminMemberList();
      return {
        success: true,
        message: isNew ? 'メンバーを追加しました。' : 'メンバー情報を更新しました。',
        roster: latestRosterRes.roster,
        emailChanged: payload.emailChanged,
        savedName: targetName,
        savedEmail: email,
        suspendedFeeSync: typeof suspendedFeeSync !== 'undefined' ? suspendedFeeSync : null
      };
    },

    /**
     * 対象メンバーの当年残月における支払い済み月一覧を取得（休部前注意喚起用）
     */
    async getMemberPaidRemainingMonths(memberNameOrId) {
      const sb = getClient();
      if (!sb || !memberNameOrId) return { year: new Date().getFullYear(), paidMonths: [] };

      const now = new Date();
      const curYear = now.getFullYear();
      const curMonth = now.getMonth() + 1;
      let memberId = String(memberNameOrId).trim();

      if (!memberId.startsWith('MBR-')) {
        const { data: foundMem } = await sb
          .from('members')
          .select('member_id')
          .eq('name', memberId)
          .limit(1);
        memberId = (foundMem && foundMem[0]) ? foundMem[0].member_id : '';
      }
      if (!memberId) return { year: curYear, startMonth: curMonth, paidMonths: [] };

      const { data: paidRows, error } = await sb
        .from('team_fee_payments')
        .select('fee_month')
        .eq('fiscal_year', curYear)
        .eq('member_id', memberId)
        .eq('fee_type', 'MONTHLY')
        .eq('status', 'PAID')
        .gte('fee_month', curMonth)
        .order('fee_month', { ascending: true });

      if (error) return { year: curYear, startMonth: curMonth, paidMonths: [] };
      const paidMonths = (paidRows || []).map(r => Number(r.fee_month)).filter(m => m >= curMonth && m <= 12);
      return { year: curYear, startMonth: curMonth, paidMonths };
    },

    /**
     * 退団（OB化・削除）前のブロック条件チェック
     * - 未返金の活動費（要返金ステータス、または当年残月の支払済み）
     * - 紐づいている備品（equipment_items.member_id）
     */
    async checkMemberRetirementBlockers(memberNameOrId) {
      const sb = getClient();
      const empty = { hasBlocker: false, unrefundedLabels: [], heldEquipment: [], errorMessage: '' };
      if (!sb || !memberNameOrId) return empty;

      let memberId = String(memberNameOrId).trim();
      if (!memberId.startsWith('MBR-')) {
        const { data: foundMem } = await sb
          .from('members')
          .select('member_id')
          .eq('name', memberId)
          .limit(1);
        memberId = (foundMem && foundMem[0]) ? foundMem[0].member_id : '';
      }
      if (!memberId) return empty;

      const now = new Date();
      const curYear = now.getFullYear();
      const curMonth = now.getMonth() + 1;

      const [resEq, resPay] = await Promise.all([
        sb.from('equipment_items').select('item_id, item_name, equipment_code').eq('member_id', memberId),
        sb.from('team_fee_payments').select('fiscal_year, fee_type, fee_month, status').eq('member_id', memberId).in('status', ['PAID', 'REFUND'])
      ]);

      const heldEquipment = (resEq.data || []).map(r => ({
        itemId: r.item_id,
        name: String(r.item_name || r.equipment_code || r.item_id).trim()
      }));

      const seenFeeKeys = new Set();
      const unrefundedLabels = [];
      (resPay.data || []).forEach(r => {
        const y = Number(r.fiscal_year);
        const m = Number(r.fee_month);
        const isRefundStatus = r.status === 'REFUND';
        const isPaidRemainingThisYear = (r.status === 'PAID' && y === curYear && r.fee_type === 'MONTHLY' && m >= curMonth);
        if (!isRefundStatus && !isPaidRemainingThisYear) return;

        const key = `${y}-${r.fee_type}-${m}`;
        if (seenFeeKeys.has(key)) return;
        seenFeeKeys.add(key);
        const periodLabel = r.fee_type === 'LEAGUE' ? `${y}年 リーグ参加費` : `${y}年${m}月`;
        unrefundedLabels.push(periodLabel);
      });

      const messages = [];
      if (unrefundedLabels.length > 0) {
        messages.push(`未返金の活動費等（${unrefundedLabels.join('・')}）があるため退団処理できません。先に会計画面で返金対応のうえ「対象外」へ更新してください。`);
      }
      if (heldEquipment.length > 0) {
        const eqNames = heldEquipment.map(e => e.name).join('・');
        messages.push(`備品（${eqNames}）が紐づいているため退団処理できません。先に備品画面で紐づけを解除または別メンバーへ変更してください。`);
      }

      return {
        hasBlocker: messages.length > 0,
        unrefundedLabels,
        heldEquipment,
        errorMessage: messages.join('\n')
      };
    },

    /**
     * メンバー削除 (OB・退団化) (Supabase Direct: 0.1秒)
     */
    async deleteMember(target, actorEmail, actorName) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const targetName = String(target.name || '').trim();
      let targetId = target.memberId || target.id || null;

      if (!targetId && targetName) {
        const { data: mRows } = await sb.from('members').select('member_id').eq('name', targetName).limit(1);
        if (mRows && mRows.length > 0) targetId = mRows[0].member_id;
      }

      if (targetId) {
        const blockers = await this.checkMemberRetirementBlockers(targetId);
        if (blockers.hasBlocker) {
          return { success: false, blocked: true, blockers, error: blockers.errorMessage };
        }
      }

      const { error } = await sb.rpc('admin_retire_member', { p_member_id: targetId });
      if (error) throw error;

      console.log(`⚡ [Supabase] Member marked as PAST/OB: ${targetName}`);

      const latestRosterRes = await this.getAdminMemberList();
      return {
        success: true,
        message: `${targetName} 選手をOBへ移動しました。`,
        roster: latestRosterRes.roster
      };
    },

    /**
     * メンバー完全データ削除 (個人情報・連絡先等の完全消去) (Supabase RPC)
     * ※活動記録（試合・得点・MOM等）は外部結合で維持され、選手名は「不明」としてフォールバック表示
     */
    async deleteMemberPermanently(target, actorEmail, actorName) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const targetName = String(target.name || '').trim();
      let targetId = target.memberId || target.id || null;

      if (!targetId && targetName) {
        const { data: mRows } = await sb.from('members').select('member_id').eq('name', targetName).limit(1);
        if (mRows && mRows.length > 0) targetId = mRows[0].member_id;
      }

      if (targetId) {
        const blockers = await this.checkMemberRetirementBlockers(targetId);
        if (blockers.hasBlocker) {
          return {
            success: false,
            blocked: true,
            blockers,
            error: blockers.errorMessage
          };
        }
      }

      const { error } = await sb.rpc('admin_delete_member_permanently', { p_member_id: targetId });
      if (error) throw error;

      const latestRosterRes = await this.getAdminMemberList();
      return {
        success: true,
        message: `${targetName} 選手を完全に削除しました。`,
        roster: latestRosterRes.roster
      };
    },

    /**
     * 画面用部員リスト取得 (機微情報を含まない公開項目のみ)
     * @returns {Promise<Array>}
     */
    async getMemberListForLogin() {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const { data, error } = await sb
        .from('members')
        .select('number, name, role, position, has_calendar_link, is_past')
        .eq('is_past', false)
        .order('number', { ascending: true, nullsFirst: false });

      if (error) throw error;

      return (data || []).map(m => ({
        number: m.number ? Number(m.number) : 999,
        name: m.name,
        role: m.role || '',
        position: m.position || '',
        hasCalendarLink: !!m.has_calendar_link
      }));
    },

    /**
     * 予定招待（Googleカレンダーゲスト追加）用の現役・休部名簿を取得
     * @returns {Promise<Array>}
     */
    async getScheduleGuestDirectory() {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const { data, error } = await sb.rpc('get_schedule_guest_directory');
      if (error) throw error;

      return (Array.isArray(data) ? data : []).map(m => {
        const isPast = !!m.is_past || m.member_type === 'PAST';
        const isSuspended = !isPast && (!!m.is_suspended || m.member_type === 'SUSPENDED');
        const numVal = (m.number !== null && m.number !== '' && !isNaN(m.number)) ? Number(m.number) : null;
        return {
          memberId: m.member_id,
          id: m.member_id,
          name: m.name,
          number: numVal !== null ? numVal : 999,
          role: m.role || '',
          position: m.position || '',
          email: String(m.email || '').trim(),
          avatarUrl: m.avatar_url || '',
          hasCalendarLink: !!m.has_calendar_link,
          hasToken: !!m.has_calendar_link,
          isPast: isPast,
          isSuspended: isSuspended,
          memberType: m.member_type || 'REGULAR'
        };
      });
    },

    /**
     * ログイン認証処理 (Supabase Auth JWT セッション発行)
     * @param {string} identifier メールアドレス
     * @param {string} password パスワード
     * @returns {Promise<{success: boolean, user?: Object, error?: string}>}
     */
    async loginUser(identifier, password) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const cleanEmail = String(identifier || '').trim().toLowerCase();
      const inputPw = String(password || '').trim();

      if (!cleanEmail || !cleanEmail.includes('@') || !inputPw) {
        return { success: false, error: 'Gmailアドレスとパスワードを入力してください。' };
      }

      const { data: authData, error: authErr } = await sb.auth.signInWithPassword({
        email: cleanEmail,
        password: inputPw
      });

      if (authErr || !authData || !authData.session) {
        return {
          success: false,
          error: 'メールアドレスまたはパスワードが正しくありません。未設定または再設定が必要な場合は「初めての方はこちら（新規登録・連携）」から設定してください。'
        };
      }

      const { data: profile, error: profErr } = await sb.rpc('get_my_member_profile');
      if (profErr || !profile || !profile.member_id) {
        await sb.auth.signOut().catch(() => {});
        return {
          success: false,
          error: '現役部員の名簿と紐づいていないためログインできません。管理者にお問い合わせください。'
        };
      }

      return {
        success: true,
        user: formatMemberProfileToUser(profile)
      };
    },

    /**
     * パスワード変更処理 (Supabase Auth)
     * @param {string} identifier メールアドレスまたは選手名
     * @param {string} oldPassword 現在のパスワード
     * @param {string} newPassword 新しいパスワード（6文字以上）
     * @returns {Promise<{success: boolean, message?: string, error?: string}>}
     */
    async changePassword(identifier, oldPassword, newPassword) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const inputOldPw = String(oldPassword || '').trim();
      const inputNewPw = String(newPassword || '').trim();

      if (!inputNewPw || inputNewPw.length < 6) {
        return { success: false, error: '新しいパスワードは6文字以上で設定してください。' };
      }

      const { data: userRes, error: uErr } = await sb.auth.getUser();
      const authEmail = (userRes && userRes.user && userRes.user.email)
        ? String(userRes.user.email).trim().toLowerCase()
        : String((window.currentUser && window.currentUser.email) || '').trim().toLowerCase();

      if (uErr || !authEmail) {
        return { success: false, error: 'ログインセッションを確認できません。再ログインしてください。' };
      }

      const { error: verifyErr } = await sb.auth.signInWithPassword({
        email: authEmail,
        password: inputOldPw
      });
      if (verifyErr) {
        return { success: false, error: '現在のパスワードが正しくありません。' };
      }

      const { error: updateErr } = await sb.auth.updateUser({ password: inputNewPw });
      if (updateErr) {
        return { success: false, error: updateErr.message || 'パスワードの更新に失敗しました。' };
      }

      return {
        success: true,
        message: 'パスワードを更新しました。'
      };
    },

    /**
     * 初回登録・パスワード再設定処理 (Google OAuth証明検証 + Supabase Auth作成)
     * @param {string} email メールアドレス
     * @param {string} newPassword 新しいパスワード（6文字以上）
     * @param {string} oauthProof Google OAuth 完了時に発行されたワンタイム証明トークン
     * @returns {Promise<{success: boolean, user?: Object, message?: string, error?: string}>}
     */
    async registerMember(email, newPassword, oauthProof) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const cleanEmail = String(email || '').trim().toLowerCase();
      const inputPw = String(newPassword || '').trim();

      if (!cleanEmail || !cleanEmail.includes('@')) {
        return { success: false, error: 'メールアドレスを入力してください。' };
      }
      if (!inputPw || inputPw.length < 6) {
        return { success: false, error: 'パスワードは6文字以上で設定してください。' };
      }

      const res = await fetch(`${SUPABASE_URL}/functions/v1/member-auth`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
        },
        body: JSON.stringify({
          action: 'register',
          email: cleanEmail,
          password: inputPw,
          oauthProof: oauthProof || ''
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.success) {
        return {
          success: false,
          error: (data && data.error) || '登録処理に失敗しました。'
        };
      }

      const { error: signInErr } = await sb.auth.signInWithPassword({
        email: cleanEmail,
        password: inputPw
      });
      if (signInErr) {
        return {
          success: false,
          error: 'アカウント設定は完了しましたがログインに失敗しました。ログイン画面からログインしてください。'
        };
      }

      const { data: profile, error: profErr } = await sb.rpc('get_my_member_profile');
      if (profErr || !profile || !profile.member_id) {
        return {
          success: false,
          error: 'プロフィール情報の取得に失敗しました。再ログインしてください。'
        };
      }

      return {
        success: true,
        user: formatMemberProfileToUser(profile),
        message: 'パスワード設定が完了しました。'
      };
    },

    /**
     * Google OAuth連携前のメールアドレス名簿存在チェック（member-auth Edge Function経由）
     * @param {string} email 入力されたGmailアドレス
     * @returns {Promise<{success: boolean, registered: boolean, email?: string, hasPassword?: boolean, error?: string}>}
     */
    async checkMemberEmailForOAuth(email) {
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return {
          success: false,
          registered: false,
          error: '有効なGmailアドレスを入力してください。'
        };
      }

      const res = await fetch(`${SUPABASE_URL}/functions/v1/member-auth`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
        },
        body: JSON.stringify({
          action: 'precheck',
          email: cleanEmail
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        return {
          success: false,
          registered: false,
          error: (data && data.error) || '名簿の確認に失敗しました。'
        };
      }
      return data;
    },

    /**
     * 場所検索用 Edge Function を事前ウォームアップする（コールドスタート遅延対策・API消費ゼロ）
     * @returns {Promise<void>}
     */
    async warmupPlacesSearch() {
      try {
        const token = await getAccessToken();
        if (!token) return;
        await fetch(`${SUPABASE_URL}/functions/v1/search-places`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ warmup: true })
        });
      } catch (_err) {
        // ウォームアップ失敗は無視
      }
    },

    /**
     * Google Places API (New) を Supabase Edge Function 経由で検索し、
     * 施設名・住所の候補リストを返す
     * @param {string} query - 入力中の検索文字列
     * @param {string} [sessionToken] - Places セッショントークン
     * @param {AbortSignal} [signal] - 中断シグナル
     * @returns {Promise<{success: boolean, configured: boolean, rateLimited: boolean, aborted?: boolean, suggestions: Array}>}
     */
    async searchPlaces(query, sessionToken, signal) {
      const clean = String(query || '').trim();
      if (clean.length < 2) {
        return { success: true, configured: true, rateLimited: false, reason: '', suggestions: [] };
      }
      try {
        const token = await getAccessToken();
        if (!token) {
          return { success: false, configured: true, rateLimited: false, reason: '', suggestions: [] };
        }
        const res = await fetch(`${SUPABASE_URL}/functions/v1/search-places`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            input: clean.slice(0, 120),
            sessionToken: sessionToken || undefined
          }),
          signal: signal
        });
        if (!res.ok) {
          return { success: false, configured: true, rateLimited: false, reason: '', suggestions: [] };
        }
        const data = await res.json();
        return {
          success: Boolean(data && data.success),
          configured: data ? data.configured !== false : true,
          rateLimited: Boolean(data && data.rateLimited),
          reason: (data && data.reason) || '',
          suggestions: Array.isArray(data && data.suggestions) ? data.suggestions : []
        };
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return { success: false, aborted: true, configured: true, rateLimited: false, reason: '', suggestions: [] };
        }
        console.warn('[SupabaseService.searchPlaces] warning:', err);
        return { success: false, configured: true, rateLimited: false, reason: '', suggestions: [] };
      }
    },

    // =========================================
    // 会計・集金管理（年間費 / リーグ参加費 / 臨時集金・物販）
    // =========================================

    /**
     * 会計管理画面の全データを取得 (Supabase Direct)
     */
    async getAccountingData(fiscalYear) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const targetYear = Number(fiscalYear) || Math.max(2027, new Date().getFullYear());

      const [resMembers, resSettings, resPayments, resOrders, resOrderItems] = await Promise.all([
        sb.from('members').select('member_id, name, number, role, avatar_url, is_past, is_suspended, member_type').order('number', { ascending: true, nullsFirst: false }),
        sb.from('annual_fee_settings').select('*').order('fiscal_year', { ascending: false }),
        sb.from('team_fee_payments').select('*').eq('fiscal_year', targetYear),
        sb.from('merchandise_orders').select('*').order('created_at', { ascending: false }),
        sb.from('merchandise_order_items').select('*').order('created_at', { ascending: true })
      ]);

      if (resMembers.error) throw resMembers.error;
      if (resSettings.error) throw resSettings.error;
      if (resPayments.error) throw resPayments.error;
      if (resOrders.error) throw resOrders.error;
      if (resOrderItems.error) throw resOrderItems.error;

      const members = (resMembers.data || [])
        .filter(m => {
          const isSpecial = m.member_type === 'SPECIAL' || ['MBR-SPECIAL-GUEST', 'MBR-SPECIAL-OG', 'MBR-SPECIAL-NONE'].includes(m.member_id) || ['助っ人', 'OG', 'なし'].includes(m.name);
          return !isSpecial;
        })
        .map(m => {
          const isPast = !!m.is_past || m.member_type === 'PAST';
          const isSuspended = !isPast && (!!m.is_suspended || m.member_type === 'SUSPENDED');
          return {
            memberId: m.member_id,
            name: m.name,
            number: (m.number !== null && m.number !== '' && !isNaN(m.number)) ? Number(m.number) : 999,
            role: m.role || '',
            avatarUrl: m.avatar_url || '',
            isPast,
            isSuspended
          };
        });

      const allYearSettings = resSettings.data || [];
      const curYear = new Date().getFullYear();
      const yearSet = new Set([curYear - 1, curYear, curYear + 1, targetYear]);
      allYearSettings.forEach(s => {
        if (s && s.fiscal_year) yearSet.add(Number(s.fiscal_year));
      });
      const availableYears = Array.from(yearSet).sort((a, b) => b - a);

      const foundSettings = allYearSettings.find(s => Number(s.fiscal_year) === targetYear);
      const yearSettings = foundSettings || {
        fiscal_year: targetYear,
        monthly_amount: 0,
        annual_lump_amount: 0,
        league_fee_new_amount: 0,
        league_fee_amount: 0,
        notes: ''
      };

      return {
        success: true,
        fiscalYear: targetYear,
        availableYears,
        yearSettings,
        allYearSettings,
        feePayments: resPayments.data || [],
        orders: resOrders.data || [],
        orderItems: resOrderItems.data || [],
        members
      };
    },

    /**
     * 年度別料金設定を保存
     */
    async saveAnnualFeeSettings(payload, actorMemberId) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const fiscalYear = Number(payload.fiscalYear);
      if (!fiscalYear) throw new Error('対象年度が不正です。');

      const record = {
        fiscal_year: fiscalYear,
        monthly_amount: Math.max(0, Number(payload.monthlyAmount) || 0),
        annual_lump_amount: Math.max(0, Number(payload.annualLumpAmount) || 0),
        league_fee_new_amount: Math.max(0, Number(payload.leagueFeeNewAmount) || 0),
        league_fee_amount: Math.max(0, Number(payload.leagueFeeAmount) || 0),
        notes: payload.notes ? String(payload.notes).trim() : '',
        updated_by_member_id: actorMemberId || null,
        updated_at: new Date().toISOString()
      };

      const { data, error } = await sb
        .from('annual_fee_settings')
        .upsert(record, { onConflict: 'fiscal_year' })
        .select()
        .single();
      if (error) throw error;

      return { success: true, settings: data };
    },

    /**
     * 年間費（月次活動費 or リーグ参加費）の単一セルを更新
     */
    async saveTeamFeePayment(payload, actorMemberId) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const fiscalYear = Number(payload.fiscalYear);
      const memberId = String(payload.memberId || '').trim();
      const feeType = payload.feeType === 'LEAGUE' ? 'LEAGUE' : 'MONTHLY';
      const feeMonth = feeType === 'LEAGUE' ? 0 : Number(payload.feeMonth);
      const status = ['PAID', 'UNPAID', 'EXEMPT', 'NA', 'REFUND'].includes(payload.status) ? payload.status : 'UNPAID';

      if (!fiscalYear || !memberId) throw new Error('年度またはメンバー情報が不正です。');
      if (feeType === 'MONTHLY' && (feeMonth < 1 || feeMonth > 12)) throw new Error('対象月が不正です。');

      const suffix = feeType === 'LEAGUE' ? 'LEAGUE' : ('M' + String(feeMonth).padStart(2, '0'));
      const paymentId = `FEE-${fiscalYear}-${memberId}-${suffix}`;

      const record = {
        payment_id: paymentId,
        fiscal_year: fiscalYear,
        member_id: memberId,
        fee_type: feeType,
        fee_month: feeMonth,
        status: status,
        is_lump_sum: feeType === 'MONTHLY' && (status === 'PAID' || status === 'REFUND') ? Boolean(payload.isLumpSum) : false,
        paid_date: status === 'PAID'
          ? (payload.paidDate ? normalizeDateStr(payload.paidDate).slice(0, 20) : formatSlashDateToday())
          : (status === 'REFUND' && payload.paidDate ? normalizeDateStr(payload.paidDate).slice(0, 20) : null),
        notes: payload.notes ? String(payload.notes).trim() : '',
        updated_by_member_id: actorMemberId || null,
        updated_at: new Date().toISOString()
      };

      const { data, error } = await sb
        .from('team_fee_payments')
        .upsert(record, { onConflict: 'fiscal_year,member_id,fee_type,fee_month' })
        .select()
        .single();
      if (error) throw error;

      return { success: true, payment: data };
    },

    /**
     * 年間一括払い（指定月の活動費を一括更新）
     */
    async saveAnnualLumpSumPayments(payload, actorMemberId) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const fiscalYear = Number(payload.fiscalYear);
      const memberId = String(payload.memberId || '').trim();
      const months = Array.isArray(payload.months) && payload.months.length > 0
        ? payload.months.map(Number).filter(m => m >= 1 && m <= 12)
        : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
      const status = ['PAID', 'UNPAID', 'EXEMPT', 'NA', 'REFUND'].includes(payload.status) ? payload.status : 'PAID';
      const isLumpSum = status === 'PAID' && payload.isLumpSum !== false;
      const paidDate = status === 'PAID' ? (payload.paidDate ? normalizeDateStr(payload.paidDate).slice(0, 20) : formatSlashDateToday()) : null;
      const notes = payload.notes !== undefined ? String(payload.notes || '').trim() : (isLumpSum ? '年間一括' : '');

      if (!fiscalYear || !memberId) throw new Error('年度またはメンバー情報が不正です。');

      const nowIso = new Date().toISOString();
      const records = months.map(m => ({
        payment_id: `FEE-${fiscalYear}-${memberId}-M${String(m).padStart(2, '0')}`,
        fiscal_year: fiscalYear,
        member_id: memberId,
        fee_type: 'MONTHLY',
        fee_month: m,
        status: status,
        is_lump_sum: isLumpSum,
        paid_date: paidDate,
        notes: notes,
        updated_by_member_id: actorMemberId || null,
        updated_at: nowIso
      }));

      const { data, error } = await sb
        .from('team_fee_payments')
        .upsert(records, { onConflict: 'fiscal_year,member_id,fee_type,fee_month' })
        .select();
      if (error) throw error;

      return { success: true, payments: data || [] };
    },

    /**
     * 臨時集金・物販案件の作成・更新（対象メンバー明細同期＋新規依頼通知）
     */
    async saveMerchandiseOrder(payload, actorMemberId) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const title = String(payload.title || '').trim();
      if (!title) throw new Error('件名を入力してください。');

      const isNew = !payload.orderId;
      const orderId = String(payload.orderId || '').trim() || ('ORD-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900));
      const defaultAmount = Math.max(0, Number(payload.defaultAmount) || 0);
      const trackDelivery = Boolean(payload.trackDelivery);
      const dueDate = payload.dueDate ? normalizeDateStr(payload.dueDate) : null;

      const orderRecord = {
        order_id: orderId,
        title: title.slice(0, 200),
        category: String(payload.category || '物販').trim() || '物販',
        default_amount: defaultAmount,
        due_date: dueDate,
        track_delivery: trackDelivery,
        notes: payload.notes ? String(payload.notes).trim() : '',
        is_closed: Boolean(payload.isClosed),
        updated_at: new Date().toISOString()
      };
      if (isNew) {
        orderRecord.created_by_member_id = actorMemberId || null;
      }

      const { data: savedOrder, error: ordErr } = await sb
        .from('merchandise_orders')
        .upsert(orderRecord, { onConflict: 'order_id' })
        .select()
        .single();
      if (ordErr) throw ordErr;

      const selectedMemberIds = Array.isArray(payload.memberIds)
        ? Array.from(new Set(payload.memberIds.map(id => String(id || '').trim()).filter(Boolean)))
        : [];
      const memberDetailsMap = payload.memberDetailsMap || {};

      const { data: existingItems, error: exErr } = await sb
        .from('merchandise_order_items')
        .select('*')
        .eq('order_id', orderId);
      if (exErr) throw exErr;

      const existingByMember = {};
      (existingItems || []).forEach(it => {
        existingByMember[it.member_id] = it;
      });

      const toDeleteIds = (existingItems || [])
        .filter(it => !selectedMemberIds.includes(it.member_id))
        .map(it => it.item_id);

      if (toDeleteIds.length > 0) {
        const { error: delErr } = await sb
          .from('merchandise_order_items')
          .delete()
          .in('item_id', toDeleteIds);
        if (delErr) throw delErr;
      }

      const newlyAddedMemberIds = [];
      const upsertItems = selectedMemberIds.map(mId => {
        const prev = existingByMember[mId];
        const custom = memberDetailsMap[mId] || {};
        if (!prev) newlyAddedMemberIds.push(mId);

        const itemAmt = custom.amount !== undefined && custom.amount !== ''
          ? Math.max(0, Number(custom.amount) || 0)
          : (prev ? prev.amount : defaultAmount);

        return {
          item_id: prev ? prev.item_id : ('ORDI-' + orderId + '-' + mId),
          order_id: orderId,
          member_id: mId,
          item_detail: custom.itemDetail !== undefined ? String(custom.itemDetail || '').trim() : (prev ? (prev.item_detail || '') : ''),
          amount: itemAmt,
          payment_status: prev ? prev.payment_status : 'UNPAID',
          paid_date: prev ? prev.paid_date : null,
          delivery_status: trackDelivery ? (prev && prev.delivery_status && prev.delivery_status !== 'NA' ? prev.delivery_status : 'PENDING') : 'NA',
          delivered_date: trackDelivery ? (prev ? prev.delivered_date : null) : null,
          notes: prev ? (prev.notes || '') : '',
          updated_at: new Date().toISOString()
        };
      });

      let savedItems = [];
      if (upsertItems.length > 0) {
        const { data: upData, error: upErr } = await sb
          .from('merchandise_order_items')
          .upsert(upsertItems, { onConflict: 'order_id,member_id' })
          .select();
        if (upErr) throw upErr;
        savedItems = upData || [];
      }

      // 新規作成・追加対象メンバーへ支払い依頼お知らせを送信（ルール制御あり）
      if (newlyAddedMemberIds.length > 0 && window.SupabaseNotificationService && typeof window.SupabaseNotificationService.emitAppEvent === 'function') {
        const dueText = dueDate ? ` 期限: ${dueDate}` : '';
        const itemAmountByMember = {};
        upsertItems.forEach(it => { itemAmountByMember[it.member_id] = it.amount; });
        Promise.allSettled(
          newlyAddedMemberIds.map(mId => {
            const mAmt = Number(itemAmountByMember[mId] ?? defaultAmount ?? 0);
            const amtText = mAmt > 0 ? `（${mAmt.toLocaleString()}円）` : '';
            return window.SupabaseNotificationService.emitAppEvent({
              ruleKey: 'accounting_request_create',
              title: `支払い依頼: ${title}${amtText}`,
              body: `会計画面より支払い状況を確認してください。${dueText}`.trim(),
              targetTab: 'accounting',
              targetId: orderId,
              targetMemberId: mId,
              actorMemberId: actorMemberId || null
            });
          })
        ).catch(() => {});
      }

      return { success: true, order: savedOrder, items: savedItems };
    },

    /**
     * 臨時集金・物販案件を削除
     */
    async deleteMerchandiseOrder(orderId) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');
      if (!orderId) throw new Error('案件IDが不正です。');

      const { error } = await sb.from('merchandise_orders').delete().eq('order_id', orderId);
      if (error) throw error;
      return { success: true };
    },

    /**
     * 臨時集金・物販の個人明細（支払・受渡・金額・メモ）を更新
     */
    async saveMerchandiseOrderItem(payload) {
      const sb = getClient();
      if (!sb) throw new Error('Supabase クライアントが利用できません。');

      const itemId = String(payload.itemId || '').trim();
      const orderId = String(payload.orderId || '').trim();
      const memberId = String(payload.memberId || '').trim();
      if (!itemId && (!orderId || !memberId)) throw new Error('明細IDが不正です。');

      const record = {
        item_id: itemId || ('ORDI-' + orderId + '-' + memberId),
        order_id: orderId,
        member_id: memberId,
        item_detail: payload.itemDetail !== undefined ? String(payload.itemDetail || '').trim() : '',
        amount: Math.max(0, Number(payload.amount) || 0),
        payment_status: ['PAID', 'UNPAID', 'EXEMPT'].includes(payload.paymentStatus) ? payload.paymentStatus : 'UNPAID',
        paid_date: payload.paymentStatus === 'PAID' ? (payload.paidDate ? normalizeDateStr(payload.paidDate).slice(0, 20) : formatSlashDateToday()) : null,
        delivery_status: ['PENDING', 'DELIVERED', 'NA'].includes(payload.deliveryStatus) ? payload.deliveryStatus : 'NA',
        delivered_date: payload.deliveryStatus === 'DELIVERED' ? (payload.deliveredDate ? normalizeDateStr(payload.deliveredDate).slice(0, 20) : formatSlashDateToday()) : null,
        notes: payload.notes ? String(payload.notes).trim() : '',
        updated_at: new Date().toISOString()
      };

      const { data, error } = await sb
        .from('merchandise_order_items')
        .upsert(record, { onConflict: 'order_id,member_id' })
        .select()
        .single();
      if (error) throw error;
      return { success: true, item: data };
    },

    hasCachedAuthSession,
    getAccessToken,
    ensureActiveAuthSession,
    signOut: signOutAuth
  };

  window.SupabaseService = SupabaseService;

  // =========================================
  // 4. Google サービス専用 GAS API クライアント
  // =========================================
  // Google カレンダー操作および Google OAuth 認証のみ GAS バックエンドへ送信する。
  // DB・Storage 操作はすべて SupabaseService を直接呼び出す。
  // =========================================
  const ALLOWED_GAS_FUNCTIONS = new Set([
    'saveCalendarEvent',
    'deleteCalendarEvent',
    'getCalendarEventsForUser',
    'updateEventAttendance',
    'apiGetOAuthAuthUrl',
    'apiExchangeOAuthCode'
  ]);

  const GasApi = {
    async call(functionName, ...args) {
      if (!ALLOWED_GAS_FUNCTIONS.has(functionName)) {
        throw new Error(`許可されていない GAS RPC 呼び出しです: ${functionName}`);
      }
      const needsUserJwt = ['saveCalendarEvent', 'deleteCalendarEvent', 'getCalendarEventsForUser', 'updateEventAttendance'].includes(functionName);
      const accessToken = needsUserJwt ? await getAccessToken() : '';
      if (needsUserJwt && !accessToken) {
        throw new Error('ログインセッションが確認できません。再ログインしてください。');
      }
      const res = await fetch(GAS_ENDPOINT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ functionName, args, accessToken })
      });
      const result = await res.json();
      if (result && result.success) {
        return result.data;
      }
      throw new Error((result && result.error) ? result.error : 'エラーが発生しました。');
    },
    saveCalendarEvent(payload) { return this.call('saveCalendarEvent', payload); },
    deleteCalendarEvent(payload) { return this.call('deleteCalendarEvent', payload); },
    getCalendarEvents() { return this.call('getCalendarEventsForUser'); },
    updateEventAttendance(payload) { return this.call('updateEventAttendance', payload); },
    getOAuthAuthUrl(email) { return this.call('apiGetOAuthAuthUrl', email); },
    exchangeOAuthCode(code, redirectUri) { return this.call('apiExchangeOAuthCode', code, redirectUri); }
  };

  window.GasApi = GasApi;

  // =========================================
  // 5. 画面復帰検知 (Page Visibility API & window.focus)
  // =========================================
  // スマホのアプリ切り替えやPCの別タブ・ウィンドウからの復帰時に
  // Googleカレンダー側の最新出欠をフェッチし、Supabaseとアプリ画面へ即時反映
  // =========================================
  let isResuming = false;
  let lastResumeTime = 0;

  async function refreshOnResume(force) {
    const now = Date.now();
    if (isResuming || (!force && (now - lastResumeTime < 3000))) return;
    isResuming = true;
    lastResumeTime = now;

    try {
      console.log('⚡ [Resume] Screen resumed. Syncing latest Google Calendar & Supabase attendance...');
      const sb = getClient();
      if (!sb) return;

      // 1. Google カレンダーの最新イベントを取得（Supabase JWT 認可付き POST）
      const resGCal = await GasApi.getCalendarEvents().catch(() => null);
      const rawEvents = (resGCal && resGCal.success && Array.isArray(resGCal.events)) ? resGCal.events : null;

      // 2. Supabase の出欠テーブルから最新レコードを取得
      const { data: rawAttendance, error: attErr } = await sb.from('attendance').select('*');
      if (attErr || !Array.isArray(rawAttendance)) {
        console.warn('[Resume] Attendance fetch skipped or failed:', attErr);
        return;
      }

      if (rawEvents) {
        const synced = await syncCalendarAttendanceToSupabase(sb, rawEvents, rawAttendance, _cachedIdToMember);

        // Supabase 出欠データとマージしてからキャッシュ・画面に適用
        const mergedEvents = mergeEventsWithAttendance(rawEvents, synced.latestAttendance, synced.idToMember);
        try { localStorage.setItem('fcb_cached_events', JSON.stringify(mergedEvents)); } catch (e) { }
        window.eventsData = mergedEvents;
        syncUpcomingEquipmentToUI(mergedEvents);

        // 画面の即時再描画
        if (typeof renderCalendar === 'function') {
          renderCalendar(window.calYear || new Date().getFullYear(), (window.calMonth !== undefined) ? window.calMonth : new Date().getMonth());
        }
        if (typeof renderAgendaList === 'function') {
          renderAgendaList();
        }
        if (typeof updateUnansweredBadges === 'function') {
          updateUnansweredBadges();
        }
        if (typeof window.refreshAnnouncementBell === 'function') {
          window.refreshAnnouncementBell();
        }
      }
    } catch (e) {
      console.warn('[Resume] Quick check error:', e);
    } finally {
      isResuming = false;
    }
  }

  window.refreshOnResume = refreshOnResume;

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      refreshOnResume();
    }
  });

  window.addEventListener('focus', () => {
    refreshOnResume();
  });

  // =========================================
  // 6. Web Push ヘルパー (PWA Push購読 & Supabase Edge Function呼び出し)
  // =========================================
  const VAPID_PUBLIC_KEY = 'BNjJdZwtSl-l4FKvrTXeTc5TGv_ceWN_WP56KX3pb_hGJUOzm0SN1rYSifIurMZFueJngr0KKJbHQPWdROn4ews';

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }

  function uint8ArraysEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function getEnvironmentStatus() {
    const notificationSupported = typeof Notification !== 'undefined';
    const swSupported = 'serviceWorker' in navigator;
    const pushSupported = 'PushManager' in window;
    const permission = notificationSupported ? Notification.permission : 'unsupported';
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;

    return {
      supported: notificationSupported && swSupported && pushSupported,
      notificationSupported,
      swSupported,
      pushSupported,
      permission,
      isIOS,
      isStandalone,
      needsIOSHomeScreen: isIOS && !isStandalone
    };
  }

  async function ensureServiceWorkerRegistration() {
    if (!('serviceWorker' in navigator)) {
      throw new Error('このブラウザは Service Worker に対応していません。');
    }
    let reg = await navigator.serviceWorker.getRegistration('./') || await navigator.serviceWorker.getRegistration();
    if (!reg) {
      try {
        reg = await navigator.serviceWorker.register('./sw.js');
      } catch (e) {
        throw new Error('Service Worker (sw.js) が見つかりません。PWA配信URL（GitHub Pages等）からアクセスしてください。');
      }
    }
    if (reg && reg.active) {
      return reg;
    }
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Service Worker の起動がタイムアウトしました。ページを再読み込みしてください。')), 5000);
    });
    return await Promise.race([navigator.serviceWorker.ready, timeoutPromise]);
  }

  async function getSubscription() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
    const reg = await navigator.serviceWorker.getRegistration('./') || await navigator.serviceWorker.getRegistration();
    if (!reg || !reg.pushManager) return null;
    return await reg.pushManager.getSubscription();
  }

  function getDeviceLabel() {
    const ua = String(navigator.userAgent || '');
    const isStandalone = Boolean(
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true
    );
    let os = 'Web';
    if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
    else if (/Android/i.test(ua)) os = 'Android';
    else if (/Windows/i.test(ua)) os = 'Windows';
    else if (/Mac OS X|Macintosh/i.test(ua)) os = 'Mac';
    const browser = /Edg\//i.test(ua) ? 'Edge'
      : (/Chrome\//i.test(ua) ? 'Chrome'
      : (/Safari\//i.test(ua) ? 'Safari' : 'Browser'));
    return isStandalone ? `${os} PWA` : `${os} ${browser}`;
  }

  async function ensureSubscriptionObject() {
    const reg = await ensureServiceWorkerRegistration();
    const expectedKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
    let sub = await reg.pushManager.getSubscription();

    if (sub && sub.options && sub.options.applicationServerKey) {
      const currentKey = new Uint8Array(sub.options.applicationServerKey);
      if (!uint8ArraysEqual(currentKey, expectedKey)) {
        await sub.unsubscribe();
        sub = null;
      }
    }

    if (!sub) {
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKey
        });
      } catch (err) {
        if (err && err.name === 'InvalidStateError') {
          const stale = await reg.pushManager.getSubscription();
          if (stale) await stale.unsubscribe();
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: expectedKey
          });
        } else {
          throw err;
        }
      }
    }
    return sub;
  }

  async function getCurrentDeviceRegistrationState(user) {
    const u = user || window.currentUser || {};
    const endpoints = Array.isArray(u.pushEndpoints) ? u.pushEndpoints : [];
    const deviceCount = Number(u.pushDeviceCount || endpoints.length || (u.pushLinked ? 1 : 0));
    const hasPermission = (typeof Notification !== 'undefined' && Notification.permission === 'granted');
    if (!hasPermission) {
      return { registered: false, endpoint: '', deviceCount };
    }
    try {
      const sub = await getSubscription();
      const ep = sub && sub.endpoint ? String(sub.endpoint) : '';
      if (!ep) {
        return { registered: false, endpoint: '', deviceCount };
      }
      const registered = endpoints.length > 0 ? endpoints.includes(ep) : !!u.pushLinked;
      return { registered, endpoint: ep, deviceCount };
    } catch (e) {
      return { registered: false, endpoint: '', deviceCount };
    }
  }

  async function subscribeAndSave(user) {
    const env = getEnvironmentStatus();
    if (env.needsIOSHomeScreen) {
      throw new Error('iPhone/iPadでは、Safariの共有メニューから「ホーム画面に追加」したPWAから起動すると通知を有効化できます。');
    }
    if (!env.supported) {
      throw new Error('お使いのブラウザ・端末では Web Push を利用できません。');
    }

    const permission = await Notification.requestPermission();
    if (permission === 'denied') {
      throw new Error('通知がブロックされています。ブラウザまたはOSの設定から通知を許可してください。');
    }
    if (permission !== 'granted') {
      throw new Error('通知の許可が承認されませんでした。');
    }

    const sub = await ensureSubscriptionObject();
    const subJson = sub.toJSON();
    const ep = subJson && subJson.endpoint ? String(subJson.endpoint) : '';
    const deviceLabel = getDeviceLabel();

    let savedToDb = false;
    let dbError = null;
    let pushDeviceCount;
    try {
      const saveRes = await SupabaseService.savePushSubscription(
        JSON.stringify(subJson),
        user && user.name,
        user && user.email,
        ep,
        deviceLabel
      );
      savedToDb = !!(saveRes && saveRes.success);
      pushDeviceCount = saveRes && saveRes.pushDeviceCount;
    } catch (e) {
      dbError = e && e.message ? e.message : String(e);
    }

    if (savedToDb && user && typeof user === 'object') {
      user.pushLinked = true;
      const prevEps = Array.isArray(user.pushEndpoints) ? user.pushEndpoints : [];
      if (ep && !prevEps.includes(ep)) user.pushEndpoints = [ep, ...prevEps];
      if (typeof pushDeviceCount === 'number') user.pushDeviceCount = pushDeviceCount;
      else user.pushDeviceCount = Math.max(1, (user.pushEndpoints || []).length);
    }

    return { subscription: subJson, savedToDb, dbError, endpoint: ep, pushDeviceCount };
  }

  async function syncIfPermitted(user) {
    try {
      const u = user || window.currentUser;
      if (!u || !u.memberId) return { synced: false, reason: 'no-user' };
      const nType = String(u.notificationType || 'none').toLowerCase();
      if (nType !== 'push' && nType !== 'both') return { synced: false, reason: 'type-disabled' };
      const env = getEnvironmentStatus();
      if (!env.supported || env.needsIOSHomeScreen) return { synced: false, reason: 'unsupported' };
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
        return { synced: false, reason: 'not-granted' };
      }

      const sub = await ensureSubscriptionObject();
      const subJson = sub.toJSON();
      const ep = subJson && subJson.endpoint ? String(subJson.endpoint) : '';
      if (!ep) return { synced: false, reason: 'no-endpoint' };

      const knownEndpoints = Array.isArray(u.pushEndpoints) ? u.pushEndpoints : [];
      if (knownEndpoints.includes(ep)) {
        return { synced: true, alreadyRegistered: true, endpoint: ep };
      }

      const saveRes = await SupabaseService.savePushSubscription(
        JSON.stringify(subJson),
        u.name,
        u.email,
        ep,
        getDeviceLabel()
      );
      if (saveRes && saveRes.success) {
        u.pushLinked = true;
        if (!knownEndpoints.includes(ep)) u.pushEndpoints = [ep, ...knownEndpoints];
        if (typeof saveRes.pushDeviceCount === 'number') u.pushDeviceCount = saveRes.pushDeviceCount;
        try { localStorage.setItem('fcb_auth_user', JSON.stringify(u)); } catch (e) {}
      }
      return { synced: !!(saveRes && saveRes.success), alreadyRegistered: false, endpoint: ep };
    } catch (e) {
      console.warn('Web Push auto-sync skipped:', e);
      return { synced: false, error: e && e.message ? e.message : String(e) };
    }
  }

  async function unsubscribeAndClear(user) {
    const sub = await getSubscription();
    const ep = sub && sub.endpoint ? String(sub.endpoint) : '';
    if (sub) {
      await sub.unsubscribe();
    }
    try {
      await SupabaseService.savePushSubscription(null, user && user.name, user && user.email, ep || null, null);
    } catch (e) {
      console.warn('Failed to clear push_subscription in DB:', e);
    }
    return { success: true };
  }

  async function invokeEdgeFunction(fnName, bodyPayload) {
    const endpoint = `${SUPABASE_URL}/functions/v1/${fnName}`;
    const token = await getAccessToken();
    if (!token) {
      throw new Error('ログインセッションが確認できません。再ログインしてください。');
    }
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(bodyPayload || {})
      });
    } catch (networkErr) {
      throw new Error(`Edge Function (${fnName}) へ接続できませんでした（未デプロイまたはネットワークエラーの可能性があります）。`);
    }

    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }

    if (!res.ok || !data || !data.success) {
      const msg = (data && data.error) ||
        (data && data.results && data.results[0] && data.results[0].error) ||
        `HTTP ${res.status} エラー`;
      throw new Error(msg);
    }
    return data;
  }

  async function sendTestPush({ subscription, title, body, memberId, targetAll, url, tag }) {
    return await invokeEdgeFunction('send-web-push', {
      subscription,
      memberId,
      targetAll,
      title: title || 'FC Benten テスト通知',
      body: body || 'Web Push 通知の受信テスト成功です！',
      url: url || './',
      tag: tag || 'fcb-webpush-test'
    });
  }

  window.SupabaseWebPush = {
    VAPID_PUBLIC_KEY,
    getEnvironmentStatus,
    getSubscription,
    getCurrentDeviceRegistrationState,
    subscribeAndSave,
    syncIfPermitted,
    unsubscribeAndClear,
    sendTestPush
  };

  // =========================================
  // 7. LINE 個人通知ヘルパー (連携コード発行 & Edge Function呼び出し)
  // =========================================
  function applyMemberFilter(query, user) {
    const u = user || window.currentUser || {};
    const memberId = (u.id || u.memberId || '').trim();
    const targetEmail = (u.email || '').trim().toLowerCase();
    const targetName = (u.name || '').trim();

    if (memberId) return { query: query.eq('member_id', memberId), memberId };
    if (targetEmail) return { query: query.eq('email', targetEmail), memberId: null };
    if (targetName) return { query: query.eq('name', targetName), memberId: null };
    return { query: null, memberId: null };
  }

  async function getLineLinkStatus(user) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase クライアントが利用できません。');
    const { data: row, error } = await sb.rpc('get_my_member_profile');
    if (error) throw error;
    if (!row || !row.member_id) throw new Error('メンバー情報が見つかりません。');

    let parsedSettings = {};
    if (row.notify_settings) {
      try { parsedSettings = JSON.parse(row.notify_settings); } catch (e) { }
    }

    const hasValidCode = !!(parsedSettings.linkCode && Number(parsedSettings.linkCodeExpiresAt || 0) > Date.now());
    return {
      memberId: row.member_id,
      name: row.name,
      linked: !!row.line_linked,
      lineUserId: '',
      linkCode: hasValidCode ? parsedSettings.linkCode : '',
      linkCodeExpiresAt: hasValidCode ? Number(parsedSettings.linkCodeExpiresAt) : 0,
      settings: parsedSettings
    };
  }

  async function issueLinkCode(user) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase クライアントが利用できません。');
    const status = await getLineLinkStatus(user);
    const rand4 = Math.floor(1000 + Math.random() * 9000);
    const code = `FCB-${rand4}`;
    const expiresAt = Date.now() + 15 * 60 * 1000;

    const nextSettings = {
      ...(status.settings || {}),
      linkCode: code,
      linkCodeExpiresAt: expiresAt
    };

    const { error } = await sb.rpc('update_my_profile_settings', {
      p_notify_settings: JSON.stringify(nextSettings)
    });

    if (error) throw error;
    return { memberId: status.memberId, code, expiresAt };
  }

  async function unlinkLine(user) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase クライアントが利用できません。');
    const { error } = await sb.rpc('update_my_profile_settings', {
      p_unlink_line: true
    });

    if (error) throw error;
    return { success: true };
  }

  function toExternalBrowserLineUrl(rawUrl) {
    if (!rawUrl || !/^https:/i.test(rawUrl)) return rawUrl;
    try {
      const u = new URL(rawUrl.split('#')[0] + (rawUrl.includes('#') ? '#' + rawUrl.split('#')[1] : ''));
      u.searchParams.set('openExternalBrowser', '1');
      return u.toString();
    } catch (e) {
      return rawUrl;
    }
  }

  async function sendTestLinePush({ memberId, lineUserId, title, body, appUrl }) {
    const u = window.currentUser || {};
    const resolvedMemberId = memberId || (u.id || u.memberId || '').trim() || undefined;
    const rawUrl = appUrl || (window.location && /^https:/i.test(window.location.href) ? window.location.href.split('#')[0] : undefined);
    const resolvedUrl = toExternalBrowserLineUrl(rawUrl);

    return await invokeEdgeFunction('send-line-push', {
      memberId: lineUserId ? undefined : resolvedMemberId,
      lineUserId,
      title: title || 'FC Benten LINE テスト通知',
      body: body || '個人トーク宛てのテスト通知です。',
      appUrl: resolvedUrl
    });
  }

  const LINE_BOT_BASIC_ID = '@377avqrr';

  function isMobileBrowser() {
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
    return /Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  }

  function getLineFriendUrl() {
    return `https://line.me/R/ti/p/${encodeURIComponent(LINE_BOT_BASIC_ID)}`;
  }

  function getLineOaMessageUrl(code) {
    const base = `https://line.me/R/oaMessage/${encodeURIComponent(LINE_BOT_BASIC_ID)}/`;
    return code ? `${base}?${encodeURIComponent(code)}` : base;
  }

  function getLineOpenUrl(code) {
    return isMobileBrowser() ? getLineOaMessageUrl(code) : getLineFriendUrl();
  }

  window.SupabaseLinePush = {
    LINE_BOT_BASIC_ID,
    isMobileBrowser,
    getLineFriendUrl,
    getLineOaMessageUrl,
    getLineOpenUrl,
    getLineLinkStatus,
    issueLinkCode,
    unlinkLine,
    sendTestLinePush
  };

  // =========================================
  // 8. システムエラー自動記録 & 代表者への通知（管理ルール・個人通知設定準拠）
  // =========================================
  async function reportSystemErrorAndNotify(entry) {
    const sb = getClient();
    if (!sb || !entry) return { logged: false, notified: false };

    let notified = false;
    let ruleAllowsAnnouncement = true;
    let ruleAllowsExternal = true;
    try {
      const { data: ruleRows } = await sb
        .from('notification_rules')
        .select('announcement_enabled, external_enabled')
        .eq('rule_key', 'system_error_alert')
        .limit(1);
      if (ruleRows && ruleRows[0]) {
        if (ruleRows[0].announcement_enabled === false) {
          ruleAllowsAnnouncement = false;
        }
        if (ruleRows[0].external_enabled === false) {
          ruleAllowsExternal = false;
        }
      }
    } catch (e) { }

    const isHttpsEnv = (typeof window !== 'undefined' && window.location && /^https:/i.test(window.location.protocol));
    const shouldNotifyExternal = Boolean(entry.notifyLine) && ruleAllowsAnnouncement && ruleAllowsExternal &&
      (entry.forceLineNotify || isHttpsEnv);

    if (ruleAllowsAnnouncement || shouldNotifyExternal) {
      try {
        const title = `【システムエラー】${entry.screen || '画面不明'}`;
        const actorText = entry.memberName || '未ログイン/不明';
        const shortErr = String(entry.errorMessage || '').slice(0, 180);
        const body = `操作者: ${actorText}\n処理: ${entry.actionName || '-'}\n内容: ${shortErr}`;

        if (ruleAllowsAnnouncement) {
          const { data: reps, error: repErr } = await sb
            .from('members')
            .select('member_id')
            .eq('role', '代表')
            .eq('is_past', false);

          if (!repErr && Array.isArray(reps) && reps.length > 0) {
            const nowTs = Date.now();
            const annRows = reps
              .filter(r => Boolean(r.member_id))
              .map((r, idx) => ({
                announcement_id: `ANN-ERR-${nowTs}-${idx}-${Math.floor(100 + Math.random() * 900)}`,
                rule_key: 'system_error_alert',
                title: String(title).slice(0, 200),
                body: String(body).slice(0, 1000),
                target_tab: 'notifications',
                target_member_id: r.member_id,
                actor_member_id: null
              }));
            if (annRows.length > 0) {
              const { error: annErr } = await sb.from('announcements').insert(annRows);
              if (!annErr && typeof window !== 'undefined' && typeof window.refreshAnnouncementBell === 'function') {
                window.refreshAnnouncementBell();
              }
            }
          }
        }

        if (shouldNotifyExternal) {
          const rawAppUrl = (typeof window !== 'undefined' && window.location && /^https:/i.test(window.location.href))
            ? window.location.href.split('#')[0]
            : undefined;
          const appUrl = toExternalBrowserLineUrl(rawAppUrl);

          try {
            const lineRes = await invokeEdgeFunction('send-line-push', {
              dispatchByRule: true,
              ruleKey: 'system_error_alert',
              title,
              body,
              appUrl
            });
            if (lineRes && lineRes.sentCount > 0) notified = true;
          } catch (lineErr) {
            console.warn('[SystemErrorLogger] LINE notification skipped:', lineErr);
          }
          try {
            const pushRes = await invokeEdgeFunction('send-web-push', {
              dispatchByRule: true,
              ruleKey: 'system_error_alert',
              title,
              body,
              url: './#notifications',
              tag: 'fcb-system-error-alert'
            });
            if (pushRes && pushRes.sentCount > 0) notified = true;
          } catch (pushErr) {
            console.warn('[SystemErrorLogger] WebPush notification skipped:', pushErr);
          }
        }
      } catch (notifyErr) {
        console.warn('[SystemErrorLogger] Notification dispatch skipped:', notifyErr);
      }
    }

    let logged = false;
    try {
      const logId = 'ERR-' + Date.now() + '-' + Math.floor(1000 + Math.random() * 9000);
      const { error: insertErr } = await sb.from('system_error_logs').insert({
        log_id: logId,
        source: 'FRONTEND',
        screen: String(entry.screen || '').slice(0, 100) || null,
        action_name: String(entry.actionName || '').slice(0, 100) || null,
        error_message: String(entry.errorMessage || '不明なエラー').slice(0, 2000),
        stack_trace: entry.stackTrace ? String(entry.stackTrace).slice(0, 4000) : null,
        member_id: entry.memberId || null,
        member_name: entry.memberName ? String(entry.memberName).slice(0, 100) : null,
        user_agent: entry.userAgent ? String(entry.userAgent).slice(0, 255) : null,
        line_notified: notified
      });
      logged = !insertErr;
    } catch (dbErr) {
      console.warn('[SystemErrorLogger] DB insert skipped:', dbErr);
    }

    return { logged, notified };
  }

  window.SupabaseErrorLogger = {
    reportAndNotify: reportSystemErrorAndNotify
  };

  // =========================================
  // 9. お知らせ（ベル）＆ 代表管理通知ルール＆共通外部通知ディスパッチャ
  // =========================================
  let cachedNotificationRules = null;
  let cachedRulesFetchedAt = 0;

  async function getNotificationRules(forceRefresh) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase クライアントが利用できません。');
    const now = Date.now();
    if (!forceRefresh && Array.isArray(cachedNotificationRules) && (now - cachedRulesFetchedAt < 60000)) {
      return cachedNotificationRules;
    }
    const { data, error } = await sb
      .from('notification_rules')
      .select('*')
      .order('sort_order', { ascending: true });
    if (error) throw error;
    cachedNotificationRules = data || [];
    cachedRulesFetchedAt = now;
    return cachedNotificationRules;
  }

  async function getNotificationRuleByKey(ruleKey) {
    try {
      const rules = await getNotificationRules(false);
      return (rules || []).find(r => r.rule_key === ruleKey) || null;
    } catch (e) {
      return null;
    }
  }

  async function saveNotificationRule(ruleKey, patch) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase クライアントが利用できません。');

    const nextPatch = Object.assign({}, patch || {}, { updated_at: new Date().toISOString() });
    if (nextPatch.announcement_enabled === false) {
      nextPatch.external_enabled = false;
    }

    const { data, error } = await sb
      .from('notification_rules')
      .update(nextPatch)
      .eq('rule_key', ruleKey)
      .select('*')
      .limit(1);
    if (error) throw error;

    if (Array.isArray(cachedNotificationRules) && data && data[0]) {
      const idx = cachedNotificationRules.findIndex(r => r.rule_key === ruleKey);
      if (idx >= 0) cachedNotificationRules[idx] = data[0];
    }
    return data && data[0] ? data[0] : null;
  }

  async function saveReminderCommonHour(notifyHour) {
    const sb = getClient();
    if (!sb) throw new Error('Supabase クライアントが利用できません。');
    const hourVal = Number(notifyHour);
    const { data, error } = await sb
      .from('notification_rules')
      .update({ notify_hour: hourVal, updated_at: new Date().toISOString() })
      .in('rule_key', ['reminder_attendance', 'reminder_equipment_duty', 'reminder_fee_unpaid'])
      .select('*');
    if (error) throw error;
    if (Array.isArray(cachedNotificationRules) && Array.isArray(data)) {
      data.forEach(row => {
        const idx = cachedNotificationRules.findIndex(r => r.rule_key === row.rule_key);
        if (idx >= 0) cachedNotificationRules[idx] = row;
      });
    }
    return data || [];
  }

  async function getMyAnnouncements(memberId, limitCount) {
    const sb = getClient();
    if (!sb || !memberId) return { items: [], unreadCount: 0 };

    const limit = Number(limitCount || 10);
    const fetchLimit = Math.min(Math.max(limit * 3, 30), 100);
    const { data: rows, error } = await sb
      .from('announcements')
      .select('*')
      .or(`target_member_id.is.null,target_member_id.eq.${memberId}`)
      .order('created_at', { ascending: false })
      .limit(fetchLimit);
    if (error) throw error;

    // 自分自身の操作で自動発行された全員宛てお知らせは非表示にする（リマインド等はactorがNULLのため常に表示）
    const filtered = (rows || [])
      .filter(r => !r.actor_member_id || r.actor_member_id !== memberId)
      .slice(0, limit);
    if (filtered.length === 0) return { items: [], unreadCount: 0 };

    const ids = filtered.map(r => r.announcement_id);
    const { data: readRows } = await sb
      .from('announcement_reads')
      .select('announcement_id')
      .eq('member_id', memberId)
      .in('announcement_id', ids);

    const readSet = new Set((readRows || []).map(r => r.announcement_id));
    const items = filtered.map(r => Object.assign({}, r, { isRead: readSet.has(r.announcement_id) }));
    const unreadCount = items.reduce((acc, it) => acc + (it.isRead ? 0 : 1), 0);
    return { items, unreadCount };
  }

  async function markAnnouncementRead(announcementId, memberId) {
    const sb = getClient();
    if (!sb || !announcementId || !memberId) return;
    try {
      await sb.from('announcement_reads').upsert({
        read_id: `ARD_${announcementId}_${memberId}`,
        announcement_id: announcementId,
        member_id: memberId,
        read_at: new Date().toISOString()
      }, { onConflict: 'announcement_id,member_id' });
    } catch (e) {
      console.warn('markAnnouncementRead warning:', e);
    }
  }

  async function markAllAnnouncementsRead(announcementIds, memberId) {
    const sb = getClient();
    if (!sb || !memberId || !Array.isArray(announcementIds) || announcementIds.length === 0) return;
    try {
      const nowIso = new Date().toISOString();
      const rows = announcementIds.map(aid => ({
        read_id: `ARD_${aid}_${memberId}`,
        announcement_id: aid,
        member_id: memberId,
        read_at: nowIso
      }));
      await sb.from('announcement_reads').upsert(rows, { onConflict: 'announcement_id,member_id' });
    } catch (e) {
      console.warn('markAllAnnouncementsRead warning:', e);
    }
  }

  function isMemberRulePrefEnabled(prefs, ruleKey, ruleCategory) {
    if (!prefs || typeof prefs !== 'object') return true;
    if (prefs.rules && typeof prefs.rules === 'object' && Object.prototype.hasOwnProperty.call(prefs.rules, ruleKey)) {
      return prefs.rules[ruleKey] !== false;
    }
    if (ruleKey === 'reminder_attendance') return prefs.attendance !== false;
    if (ruleKey === 'reminder_equipment_duty') return prefs.equipment !== false;
    return prefs.general !== false;
  }

  async function dispatchExternalNotification({ ruleKey, ruleCategory, title, body, targetTab, targetId, targetMemberId, actorMemberId }) {
    if (typeof window !== 'undefined' && window.location && !/^https:/i.test(window.location.protocol)) {
      return { lineSent: 0, pushSent: 0, skippedNonHttps: true };
    }

    const baseHref = (typeof window !== 'undefined' && window.location && /^https:/i.test(window.location.href))
      ? window.location.href.split('#')[0]
      : 'https://fcbenten.github.io/team-management/';
    const tabSuffix = targetTab
      ? ('#' + targetTab + (targetId ? ('?id=' + encodeURIComponent(targetId)) : ''))
      : '';
    const lineUrl = toExternalBrowserLineUrl(baseHref + tabSuffix);
    const pushUrl = './' + tabSuffix;

    let lineSent = 0;
    let pushSent = 0;

    const [lineOutcome, pushOutcome] = await Promise.allSettled([
      invokeEdgeFunction('send-line-push', {
        dispatchByRule: true,
        ruleKey,
        ruleCategory,
        targetMemberId: targetMemberId || null,
        actorMemberId: actorMemberId || null,
        title,
        body,
        appUrl: lineUrl
      }),
      invokeEdgeFunction('send-web-push', {
        dispatchByRule: true,
        ruleKey,
        ruleCategory,
        targetMemberId: targetMemberId || null,
        actorMemberId: actorMemberId || null,
        title,
        body,
        url: pushUrl,
        tag: 'fcb-' + ruleKey
      })
    ]);

    if (lineOutcome.status === 'fulfilled' && lineOutcome.value) {
      lineSent = Number(lineOutcome.value.sentCount || 0);
    } else if (lineOutcome.status === 'rejected') {
      console.warn('[ExternalNotify] LINE send warning:', lineOutcome.reason);
    }

    if (pushOutcome.status === 'fulfilled' && pushOutcome.value) {
      pushSent = Number(pushOutcome.value.sentCount || 0);
    } else if (pushOutcome.status === 'rejected') {
      console.warn('[ExternalNotify] WebPush send warning:', pushOutcome.reason);
    }

    return { lineSent, pushSent };
  }

  async function emitAppEvent({ ruleKey, title, body, targetTab, targetId, targetMemberId, actorMemberId }) {
    const sb = getClient();
    if (!sb || !ruleKey || !title) return { recorded: false };

    try {
      const rule = await getNotificationRuleByKey(ruleKey);
      if (rule && rule.announcement_enabled === false) {
        return { recorded: false, skippedByRule: true };
      }
      if (targetMemberId && actorMemberId && targetMemberId === actorMemberId) {
        return { recorded: false, skippedSelfAssign: true };
      }

      const announcementId = 'ANN-' + Date.now() + '-' + Math.floor(1000 + Math.random() * 9000);
      const { error } = await sb.from('announcements').insert({
        announcement_id: announcementId,
        rule_key: ruleKey,
        title: String(title).slice(0, 200),
        body: body ? String(body).slice(0, 1000) : null,
        target_tab: targetTab || 'home',
        target_id: targetId ? String(targetId).slice(0, 255) : null,
        target_member_id: targetMemberId || null,
        actor_member_id: actorMemberId || null
      });
      if (error) {
        console.warn('[Announcements] insert skipped:', error);
        return { recorded: false };
      }

      if (typeof window !== 'undefined' && typeof window.refreshAnnouncementBell === 'function') {
        window.refreshAnnouncementBell();
      }

      if (rule && rule.announcement_enabled && rule.external_enabled) {
        dispatchExternalNotification({
          ruleKey,
          ruleCategory: rule.category,
          title,
          body: body || title,
          targetTab: targetTab || 'home',
          targetId: targetId || null,
          targetMemberId: targetMemberId || null,
          actorMemberId: actorMemberId || null
        });
      }
      return { recorded: true, announcementId };
    } catch (e) {
      console.warn('[Announcements] emitAppEvent warning:', e);
      return { recorded: false };
    }
  }

  async function runDailyReminderSelfTest(memberId) {
    return await invokeEdgeFunction('send-daily-reminders', {
      testOnly: true,
      memberId: memberId
    });
  }

  window.SupabaseNotificationService = {
    getNotificationRules,
    saveNotificationRule,
    saveReminderCommonHour,
    getMyAnnouncements,
    markAnnouncementRead,
    markAllAnnouncementsRead,
    emitAppEvent,
    runDailyReminderSelfTest
  };

})();
