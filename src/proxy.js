const ALLOWED_MODELS = new Set([
  "gemini-helium",
  "gemini-3.5-flash-lite",
]);

const UPSTREAM_TIMEOUT_MS = 14000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": url.origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    const jsonResponse = (payload, status = 200) =>
      new Response(
        typeof payload === "string" ? payload : JSON.stringify(payload),
        {
          status,
          headers: {
            "Content-Type": "application/json",
            ...corsHeaders,
          },
        }
      );

    // 1. Handle CORS preflight
    if (request.method === "OPTIONS" && url.pathname === "/api/gemini") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders,
      });
    }

    // 2. Proxy endpoint: POST /api/gemini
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

      const requestedModel = (url.searchParams.get("model") || "gemini-helium").trim();
      const model = ALLOWED_MODELS.has(requestedModel)
        ? requestedModel
        : "gemini-3.5-flash-lite";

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
        return jsonResponse(responseText, upstream.status);
      } catch (err) {
        if (err.name === "AbortError") {
          return jsonResponse(
            {
              error: `Upstream timeout after ${UPSTREAM_TIMEOUT_MS / 1000}s`,
              model,
            },
            504
          );
        }

        return jsonResponse(
          {
            error: "Proxy error calling Gemini API",
            model,
            details: err.message,
          },
          502
        );
      } finally {
        clearTimeout(timeoutId);
      }
    }

    // 3. Serve static files from public/
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
