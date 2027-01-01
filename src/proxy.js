const UPSTREAM_TIMEOUT_MS = 19000;
const FALLBACK_MODEL = "gemini-3.5-flash-lite";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const configuredModel = (env.GEMINI_MODEL || "gemini-helium").trim();

    const corsHeaders = {
      "Access-Control-Allow-Origin": url.origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Expose-Headers": "X-Gemini-Model",
    };

    const jsonResponse = (payload, status = 200, extraHeaders = {}) =>
      new Response(
        typeof payload === "string" ? payload : JSON.stringify(payload),
        {
          status,
          headers: {
            "Content-Type": "application/json",
            ...corsHeaders,
            ...extraHeaders,
          },
        }
      );

    // 1. Handle CORS preflight
    if (
      request.method === "OPTIONS" &&
      (url.pathname === "/api/gemini" || url.pathname === "/api/config")
    ) {
      return new Response(null, {
        status: 204,
        headers: corsHeaders,
      });
    }

    // 2. Expose active model name to the frontend badge (safe, no secrets)
    if (url.pathname === "/api/config" && request.method === "GET") {
      return jsonResponse({
        model: configuredModel,
        fallbackModel: FALLBACK_MODEL,
      });
    }

    // 3. Proxy endpoint: POST /api/gemini
    if (url.pathname === "/api/gemini" && request.method === "POST") {
      const origin = request.headers.get("Origin") || "";
      const allowedHost = url.hostname;
      if (origin && !origin.includes(allowedHost)) {
        return jsonResponse({ error: "Forbidden origin" }, 403);
      }

      if (!env.GEMINI_API_KEY) {
        return jsonResponse(
          { error: "Missing GEMINI_API_KEY in Worker secrets." },
          500
        );
      }

      // Allow explicit fallback override via ?model=..., otherwise use env.GEMINI_MODEL
      const requestedModel = (url.searchParams.get("model") || "").trim();
      const model = requestedModel || configuredModel;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

      try {
        const body = await request.text();
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;

        const upstream = await fetch(geminiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: controller.signal,
        });

        const responseText = await upstream.text();
        return jsonResponse(responseText, upstream.status, {
          "X-Gemini-Model": model,
        });
      } catch (err) {
        if (err.name === "AbortError") {
          return jsonResponse(
            {
              error: `Upstream timeout after ${UPSTREAM_TIMEOUT_MS / 1000}s`,
              model,
            },
            504,
            { "X-Gemini-Model": model }
          );
        }

        return jsonResponse(
          {
            error: "Proxy error calling Gemini API",
            model,
            details: err.message,
          },
          502,
          { "X-Gemini-Model": model }
        );
      } finally {
        clearTimeout(timeoutId);
      }
    }

    // 4. Serve static files from public/
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};