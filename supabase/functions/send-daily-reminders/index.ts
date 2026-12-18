import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DEFAULT_GAS_ENDPOINT_URL =
  "https://script.google.com/macros/s/AKfycbwhp8W6iNNXy8kdZsIsT4RyPb6B7s9e0Q-plumcst0ChfjG8ck3XJ6irlGlx0c_GpLS/exec";
const DEFAULT_PWA_URL = "https://fcbenten.github.io/team-management/";

interface ReminderRequestBody {
  testOnly?: boolean;
  memberId?: string;
  forceRun?: boolean;
}

interface NotificationRuleRow {
  rule_key: string;
  category: string;
  action_label: string;
  announcement_enabled: boolean;
  external_enabled: boolean;
  days_before: number | null;
  notify_hour: number | null;
}

interface MemberRow {
  member_id: string;
  name: string;
  email: string | null;
  notification_type: string | null;
  line_user_id: string | null;
  push_subscription: string | null;
  notify_settings: string | null;
  is_past: boolean;
  is_suspended?: boolean | null;
  member_type: string | null;
}

interface AnnualFeeSettingRow {
  fiscal_year: number;
  monthly_amount: number;
  annual_lump_amount: number;
  league_fee_amount: number;
}

interface TeamFeePaymentRow {
  fiscal_year: number;
  member_id: string;
  fee_type: string;
  fee_month: number;
  status: string;
}

interface MerchandiseOrderRow {
  order_id: string;
  title: string;
  due_date: string | null;
  is_closed: boolean;
}

interface MerchandiseOrderItemRow {
  item_id: string;
  order_id: string;
  member_id: string;
  amount: number;
  payment_status: string;
}

interface CalendarEventItem {
  id: string;
  title?: string;
  date?: string;
  timeRange?: string;
  category?: string;
  attendeesDetail?: {
    yesEmails?: string[];
    noEmails?: string[];
    maybeEmails?: string[];
  };
}

interface DigestAttendanceItem {
  dayLabel: string;
  dateStr: string;
  title: string;
  timeRange: string;
  externalEnabled: boolean;
}

interface DigestEquipmentItem {
  dayLabel: string;
  dateStr: string;
  title: string;
  timeRange: string;
  itemsText: string;
  externalEnabled: boolean;
}

interface DigestFeeItem {
  line: string;
  isActivity: boolean;
  isOrder: boolean;
  externalEnabled: boolean;
}

interface PendingDispatchLog {
  dispatch_id: string;
  rule_key: string;
  event_id: string;
  member_id: string;
  target_date: string;
}

interface MemberDigest {
  member: MemberRow;
  attendance: DigestAttendanceItem[];
  equipment: DigestEquipmentItem[];
  fee: DigestFeeItem[];
  dispatchLogs: PendingDispatchLog[];
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getJstNow(): Date {
  return new Date(Date.now() + 9 * 60 * 60 * 1000);
}

function formatJstSlashDate(daysOffset: number): string {
  const jst = getJstNow();
  const target = new Date(jst.getTime() + daysOffset * 24 * 60 * 60 * 1000);
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, "0");
  const d = String(target.getUTCDate()).padStart(2, "0");
  return `${y}/${m}/${d}`;
}

function normalizeDateSlash(raw?: string | null): string {
  if (!raw) return "";
  const m = String(raw).trim().match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (!m) return "";
  return `${m[1]}/${m[2].padStart(2, "0")}/${m[3].padStart(2, "0")}`;
}

function formatSlashYmd(y: number, m1: number, d: number): string {
  const dt = new Date(Date.UTC(y, m1 - 1, d));
  return `${dt.getUTCFullYear()}/${String(dt.getUTCMonth() + 1).padStart(2, "0")}/${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function getDayPrefixLabel(daysBefore: number): string {
  if (daysBefore === 0) return "本日";
  if (daysBefore === 1) return "明日";
  return `${daysBefore}日後`;
}

function formatEventDisplayTitle(rawTitle?: string): string {
  const cleaned = String(rawTitle || "").trim().replace(/^Benten[\s　]+/i, "").trim();
  return cleaned || "活動予定";
}

function getEventStartMinutes(ev: CalendarEventItem): number {
  const raw = String(ev.timeRange || "").trim();
  if (raw === "終日") return -1;
  const m = raw.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return 9999;
  return (Number(m[1]) * 60) + Number(m[2]);
}

function parsePrefs(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function isMemberRulePrefEnabled(prefs: Record<string, unknown>, ruleKey: string): boolean {
  const rules = prefs.rules;
  if (rules && typeof rules === "object" && Object.prototype.hasOwnProperty.call(rules, ruleKey)) {
    return (rules as Record<string, unknown>)[ruleKey] !== false;
  }
  if (ruleKey === "reminder_attendance") return prefs.attendance !== false;
  if (ruleKey === "reminder_equipment_duty") return prefs.equipment !== false;
  return prefs.general !== false;
}

function composeDigestMessage(
  att: DigestAttendanceItem[],
  eq: DigestEquipmentItem[],
  fee: DigestFeeItem[],
): { title: string; body: string; ruleKey: string } | null {
  const totalCount = att.length + eq.length + fee.length;
  if (totalCount === 0) return null;

  const activeCategoryCount =
    (att.length > 0 ? 1 : 0) +
    (eq.length > 0 ? 1 : 0) +
    (fee.length > 0 ? 1 : 0);

  if (activeCategoryCount === 1) {
    if (att.length === 1) {
      const a = att[0];
      const line = `${a.dateStr} ${a.title}${a.timeRange ? ` (${a.timeRange})` : ""}`;
      return {
        title: `${a.dayLabel}の予定の出欠が未回答です`,
        body: `${line}\nアプリから出欠を回答してください。`,
        ruleKey: "reminder_attendance",
      };
    }
    if (att.length > 1) {
      const dayLabel = att[0].dayLabel;
      const lines = att.map((a) => `・${a.dateStr} ${a.title}${a.timeRange ? ` (${a.timeRange})` : ""}`);
      return {
        title: `${dayLabel}の予定の出欠が未回答です（${att.length}件）`,
        body: `${lines.join("\n")}\n\nアプリから出欠を回答してください。`,
        ruleKey: "reminder_attendance",
      };
    }

    if (eq.length === 1) {
      const e = eq[0];
      const line = `${e.dateStr} ${e.title}${e.timeRange ? ` (${e.timeRange})` : ""}`;
      return {
        title: `${e.dayLabel}の活動の備品当番になっています`,
        body: `${line}\n持参備品: ${e.itemsText}`,
        ruleKey: "reminder_equipment_duty",
      };
    }
    if (eq.length > 1) {
      const dayLabel = eq[0].dayLabel;
      const lines = eq.map((e) => `・${e.dateStr} ${e.title}${e.timeRange ? ` (${e.timeRange})` : ""}: ${e.itemsText}`);
      return {
        title: `${dayLabel}の活動の備品当番になっています（${eq.length}件）`,
        body: `${lines.join("\n")}\n\nアプリから詳細をご確認ください。`,
        ruleKey: "reminder_equipment_duty",
      };
    }

    const hasActivity = fee.some((f) => f.isActivity);
    const hasOrder = fee.some((f) => f.isOrder);
    const feeTitle = hasActivity && hasOrder
      ? "未払いの活動費・臨時集金があります"
      : hasActivity
        ? "活動費のお支払いリマインド"
        : "臨時集金のお支払いリマインド";
    const feeBody = fee.length === 1
      ? fee[0].line
      : fee.map((f) => `・${f.line}`).join("\n");
    return {
      title: feeTitle,
      body: feeBody,
      ruleKey: "reminder_fee_unpaid",
    };
  }

  const sections: string[] = [];
  if (att.length > 0) {
    const lines = att.map((a) => `・${a.dateStr} ${a.title}${a.timeRange ? ` (${a.timeRange})` : ""}`);
    sections.push(`【出欠未回答】\n${lines.join("\n")}`);
  }
  if (eq.length > 0) {
    const lines = eq.map((e) => `・${e.dateStr} ${e.title}${e.timeRange ? ` (${e.timeRange})` : ""}: ${e.itemsText}`);
    sections.push(`【備品当番】\n${lines.join("\n")}`);
  }
  if (fee.length > 0) {
    const lines = fee.map((f) => `・${f.line}`);
    sections.push(`【未払いの活動費・臨時集金】\n${lines.join("\n")}`);
  }

  return {
    title: `リマインドが${totalCount}件あります`,
    body: `${sections.join("\n\n")}\n\nアプリからご確認ください。`,
    ruleKey: "reminder_digest",
  };
}

async function sendLineToMembers(
  supabaseUrl: string,
  serviceRoleKey: string,
  memberIds: string[],
  title: string,
  body: string,
  targetHash = "home",
): Promise<{ sent: number; error?: string }> {
  if (memberIds.length === 0) return { sent: 0 };
  const lineUrl = `${DEFAULT_PWA_URL}?openExternalBrowser=1#${targetHash}`;
  const res = await fetch(`${supabaseUrl}/functions/v1/send-line-push`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
    body: JSON.stringify({
      memberIds,
      title,
      body,
      appUrl: lineUrl,
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (res.ok) {
    return { sent: Number(json.sentCount || memberIds.length) };
  }
  return { sent: 0, error: String(json.error || `HTTP ${res.status}`) };
}

async function sendPushToMembers(
  supabaseUrl: string,
  serviceRoleKey: string,
  memberIds: string[],
  title: string,
  body: string,
  tag: string,
  targetHash = "home",
): Promise<{ sent: number; error?: string }> {
  if (memberIds.length === 0) return { sent: 0 };
  const res = await fetch(`${supabaseUrl}/functions/v1/send-web-push`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
    body: JSON.stringify({
      memberIds,
      title,
      body,
      url: `./#${targetHash}`,
      tag,
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (res.ok) {
    return { sent: Number(json.sentCount || 0) };
  }
  return { sent: 0, error: String(json.error || `HTTP ${res.status}`) };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ success: false, error: "Supabase環境変数が不足しています。" }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    const reqBody = (await req.json().catch(() => ({}))) as ReminderRequestBody;

    const internalSecret = (Deno.env.get("INTERNAL_API_SECRET") || "").trim();
    const reqInternalSecret = (req.headers.get("x-internal-secret") || "").trim();
    const authHeader = (req.headers.get("authorization") || "").trim();
    const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();

    let isInternal = false;
    let repCallerMemberId = "";

    if ((internalSecret && constantTimeEqual(reqInternalSecret, internalSecret)) || constantTimeEqual(bearer, serviceRoleKey)) {
      isInternal = true;
    } else if (bearer) {
      const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(bearer);
      if (userErr || !userData?.user) {
        return jsonResponse({ success: false, error: "Unauthorized" }, 401);
      }
      const { data: callerRows, error: callerErr } = await supabaseAdmin
        .from("members")
        .select("member_id, role")
        .eq("auth_user_id", userData.user.id)
        .eq("is_past", false)
        .limit(1);
      if (callerErr || !callerRows || callerRows.length === 0 || String(callerRows[0].role || "").trim() !== "代表") {
        return jsonResponse({ success: false, error: "Forbidden: representative permission required" }, 403);
      }
      repCallerMemberId = String(callerRows[0].member_id || "");
    } else {
      return jsonResponse({ success: false, error: "Unauthorized" }, 401);
    }

    if (!isInternal && !reqBody.testOnly) {
      return jsonResponse({ success: false, error: "Forbidden: scheduled batch is internal-only" }, 403);
    }

    // 1. 代表の自分宛てテスト配信モード
    if (reqBody.testOnly && (reqBody.memberId || repCallerMemberId)) {
      const targetTestMemberId = isInternal ? reqBody.memberId : repCallerMemberId;
      const [{ data: mRows, error: mErr }, { data: subRows }] = await Promise.all([
        supabaseAdmin
          .from("members")
          .select("member_id, name, email, notification_type, line_user_id, push_subscription, notify_settings, is_past, member_type")
          .eq("member_id", targetTestMemberId)
          .limit(1),
        supabaseAdmin
          .from("member_push_subscriptions")
          .select("subscription_id")
          .eq("member_id", targetTestMemberId)
          .limit(1),
      ]);

      if (mErr || !mRows || mRows.length === 0) {
        return jsonResponse({ success: false, error: "対象メンバーが見つかりません。" }, 404);
      }

      const target = mRows[0] as MemberRow;
      const annId = `ANN-TEST-${Date.now()}`;
      const testTitle = "リマインドが2件あります（テスト）";
      const testBody =
        "【出欠未回答】\n・明日 TRM vs テストFC (09:00 - 12:00)\n\n【備品当番】\n・明日 TRM vs テストFC: ボール・水色ビブス\n\nアプリからご確認ください。";

      await supabaseAdmin.from("announcements").insert({
        announcement_id: annId,
        rule_key: "reminder_digest",
        title: testTitle,
        body: testBody,
        target_tab: "home",
        target_member_id: target.member_id,
      });

      const nType = String(target.notification_type || "none").toLowerCase();
      const hasPushSub = Boolean((subRows && subRows.length > 0) || target.push_subscription);

      let lineSent = 0;
      let pushSent = 0;
      let lineError: string | undefined;
      let pushError: string | undefined;

      if ((nType === "line" || nType === "both") && target.line_user_id) {
        const lRes = await sendLineToMembers(supabaseUrl, serviceRoleKey, [target.member_id], testTitle, testBody, "home");
        lineSent = lRes.sent;
        lineError = lRes.error;
      }

      if ((nType === "push" || nType === "both") && hasPushSub) {
        const pRes = await sendPushToMembers(supabaseUrl, serviceRoleKey, [target.member_id], testTitle, testBody, "fcb-reminder-test", "home");
        pushSent = pRes.sent;
        pushError = pRes.error;
      }

      return jsonResponse({
        success: true,
        message: `自分宛てテスト完了（お知らせ記録済み / LINE送信: ${lineSent}件, Push送信: ${pushSent}件）`,
        lineSent,
        pushSent,
        lineError,
        pushError,
      });
    }

    // 2. 定期実行モード（毎時00分に呼ばれ、設定時刻と一致するルールをメンバー単位で1通にまとめて配信）
    const jstNow = getJstNow();
    const currentHour = jstNow.getUTCHours();

    const { data: ruleRows, error: ruleErr } = await supabaseAdmin
      .from("notification_rules")
      .select("*")
      .in("rule_key", ["reminder_attendance", "reminder_equipment_duty", "reminder_fee_unpaid"]);

    if (ruleErr) {
      return jsonResponse({ success: false, error: ruleErr.message }, 500);
    }

    const activeRules = ((ruleRows || []) as NotificationRuleRow[]).filter((r) =>
      r.announcement_enabled &&
      (reqBody.forceRun || (r.notify_hour !== null && Number(r.notify_hour) === currentHour))
    );

    if (activeRules.length === 0) {
      return jsonResponse({
        success: true,
        skipped: true,
        currentHourJst: currentHour,
        reason: "現在時刻と一致する有効なリマインドルールがありません。",
      });
    }

    const gasUrl = Deno.env.get("GAS_ENDPOINT_URL") || DEFAULT_GAS_ENDPOINT_URL;
    const gasInternalSecret = (Deno.env.get("GAS_INTERNAL_SECRET") || "").trim();
    const fetchGasEvents = async () => {
      if (gasInternalSecret) {
        const res = await fetch(gasUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            functionName: "getCalendarEventsInternal",
            args: [],
            internalSecret: gasInternalSecret,
          }),
        }).then((r) => r.json()).catch(() => null);
        if (res && res.success && res.data && Array.isArray(res.data.events)) {
          return res.data;
        }
      }
      return await fetch(`${gasUrl}?action=getEvents`).then((r) => r.json()).catch(() => null);
    };

    const [eventsRes, membersRes, pushSubsRes, attRes, eqMasterRes, eqItemsRes, eqLogsRes] = await Promise.all([
      fetchGasEvents(),
      supabaseAdmin.from("members").select("*").eq("is_past", false).eq("member_type", "REGULAR"),
      supabaseAdmin.from("member_push_subscriptions").select("member_id"),
      supabaseAdmin.from("attendance").select("*"),
      supabaseAdmin.from("equipment_master").select("*"),
      supabaseAdmin.from("equipment_items").select("*"),
      supabaseAdmin.from("equipment_event_logs").select("*"),
    ]);

    const events = (eventsRes && eventsRes.success && Array.isArray(eventsRes.events) ? eventsRes.events : []) as CalendarEventItem[];
    const members = (membersRes.data || []) as MemberRow[];
    const pushMemberIdSet = new Set<string>(
      ((pushSubsRes.data || []) as Array<{ member_id: string }>).map((s) => s.member_id),
    );
    for (const m of members) {
      if (m.push_subscription && String(m.push_subscription).trim() !== "") {
        pushMemberIdSet.add(m.member_id);
      }
    }

    const attendanceRows = (attRes.data || []) as Array<{ event_id: string; member_id: string; status: string }>;
    const eqMasterRows = (eqMasterRes.data || []) as Array<{ equipment_code: string; name: string; req_tr: string; req_trm: string; req_official: string }>;
    const eqItemsRows = (eqItemsRes.data || []) as Array<{ item_id: string; equipment_code: string; item_name: string; member_id: string | null }>;
    const eqLogsRows = (eqLogsRes.data || []) as Array<{ event_id: string; item_id: string | null; assigned_member_id: string | null }>;

    const emailToMemberId = new Map<string, string>();
    const memberById = new Map<string, MemberRow>();
    const memberPrefsById = new Map<string, Record<string, unknown>>();
    for (const m of members) {
      memberById.set(m.member_id, m);
      memberPrefsById.set(m.member_id, parsePrefs(m.notify_settings));
      if (m.email) emailToMemberId.set(m.email.trim().toLowerCase(), m.member_id);
    }

    const digestMap = new Map<string, MemberDigest>();
    const getOrCreateDigest = (m: MemberRow): MemberDigest => {
      let entry = digestMap.get(m.member_id);
      if (!entry) {
        entry = { member: m, attendance: [], equipment: [], fee: [], dispatchLogs: [] };
        digestMap.set(m.member_id, entry);
      }
      return entry;
    };

    const todaySlash = formatJstSlashDate(0);
    const ruleEvalSummary: unknown[] = [];

    for (const rule of activeRules) {
      if (rule.rule_key === "reminder_fee_unpaid") {
        const tomorrowSlash = formatJstSlashDate(1);
        const curYear = jstNow.getUTCFullYear();
        const curMonth = jstNow.getUTCMonth() + 1;
        const curDay = jstNow.getUTCDate();
        const isMonday = jstNow.getUTCDay() === 1;

        const isPreNextMonthDay =
          curMonth >= 1 && curMonth <= 11 && todaySlash === formatSlashYmd(curYear, curMonth + 1, 1 - 7);
        const isJanEndPreDay = curMonth === 1 && curDay === 24;

        const [feeSetRes, feePayRes, ordersRes, orderItemsRes, feeLogsRes] = await Promise.all([
          supabaseAdmin.from("annual_fee_settings").select("*").eq("fiscal_year", curYear).limit(1),
          supabaseAdmin.from("team_fee_payments").select("fiscal_year, member_id, fee_type, fee_month, status").eq("fiscal_year", curYear),
          supabaseAdmin.from("merchandise_orders").select("order_id, title, due_date, is_closed").eq("is_closed", false),
          supabaseAdmin.from("merchandise_order_items").select("item_id, order_id, member_id, amount, payment_status").eq("payment_status", "UNPAID"),
          supabaseAdmin.from("reminder_dispatch_logs").select("member_id").eq("rule_key", rule.rule_key).eq("event_id", "FEE-DAILY").eq("target_date", todaySlash),
        ]);

        const yearSetting = ((feeSetRes.data || [])[0] || null) as AnnualFeeSettingRow | null;
        const monthlyAmount = Number((yearSetting && yearSetting.monthly_amount) || 0);
        const feePayments = (feePayRes.data || []) as TeamFeePaymentRow[];
        const openOrders = (ordersRes.data || []) as MerchandiseOrderRow[];
        const unpaidItems = (orderItemsRes.data || []) as MerchandiseOrderItemRow[];
        const sentMemberSet = new Set((feeLogsRes.data || []).map((l: { member_id: string }) => l.member_id));

        const openOrderById = new Map<string, MerchandiseOrderRow>();
        for (const ord of openOrders) openOrderById.set(ord.order_id, ord);

        const feeByMember = new Map<string, Map<number, string>>();
        for (const p of feePayments) {
          if (p.fee_type !== "MONTHLY") continue;
          if (!feeByMember.has(p.member_id)) feeByMember.set(p.member_id, new Map());
          feeByMember.get(p.member_id)!.set(Number(p.fee_month), p.status);
        }

        const itemsByMember = new Map<string, MerchandiseOrderItemRow[]>();
        for (const it of unpaidItems) {
          if (!openOrderById.has(it.order_id)) continue;
          if (!itemsByMember.has(it.member_id)) itemsByMember.set(it.member_id, []);
          itemsByMember.get(it.member_id)!.push(it);
        }

        const eligibleMembers = members.filter((m) => !m.is_past && !m.is_suspended && m.member_type === "REGULAR");
        let queuedMembers = 0;

        for (const member of eligibleMembers) {
          if (sentMemberSet.has(member.member_id)) continue;

          const lines: Array<{ line: string; isActivity: boolean; isOrder: boolean }> = [];

          if (monthlyAmount > 0 && (isPreNextMonthDay || isJanEndPreDay || (isMonday && curMonth >= 2))) {
            const mMap = feeByMember.get(member.member_id) || new Map<number, string>();
            const isMonthUnpaid = (mo: number) => {
              const st = mMap.get(mo);
              return !st || st === "UNPAID" || st === "EXEMPT";
            };

            if (isPreNextMonthDay && isMonthUnpaid(curMonth + 1)) {
              lines.push({
                line: `来月（${curMonth + 1}月分）の活動費が未払いです（1日までにお支払いください）`,
                isActivity: true,
                isOrder: false,
              });
            }
            if (isJanEndPreDay && isMonthUnpaid(1)) {
              lines.push({
                line: "1月分の活動費が未払いです（年間一括払いは1月中のお支払い期限です）",
                isActivity: true,
                isOrder: false,
              });
            }
            if (isMonday && curMonth >= 2) {
              const overdueMonths: number[] = [];
              for (let mo = 1; mo <= curMonth; mo++) {
                if (mo < curMonth || (mo === curMonth && curDay >= 2)) {
                  if (isMonthUnpaid(mo)) overdueMonths.push(mo);
                }
              }
              if (overdueMonths.length > 0) {
                lines.push({
                  line: `滞納中の活動費があります（${overdueMonths.map((m) => `${m}月分`).join("・")}）`,
                  isActivity: true,
                  isOrder: false,
                });
              }
            }
          }

          const myUnpaidItems = itemsByMember.get(member.member_id) || [];
          for (const it of myUnpaidItems) {
            const ord = openOrderById.get(it.order_id);
            if (!ord) continue;
            const dueSlash = normalizeDateSlash(ord.due_date);
            if (!dueSlash) continue;

            if (dueSlash === tomorrowSlash) {
              lines.push({
                line: `臨時集金「${ord.title || "集金"}」の支払期限が明日（${dueSlash}）です`,
                isActivity: false,
                isOrder: true,
              });
            } else if (isMonday && dueSlash < todaySlash) {
              lines.push({
                line: `期限切れの臨時集金「${ord.title || "集金"}」（期限: ${dueSlash}）が未払いです`,
                isActivity: false,
                isOrder: true,
              });
            }
          }

          if (lines.length === 0) continue;

          const prefs = memberPrefsById.get(member.member_id) || {};
          const extEnabled = rule.external_enabled && isMemberRulePrefEnabled(prefs, rule.rule_key);
          const digest = getOrCreateDigest(member);
          for (const l of lines) {
            digest.fee.push({ ...l, externalEnabled: extEnabled });
          }
          digest.dispatchLogs.push({
            dispatch_id: `${rule.rule_key}__FEE-DAILY__${member.member_id}__${todaySlash}`.slice(0, 160),
            rule_key: rule.rule_key,
            event_id: "FEE-DAILY",
            member_id: member.member_id,
            target_date: todaySlash,
          });
          queuedMembers += 1;
        }

        ruleEvalSummary.push({ ruleKey: rule.rule_key, targetDate: todaySlash, queuedMembers });
        continue;
      }

      const daysBefore = rule.days_before !== null && rule.days_before !== undefined ? Number(rule.days_before) : 1;
      const targetDate = formatJstSlashDate(daysBefore);
      const dayLabel = getDayPrefixLabel(daysBefore);
      const targetEvents = events
        .filter((ev) => normalizeDateSlash(ev.date) === targetDate)
        .sort((a, b) => getEventStartMinutes(a) - getEventStartMinutes(b));

      if (targetEvents.length === 0) {
        ruleEvalSummary.push({ ruleKey: rule.rule_key, targetDate, events: 0, queuedItems: 0 });
        continue;
      }

      const { data: prevLogs } = await supabaseAdmin
        .from("reminder_dispatch_logs")
        .select("event_id, member_id")
        .eq("rule_key", rule.rule_key)
        .eq("target_date", targetDate);

      const sentKeySet = new Set(
        (prevLogs || []).map((l: { event_id: string; member_id: string }) => `${l.event_id}::${l.member_id}`),
      );

      let queuedItems = 0;

      for (const ev of targetEvents) {
        const cleanEvId = String(ev.id || "").split("@")[0];
        if (!cleanEvId) continue;

        const yesMemberIds = new Set<string>();
        const answeredMemberIds = new Set<string>();

        for (const att of attendanceRows) {
          if (String(att.event_id || "").split("@")[0] === cleanEvId) {
            const st = String(att.status || "").toLowerCase();
            if (st === "yes" || st === "no" || st === "maybe") {
              answeredMemberIds.add(att.member_id);
              if (st === "yes") yesMemberIds.add(att.member_id);
            }
          }
        }
        const detail = ev.attendeesDetail || {};
        for (const em of detail.yesEmails || []) {
          const id = emailToMemberId.get(String(em).trim().toLowerCase());
          if (id) {
            answeredMemberIds.add(id);
            yesMemberIds.add(id);
          }
        }
        for (const em of [...(detail.noEmails || []), ...(detail.maybeEmails || [])]) {
          const id = emailToMemberId.get(String(em).trim().toLowerCase());
          if (id) answeredMemberIds.add(id);
        }

        const displayTitle = formatEventDisplayTitle(ev.title);
        const dateStr = ev.date || targetDate;
        const timeRange = String(ev.timeRange || "").trim();

        if (rule.rule_key === "reminder_attendance") {
          const unansweredMembers = members.filter(
            (m) => !answeredMemberIds.has(m.member_id) && !sentKeySet.has(`${cleanEvId}::${m.member_id}`),
          );
          for (const m of unansweredMembers) {
            const prefs = memberPrefsById.get(m.member_id) || {};
            const extEnabled = rule.external_enabled && isMemberRulePrefEnabled(prefs, rule.rule_key);
            const digest = getOrCreateDigest(m);
            digest.attendance.push({
              dayLabel,
              dateStr,
              title: displayTitle,
              timeRange,
              externalEnabled: extEnabled,
            });
            digest.dispatchLogs.push({
              dispatch_id: `${rule.rule_key}__${cleanEvId}__${m.member_id}__${targetDate}`.slice(0, 160),
              rule_key: rule.rule_key,
              event_id: cleanEvId,
              member_id: m.member_id,
              target_date: targetDate,
            });
            queuedItems += 1;
          }
        } else if (rule.rule_key === "reminder_equipment_duty") {
          const cat = String(ev.category || "");
          const reqCodes = new Set<string>();
          for (const master of eqMasterRows) {
            const reqVal =
              cat === "公式戦" ? master.req_official :
              cat === "TRM" ? master.req_trm :
              cat === "TR" ? master.req_tr : "NONE";
            if (reqVal && reqVal !== "NONE") {
              reqCodes.add(master.equipment_code);
            }
          }

          const memberItemsMap = new Map<string, Set<string>>();
          for (const item of eqItemsRows) {
            if (!reqCodes.has(item.equipment_code)) continue;
            if (!item.member_id || !yesMemberIds.has(item.member_id)) continue;
            if (!memberItemsMap.has(item.member_id)) memberItemsMap.set(item.member_id, new Set());
            memberItemsMap.get(item.member_id)!.add(item.item_name || item.equipment_code);
          }

          for (const eqLog of eqLogsRows) {
            if (String(eqLog.event_id || "").split("@")[0] !== cleanEvId) continue;
            if (!eqLog.assigned_member_id || !memberById.has(eqLog.assigned_member_id)) continue;
            const matchedItem = eqItemsRows.find((it) => it.item_id === eqLog.item_id);
            const itemName = matchedItem ? (matchedItem.item_name || matchedItem.equipment_code) : "備品";
            if (!memberItemsMap.has(eqLog.assigned_member_id)) memberItemsMap.set(eqLog.assigned_member_id, new Set());
            memberItemsMap.get(eqLog.assigned_member_id)!.add(itemName);
          }

          for (const [mId, itemNamesSet] of memberItemsMap.entries()) {
            if (sentKeySet.has(`${cleanEvId}::${mId}`)) continue;
            const member = memberById.get(mId);
            if (!member) continue;

            const prefs = memberPrefsById.get(mId) || {};
            const extEnabled = rule.external_enabled && isMemberRulePrefEnabled(prefs, rule.rule_key);
            const digest = getOrCreateDigest(member);
            digest.equipment.push({
              dayLabel,
              dateStr,
              title: displayTitle,
              timeRange,
              itemsText: Array.from(itemNamesSet).join("・"),
              externalEnabled: extEnabled,
            });
            digest.dispatchLogs.push({
              dispatch_id: `${rule.rule_key}__${cleanEvId}__${mId}__${targetDate}`.slice(0, 160),
              rule_key: rule.rule_key,
              event_id: cleanEvId,
              member_id: mId,
              target_date: targetDate,
            });
            queuedItems += 1;
          }
        }
      }

      ruleEvalSummary.push({ ruleKey: rule.rule_key, targetDate, events: targetEvents.length, queuedItems });
    }

    // 3. メンバーごとに 1通へ集約してアプリ内お知らせ・LINE・Web Push を送信
    const announcementInserts: Array<Record<string, unknown>> = [];
    const allDispatchLogs: PendingDispatchLog[] = [];

    const lineGroups = new Map<string, { title: string; body: string; memberIds: string[] }>();
    const pushGroups = new Map<string, { title: string; body: string; memberIds: string[] }>();

    const nowTs = Date.now();
    let idx = 0;

    for (const digest of digestMap.values()) {
      const m = digest.member;
      const annMsg = composeDigestMessage(digest.attendance, digest.equipment, digest.fee);
      if (!annMsg) continue;

      announcementInserts.push({
        announcement_id: `ANN-REM-${nowTs}-${idx++}-${Math.floor(100 + Math.random() * 900)}`,
        rule_key: annMsg.ruleKey,
        title: annMsg.title,
        body: annMsg.body,
        target_tab: "home",
        target_id: null,
        target_member_id: m.member_id,
      });

      for (const log of digest.dispatchLogs) {
        allDispatchLogs.push(log);
      }

      const extAtt = digest.attendance.filter((x) => x.externalEnabled);
      const extEq = digest.equipment.filter((x) => x.externalEnabled);
      const extFee = digest.fee.filter((x) => x.externalEnabled);
      const extMsg = composeDigestMessage(extAtt, extEq, extFee);
      if (!extMsg) continue;

      const nType = String(m.notification_type || "none").toLowerCase();
      if (nType === "none") continue;

      const msgKey = `${extMsg.title}\u0000${extMsg.body}`;

      if ((nType === "line" || nType === "both") && m.line_user_id) {
        let g = lineGroups.get(msgKey);
        if (!g) {
          g = { title: extMsg.title, body: extMsg.body, memberIds: [] };
          lineGroups.set(msgKey, g);
        }
        g.memberIds.push(m.member_id);
      }

      if ((nType === "push" || nType === "both") && pushMemberIdSet.has(m.member_id)) {
        let g = pushGroups.get(msgKey);
        if (!g) {
          g = { title: extMsg.title, body: extMsg.body, memberIds: [] };
          pushGroups.set(msgKey, g);
        }
        g.memberIds.push(m.member_id);
      }
    }

    if (announcementInserts.length > 0) {
      await supabaseAdmin.from("announcements").insert(announcementInserts);
    }

    let totalLineSent = 0;
    let totalPushSent = 0;
    const errors: string[] = [];

    for (const grp of lineGroups.values()) {
      const res = await sendLineToMembers(supabaseUrl, serviceRoleKey, grp.memberIds, grp.title, grp.body, "home");
      totalLineSent += res.sent;
      if (res.error) errors.push(`LINE: ${res.error}`);
    }

    for (const grp of pushGroups.values()) {
      const res = await sendPushToMembers(
        supabaseUrl,
        serviceRoleKey,
        grp.memberIds,
        grp.title,
        grp.body,
        `fcb-daily-reminder-${todaySlash}`,
        "home",
      );
      totalPushSent += res.sent;
      if (res.error) errors.push(`Push: ${res.error}`);
    }

    if (allDispatchLogs.length > 0) {
      await supabaseAdmin.from("reminder_dispatch_logs").upsert(allDispatchLogs, {
        onConflict: "rule_key,event_id,member_id,target_date",
      });
    }

    return jsonResponse({
      success: true,
      currentHourJst: currentHour,
      memberNotices: announcementInserts.length,
      lineSent: totalLineSent,
      pushSent: totalPushSent,
      rules: ruleEvalSummary,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ success: false, error: message }, 500);
  }
});
