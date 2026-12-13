# FarmlyKart — Cloudflare Worker Reverse Proxy

This worker sits in front of the Supabase Edge Function endpoint to:
- **Hide the Supabase project URL** from the browser
- **Enforce an Origin/Referer allow-list** so only your domains can call the API
- **Rate-limit by real client IP** (via `CF-Connecting-IP`)
- **Gate every request with a shared `PROXY_SECRET`** so the raw endpoint is useless without it

## Deploy

1. **Install wrangler** (if not already):
   ```bash
   npm i -g wrangler
   ```

2. **Navigate to the worker directory**:
   ```bash
   cd cloudflare-worker
   ```

3. **Set secrets** (wrangler will prompt you for each value):
   ```bash
   wrangler secret put PROXY_SECRET       # any random string — the frontend must send this
   wrangler secret put SUPABASE_URL       # your Supabase project URL (e.g. https://xxxx.supabase.co)
   wrangler secret put SUPABASE_ANON_KEY  # your Supabase anon key
   ```

4. **Configure allowed origins** — edit `worker.js` and add your domain(s) to the `ALLOWED_ORIGINS` array:
   ```js
   const ALLOWED_ORIGINS = [
     "https://farmlykart.example.com",
     "https://preview.farmlykart.example.com",
   ];
   ```
   While in development, leave the array empty (`[]`) to allow all origins.

5. **Deploy**:
   ```bash
   wrangler deploy
   ```
   You'll get a URL like `https://farmlykart-proxy.your-subdomain.workers.dev`.

6. **Point the frontend to the proxy** — in your `.env` file:
   ```
   VITE_API_PROXY_URL=https://farmlykart-proxy.your-subdomain.workers.dev
   VITE_PROXY_SECRET=your-proxy-secret-value
   ```

## How it works

| Request from browser | Worker forwards to |
|---|---|
| `POST https://proxy.dev/sync-google-sheet` + `X-Proxy-Secret: xxx` | `POST https://supabase.co/functions/v1/sync-google-sheet` + `Authorization: Bearer <anon_key>` |

The browser never sees the Supabase URL or anon key — only the proxy URL and the proxy secret. The worker injects the real Supabase credentials server-side.

## Rate limiting

Default: 120 requests per IP per 60-second window. Adjust `RATE_LIMIT_MAX` and `RATE_LIMIT_WINDOW` in `worker.js`.

For persistent rate limiting across worker isolates, uncomment the KV namespace in `wrangler.toml` and update the rate-limit logic in `worker.js` to use `env.RATE_LIMIT_KV`.
