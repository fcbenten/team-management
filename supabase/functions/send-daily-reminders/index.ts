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
  number?: string | number | null;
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
    yes?: string[];
    no?: string[];
    maybe?: string[];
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

function normalizePersonKey(val?: string | null): string {
  return String(val || "").replace(/[\s\u3000]+/g, "").trim().toLowerCase();
}

function compareLex(a?: string | null, b?: string | null): number {
  const sa = String(a || "");
  const sb = String(b || "");
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}

function normalizeEqMemberNumber(num?: string | number | null): number {
  if (num === null || num === undefined || num === "") return 9999;
  const n = Number(num);
  return (!isNaN(n) && n !== 999) ? n : 9999;
}

function classifyEventCategory(ev: CalendarEventItem): string {
  if (!ev) return "その他";
  const rawTitle = String(ev.title || "").trim().replace(/^Benten[\s　]+/i, "").trim();
  const titleUpper = rawTitle.toUpperCase();
  if (
    titleUpper.includes("公式戦") ||
    titleUpper.includes("都リーグ") ||
    titleUpper.includes("リーグ") ||
    titleUpper.includes("選手権") ||
    titleUpper.includes("カップ") ||
    titleUpper.includes("大会")
  ) {
    return "公式戦";
  }
  if (
    titleUpper.includes("TRM") ||
    titleUpper.includes("練習試合") ||
    titleUpper.includes(" VS ") ||
    titleUpper.startsWith("VS ") ||
    titleUpper.includes("VS")
  ) {
    return "TRM";
  }
  if (
    titleUpper === "TR" ||
    titleUpper.startsWith("TR ") ||
    titleUpper.endsWith(" TR") ||
    titleUpper.includes("トレーニング") ||
    (titleUpper.includes("練習") && !titleUpper.includes("練習試合"))
  ) {
    return "TR";
  }
  return (ev.category && ev.category !== "イベント") ? ev.category : "その他";
}

function buildAutoDutyLogId(cleanEvId: string, slotKey: string): string {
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
  const hex1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const hex2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `AUTO_${hex1}${hex2}`;
}

interface DutyStatRec {
  count: number;
  lastDate: string;
}

function bumpDutyStat(
  statsByYear: Record<string, Record<string, DutyStatRec>>,
  yearStr: string,
  memberId: string,
  dateStr: string,
) {
  if (!yearStr || !memberId || memberId === "代理") return;
  if (!statsByYear[yearStr]) statsByYear[yearStr] = {};
  if (!statsByYear[yearStr][memberId]) {
    statsByYear[yearStr][memberId] = { count: 0, lastDate: "" };
  }
  const rec = statsByYear[yearStr][memberId];
  rec.count += 1;
  if (dateStr && (!rec.lastDate || compareLex(dateStr, rec.lastDate) > 0)) {
    rec.lastDate = dateStr;
  }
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

    const attendanceRows = (attRes.data || []) as Array<{ event_id: string; member_id: string; status: string; updated_at?: string | null }>;
    const eqMasterRows = ((eqMasterRes.data || []) as Array<{
      equipment_code: string;
      name: string;
      rule_type?: string | null;
      req_tr: string;
      req_trm: string;
      req_official: string;
      sort_order?: number | null;
    }>).slice().sort((a, b) => {
      const sa = (a.sort_order !== null && a.sort_order !== undefined) ? Number(a.sort_order) : 999;
      const sb = (b.sort_order !== null && b.sort_order !== undefined) ? Number(b.sort_order) : 999;
      if (sa !== sb) return sa - sb;
      return compareLex(a.equipment_code, b.equipment_code);
    });
    const eqItemsRows = ((eqItemsRes.data || []) as Array<{
      item_id: string;
      equipment_code: string;
      item_name: string;
      member_id: string | null;
    }>).slice().sort((a, b) => compareLex(a.item_id, b.item_id));
    const eqLogsRows = ((eqLogsRes.data || []) as Array<{
      log_id: string;
      event_id: string;
      event_date?: string | null;
      item_id: string | null;
      assigned_member_id: string | null;
      status?: string | null;
      created_at?: string | null;
    }>).slice().sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

    const emailToMemberId = new Map<string, string>();
    const nameKeyToMemberId = new Map<string, string>();
    const memberById = new Map<string, MemberRow>();
    const memberPrefsById = new Map<string, Record<string, unknown>>();
    for (const m of members) {
      memberById.set(m.member_id, m);
      memberPrefsById.set(m.member_id, parsePrefs(m.notify_settings));
      if (m.email) emailToMemberId.set(m.email.trim().toLowerCase(), m.member_id);
      const nKey = normalizePersonKey(m.name);
      if (nKey) nameKeyToMemberId.set(nKey, m.member_id);
    }

    const computeEventAttendance = (ev: CalendarEventItem) => {
      const cleanEvId = String(ev.id || "").split("@")[0];
      const latestAttByMember = new Map<string, { status: string; updatedAt: number }>();
      for (const att of attendanceRows) {
        if (String(att.event_id || "").split("@")[0] !== cleanEvId) continue;
        const ts = new Date(att.updated_at || 0).getTime();
        const prev = latestAttByMember.get(att.member_id);
        if (!prev || ts >= prev.updatedAt) {
          latestAttByMember.set(att.member_id, {
            status: String(att.status || "").toLowerCase(),
            updatedAt: ts,
          });
        }
      }

      const yesMemberIds = new Set<string>();
      const answeredMemberIds = new Set<string>();
      const overriddenMemberIds = new Set<string>();
      const overriddenEmails = new Set<string>();
      const overriddenNameKeys = new Set<string>();

      for (const [mId, rec] of latestAttByMember.entries()) {
        if (rec.status === "yes" || rec.status === "no" || rec.status === "maybe") {
          answeredMemberIds.add(mId);
          overriddenMemberIds.add(mId);
          if (rec.status === "yes") yesMemberIds.add(mId);
          const mObj = memberById.get(mId);
          if (mObj?.email) overriddenEmails.add(mObj.email.trim().toLowerCase());
          if (mObj?.name) {
            const nk = normalizePersonKey(mObj.name);
            if (nk) overriddenNameKeys.add(nk);
          }
        }
      }

      const detail = ev.attendeesDetail || {};
      for (const em of detail.yesEmails || []) {
        const normEm = String(em).trim().toLowerCase();
        if (!normEm || overriddenEmails.has(normEm)) continue;
        const id = emailToMemberId.get(normEm);
        if (id && !overriddenMemberIds.has(id)) {
          answeredMemberIds.add(id);
          yesMemberIds.add(id);
        }
      }
      for (const em of [...(detail.noEmails || []), ...(detail.maybeEmails || [])]) {
        const normEm = String(em).trim().toLowerCase();
        if (!normEm || overriddenEmails.has(normEm)) continue;
        const id = emailToMemberId.get(normEm);
        if (id && !overriddenMemberIds.has(id)) answeredMemberIds.add(id);
      }
      for (const nm of detail.yes || []) {
        const nk = normalizePersonKey(nm);
        if (!nk || overriddenNameKeys.has(nk)) continue;
        const id = nameKeyToMemberId.get(nk);
        if (id && !overriddenMemberIds.has(id)) {
          answeredMemberIds.add(id);
          yesMemberIds.add(id);
        }
      }
      for (const nm of [...(detail.no || []), ...(detail.maybe || [])]) {
        const nk = normalizePersonKey(nm);
        if (!nk || overriddenNameKeys.has(nk)) continue;
        const id = nameKeyToMemberId.get(nk);
        if (id && !overriddenMemberIds.has(id)) answeredMemberIds.add(id);
      }

      return { yesMemberIds, answeredMemberIds };
    };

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
                line: "1月分の活動費が未払いです（年間一括払いの期限は1月の初回活動日までです）",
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

      const eqMasterByCode = new Map(eqMasterRows.map((m) => [m.equipment_code, m]));
      const eqItemById = new Map(eqItemsRows.map((it) => [it.item_id, it]));
      const eqItemsByCode = new Map<string, typeof eqItemsRows>();
      for (const it of eqItemsRows) {
        if (!eqItemsByCode.has(it.equipment_code)) eqItemsByCode.set(it.equipment_code, []);
        eqItemsByCode.get(it.equipment_code)!.push(it);
      }

      // 備品当番リマインド時は、対象日のイベントに先立ち今日以降の時系列ローテーションで1人に確定保存
      const finalizedDutiesByEventId = new Map<string, Map<string, Set<string>>>();
      if (rule.rule_key === "reminder_equipment_duty") {
        const sortedUpcoming = events
          .map((ev) => {
            const normDate = normalizeDateSlash(ev.date);
            if (!normDate || compareLex(normDate, todaySlash) < 0) return null;
            const category = classifyEventCategory(ev);
            if (category !== "公式戦" && category !== "TRM" && category !== "TR") return null;
            const cleanEvId = String(ev.id || "").split("@")[0];
            if (!cleanEvId) return null;
            return { ev, dStr: normDate, startMin: getEventStartMinutes(ev), category, cleanEvId };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
          .sort((a, b) =>
            compareLex(a.dStr, b.dStr) ||
            (a.startMin - b.startMin) ||
            compareLex(a.cleanEvId, b.cleanEvId),
          );

        const upcomingIdSet = new Set(sortedUpcoming.map((x) => x.cleanEvId));
        const dutyStatsByYear: Record<string, Record<string, DutyStatRec>> = {};
        const historicalLogGroups = new Map<string, typeof eqLogsRows>();

        for (const log of eqLogsRows) {
          const cleanLogEvId = String(log.event_id || "").split("@")[0];
          const logDate = normalizeDateSlash(log.event_date);
          if (cleanLogEvId && upcomingIdSet.has(cleanLogEvId)) continue;
          if (!cleanLogEvId && logDate && compareLex(logDate, todaySlash) >= 0) continue;

          const linkedItem = log.item_id ? eqItemById.get(log.item_id) : undefined;
          const eqCode = linkedItem ? linkedItem.equipment_code : "";
          if (!eqCode) continue;
          const mInfo = eqMasterByCode.get(eqCode);
          if (mInfo && mInfo.rule_type === "COUNT") continue;

          const groupKey = `${cleanLogEvId || (`DATE:${logDate}`)}::${eqCode}`;
          if (!historicalLogGroups.has(groupKey)) historicalLogGroups.set(groupKey, []);
          historicalLogGroups.get(groupKey)!.push(log);
        }

        for (const logs of historicalLogGroups.values()) {
          const winner = logs.find((l) => {
            const st = String(l.status || "").trim();
            return st === "代理済" || st === "手動割当";
          }) || logs[0];
          if (!winner || !winner.assigned_member_id || winner.assigned_member_id === "代理") continue;
          const logDate = normalizeDateSlash(winner.event_date);
          const yearStr = logDate.slice(0, 4);
          if (/^\d{4}$/.test(yearStr)) {
            bumpDutyStat(dutyStatsByYear, yearStr, winner.assigned_member_id, logDate);
          }
        }

        const logsToUpsert: Array<{
          log_id: string;
          event_id: string;
          event_date: string;
          item_id: string;
          assigned_member_id: string;
          status: string;
          created_at: string;
        }> = [];
        const logIdsToDelete: string[] = [];

        for (const item of sortedUpcoming) {
          const { ev, dStr, category, cleanEvId } = item;
          const isTargetDay = dStr === targetDate;
          const eventYear = dStr.slice(0, 4);
          const { yesMemberIds } = computeEventAttendance(ev);

          const eventLogs = eqLogsRows.filter((log) => {
            const cleanLogId = String(log.event_id || "").split("@")[0];
            const logDate = normalizeDateSlash(log.event_date);
            return (cleanEvId && cleanLogId)
              ? (cleanEvId === cleanLogId)
              : Boolean(dStr && logDate && dStr === logDate);
          });

          const activeEntries = eqMasterRows
            .map((master) => {
              const reqLevel = category === "公式戦"
                ? master.req_official
                : (category === "TRM" ? master.req_trm : (category === "TR" ? master.req_tr : "NONE"));
              if (!reqLevel || reqLevel === "NONE") return null;
              return { master, reqLevel };
            })
            .filter((x): x is NonNullable<typeof x> => Boolean(x));

          const eitherEntries = activeEntries.filter((e) => e.reqLevel === "REQUIRED_EITHER");
          let eitherHandled = false;

          const slots: Array<{
            code: string;
            slotKey: string;
            name: string;
            ruleType: string;
            slotCodes: string[];
          }> = [];

          for (const { master, reqLevel } of activeEntries) {
            if (reqLevel === "REQUIRED_EITHER") {
              if (eitherHandled) continue;
              eitherHandled = true;
              const preferredEntry = eitherEntries.find((e) => (eqItemsByCode.get(e.master.equipment_code) || []).length > 0) || eitherEntries[0];
              const allBibs = eitherEntries.every((e) =>
                String(e.master.equipment_code || "").startsWith("BIBS_") || String(e.master.name || "").includes("ビブス")
              );
              const sortedCodes = eitherEntries.map((e) => e.master.equipment_code).sort();
              slots.push({
                code: preferredEntry.master.equipment_code,
                slotKey: allBibs ? "GROUP_BIBS" : `GROUP_${sortedCodes.join("+")}`,
                name: allBibs ? "ビブス" : eitherEntries.map((e) => e.master.name).join(" / "),
                ruleType: preferredEntry.master.rule_type || "ROTATION",
                slotCodes: sortedCodes,
              });
              continue;
            }
            slots.push({
              code: master.equipment_code,
              slotKey: master.equipment_code,
              name: master.name,
              ruleType: master.rule_type || "ROTATION",
              slotCodes: [master.equipment_code],
            });
          }

          const memberItemsMap = new Map<string, Set<string>>();
          const addMemberItem = (memberId: string, label: string) => {
            if (!memberById.has(memberId)) return;
            if (!memberItemsMap.has(memberId)) memberItemsMap.set(memberId, new Set());
            memberItemsMap.get(memberId)!.add(label);
          };

          for (const slot of slots) {
            const slotCodeSet = new Set(slot.slotCodes);
            const matchingLogs = eventLogs.filter((log) => {
              const linked = log.item_id ? eqItemById.get(log.item_id) : undefined;
              return Boolean(linked && slotCodeSet.has(linked.equipment_code));
            });
            const overrideLog = matchingLogs.find((l) => {
              const st = String(l.status || "").trim();
              return st === "代理済" || st === "手動割当";
            });
            const assignedLogs = matchingLogs.filter((l) => {
              const st = String(l.status || "").trim();
              return st !== "代理済" && st !== "手動割当";
            });
            const assignedLog = assignedLogs[0];

            // 1. ボール（COUNT）は従来通り出席している保管者全員（＋代理）に通知
            if (slot.ruleType === "COUNT") {
              if (overrideLog && overrideLog.assigned_member_id && overrideLog.assigned_member_id !== "代理") {
                addMemberItem(overrideLog.assigned_member_id, slot.name);
                continue;
              }
              for (const it of eqItemsByCode.get(slot.code) || []) {
                if (!it.member_id || !yesMemberIds.has(it.member_id)) continue;
                addMemberItem(it.member_id, it.item_name || slot.name);
              }
              continue;
            }

            // 2. 非COUNT：1人に絞る（手動割当・代理済 > 有効な割当済 > 今年度累計最小ローテーション）
            if (overrideLog) {
              if (overrideLog.assigned_member_id && overrideLog.assigned_member_id !== "代理" && memberById.has(overrideLog.assigned_member_id)) {
                bumpDutyStat(dutyStatsByYear, eventYear, overrideLog.assigned_member_id, dStr);
                if (isTargetDay) addMemberItem(overrideLog.assigned_member_id, slot.name);
              }
              continue;
            }

            if (
              assignedLog &&
              assignedLog.assigned_member_id &&
              assignedLog.assigned_member_id !== "代理" &&
              memberById.has(assignedLog.assigned_member_id) &&
              yesMemberIds.has(assignedLog.assigned_member_id)
            ) {
              bumpDutyStat(dutyStatsByYear, eventYear, assignedLog.assigned_member_id, dStr);
              if (isTargetDay) addMemberItem(assignedLog.assigned_member_id, slot.name);
              continue;
            }

            const seenIds = new Set<string>();
            const candidates: Array<{ memberId: string; member: MemberRow; itemId: string }> = [];
            for (const eCode of slot.slotCodes) {
              for (const it of eqItemsByCode.get(eCode) || []) {
                if (!it.member_id || !yesMemberIds.has(it.member_id)) continue;
                if (seenIds.has(it.member_id)) continue;
                const mem = memberById.get(it.member_id);
                if (!mem) continue;
                seenIds.add(it.member_id);
                candidates.push({ memberId: it.member_id, member: mem, itemId: it.item_id });
              }
            }

            const yearStats = dutyStatsByYear[eventYear] || {};
            candidates.sort((a, b) => {
              const statA = yearStats[a.memberId] || { count: 0, lastDate: "" };
              const statB = yearStats[b.memberId] || { count: 0, lastDate: "" };
              if (statA.count !== statB.count) return statA.count - statB.count;
              const dateCmp = compareLex(statA.lastDate, statB.lastDate);
              if (dateCmp !== 0) return dateCmp;
              const numCmp = normalizeEqMemberNumber(a.member.number) - normalizeEqMemberNumber(b.member.number);
              if (numCmp !== 0) return numCmp;
              return compareLex(a.memberId, b.memberId);
            });

            const autoLogId = buildAutoDutyLogId(cleanEvId, slot.slotKey);

            if (candidates.length > 0) {
              const chosen = candidates[0];
              bumpDutyStat(dutyStatsByYear, eventYear, chosen.memberId, dStr);
              if (isTargetDay) {
                addMemberItem(chosen.memberId, slot.name);
                for (const stale of assignedLogs) {
                  if (stale.log_id && stale.log_id !== autoLogId) {
                    logIdsToDelete.push(stale.log_id);
                  }
                }
                logsToUpsert.push({
                  log_id: autoLogId,
                  event_id: cleanEvId,
                  event_date: dStr,
                  item_id: chosen.itemId,
                  assigned_member_id: chosen.memberId,
                  status: "割当済",
                  created_at: new Date().toISOString(),
                });
              }
            } else if (isTargetDay) {
              for (const stale of assignedLogs) {
                if (stale.log_id) logIdsToDelete.push(stale.log_id);
              }
            }
          }

          if (isTargetDay) {
            finalizedDutiesByEventId.set(cleanEvId, memberItemsMap);
          }
        }

        if (logIdsToDelete.length > 0) {
          await supabaseAdmin.from("equipment_event_logs").delete().in("log_id", logIdsToDelete);
        }
        if (logsToUpsert.length > 0) {
          const { error: eqUpsertErr } = await supabaseAdmin
            .from("equipment_event_logs")
            .upsert(logsToUpsert, { onConflict: "log_id" });
          if (eqUpsertErr) {
            throw new Error(`equipment_event_logs upsert failed: ${eqUpsertErr.message}`);
          }
        }
      }

      for (const ev of targetEvents) {
        const cleanEvId = String(ev.id || "").split("@")[0];
        if (!cleanEvId) continue;

        const { answeredMemberIds } = computeEventAttendance(ev);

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
          const memberItemsMap = finalizedDutiesByEventId.get(cleanEvId) || new Map<string, Set<string>>();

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
