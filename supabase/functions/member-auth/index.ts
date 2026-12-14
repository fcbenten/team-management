import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface MemberAuthRequestBody {
  action?: string;
  email?: string;
  password?: string;
  oauthProof?: string;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function findAuthUserByEmail(
  supabaseAdmin: SupabaseClient,
  email: string,
): Promise<{ id: string; email?: string } | null> {
  const target = email.trim().toLowerCase();
  let page = 1;
  while (page <= 10) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error || !data || !Array.isArray(data.users) || data.users.length === 0) {
      break;
    }
    const found = data.users.find(
      (u) => String(u.email || "").trim().toLowerCase() === target,
    );
    if (found) {
      return { id: found.id, email: found.email };
    }
    if (data.users.length < 200) break;
    page += 1;
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim();
  const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ success: false, error: "Supabase環境変数が未設定です。" }, 500);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const body = (await req.json().catch(() => ({}))) as MemberAuthRequestBody;
    const action = String(body.action || "").trim();
    const cleanEmail = String(body.email || "").trim().toLowerCase();

    if (action === "precheck") {
      if (!cleanEmail || !cleanEmail.includes("@")) {
        return jsonResponse({
          success: false,
          registered: false,
          error: "有効なGmailアドレスを入力してください。",
        }, 400);
      }

      const { data: rows, error } = await supabaseAdmin
        .from("members")
        .select("member_id, auth_user_id, is_past")
        .eq("email", cleanEmail)
        .eq("is_past", false)
        .limit(1);

      if (error) {
        return jsonResponse({ success: false, registered: false, error: "名簿照合に失敗しました。" }, 500);
      }

      if (!rows || rows.length === 0) {
        return jsonResponse({
          success: true,
          registered: false,
          error: "入力されたGmailアドレスはチーム名簿に登録されていません。代表または管理者に登録をご依頼ください。",
        });
      }

      const member = rows[0];
      return jsonResponse({
        success: true,
        registered: true,
        email: cleanEmail,
        hasPassword: Boolean(member.auth_user_id),
      });
    }

    if (action === "register") {
      const password = String(body.password || "").trim();
      const oauthProof = String(body.oauthProof || "").trim();

      if (!cleanEmail || !cleanEmail.includes("@")) {
        return jsonResponse({ success: false, error: "有効なメールアドレスを指定してください。" }, 400);
      }
      if (!password || password.length < 6) {
        return jsonResponse({ success: false, error: "パスワードは6文字以上で設定してください。" }, 400);
      }
      if (!oauthProof) {
        return jsonResponse({
          success: false,
          error: "Googleアカウント認証の確認トークンがありません。最初からやり直してください。",
        }, 401);
      }

      const { data: rows, error: findErr } = await supabaseAdmin
        .from("members")
        .select("member_id, name, email, auth_user_id, oauth_register_token, oauth_register_expires_at, is_past")
        .eq("email", cleanEmail)
        .eq("is_past", false)
        .limit(1);

      if (findErr) {
        return jsonResponse({ success: false, error: "名簿の取得に失敗しました。" }, 500);
      }
      if (!rows || rows.length === 0) {
        return jsonResponse({
          success: false,
          error: "指定されたメールアドレスの現役部員が見つかりません。",
        }, 404);
      }

      const member = rows[0];
      const expectedProof = String(member.oauth_register_token || "").trim();
      const expiresAtMs = member.oauth_register_expires_at
        ? new Date(member.oauth_register_expires_at).getTime()
        : 0;

      if (!expectedProof || !constantTimeEqual(expectedProof, oauthProof)) {
        return jsonResponse({
          success: false,
          error: "Google認証トークンが無効です。もう一度「初めての方はこちら」から認証してください。",
        }, 401);
      }
      if (!expiresAtMs || Date.now() > expiresAtMs) {
        return jsonResponse({
          success: false,
          error: "Google認証の有効期限が切れました。もう一度最初から認証してください。",
        }, 401);
      }

      let authUserId = member.auth_user_id ? String(member.auth_user_id) : "";
      if (authUserId) {
        const { error: updAuthErr } = await supabaseAdmin.auth.admin.updateUserById(authUserId, {
          email: cleanEmail,
          password,
          email_confirm: true,
          user_metadata: { member_id: member.member_id, name: member.name },
        });
        if (updAuthErr) {
          return jsonResponse({ success: false, error: updAuthErr.message }, 500);
        }
      } else {
        const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
          email: cleanEmail,
          password,
          email_confirm: true,
          user_metadata: { member_id: member.member_id, name: member.name },
        });

        if (createErr) {
          const existing = await findAuthUserByEmail(supabaseAdmin, cleanEmail);
          if (!existing) {
            return jsonResponse({ success: false, error: createErr.message }, 500);
          }
          authUserId = existing.id;
          const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(authUserId, {
            password,
            email_confirm: true,
            user_metadata: { member_id: member.member_id, name: member.name },
          });
          if (updErr) {
            return jsonResponse({ success: false, error: updErr.message }, 500);
          }
        } else if (created && created.user) {
          authUserId = created.user.id;
        }
      }

      if (!authUserId) {
        return jsonResponse({ success: false, error: "認証ユーザーの作成に失敗しました。" }, 500);
      }

      const { error: linkErr } = await supabaseAdmin
        .from("members")
        .update({
          auth_user_id: authUserId,
          password_hash: null,
          oauth_register_token: null,
          oauth_register_expires_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq("member_id", member.member_id);

      if (linkErr) {
        return jsonResponse({ success: false, error: linkErr.message }, 500);
      }

      return jsonResponse({
        success: true,
        email: cleanEmail,
        message: "パスワード設定と認証アカウント連携が完了しました。",
      });
    }

    return jsonResponse({ success: false, error: "不正なリクエストアクションです。" }, 400);
  } catch (err) {
    console.error("[member-auth] error:", err);
    return jsonResponse({
      success: false,
      error: err instanceof Error ? err.message : "認証処理中にエラーが発生しました。",
    }, 500);
  }
});
