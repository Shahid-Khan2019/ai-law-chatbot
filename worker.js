export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/config.js") {
      const apiUrl = (env.BACKEND_API_URL || "").trim().replace(/\/$/, "");
      const script = apiUrl
        ? `window.API_URL = ${JSON.stringify(apiUrl)};\n`
        : 'window.API_URL = ""; window.API_CONFIG_ERROR = "Set BACKEND_API_URL in Cloudflare Worker settings.";\n';

      return new Response(script, {
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    return env.ASSETS.fetch(request);
  },

  // Keeps the free Render backend awake so visitors don't wait for a cold start.
  // Schedule is set in wrangler.jsonc (daytime hours only, to save Render's free hours).
  async scheduled(event, env, ctx) {
    const apiUrl = (env.BACKEND_API_URL || "").trim().replace(/\/$/, "");
    if (apiUrl) ctx.waitUntil(fetch(apiUrl + "/health").catch(() => {}));
  },
};
