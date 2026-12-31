export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1. Handle CORS preflight
    if (request.method === "OPTIONS" && url.pathname === "/api/gemini") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": url.origin,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    // 2. Proxy endpoint: POST /api/gemini
    if (url.pathname === "/api/gemini" && request.method === "POST") {
      const origin = request.headers.get("Origin") || "";
      const allowedHost = url.hostname;
      if (origin && !origin.includes(allowedHost)) {
        return new Response(
          JSON.stringify({ error: "Forbidden origin" }),
          { status: 403, headers: { "Content-Type": "application/json" } }
        );
      }

      if (!env.GEMINI_API_KEY) {
        return new Response(
          JSON.stringify({ error: "Missing GEMINI_API_KEY in Worker secrets." }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        );
      }

      try {
        const body = await request.text();
        const model = url.searchParams.get("model") || "gemini-2.5-flash";

        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${env.GEMINI_API_KEY}`;

        const upstream = await fetch(geminiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        });

        const responseText = await upstream.text();

        return new Response(responseText, {
          status: upstream.status,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": url.origin,
          },
        });
      } catch (err) {
        return new Response(
          JSON.stringify({ error: "Proxy error calling Gemini API", details: err.message }),
          { status: 502, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    // 3. Serve static files from public/
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};