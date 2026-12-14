import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

const DAILY_LIMIT = 250;
const MONTHLY_LIMIT = 8000;
const MEMORY_CACHE_TTL_MS = 10 * 60 * 1000;
const MEMORY_CACHE_MAX = 200;

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface AutocompleteRequestBody {
  input?: string;
  sessionToken?: string;
  warmup?: boolean;
}

interface PlaceSuggestion {
  placeId: string;
  name: string;
  address: string;
  fullText: string;
}

interface GoogleAutocompleteResponse {
  suggestions?: Array<{
    placePrediction?: {
      placeId?: string;
      text?: { text?: string };
      structuredFormat?: {
        mainText?: { text?: string };
        secondaryText?: { text?: string };
      };
    };
  }>;
  error?: {
    message?: string;
    status?: string;
  };
}

interface QuotaRpcRow {
  allowed: boolean;
  day_count: number;
  month_count: number;
}

const memoryCache = new Map<string, { expiresAt: number; suggestions: PlaceSuggestion[] }>();

const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim();
const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
const supabaseAdmin: SupabaseClient | null =
  supabaseUrl && serviceRoleKey ? createClient(supabaseUrl, serviceRoleKey) : null;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function stripJapanPrefix(addr: string): string {
  return String(addr || "").replace(/^\s*日本[、,\s]*/, "").trim();
}

function formatDateKeyInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value || "1970";
  const m = parts.find((p) => p.type === "month")?.value || "01";
  const d = parts.find((p) => p.type === "day")?.value || "01";
  return `${y}-${m}-${d}`;
}

function getPeriodKeys(now = new Date()): { dayKey: string; monthKey: string } {
  const jstDate = formatDateKeyInTimeZone(now, "Asia/Tokyo");
  // Google Maps Platform の月次請求境界（米国太平洋時間）に合わせて安全に月キーを算出
  const ptDate = formatDateKeyInTimeZone(now, "America/Los_Angeles");
  return {
    dayKey: `day:${jstDate}`,
    monthKey: `month:${ptDate.slice(0, 7)}`,
  };
}

function getCachedSuggestions(queryKey: string): PlaceSuggestion[] | null {
  const hit = memoryCache.get(queryKey);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    memoryCache.delete(queryKey);
    return null;
  }
  return hit.suggestions;
}

function setCachedSuggestions(queryKey: string, suggestions: PlaceSuggestion[]): void {
  if (memoryCache.size >= MEMORY_CACHE_MAX) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) memoryCache.delete(oldestKey);
  }
  memoryCache.set(queryKey, {
    expiresAt: Date.now() + MEMORY_CACHE_TTL_MS,
    suggestions,
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  if (!supabaseAdmin) {
    console.error("[search-places] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    return jsonResponse({ success: false, error: "Server configuration error" }, 500);
  }

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return jsonResponse({ success: false, error: "Unauthorized" }, 401);
  }

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return jsonResponse({ success: false, error: "Invalid or expired session" }, 401);
  }

  const { data: memberRows, error: memErr } = await supabaseAdmin
    .from("members")
    .select("member_id")
    .eq("auth_user_id", userData.user.id)
    .eq("is_past", false)
    .limit(1);

  if (memErr || !memberRows || memberRows.length === 0) {
    return jsonResponse({ success: false, error: "Forbidden: active member required" }, 403);
  }

  try {
    const body = (await req.json().catch(() => ({}))) as AutocompleteRequestBody;
    if (body?.warmup) {
      return jsonResponse({
        success: true,
        warmup: true,
        configured: Boolean((Deno.env.get("GOOGLE_PLACES_API_KEY") || "").trim()),
        suggestions: [],
      });
    }

    const apiKey = (Deno.env.get("GOOGLE_PLACES_API_KEY") || "").trim();
    if (!apiKey) {
      return jsonResponse({
        success: true,
        configured: false,
        rateLimited: false,
        suggestions: [],
      });
    }

    const rawInput = String(body?.input || "").trim();
    if (rawInput.length < 2) {
      return jsonResponse({
        success: true,
        configured: true,
        rateLimited: false,
        suggestions: [],
      });
    }

    const cleanInput = rawInput.slice(0, 120);
    const cacheKey = cleanInput.toLowerCase();
    const cached = getCachedSuggestions(cacheKey);
    if (cached !== null) {
      return jsonResponse({
        success: true,
        configured: true,
        rateLimited: false,
        cached: true,
        suggestions: cached,
      });
    }

    // Fail-closed: Supabase DB の利用回数チェックが通らない限り Google API を絶対に呼ばない
    if (!supabaseAdmin) {
      console.error("[search-places] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
      return jsonResponse({
        success: true,
        configured: true,
        rateLimited: true,
        reason: "quota_unavailable",
        suggestions: [],
      });
    }

    const { dayKey, monthKey } = getPeriodKeys();
    const { data: quotaRows, error: quotaErr } = await supabaseAdmin.rpc("consume_places_api_quota", {
      p_day_key: dayKey,
      p_month_key: monthKey,
      p_daily_limit: DAILY_LIMIT,
      p_monthly_limit: MONTHLY_LIMIT,
    });

    const quotaRow = Array.isArray(quotaRows) ? (quotaRows[0] as QuotaRpcRow | undefined) : (quotaRows as QuotaRpcRow | undefined);
    if (quotaErr || !quotaRow || !quotaRow.allowed) {
      const reason = quotaErr
        ? "quota_error"
        : quotaRow && quotaRow.month_count >= MONTHLY_LIMIT
        ? "monthly_limit"
        : "daily_limit";
      if (quotaErr) {
        console.error("[search-places] Quota RPC failed (fail-closed):", quotaErr);
      } else {
        console.warn("[search-places] Quota cap reached:", quotaRow);
      }
      return jsonResponse({
        success: true,
        configured: true,
        rateLimited: true,
        reason,
        suggestions: [],
      });
    }

    const payload: Record<string, unknown> = {
      input: cleanInput,
      languageCode: "ja",
      regionCode: "JP",
      includedRegionCodes: ["jp"],
    };

    const sessionToken = String(body?.sessionToken || "").trim();
    if (sessionToken) {
      payload.sessionToken = sessionToken.slice(0, 128);
    }

    const googleRes = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": [
          "suggestions.placePrediction.placeId",
          "suggestions.placePrediction.text.text",
          "suggestions.placePrediction.structuredFormat.mainText.text",
          "suggestions.placePrediction.structuredFormat.secondaryText.text",
        ].join(","),
      },
      body: JSON.stringify(payload),
    });

    const data = (await googleRes.json().catch(() => ({}))) as GoogleAutocompleteResponse;

    if (!googleRes.ok) {
      console.error("[search-places] Google Places API error:", googleRes.status, data?.error);
      return jsonResponse(
        {
          success: false,
          configured: true,
          rateLimited: false,
          error: data?.error?.message || `Google Places API HTTP ${googleRes.status}`,
          suggestions: [],
        },
        502,
      );
    }

    const suggestions: PlaceSuggestion[] = (data.suggestions || [])
      .map((item) => {
        const pred = item?.placePrediction;
        if (!pred) return null;
        const mainText = String(pred.structuredFormat?.mainText?.text || pred.text?.text || "").trim();
        if (!mainText) return null;
        const rawSecondary = String(pred.structuredFormat?.secondaryText?.text || "").trim();
        const cleanedAddr = stripJapanPrefix(rawSecondary);
        const address = cleanedAddr && cleanedAddr !== mainText ? cleanedAddr : "";
        return {
          placeId: String(pred.placeId || ""),
          name: mainText,
          address,
          fullText: address ? `${mainText}, ${address}` : mainText,
        };
      })
      .filter((item): item is PlaceSuggestion => Boolean(item))
      .slice(0, 6);

    setCachedSuggestions(cacheKey, suggestions);

    return jsonResponse({
      success: true,
      configured: true,
      rateLimited: false,
      suggestions,
    });
  } catch (err) {
    console.error("[search-places] unhandled error:", err);
    return jsonResponse(
      {
        success: false,
        rateLimited: false,
        error: err instanceof Error ? err.message : "Unknown error",
        suggestions: [],
      },
      500,
    );
  }
});
