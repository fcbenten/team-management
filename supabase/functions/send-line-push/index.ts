import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface SendLineRequestBody {
  memberId?: string;
  memberIds?: string[];
  lineUserId?: string;
  targetAll?: boolean;
  dispatchByRule?: boolean;
  ruleKey?: string;
  ruleCategory?: string;
  targetMemberId?: string | null;
  actorMemberId?: string | null;
  title?: string;
  body?: string;
  appUrl?: string;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function isAdminRole(role: string | null | undefined): boolean {
  const r = String(role || "").trim();
  return r === "代表" || r === "副代表" || r === "管理者" || r.toLowerCase() === "admin";
}

function isMemberRulePrefEnabled(
  prefs: Record<string, unknown> | null,
  ruleKey: string,
): boolean {
  if (!prefs || typeof prefs !== "object") return true;
  const rulesObj = prefs.rules as Record<string, unknown> | undefined;
  if (rulesObj && typeof rulesObj === "object" && Object.prototype.hasOwnProperty.call(rulesObj, ruleKey)) {
    return rulesObj[ruleKey] !== false;
  }
  if (ruleKey === "reminder_attendance") return prefs.attendance !== false;
  if (ruleKey === "reminder_equipment_duty") return prefs.equipment !== false;
  return prefs.general !== false;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function withExternalBrowserUrl(appUrl?: string): string | null {
  const trimmed = appUrl ? appUrl.trim() : "";
  if (!trimmed || !/^https:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    parsed.searchParams.set("openExternalBrowser", "1");
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

function buildLineMessages(title: string, body: string, appUrl?: string) {
  const safeUrl = withExternalBrowserUrl(appUrl);
  const compactBody = String(body || "").replace(/\s+/g, " ").trim();
  const rawAlt = compactBody ? `${title}: ${compactBody}` : title;
  const altText = rawAlt.length > 380 ? `${rawAlt.slice(0, 377)}...` : rawAlt;

  if (!safeUrl) {
    return [
      {
        type: "text",
        text: `【${title}】\n${body}`,
      },
    ];
  }

  return [
    {
      type: "flex",
      altText,
      contents: {
        type: "bubble",
        size: "mega",
        styles: {
          header: {
            backgroundColor: "#FAF9F6",
            separator: true,
            separatorColor: "#E4E1DA",
          },
          body: {
            backgroundColor: "#FFFFFF",
          },
          footer: {
            backgroundColor: "#FFFFFF",
          },
        },
        header: {
          type: "box",
          layout: "vertical",
          paddingAll: "14px",
          contents: [
            {
              type: "text",
              text: "FC Benten",
              color: "#817C73",
              size: "xs",
              weight: "bold",
            },
            {
              type: "text",
              text: title,
              color: "#4A4742",
              size: "md",
              weight: "bold",
              wrap: true,
              margin: "xs",
            },
          ],
        },
        body: {
          type: "box",
          layout: "vertical",
          paddingAll: "16px",
          contents: [
            {
              type: "text",
              text: body,
              size: "sm",
              color: "#59554E",
              wrap: true,
              lineSpacing: "4px",
            },
          ],
        },
        footer: {
          type: "box",
          layout: "vertical",
          paddingAll: "14px",
          paddingTop: "4px",
          contents: [
            {
              type: "button",
              style: "primary",
              color: "#326E96",
              height: "sm",
              action: {
                type: "uri",
                label: "アプリを開く",
                uri: safeUrl,
              },
            },
            {
              type: "text",
              text: "※iPhoneではSafariで開きます",
              size: "xxs",
              color: "#9B968D",
              align: "center",
              margin: "sm",
              wrap: true,
            },
          ],
        },
      },
    },
  ];
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const accessToken = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN")?.trim() ?? "";
    if (!accessToken) {
      return jsonResponse({
        success: false,
        error: "LINE_CHANNEL_ACCESS_TOKEN が未設定です。supabase secrets set で設定してください。",
      }, 500);
    }

    const reqBody = (await req.json()) as SendLineRequestBody;
    const title = (reqBody.title || "FC Benten テスト通知").trim();
    const messageBody = (reqBody.body || "LINE 個人通知の受信テストです。").trim();
    const messages = buildLineMessages(title, messageBody, reqBody.appUrl);

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const internalSecret = (Deno.env.get("INTERNAL_API_SECRET") || "").trim();
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ success: false, error: "Supabase環境変数が未設定です。" }, 500);
    }
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const reqInternalSecret = (req.headers.get("x-internal-secret") || "").trim();
    const authHeader = (req.headers.get("authorization") || "").trim();
    const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();

    let isInternal = false;
    let callerMemberId = "";
    let callerRole = "";

    if ((internalSecret && constantTimeEqual(reqInternalSecret, internalSecret)) || (serviceRoleKey && constantTimeEqual(bearer, serviceRoleKey))) {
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
      if (callerErr || !callerRows || callerRows.length === 0) {
        return jsonResponse({ success: false, error: "Forbidden: active member required" }, 403);
      }
      callerMemberId = String(callerRows[0].member_id || "");
      callerRole = String(callerRows[0].role || "");
    } else {
      return jsonResponse({ success: false, error: "Unauthorized" }, 401);
    }

    const targets: Array<{ memberId?: string; name?: string; lineUserId: string }> = [];

    if (reqBody.dispatchByRule && reqBody.ruleKey) {
      const ruleKey = String(reqBody.ruleKey).trim();
      const { data: ruleRows, error: ruleErr } = await supabaseAdmin
        .from("notification_rules")
        .select("announcement_enabled, external_enabled")
        .eq("rule_key", ruleKey)
        .limit(1);
      if (ruleErr || !ruleRows || ruleRows.length === 0) {
        return jsonResponse({ success: true, sentCount: 0, skipped: true });
      }
      if (ruleRows[0].announcement_enabled === false || ruleRows[0].external_enabled === false) {
        return jsonResponse({ success: true, sentCount: 0, skipped: true });
      }

      let memQ = supabaseAdmin
        .from("members")
        .select("member_id, name, notification_type, line_user_id, notify_settings")
        .eq("is_past", false);

      if (ruleKey === "system_error_alert") {
        memQ = memQ.eq("role", "代表");
      } else {
        memQ = memQ.eq("member_type", "REGULAR");
        if (reqBody.targetMemberId) {
          memQ = memQ.eq("member_id", reqBody.targetMemberId);
        }
      }

      const { data: rows, error } = await memQ;
      if (error) {
        return jsonResponse({ success: false, error: error.message }, 500);
      }

      const actorId = isInternal ? (reqBody.actorMemberId || "") : callerMemberId;
      for (const row of rows ?? []) {
        if (!row.member_id || !row.line_user_id) continue;
        if (ruleKey !== "system_error_alert" && actorId && row.member_id === actorId) continue;
        const nType = String(row.notification_type || "none").toLowerCase();
        if (nType !== "line" && nType !== "both") continue;

        let prefs: Record<string, unknown> = {};
        if (row.notify_settings) {
          try {
            prefs = typeof row.notify_settings === "string"
              ? JSON.parse(row.notify_settings)
              : (row.notify_settings as Record<string, unknown>);
          } catch { /* ignore */ }
        }
        if (ruleKey !== "system_error_alert" && !isMemberRulePrefEnabled(prefs, ruleKey)) continue;

        targets.push({
          memberId: row.member_id,
          name: row.name,
          lineUserId: row.line_user_id,
        });
      }

      if (targets.length === 0) {
        return jsonResponse({ success: true, sentCount: 0, skipped: true }, 200);
      }
    } else if (reqBody.lineUserId && reqBody.lineUserId.trim()) {
      if (!isInternal && !isAdminRole(callerRole)) {
        return jsonResponse({ success: false, error: "Forbidden: admin permission required" }, 403);
      }
      targets.push({ lineUserId: reqBody.lineUserId.trim() });
    } else {
      if ((reqBody.targetAll || (reqBody.memberIds && reqBody.memberIds.length > 0)) && !isInternal && !isAdminRole(callerRole)) {
        return jsonResponse({ success: false, error: "Forbidden: admin permission required" }, 403);
      }
      if (reqBody.memberId && !isInternal && !isAdminRole(callerRole) && reqBody.memberId !== callerMemberId) {
        return jsonResponse({ success: false, error: "Forbidden: cannot send to other members" }, 403);
      }

      let query = supabaseAdmin
        .from("members")
        .select("member_id, name, line_user_id")
        .not("line_user_id", "is", null)
        .neq("line_user_id", "");

      if (reqBody.memberId) {
        query = query.eq("member_id", reqBody.memberId);
      } else if (reqBody.memberIds && reqBody.memberIds.length > 0) {
        query = query.in("member_id", reqBody.memberIds);
      } else if (reqBody.targetAll) {
        query = query.eq("is_past", false);
      } else {
        return jsonResponse({
          success: false,
          error: "memberId, memberIds, lineUserId, または targetAll を指定してください。",
        }, 400);
      }

      const { data: rows, error } = await query;
      if (error) {
        return jsonResponse({ success: false, error: error.message }, 500);
      }
      for (const row of rows ?? []) {
        if (row.line_user_id) {
          targets.push({
            memberId: row.member_id,
            name: row.name,
            lineUserId: row.line_user_id,
          });
        }
      }
    }

    if (targets.length === 0) {
      return jsonResponse({
        success: false,
        error: "LINE連携済みの対象メンバーが見つかりませんでした。先に連携コードを公式LINEへ送信してください。",
        sentCount: 0,
      }, 404);
    }

    const userIds = Array.from(new Set(targets.map((t) => t.lineUserId)));

    if (userIds.length === 1) {
      const lineRes = await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          to: userIds[0],
          messages,
        }),
      });

      if (!lineRes.ok) {
        const errText = await lineRes.text();
        return jsonResponse({
          success: false,
          error: `LINE Push API エラー (${lineRes.status}): ${errText}`,
        }, lineRes.status);
      }
    } else {
      for (let i = 0; i < userIds.length; i += 500) {
        const chunk = userIds.slice(i, i + 500);
        const lineRes = await fetch("https://api.line.me/v2/bot/message/multicast", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            to: chunk,
            messages,
          }),
        });

        if (!lineRes.ok) {
          const errText = await lineRes.text();
          return jsonResponse({
            success: false,
            error: `LINE Multicast API エラー (${lineRes.status}): ${errText}`,
          }, lineRes.status);
        }
      }
    }

    return jsonResponse({
      success: true,
      sentCount: userIds.length,
      targets: targets.map((t) => ({ memberId: t.memberId ?? null, name: t.name ?? null })),
    }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ success: false, error: message }, 500);
  }
});

