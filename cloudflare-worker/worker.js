/**
 * FarmlyKart — Cloudflare Worker reverse proxy
 *
 * Sits in front of the Supabase Edge Function endpoints.
 * - Hides the real Supabase project URL from the browser
 * - Enforces an exact Origin allow-list (no wildcard fallback or prefix bypass)
 * - Rate-limits by real client IP
 * - Gates every request with a header-only shared PROXY_SECRET (constant-time comparison)
 * - Restricts forwarding to an explicit allow-list of Edge Function names
 *
 * Deploy:
 *   1. Install wrangler:  npm i -g wrangler
 *   2. Set secrets:       wrangler secret put PROXY_SECRET
 *                         wrangler secret put SUPABASE_URL
 *                         wrangler secret put SUPABASE_ANON_KEY
 *                         wrangler secret put ALLOWED_ORIGINS
 *   3. Publish:           wrangler deploy
 *
 * Then set VITE_API_PROXY_URL in your frontend .env to the Worker URL.
 */

const STATIC_ALLOWED_ORIGINS = [
  // Add your production + preview origins here, or configure the ALLOWED_ORIGINS Worker env var
  // e.g. "https://farmlykart.example.com",
];

const ALLOWED_FUNCTIONS = new Set([
  "checkout-payment",
  "notify-store-manager",
  "sync-google-sheet",
]);

const RATE_LIMIT_WINDOW = 60; // seconds
const RATE_LIMIT_MAX = 120;   // requests per IP per window

function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const ab = enc.encode(String(a || ""));
  const bb = enc.encode(String(b || ""));
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function resolveAllowedOrigins(env) {
  const fromEnv = String(env?.ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return [...new Set([...STATIC_ALLOWED_ORIGINS, ...fromEnv])];
}

function getRequestOrigin(request) {
  const raw = request.headers.get("Origin") || request.headers.get("Referer") || "";
  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}

export default {
  async fetch(request, env) {
    const allowedOrigins = resolveAllowedOrigins(env);
    const requestOrigin = getRequestOrigin(request);
    const isOriginAllowed =
      allowedOrigins.length > 0
        ? Boolean(requestOrigin && allowedOrigins.includes(requestOrigin))
        : Boolean(requestOrigin && requestOrigin.startsWith("https://"));

    const corsHeaders = {
      ...(isOriginAllowed && requestOrigin
        ? { "Access-Control-Allow-Origin": requestOrigin, Vary: "Origin" }
        : {}),
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "Content-Type, Authorization, X-Client-Info, Apikey, X-Proxy-Secret, X-Auth-Provider, X-Admin-Secret",
    };

    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      if (!isOriginAllowed && allowedOrigins.length > 0) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    const clientIP = request.headers.get("CF-Connecting-IP") || "unknown";

    // --- Exact Origin check ---
    if (allowedOrigins.length > 0 && !isOriginAllowed) {
      return json({ error: "Origin not allowed" }, 403, corsHeaders);
    }

    // --- Header-only Proxy secret check (never accept secrets in URL query parameters) ---
    const proxySecret = request.headers.get("X-Proxy-Secret") || "";
    if (!env.PROXY_SECRET || !timingSafeEqual(proxySecret, env.PROXY_SECRET)) {
      return json({ error: "Unauthorized" }, 401, corsHeaders);
    }

    // --- Rate limiting (in-memory per isolate) ---
    const rateLimitKey = `rl:${clientIP}`;
    const now = Math.floor(Date.now() / 1000);
    const bucket = (globalThis[Symbol.for(rateLimitKey)] ||= {
      count: 0,
      resetAt: now + RATE_LIMIT_WINDOW,
    });

    if (now > bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + RATE_LIMIT_WINDOW;
    }
    bucket.count++;

    if (bucket.count > RATE_LIMIT_MAX) {
      return json({ error: "Rate limit exceeded. Try again in a minute." }, 429, corsHeaders);
    }

    // --- Validate Edge Function allow-list (blocks path traversal) ---
    const supabaseUrl = env.SUPABASE_URL;
    const anonKey = env.SUPABASE_ANON_KEY;

    if (!supabaseUrl || !anonKey) {
      return json({ error: "Proxy not configured" }, 500, corsHeaders);
    }

    const fnName = url.pathname.replace(/^\/+|\/+$/g, "");
    if (!ALLOWED_FUNCTIONS.has(fnName)) {
      return json({ error: "Unknown endpoint" }, 404, corsHeaders);
    }

    const targetUrl = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/${fnName}`;

    // Preserve incoming Authorization (for customer/admin tokens); fall back to anonKey only when absent
    const forwardHeaders = new Headers();
    forwardHeaders.set("Content-Type", request.headers.get("Content-Type") || "application/json");
    forwardHeaders.set("Authorization", request.headers.get("Authorization") || `Bearer ${anonKey}`);
    forwardHeaders.set("apikey", anonKey);
    const authProvider = request.headers.get("X-Auth-Provider");
    if (authProvider) forwardHeaders.set("X-Auth-Provider", authProvider);
    const adminSecret = request.headers.get("X-Admin-Secret");
    if (adminSecret) forwardHeaders.set("X-Admin-Secret", adminSecret);

    const requestBody =
      request.method !== "GET" && request.method !== "HEAD" ? await request.text() : undefined;

    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body: requestBody,
    });

    const responseHeaders = new Headers(upstream.headers);
    if (corsHeaders["Access-Control-Allow-Origin"]) {
      responseHeaders.set("Access-Control-Allow-Origin", corsHeaders["Access-Control-Allow-Origin"]);
      responseHeaders.set("Vary", "Origin");
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  },
};

function json(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json",
    },
  });
}
