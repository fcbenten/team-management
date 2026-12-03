import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface AutocompleteRequestBody {
  input?: string;
  sessionToken?: string;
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

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function stripJapanPrefix(addr: string): string {
  return String(addr || "").replace(/^\s*日本[、,\s]*/, "").trim();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const apiKey = (Deno.env.get("GOOGLE_PLACES_API_KEY") || "").trim();
    if (!apiKey) {
      return jsonResponse({
        success: true,
        configured: false,
        suggestions: [],
      });
    }

    const body = (await req.json().catch(() => ({}))) as AutocompleteRequestBody;
    const rawInput = String(body?.input || "").trim();
    if (rawInput.length < 2) {
      return jsonResponse({
        success: true,
        configured: true,
        suggestions: [],
      });
    }

    const payload: Record<string, unknown> = {
      input: rawInput.slice(0, 120),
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
          error: data?.error?.message || `Google Places API HTTP ${googleRes.status}`,
          suggestions: [],
        },
        502,
      );
    }

    const suggestions = (data.suggestions || [])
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
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .slice(0, 6);

    return jsonResponse({
      success: true,
      configured: true,
      suggestions,
    });
  } catch (err) {
    console.error("[search-places] unhandled error:", err);
    return jsonResponse(
      {
        success: false,
        error: err instanceof Error ? err.message : "Unknown error",
        suggestions: [],
      },
      500,
    );
  }
});
