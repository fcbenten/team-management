import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import * as webpush from "jsr:@negrel/webpush@0.5.0";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface RequestBody {
  subscription?: webpush.PushSubscription | string;
  memberId?: string;
  memberIds?: string[];
  targetAll?: boolean;
  dispatchByRule?: boolean;
  ruleKey?: string;
  ruleCategory?: string;
  targetMemberId?: string | null;
  actorMemberId?: string | null;
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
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

interface TargetSubscription {
  memberId?: string;
  memberName?: string;
  subscription: webpush.PushSubscription;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function decodeBase64Url(input: string): Uint8Array {
  const pad = "=".repeat((4 - (input.length % 4)) % 4);
  const b64 = (input + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function encodeBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function loadVapidKeys(): Promise<CryptoKeyPair> {
  const jsonRaw = Deno.env.get("VAPID_KEYS_JSON");
  if (jsonRaw) {
    const parsed = JSON.parse(jsonRaw) as webpush.ExportedVapidKeys;
    return await webpush.importVapidKeys(parsed);
  }

  const pubB64 = Deno.env.get("VAPID_PUBLIC_KEY")?.trim();
  const privB64 = Deno.env.get("VAPID_PRIVATE_KEY")?.trim();
  if (!pubB64 || !privB64) {
    throw new Error(
      "VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY が未設定です。supabase secrets set で設定してください。",
    );
  }

  const pubBytes = decodeBase64Url(pubB64);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error("VAPID_PUBLIC_KEY の形式が不正です（65バイト非圧縮P-256公開鍵が必要）。");
  }

  const x = encodeBase64Url(pubBytes.slice(1, 33));
  const y = encodeBase64Url(pubBytes.slice(33, 65));

  const exported: webpush.ExportedVapidKeys = {
    publicKey: { kty: "EC", crv: "P-256", x, y, ext: true },
    privateKey: { kty: "EC", crv: "P-256", x, y, d: privB64, ext: true },
  };
  return await webpush.importVapidKeys(exported);
}

function parseSubscription(raw: unknown): webpush.PushSubscription | null {
  if (!raw) return null;
  let obj: unknown = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;
  const sub = obj as Record<string, unknown>;
  const keys = sub.keys as Record<string, unknown> | undefined;
  if (
    typeof sub.endpoint !== "string" ||
    !sub.endpoint ||
    !keys ||
    typeof keys.p256dh !== "string" ||
    typeof keys.auth !== "string"
  ) {
    return null;
  }
  return {
    endpoint: sub.endpoint,
    keys: {
      p256dh: keys.p256dh,
      auth: keys.auth,
    },
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const body = (await req.json()) as RequestBody;
    const title = (body.title || "FC Benten テスト通知").trim();
    const messageBody = (body.body || "Web Push 通知の受信テストです。").trim();
    const url = body.url || "./";
    const tag = body.tag || "fcb-webpush-test";

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const internalSecret = (Deno.env.get("INTERNAL_API_SECRET") || "").trim();
    const supabaseAdmin = (supabaseUrl && serviceRoleKey)
      ? createClient(supabaseUrl, serviceRoleKey)
      : null;

    if (!supabaseAdmin) {
      return jsonResponse({ success: false, error: "Supabase 管理クライアントを初期化できません。" }, 500);
    }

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

    const targets: TargetSubscription[] = [];

    if (body.dispatchByRule && body.ruleKey) {
      const ruleKey = String(body.ruleKey).trim();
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
        .select("member_id, name, notification_type, push_subscription, notify_settings")
        .eq("is_past", false);

      if (ruleKey === "system_error_alert") {
        memQ = memQ.eq("role", "代表");
      } else {
        memQ = memQ.eq("member_type", "REGULAR");
        if (body.targetMemberId) {
          memQ = memQ.eq("member_id", body.targetMemberId);
        }
      }

      const { data: rows, error } = await memQ;
      if (error) {
        return jsonResponse({ success: false, error: error.message }, 500);
      }

      const eligibleMemberMap = new Map<string, string>();
      const seenEndpoints = new Set<string>();
      const actorId = isInternal ? (body.actorMemberId || "") : callerMemberId;

      for (const row of rows || []) {
        if (!row.member_id) continue;
        if (ruleKey !== "system_error_alert" && actorId && row.member_id === actorId) continue;
        const nType = String(row.notification_type || "none").toLowerCase();
        if (nType !== "push" && nType !== "both") continue;

        let prefs: Record<string, unknown> = {};
        if (row.notify_settings) {
          try {
            prefs = typeof row.notify_settings === "string"
              ? JSON.parse(row.notify_settings)
              : (row.notify_settings as Record<string, unknown>);
          } catch { /* ignore */ }
        }
        if (ruleKey !== "system_error_alert" && !isMemberRulePrefEnabled(prefs, ruleKey)) continue;

        eligibleMemberMap.set(row.member_id, row.name || "");
      }

      const eligibleIds = Array.from(eligibleMemberMap.keys());
      if (eligibleIds.length > 0) {
        const { data: subRows } = await supabaseAdmin
          .from("member_push_subscriptions")
          .select("member_id, endpoint, subscription_json")
          .in("member_id", eligibleIds);

        for (const subRow of subRows || []) {
          const parsed = parseSubscription(subRow.subscription_json);
          if (!parsed) continue;
          const dedupKey = `${subRow.member_id}::${parsed.endpoint}`;
          if (seenEndpoints.has(dedupKey)) continue;
          seenEndpoints.add(dedupKey);
          targets.push({
            memberId: subRow.member_id,
            memberName: eligibleMemberMap.get(subRow.member_id) || "",
            subscription: parsed,
          });
        }

        for (const row of rows || []) {
          if (!eligibleMemberMap.has(row.member_id)) continue;
          const parsed = parseSubscription(row.push_subscription);
          if (!parsed) continue;
          const dedupKey = `${row.member_id}::${parsed.endpoint}`;
          if (seenEndpoints.has(dedupKey)) continue;
          seenEndpoints.add(dedupKey);
          targets.push({
            memberId: row.member_id,
            memberName: row.name,
            subscription: parsed,
          });
        }
      }

      if (targets.length === 0) {
        return jsonResponse({ success: true, sentCount: 0, failedCount: 0, skipped: true }, 200);
      }
    } else if (body.subscription) {
      const parsed = parseSubscription(body.subscription);
      if (!parsed) {
        return jsonResponse({ success: false, error: "subscription の形式が不正です。" }, 400);
      }
      targets.push({ subscription: parsed });
    } else {
      if ((body.targetAll || (body.memberIds && body.memberIds.length > 0)) && !isInternal && !isAdminRole(callerRole)) {
        return jsonResponse({ success: false, error: "Forbidden: admin permission required" }, 403);
      }
      if (body.memberId && !isInternal && !isAdminRole(callerRole) && body.memberId !== callerMemberId) {
        return jsonResponse({ success: false, error: "Forbidden: cannot send to other members" }, 403);
      }

      let memQuery = supabaseAdmin
        .from("members")
        .select("member_id, name, push_subscription");

      if (body.memberId) {
        memQuery = memQuery.eq("member_id", body.memberId);
      } else if (body.memberIds && body.memberIds.length > 0) {
        memQuery = memQuery.in("member_id", body.memberIds);
      } else if (body.targetAll) {
        memQuery = memQuery.eq("is_past", false);
      } else {
        return jsonResponse({
          success: false,
          error: "subscription, memberId, memberIds, または targetAll のいずれかを指定してください。",
        }, 400);
      }

      const { data: rows, error } = await memQuery;
      if (error) {
        return jsonResponse({ success: false, error: error.message }, 500);
      }

      const memberNameMap = new Map<string, string>();
      const memberIdsToFetch: string[] = [];
      for (const row of rows || []) {
        if (!row.member_id) continue;
        memberNameMap.set(row.member_id, row.name || "");
        memberIdsToFetch.push(row.member_id);
      }

      const seenEndpoints = new Set<string>();
      if (memberIdsToFetch.length > 0) {
        const { data: subRows } = await supabaseAdmin
          .from("member_push_subscriptions")
          .select("member_id, endpoint, subscription_json")
          .in("member_id", memberIdsToFetch);

        for (const subRow of subRows || []) {
          const parsed = parseSubscription(subRow.subscription_json);
          if (!parsed) continue;
          const dedupKey = `${subRow.member_id}::${parsed.endpoint}`;
          if (seenEndpoints.has(dedupKey)) continue;
          seenEndpoints.add(dedupKey);
          targets.push({
            memberId: subRow.member_id,
            memberName: memberNameMap.get(subRow.member_id) || "",
            subscription: parsed,
          });
        }
      }

      for (const row of rows || []) {
        const parsed = parseSubscription(row.push_subscription);
        if (!parsed) continue;
        const dedupKey = `${row.member_id}::${parsed.endpoint}`;
        if (seenEndpoints.has(dedupKey)) continue;
        seenEndpoints.add(dedupKey);
        targets.push({
          memberId: row.member_id,
          memberName: row.name,
          subscription: parsed,
        });
      }
    }

    if (targets.length === 0) {
      return jsonResponse({
        success: false,
        error: "送信可能な Push 購読情報が見つかりませんでした。",
        sentCount: 0,
        failedCount: 0,
      }, 404);
    }

    const vapidKeys = await loadVapidKeys();
    const contactInformation = Deno.env.get("VAPID_SUBJECT")?.trim() || "mailto:fc.benten.tokyo@gmail.com";
    const appServer = await webpush.ApplicationServer.new({
      contactInformation,
      vapidKeys,
    });

    const notificationPayload = JSON.stringify({
      title,
      body: messageBody,
      icon: "./icon-192.png",
      badge: "./badge-96.png",
      url,
      tag,
      sentAt: new Date().toISOString(),
    });

    const results = await Promise.all(
      targets.map(async (target) => {
        try {
          const subscriber = appServer.subscribe(target.subscription);
          await subscriber.pushTextMessage(notificationPayload, {
            urgency: webpush.Urgency.High,
          });
          return {
            memberId: target.memberId ?? null,
            memberName: target.memberName ?? null,
            endpointPreview: target.subscription.endpoint.slice(0, 60) + "...",
            success: true,
          };
        } catch (err) {
          let status: number | null = null;
          let detail = err instanceof Error ? err.message : String(err);

          if (err instanceof webpush.PushMessageError) {
            status = err.response.status;
            detail = `${err.response.status} ${err.response.statusText}`;
            if ((err.isGone() || status === 404) && target.memberId && supabaseAdmin) {
              await supabaseAdmin
                .from("member_push_subscriptions")
                .delete()
                .eq("member_id", target.memberId)
                .eq("endpoint", target.subscription.endpoint);

              const { data: remainingRows } = await supabaseAdmin
                .from("member_push_subscriptions")
                .select("subscription_json")
                .eq("member_id", target.memberId)
                .order("updated_at", { ascending: false })
                .limit(1);

              const nextFallbackSub = (remainingRows && remainingRows[0] && remainingRows[0].subscription_json)
                ? remainingRows[0].subscription_json
                : null;

              await supabaseAdmin
                .from("members")
                .update({ push_subscription: nextFallbackSub, updated_at: new Date().toISOString() })
                .eq("member_id", target.memberId);
            }
          }

          return {
            memberId: target.memberId ?? null,
            memberName: target.memberName ?? null,
            endpointPreview: target.subscription.endpoint.slice(0, 60) + "...",
            success: false,
            status,
            error: detail,
          };
        }
      }),
    );

    const sentCount = results.filter((r) => r.success).length;
    const failedCount = results.length - sentCount;

    return jsonResponse({
      success: sentCount > 0,
      sentCount,
      failedCount,
      results,
    }, sentCount > 0 ? 200 : 502);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ success: false, error: message }, 500);
  }
});

