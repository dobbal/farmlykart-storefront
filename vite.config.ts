import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Razorpay from 'razorpay';

const RazorpaySDK = ((Razorpay as unknown as { default?: typeof Razorpay }).default || Razorpay) as typeof Razorpay;

function supabaseConfigServerPlugin() {
  const configPath = fileURLToPath(new URL('./public/supabase-config.json', import.meta.url));
  const notifyRateMap = new Map<string, number[]>();
  const notifyDedupeMap = new Map<string, number>();
  const razorpayRateMap = new Map<string, number[]>();
  const razorpayOrdersCache = new Map<string, { amountPaise: number; receipt: string; createdAt: number }>();
  const razorpayVerifiedStatusCache = new Map<
    string,
    { status: string; paymentId?: string; amountPaise?: number; method?: string; updatedAt: number }
  >();
  const ephemeralCheckoutSecret = crypto.randomBytes(32).toString('hex');
  const ephemeralAdminSecret = crypto.randomBytes(32).toString('hex');
  const checkoutPaymentRateMap = new Map<string, number[]>();
  const adminAuthRateMap = new Map<string, number[]>();
  let claimedAdminPasswordHash: string | null = null;

  const safeLoadEnv = (): Record<string, string> => {
    try {
      return loadEnv('', process.cwd(), '');
    } catch {
      return {};
    }
  };

  const readConfig = () => {
    try {
      if (fs.existsSync(configPath)) {
        const raw = fs.readFileSync(configPath, 'utf-8');
        return JSON.parse(raw);
      }
    } catch {
      // ignore
    }
    return null;
  };

  const writeConfig = (url: string, anonKey: string) => {
    try {
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      fs.writeFileSync(
        configPath,
        JSON.stringify(
          {
            url: url.trim(),
            anonKey: anonKey.trim(),
            updatedAt: new Date().toISOString(),
          },
          null,
          2
        ),
        'utf-8'
      );
    } catch (err) {
      console.error('[SupabaseConfigServer] Error saving config:', err);
    }
  };

  const handleMiddleware = (req: any, res: any, next: any) => {
    const reqUrl = req.url || '';
    if (!reqUrl.startsWith('/api/')) {
      next();
      return;
    }

    // =========================================================================
    // Shared Server-Side Auth Helpers (Admin HMAC Bearer + Customer Token Check)
    // =========================================================================
    const resolveEnvVar = (key: string): string => {
      const fileEnv = safeLoadEnv();
      return (process.env[key] || fileEnv[key] || '').trim();
    };

    const getAdminSigningSecret = (): string =>
      resolveEnvVar('ADMIN_SESSION_SECRET') ||
      resolveEnvVar('SUPABASE_SERVICE_ROLE_KEY') ||
      ephemeralAdminSecret;

    const timingSafeStringEqual = (a: string, b: string): boolean => {
      const bufA = Buffer.from(a, 'utf8');
      const bufB = Buffer.from(b, 'utf8');
      if (bufA.length !== bufB.length) return false;
      return crypto.timingSafeEqual(bufA, bufB);
    };

    const hashPasswordScrypt = (plain: string): string => {
      const salt = crypto.randomBytes(16).toString('hex');
      const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
      return `scrypt$${salt}$${derived}`;
    };

    const verifyStoredPassword = (candidate: string, stored: string): boolean => {
      const cleanCandidate = String(candidate || '');
      const cleanStored = String(stored || '');
      if (!cleanCandidate || !cleanStored) return false;
      if (cleanStored.startsWith('scrypt$')) {
        const parts = cleanStored.split('$');
        if (parts.length !== 3) return false;
        const [, salt, expectedHex] = parts;
        if (!salt || !expectedHex) return false;
        try {
          const actual = crypto.scryptSync(cleanCandidate, salt, 64);
          const expected = Buffer.from(expectedHex, 'hex');
          if (actual.length !== expected.length) return false;
          return crypto.timingSafeEqual(actual, expected);
        } catch {
          return false;
        }
      }
      return timingSafeStringEqual(cleanCandidate, cleanStored);
    };

    const signAdminToken = (payload: {
      role: 'admin' | 'store_manager';
      storeId: string | null;
      storeName: string;
    }): string => {
      const exp = Date.now() + 12 * 60 * 60 * 1000;
      const body = Buffer.from(JSON.stringify({ v: 1, ...payload, exp }), 'utf8').toString('base64url');
      const sig = crypto.createHmac('sha256', getAdminSigningSecret()).update(body).digest('hex');
      return `${body}.${sig}`;
    };

    const verifyAdminToken = (
      token: string
    ): { role: 'admin' | 'store_manager'; storeId: string | null; storeName: string } | null => {
      const parts = String(token || '').trim().split('.');
      if (parts.length !== 2) return null;
      const [body, sig] = parts;
      if (!body || !sig || !/^[a-f0-9]{64}$/i.test(sig)) return null;
      const expected = crypto.createHmac('sha256', getAdminSigningSecret()).update(body).digest('hex');
      if (!timingSafeStringEqual(expected, sig)) return null;
      try {
        const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (
          !parsed ||
          parsed.v !== 1 ||
          !parsed.exp ||
          Date.now() > Number(parsed.exp) ||
          (parsed.role !== 'admin' && parsed.role !== 'store_manager')
        ) {
          return null;
        }
        return {
          role: parsed.role,
          storeId: parsed.storeId ? String(parsed.storeId) : null,
          storeName: parsed.storeName ? String(parsed.storeName) : '',
        };
      } catch {
        return null;
      }
    };

    const getBearerFromReq = (): string => {
      const raw = String(req.headers.authorization || '').trim();
      return raw.startsWith('Bearer ') ? raw.slice(7).trim() : '';
    };

    const requireAdminSession = (
      allowStoreManager = false
    ): { role: 'admin' | 'store_manager'; storeId: string | null; storeName: string } | null => {
      const session = verifyAdminToken(getBearerFromReq());
      if (!session) {
        res.statusCode = 401;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'Admin sign-in required.' }));
        return null;
      }
      if (!allowStoreManager && session.role !== 'admin') {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'Platform Admin privileges required.' }));
        return null;
      }
      return session;
    };

    const resolveServerSupabase = () => {
      const fileConfig = readConfig();
      const rawUrl =
        fileConfig?.url || resolveEnvVar('VITE_SUPABASE_URL') || resolveEnvVar('SUPABASE_URL');
      const rawAnonKey =
        fileConfig?.anonKey ||
        resolveEnvVar('VITE_SUPABASE_ANON_KEY') ||
        resolveEnvVar('SUPABASE_ANON_KEY');
      const serviceRoleKey = resolveEnvVar('SUPABASE_SERVICE_ROLE_KEY');
      let normalizedUrl = rawUrl.replace(/\/+$/, '');
      try {
        const parts = rawAnonKey.split('.');
        if (parts.length === 3) {
          const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
          if (payload?.iss === 'supabase' && typeof payload?.ref === 'string') {
            const parsed = new URL(normalizedUrl || `https://${payload.ref}.supabase.co`);
            const h = parsed.hostname.toLowerCase();
            if (h.includes('.supabase.') && !/^[a-z0-9-]+\.supabase\.(co|in|red)$/.test(h)) {
              normalizedUrl = `https://${payload.ref.toLowerCase()}.supabase.co`;
            }
          }
        }
      } catch {
        // ignore
      }
      return { url: normalizedUrl, anonKey: rawAnonKey, serviceRoleKey };
    };

    const persistAdminConfigColumn = async (
      column: 'hero_slides_config' | 'checkout_fees_config' | 'payment_providers_config',
      value: unknown
    ) => {
      try {
        const sb = resolveServerSupabase();
        if (!sb.url || !sb.serviceRoleKey) return;
        await fetch(`${sb.url}/rest/v1/admin_config?id=eq.1`, {
          method: 'PATCH',
          headers: {
            apikey: sb.serviceRoleKey,
            Authorization: `Bearer ${sb.serviceRoleKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({
            [column]: value,
            updated_at: new Date().toISOString(),
          }),
        });
      } catch {
        // Local JSON file already updated; DB sync is best-effort when Supabase isn't configured
      }
    };

    const verifyCustomerOrAdminBearer = async (): Promise<boolean> => {
      const token = getBearerFromReq();
      if (!token) return false;
      if (verifyAdminToken(token)) return true;

      // Check Firebase Google ID token
      try {
        let fbApiKey = resolveEnvVar('FIREBASE_WEB_API_KEY');
        let fbProjectId = resolveEnvVar('FIREBASE_PROJECT_ID');
        if (!fbApiKey || !fbProjectId) {
          const fbCfgPath = fileURLToPath(new URL('./firebase-applet-config.json', import.meta.url));
          if (fs.existsSync(fbCfgPath)) {
            const parsedFb = JSON.parse(fs.readFileSync(fbCfgPath, 'utf-8'));
            if (!fbApiKey && typeof parsedFb?.apiKey === 'string') fbApiKey = parsedFb.apiKey.trim();
            if (!fbProjectId && typeof parsedFb?.projectId === 'string') fbProjectId = parsedFb.projectId.trim();
          }
        }
        if (fbApiKey && fbProjectId) {
          const parts = token.split('.');
          if (parts.length === 3) {
            const decoded = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
            if (decoded?.aud === fbProjectId && decoded?.iss === `https://securetoken.google.com/${fbProjectId}`) {
              const lookupRes = await fetch(
                `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbApiKey)}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ idToken: token }),
                }
              );
              if (lookupRes.ok) {
                const data: any = await lookupRes.json().catch(() => null);
                if (Array.isArray(data?.users) && data.users[0]?.localId) return true;
              }
            }
          }
        }
      } catch {
        // continue to Supabase check
      }

      // Check Supabase Auth JWT
      try {
        const sb = resolveServerSupabase();
        if (sb.url && sb.anonKey) {
          const authRes = await fetch(`${sb.url}/auth/v1/user`, {
            method: 'GET',
            headers: { apikey: sb.anonKey, Authorization: `Bearer ${token}` },
          });
          if (authRes.ok) {
            const u: any = await authRes.json().catch(() => null);
            if (u?.id) return true;
          }
        }
      } catch {
        // ignore
      }

      return false;
    };

    // =========================================================================
    // Server-Side Admin & Store Manager Authentication (/api/admin/auth)
    // =========================================================================
    if (reqUrl === '/api/admin/auth' || reqUrl.startsWith('/api/admin/auth?')) {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET') {
        const session = verifyAdminToken(getBearerFromReq());
        const hasEnvPassword = Boolean(resolveEnvVar('ADMIN_PASSWORD'));
        const sb = resolveServerSupabase();
        const needsInitialSetup = !hasEnvPassword && !claimedAdminPasswordHash && !(sb.url && sb.anonKey);
        res.end(
          JSON.stringify({
            authenticated: Boolean(session),
            role: session?.role || null,
            storeId: session?.storeId || null,
            storeName: session?.storeName || '',
            needsInitialSetup,
          })
        );
        return;
      }

      if (req.method === 'POST') {
        const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
          .split(',')[0]
          .trim();
        const now = Date.now();
        const hits = (adminAuthRateMap.get(ip) || []).filter((ts) => now - ts < 60_000);
        if (hits.length >= 20) {
          res.statusCode = 429;
          res.end(JSON.stringify({ success: false, error: 'Too many login attempts. Please try again in a minute.' }));
          return;
        }
        hits.push(now);
        adminAuthRateMap.set(ip, hits);

        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 8_192) tooLarge = true;
        });
        req.on('end', async () => {
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
            return;
          }
          try {
            const parsed = JSON.parse(body || '{}');
            const loginType = parsed.type === 'store_manager' ? 'store_manager' : 'admin';
            const inputPassword = typeof parsed.password === 'string' ? parsed.password.trim() : '';
            const storeId = typeof parsed.storeId === 'string' ? parsed.storeId.trim() : '';
            const isSetupClaim = Boolean(parsed.setupClaim);

            if (!inputPassword) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Password is required.' }));
              return;
            }

            const sb = resolveServerSupabase();
            const dbKey = sb.serviceRoleKey || sb.anonKey;
            const dbHeaders = () => ({
              apikey: dbKey,
              Authorization: `Bearer ${dbKey}`,
              'Content-Type': 'application/json',
            });

            if (loginType === 'admin') {
              const envAdminPass = resolveEnvVar('ADMIN_PASSWORD');
              let valid = false;

              if (envAdminPass) {
                valid = verifyStoredPassword(inputPassword, envAdminPass);
              } else {
                let dbPassword = '';
                if (sb.url && dbKey) {
                  try {
                    const r = await fetch(
                      `${sb.url}/rest/v1/admin_config?id=eq.1&select=id,admin_password&limit=1`,
                      { headers: dbHeaders() }
                    );
                    if (r.ok) {
                      const rows: any[] = await r.json().catch(() => []);
                      if (typeof rows[0]?.admin_password === 'string') {
                        dbPassword = rows[0].admin_password.trim();
                      }
                    }
                  } catch {
                    // ignore
                  }
                }

                if (dbPassword) {
                  valid = verifyStoredPassword(inputPassword, dbPassword);
                } else if (claimedAdminPasswordHash) {
                  valid = verifyStoredPassword(inputPassword, claimedAdminPasswordHash);
                } else if (isSetupClaim && inputPassword.length >= 6) {
                  claimedAdminPasswordHash = hashPasswordScrypt(inputPassword);
                  valid = true;
                }
              }

              if (!valid) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, error: 'Incorrect administrator password.' }));
                return;
              }

              const token = signAdminToken({ role: 'admin', storeId: null, storeName: '' });
              res.end(JSON.stringify({ success: true, token, role: 'admin', storeId: null, storeName: '' }));
              return;
            }

            // Store Manager login
            if (!storeId) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Please select a store.' }));
              return;
            }
            if (!sb.url || !dbKey) {
              res.statusCode = 503;
              res.end(JSON.stringify({ success: false, error: 'Database is not configured yet.' }));
              return;
            }

            const storeRes = await fetch(
              `${sb.url}/rest/v1/stores?id=eq.${encodeURIComponent(storeId)}&select=id,name,store_password&limit=1`,
              { headers: dbHeaders() }
            );
            if (!storeRes.ok) {
              res.statusCode = 502;
              res.end(JSON.stringify({ success: false, error: 'Unable to verify store credentials with database.' }));
              return;
            }
            const storeRows: any[] = await storeRes.json().catch(() => []);
            const matched = storeRows[0];
            if (!matched?.store_password || !verifyStoredPassword(inputPassword, String(matched.store_password))) {
              res.statusCode = 401;
              res.end(JSON.stringify({ success: false, error: 'Incorrect store access password.' }));
              return;
            }

            const token = signAdminToken({
              role: 'store_manager',
              storeId: String(matched.id),
              storeName: String(matched.name || ''),
            });
            res.end(
              JSON.stringify({
                success: true,
                token,
                role: 'store_manager',
                storeId: String(matched.id),
                storeName: String(matched.name || ''),
              })
            );
          } catch (err: any) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: err?.message || 'Invalid login request.' }));
          }
        });
        return;
      }
    }

    // Authenticated server-side password rotation (/api/admin/update-password)
    if (reqUrl === '/api/admin/update-password' && req.method === 'POST') {
      const session = requireAdminSession(true);
      if (!session) return;

      let body = '';
      let tooLarge = false;
      req.on('data', (chunk: any) => {
        body += chunk;
        if (body.length > 8_192) tooLarge = true;
      });
      req.on('end', async () => {
        res.setHeader('Content-Type', 'application/json');
        if (tooLarge) {
          res.statusCode = 413;
          res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
          return;
        }
        try {
          const parsed = JSON.parse(body || '{}');
          const newPassword = typeof parsed.newPassword === 'string' ? parsed.newPassword.trim() : '';
          const recoveryEmail = typeof parsed.email === 'string' ? parsed.email.trim().toLowerCase() : '';
          if (newPassword.length < 6 || newPassword.length > 128) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Password must be between 6 and 128 characters.' }));
            return;
          }

          const hashed = hashPasswordScrypt(newPassword);
          const sb = resolveServerSupabase();
          const dbKey = sb.serviceRoleKey || sb.anonKey;

          if (session.role === 'admin') {
            claimedAdminPasswordHash = hashed;
            if (sb.url && dbKey) {
              const updatePayload: Record<string, string> = { admin_password: hashed };
              if (recoveryEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail)) {
                updatePayload.admin_email = recoveryEmail;
              }
              await fetch(`${sb.url}/rest/v1/admin_config?id=eq.1`, {
                method: 'PATCH',
                headers: {
                  apikey: dbKey,
                  Authorization: `Bearer ${dbKey}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify(updatePayload),
              });
            }
            res.end(JSON.stringify({ success: true, message: 'Master admin password updated securely.' }));
            return;
          }

          if (session.role === 'store_manager' && session.storeId && sb.url && dbKey) {
            await fetch(`${sb.url}/rest/v1/stores?id=eq.${encodeURIComponent(session.storeId)}`, {
              method: 'PATCH',
              headers: {
                apikey: dbKey,
                Authorization: `Bearer ${dbKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ store_password: hashed }),
            });
            res.end(JSON.stringify({ success: true, message: 'Store access password updated securely.' }));
            return;
          }

          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, error: 'Unable to update password for current session.' }));
        } catch (err: any) {
          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, error: err?.message || 'Password update failed.' }));
        }
      });
      return;
    }

    if (reqUrl === '/api/supabase-config' || reqUrl.startsWith('/api/supabase-config?')) {
      const parseJwtPayload = (token: string): Record<string, any> | null => {
        try {
          const parts = token.trim().split('.');
          if (parts.length !== 3) return null;
          return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        } catch {
          return null;
        }
      };

      const isSafeClientKey = (token: string): boolean => {
        const clean = token.trim();
        if (!clean) return false;
        const payload = parseJwtPayload(clean);
        if (payload && String(payload.role || '').toLowerCase() === 'service_role') {
          return false;
        }
        return true;
      };

      const normalizeSupabaseUrl = (rawUrl: string, rawKey: string): { url: string; autoCorrected: boolean } => {
        const trimmedUrl = rawUrl.trim().replace(/\/+$/, '');
        const payload = parseJwtPayload(rawKey);
        const jwtRef =
          payload &&
          payload.iss === 'supabase' &&
          typeof payload.ref === 'string' &&
          /^[a-z0-9]{15,30}$/i.test(payload.ref)
            ? payload.ref.toLowerCase()
            : null;

        if (!trimmedUrl) {
          if (jwtRef) {
            return { url: `https://${jwtRef}.supabase.co`, autoCorrected: true };
          }
          return { url: '', autoCorrected: false };
        }

        try {
          const parsed = new URL(trimmedUrl);
          if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))) {
            return { url: '', autoCorrected: false };
          }
          const host = parsed.hostname.toLowerCase();
          const supabaseMatches = host.match(/\.supabase\./g) || [];
          const hasMalformedSupabaseHost =
            supabaseMatches.length > 1 ||
            (host.includes('.supabase.') && !/^[a-z0-9-]+\.supabase\.(co|in|red)$/.test(host));

          if (hasMalformedSupabaseHost) {
            if (jwtRef && host.startsWith(jwtRef)) {
              return { url: `https://${jwtRef}.supabase.co`, autoCorrected: true };
            }
            const prefixMatch = host.match(/^([a-z0-9]{15,30})\.supabase\./);
            if (prefixMatch?.[1]) {
              return { url: `https://${prefixMatch[1]}.supabase.co`, autoCorrected: true };
            }
          }
          return { url: `${parsed.protocol}//${parsed.host}`, autoCorrected: false };
        } catch {
          if (jwtRef) {
            return { url: `https://${jwtRef}.supabase.co`, autoCorrected: true };
          }
          return { url: '', autoCorrected: false };
        }
      };

      if (req.method === 'GET') {
        const fileConfig = readConfig();
        const fileEnv = safeLoadEnv();
        const getEnvVar = (k: string) => (process.env[k] || fileEnv[k] || '').trim();
        const rawUrl =
          fileConfig?.url ||
          getEnvVar('VITE_SUPABASE_URL') ||
          getEnvVar('SUPABASE_URL') ||
          '';
        const rawAnonKey =
          fileConfig?.anonKey ||
          getEnvVar('VITE_SUPABASE_ANON_KEY') ||
          getEnvVar('SUPABASE_ANON_KEY') ||
          '';
        const safeAnonKey = isSafeClientKey(rawAnonKey) ? rawAnonKey.trim() : '';
        const normalized = normalizeSupabaseUrl(rawUrl, safeAnonKey);

        const responseData = {
          url: normalized.url,
          anonKey: safeAnonKey,
          source: fileConfig?.url ? 'shared_server_config' : 'environment',
          urlAutoCorrected: normalized.autoCorrected,
          updatedAt: fileConfig?.updatedAt || null,
        };
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(responseData));
        return;
      }
      if (req.method === 'POST') {
        if (!requireAdminSession(false)) return;
        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 8_192) tooLarge = true;
        });
        req.on('end', () => {
          res.setHeader('Content-Type', 'application/json');
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
            return;
          }
          try {
            const data = JSON.parse(body || '{}');
            const rawUrl = typeof data.url === 'string' ? data.url.trim() : '';
            const rawKey = typeof data.anonKey === 'string' ? data.anonKey.trim() : '';
            if (!rawUrl || !rawKey) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Missing url or anonKey' }));
              return;
            }
            if (!isSafeClientKey(rawKey)) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Use the public Supabase anon key, not the service_role key.' }));
              return;
            }
            const normalized = normalizeSupabaseUrl(rawUrl, rawKey);
            if (!normalized.url) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Invalid Supabase URL format. Expected https://<project-ref>.supabase.co' }));
              return;
            }
            writeConfig(normalized.url, rawKey);
            res.end(JSON.stringify({ success: true, message: 'Supabase credentials saved globally for all devices' }));
          } catch (e: any) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: e?.message || 'Invalid JSON body' }));
          }
        });
        return;
      }
      if (req.method === 'DELETE') {
        if (!requireAdminSession(false)) return;
        try {
          if (fs.existsSync(configPath)) fs.unlinkSync(configPath);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true, message: 'Supabase configuration reset' }));
        } catch (e: any) {
          res.statusCode = 500;
          res.end(JSON.stringify({ success: false, error: e.message }));
        }
        return;
      }
    }

    if (reqUrl === '/api/hero-slides-config' || reqUrl.startsWith('/api/hero-slides-config?')) {
      const heroSlidesPath = path.resolve(process.cwd(), '.hero-slides-config.json');
      if (req.method === 'GET') {
        try {
          if (fs.existsSync(heroSlidesPath)) {
            const data = JSON.parse(fs.readFileSync(heroSlidesPath, 'utf-8'));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(data));
            return;
          }
        } catch (e: any) {
          console.error('Error reading hero slides:', e);
        }
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ enabled: false, slides: [] }));
        return;
      }
      if (req.method === 'POST') {
        if (!requireAdminSession(false)) return;
        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 65_536) tooLarge = true;
        });
        req.on('end', async () => {
          res.setHeader('Content-Type', 'application/json');
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
            return;
          }
          try {
            const data = JSON.parse(body);
            fs.writeFileSync(heroSlidesPath, JSON.stringify(data, null, 2), 'utf-8');
            await persistAdminConfigColumn('hero_slides_config', data);
            res.end(JSON.stringify({ success: true }));
          } catch (e: any) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: e.message }));
          }
        });
        return;
      }
    }

    if (reqUrl === '/api/society-photos' || reqUrl.startsWith('/api/society-photos?')) {
      const societyPhotosPath = path.resolve(process.cwd(), '.society-photos.json');
      if (req.method === 'GET') {
        try {
          if (fs.existsSync(societyPhotosPath)) {
            const data = JSON.parse(fs.readFileSync(societyPhotosPath, 'utf-8'));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(data));
            return;
          }
        } catch (e: any) {
          console.error('Error reading society photos:', e);
        }
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(null));
        return;
      }
      if (req.method === 'POST') {
        if (!requireAdminSession(true)) return;
        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 262_144) tooLarge = true;
        });
        req.on('end', () => {
          res.setHeader('Content-Type', 'application/json');
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
            return;
          }
          try {
            const data = JSON.parse(body);
            fs.writeFileSync(societyPhotosPath, JSON.stringify(data, null, 2), 'utf-8');
            res.end(JSON.stringify({ success: true }));
          } catch (e: any) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: e.message }));
          }
        });
        return;
      }
    }

    if (reqUrl === '/api/checkout-fees-config' || reqUrl.startsWith('/api/checkout-fees-config?')) {
      const checkoutFeesPath = path.resolve(process.cwd(), '.checkout-fees-config.json');
      const defaultFees = {
        includeDeliveryCost: true,
        deliveryCostMode: 'store_rules',
        platformDeliveryFee: 25,
        platformFreeDeliveryAbove: 500,
        includeConvenienceCost: false,
        convenienceFeeType: 'fixed',
        convenienceFeeValue: 10,
        convenienceFeeLabel: 'Convenience Fee',
        waiveConvenienceAbove: 0,
        includePaymentPlatformCost: false,
        paymentPlatformFeeType: 'percentage',
        paymentPlatformFeeValue: 2,
        paymentPlatformFeeLabel: 'Payment Platform Fee',
      };

      if (req.method === 'GET') {
        try {
          if (fs.existsSync(checkoutFeesPath)) {
            const data = JSON.parse(fs.readFileSync(checkoutFeesPath, 'utf-8'));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(data));
            return;
          }
        } catch (e: any) {
          console.error('Error reading checkout fees config:', e);
        }
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(defaultFees));
        return;
      }

      if (req.method === 'POST') {
        if (!requireAdminSession(false)) return;
        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 16_384) tooLarge = true;
        });
        req.on('end', async () => {
          res.setHeader('Content-Type', 'application/json');
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
            return;
          }
          try {
            const raw = JSON.parse(body || '{}');
            const clamp = (v: unknown, min: number, max: number, fb: number) => {
              const n = Number(v);
              return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : fb;
            };
            const cleanText = (v: unknown, fb: string) => {
              const s = typeof v === 'string' ? v.trim().slice(0, 60) : '';
              return s || fb;
            };

            const convenienceFeeType = raw.convenienceFeeType === 'percentage' ? 'percentage' : 'fixed';
            const paymentPlatformFeeType = raw.paymentPlatformFeeType === 'fixed' ? 'fixed' : 'percentage';

            const sanitized = {
              includeDeliveryCost: raw.includeDeliveryCost !== false,
              deliveryCostMode: raw.deliveryCostMode === 'platform_flat' ? 'platform_flat' : 'store_rules',
              platformDeliveryFee: clamp(raw.platformDeliveryFee, 0, 10000, defaultFees.platformDeliveryFee),
              platformFreeDeliveryAbove: clamp(raw.platformFreeDeliveryAbove, 0, 100000, defaultFees.platformFreeDeliveryAbove),
              includeConvenienceCost: Boolean(raw.includeConvenienceCost),
              convenienceFeeType,
              convenienceFeeValue: clamp(raw.convenienceFeeValue, 0, convenienceFeeType === 'percentage' ? 25 : 10000, defaultFees.convenienceFeeValue),
              convenienceFeeLabel: cleanText(raw.convenienceFeeLabel, defaultFees.convenienceFeeLabel),
              waiveConvenienceAbove: clamp(raw.waiveConvenienceAbove, 0, 100000, 0),
              includePaymentPlatformCost: Boolean(raw.includePaymentPlatformCost),
              paymentPlatformFeeType,
              paymentPlatformFeeValue: clamp(raw.paymentPlatformFeeValue, 0, paymentPlatformFeeType === 'percentage' ? 15 : 10000, defaultFees.paymentPlatformFeeValue),
              paymentPlatformFeeLabel: cleanText(raw.paymentPlatformFeeLabel, defaultFees.paymentPlatformFeeLabel),
              updatedAt: new Date().toISOString(),
            };

            fs.writeFileSync(checkoutFeesPath, JSON.stringify(sanitized, null, 2), 'utf-8');
            await persistAdminConfigColumn('checkout_fees_config', sanitized);
            res.end(JSON.stringify({ success: true, config: sanitized }));
          } catch (e: any) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: e?.message || 'Invalid JSON body' }));
          }
        });
        return;
      }
    }

    if (reqUrl === '/api/notification-status' || reqUrl.startsWith('/api/notification-status?')) {
      if (req.method === 'GET') {
        const fileEnv = safeLoadEnv();
        const getSecret = (k: string) => (process.env[k] || fileEnv[k] || '').trim();

        const emailProvider = getSecret('RESEND_API_KEY')
          ? 'resend'
          : getSecret('BREVO_API_KEY')
            ? 'brevo'
            : getSecret('EMAIL_WEBHOOK_URL')
              ? 'webhook'
              : null;

        const whatsappProvider =
          getSecret('WHATSAPP_CLOUD_TOKEN') && getSecret('WHATSAPP_PHONE_NUMBER_ID')
            ? 'meta_cloud'
            : getSecret('TWILIO_ACCOUNT_SID') && getSecret('TWILIO_AUTH_TOKEN') && getSecret('TWILIO_WHATSAPP_FROM')
              ? 'twilio'
              : getSecret('WHATSAPP_WEBHOOK_URL')
                ? 'webhook'
                : null;

        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            emailConfigured: Boolean(emailProvider),
            emailProvider,
            whatsappConfigured: Boolean(whatsappProvider),
            whatsappProvider,
          })
        );
        return;
      }
    }

    if (reqUrl === '/api/notify-store-manager' || reqUrl.startsWith('/api/notify-store-manager?')) {
      if (req.method === 'POST') {
        const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
        const now = Date.now();
        const rateWindowMs = 60_000;
        const maxPerWindow = 25;
        const hits = (notifyRateMap.get(ip) || []).filter((ts) => now - ts < rateWindowMs);
        if (hits.length >= maxPerWindow) {
          res.statusCode = 429;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Too many notification requests. Please try again shortly.' }));
          return;
        }
        hits.push(now);
        notifyRateMap.set(ip, hits);

        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 65_536) {
            tooLarge = true;
          }
        });
        req.on('end', async () => {
          res.setHeader('Content-Type', 'application/json');
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
            return;
          }

          const isCallerAuthenticated = await verifyCustomerOrAdminBearer();
          if (!isCallerAuthenticated) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Authentication required to dispatch notifications.' }));
            return;
          }

          try {
            const data = JSON.parse(body || '{}');
            const orderNumber = String(data.orderNumber || '').trim().slice(0, 64);
            const storeName = String(data.storeName || '').trim().slice(0, 120);
            const recipientEmail = String(data.recipientEmail || '').trim().slice(0, 160);
            const rawPhone = String(data.recipientWhatsApp || '').replace(/\D/g, '');
            const recipientWhatsApp =
              rawPhone.length === 10
                ? `91${rawPhone}`
                : rawPhone.length === 11 && rawPhone.startsWith('0')
                  ? `91${rawPhone.slice(1)}`
                  : rawPhone.slice(0, 15);
            const subject = String(data.subject || `New Paid Order #${orderNumber}`).replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
            const textBody = String(data.textBody || '').slice(0, 8000);
            const whatsappMessage = String(data.whatsappMessage || textBody).slice(0, 4000);
            const sendEmail = data.sendEmail !== false;
            const sendWhatsApp = data.sendWhatsApp !== false;
            const isTest = Boolean(data.isTest);

            if (!orderNumber || !storeName) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Missing required orderNumber or storeName' }));
              return;
            }

            if (!isTest) {
              const lastSent = notifyDedupeMap.get(orderNumber);
              if (lastSent && now - lastSent < 30_000) {
                res.end(
                  JSON.stringify({
                    success: true,
                    deduplicated: true,
                    email: { attempted: false, sent: false, provider: null, recipient: recipientEmail, reason: 'deduplicated' },
                    whatsapp: { attempted: false, sent: false, provider: null, recipient: recipientWhatsApp, reason: 'deduplicated' },
                  })
                );
                return;
              }
              notifyDedupeMap.set(orderNumber, now);
            }

            const fileEnv = safeLoadEnv();
            const getSecret = (k: string) => (process.env[k] || fileEnv[k] || '').trim();

            const escapeHtml = (val: unknown) =>
              String(val ?? '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');

            const isSafeExternalUrl = (rawUrl: string) => {
              try {
                const parsed = new URL(rawUrl);
                if (parsed.protocol !== 'https:') return false;
                const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
                if (
                  host === 'localhost' ||
                  host === '0.0.0.0' ||
                  host === '::1' ||
                  host.startsWith('127.') ||
                  host.startsWith('10.') ||
                  host.startsWith('192.168.') ||
                  host.startsWith('169.254.') ||
                  host.startsWith('fc') ||
                  host.startsWith('fd') ||
                  host.startsWith('fe80:') ||
                  /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
                ) {
                  return false;
                }
                return true;
              } catch {
                return false;
              }
            };

            const htmlBody = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;border:1px solid #e5e7eb;border-radius:12px;">
              <h2 style="color:#059669;margin-top:0;">${escapeHtml(subject)}</h2>
              <p style="color:#374151;font-size:14px;">Store: <strong>${escapeHtml(storeName)}</strong></p>
              <pre style="background:#f9fafb;padding:14px;border-radius:8px;white-space:pre-wrap;font-family:monospace;font-size:13px;color:#111827;">${escapeHtml(textBody)}</pre>
            </div>`;

            const dispatchEmail = async () => {
              if (!sendEmail) {
                return { attempted: false, sent: false, provider: null, recipient: recipientEmail, reason: 'disabled' };
              }
              if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail) || recipientEmail.endsWith('.internal')) {
                return { attempted: false, sent: false, provider: null, recipient: recipientEmail, reason: 'invalid_or_missing_email' };
              }

              const emailFrom = getSecret('EMAIL_FROM') || 'FarmlyKart Orders <onboarding@resend.dev>';
              const resendKey = getSecret('RESEND_API_KEY');
              const brevoKey = getSecret('BREVO_API_KEY');
              const emailWebhookUrl = getSecret('EMAIL_WEBHOOK_URL');

              try {
                if (resendKey) {
                  const r = await fetch('https://api.resend.com/emails', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ from: emailFrom, to: [recipientEmail], subject, text: textBody, html: htmlBody }),
                  });
                  return { attempted: true, sent: r.ok, provider: 'resend', recipient: recipientEmail, reason: r.ok ? 'sent' : `http_${r.status}` };
                }

                if (brevoKey) {
                  const senderEmail = emailFrom.replace(/^.*<([^>]+)>.*$/, '$1');
                  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
                    method: 'POST',
                    headers: { 'api-key': brevoKey, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      sender: { name: 'FarmlyKart Orders', email: senderEmail },
                      to: [{ email: recipientEmail }],
                      subject,
                      textContent: textBody,
                      htmlContent: htmlBody,
                    }),
                  });
                  return { attempted: true, sent: r.ok, provider: 'brevo', recipient: recipientEmail, reason: r.ok ? 'sent' : `http_${r.status}` };
                }

                if (emailWebhookUrl && isSafeExternalUrl(emailWebhookUrl)) {
                  const r = await fetch(emailWebhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ to: recipientEmail, subject, text: textBody, html: htmlBody, orderNumber, storeName }),
                  });
                  return { attempted: true, sent: r.ok, provider: 'webhook', recipient: recipientEmail, reason: r.ok ? 'sent' : `http_${r.status}` };
                }

                return { attempted: false, sent: false, provider: null, recipient: recipientEmail, reason: 'provider_not_configured' };
              } catch (err: any) {
                return { attempted: true, sent: false, provider: 'error', recipient: recipientEmail, reason: err?.message || 'network_error' };
              }
            };

            const dispatchWhatsApp = async () => {
              if (!sendWhatsApp) {
                return { attempted: false, sent: false, provider: null, recipient: recipientWhatsApp, reason: 'disabled' };
              }
              if (!recipientWhatsApp || recipientWhatsApp.length < 10) {
                return { attempted: false, sent: false, provider: null, recipient: recipientWhatsApp, reason: 'missing_whatsapp_number' };
              }

              const waCloudToken = getSecret('WHATSAPP_CLOUD_TOKEN');
              const waPhoneId = getSecret('WHATSAPP_PHONE_NUMBER_ID');
              const twilioSid = getSecret('TWILIO_ACCOUNT_SID');
              const twilioToken = getSecret('TWILIO_AUTH_TOKEN');
              const twilioFrom = getSecret('TWILIO_WHATSAPP_FROM');
              const waWebhookUrl = getSecret('WHATSAPP_WEBHOOK_URL');

              try {
                if (waCloudToken && waPhoneId) {
                  const r = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`, {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${waCloudToken}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      messaging_product: 'whatsapp',
                      recipient_type: 'individual',
                      to: recipientWhatsApp,
                      type: 'text',
                      text: { preview_url: false, body: whatsappMessage },
                    }),
                  });
                  return { attempted: true, sent: r.ok, provider: 'meta_cloud', recipient: recipientWhatsApp, reason: r.ok ? 'sent' : `http_${r.status}` };
                }

                if (twilioSid && twilioToken && twilioFrom) {
                  const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
                  const formParams = new URLSearchParams();
                  formParams.set('From', twilioFrom.startsWith('whatsapp:') ? twilioFrom : `whatsapp:+${twilioFrom.replace(/\D/g, '')}`);
                  formParams.set('To', `whatsapp:+${recipientWhatsApp}`);
                  formParams.set('Body', whatsappMessage);

                  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`, {
                    method: 'POST',
                    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: formParams.toString(),
                  });
                  return { attempted: true, sent: r.ok, provider: 'twilio', recipient: recipientWhatsApp, reason: r.ok ? 'sent' : `http_${r.status}` };
                }

                if (waWebhookUrl && isSafeExternalUrl(waWebhookUrl)) {
                  const r = await fetch(waWebhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ to: recipientWhatsApp, phone: recipientWhatsApp, message: whatsappMessage, orderNumber, storeName }),
                  });
                  return { attempted: true, sent: r.ok, provider: 'webhook', recipient: recipientWhatsApp, reason: r.ok ? 'sent' : `http_${r.status}` };
                }

                return { attempted: false, sent: false, provider: null, recipient: recipientWhatsApp, reason: 'provider_not_configured' };
              } catch (err: any) {
                return { attempted: true, sent: false, provider: 'error', recipient: recipientWhatsApp, reason: err?.message || 'network_error' };
              }
            };

            const [email, whatsapp] = await Promise.all([dispatchEmail(), dispatchWhatsApp()]);

            res.end(
              JSON.stringify({
                success: true,
                email,
                whatsapp,
              })
            );
          } catch (e: any) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: e?.message || 'Invalid JSON body' }));
          }
        });
        return;
      }
    }

    // =========================================================================
    // RAZORPAY PLATFORM PAYMENT GATEWAY ROUTES (Server-side secrets only)
    // Supports both /api/razorpay/* and standard /api/create-order & /api/verify-payment
    // =========================================================================
    const razorpayRoutePath = reqUrl.split('?')[0];
    if (
      razorpayRoutePath.startsWith('/api/razorpay/') ||
      razorpayRoutePath === '/api/create-order' ||
      razorpayRoutePath === '/api/verify-payment'
    ) {
      const routePath = razorpayRoutePath;
      const fileEnv = safeLoadEnv();
      const getSecret = (k: string) => (process.env[k] || fileEnv[k] || '').trim();
      const keyId = getSecret('RAZORPAY_KEY_ID') || getSecret('VITE_RAZORPAY_KEY_ID');
      const keySecret = getSecret('RAZORPAY_KEY_SECRET');
      const webhookSecret = getSecret('RAZORPAY_WEBHOOK_SECRET');
      const isConfigured = Boolean(keyId && keySecret);
      const mode = keyId.startsWith('rzp_live_') ? 'live' : keyId.startsWith('rzp_test_') ? 'test' : keyId ? 'custom' : null;
      const createRazorpayClient = () => new RazorpaySDK({ key_id: keyId, key_secret: keySecret });

      const checkRazorpayRate = (maxPerWindow: number) => {
        const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
        const now = Date.now();
        const hits = (razorpayRateMap.get(ip) || []).filter((ts) => now - ts < 60_000);
        if (hits.length >= maxPerWindow) {
          return false;
        }
        hits.push(now);
        razorpayRateMap.set(ip, hits);
        return true;
      };

      const timingSafeHexEqual = (expectedHex: string, providedHex: string) => {
        if (!/^[a-f0-9]{64}$/i.test(expectedHex) || !/^[a-f0-9]{64}$/i.test(providedHex)) {
          return false;
        }
        const a = Buffer.from(expectedHex.toLowerCase(), 'hex');
        const b = Buffer.from(providedHex.toLowerCase(), 'hex');
        return a.length === b.length && crypto.timingSafeEqual(a, b);
      };

      // 1. Public gateway status & Key ID (never returns keySecret)
      if (routePath === '/api/razorpay/config' && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            configured: isConfigured,
            keyId: isConfigured ? keyId : null,
            mode: isConfigured ? mode : null,
            webhookConfigured: Boolean(webhookSecret),
          })
        );
        return;
      }

      // 1b. Admin API live connection health check (server-side credentials only)
      if (routePath === '/api/razorpay/test-connection' && req.method === 'POST') {
        if (!requireAdminSession(false)) return;
        res.setHeader('Content-Type', 'application/json');
        if (!checkRazorpayRate(15)) {
          res.statusCode = 429;
          res.end(JSON.stringify({ success: false, configured: isConfigured, message: 'Too many test requests. Please wait a minute.' }));
          return;
        }
        const keyIdPreview = keyId
          ? keyId.length > 12
            ? `${keyId.slice(0, 12)}••••${keyId.slice(-4)}`
            : `${keyId.slice(0, 6)}••••`
          : null;

        if (!isConfigured) {
          res.statusCode = 503;
          res.end(
            JSON.stringify({
              success: false,
              configured: false,
              mode: null,
              keyIdPreview,
              webhookConfigured: Boolean(webhookSecret),
              latencyMs: 0,
              message: 'Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in server Settings → Secrets to activate Razorpay.',
            })
          );
          return;
        }

        const startedAt = Date.now();
        const rzpClient = createRazorpayClient();
        rzpClient.orders
          .all({ count: 1 })
          .then(() => {
            const latencyMs = Date.now() - startedAt;
            res.end(
              JSON.stringify({
                success: true,
                configured: true,
                mode,
                keyIdPreview,
                webhookConfigured: Boolean(webhookSecret),
                latencyMs,
                message: `Authenticated with Razorpay API (${mode === 'live' ? 'Live' : 'Test'} Mode) in ${latencyMs}ms.`,
              })
            );
          })
          .catch((err: any) => {
            const latencyMs = Date.now() - startedAt;
            const statusCode = Number(err?.statusCode) || 502;
            const description =
              err?.error?.description ||
              err?.message ||
              `Razorpay API returned HTTP ${statusCode}. Verify your Key ID and Key Secret.`;
            res.statusCode = statusCode === 401 ? 401 : 502;
            res.end(
              JSON.stringify({
                success: false,
                configured: true,
                mode,
                keyIdPreview,
                webhookConfigured: Boolean(webhookSecret),
                latencyMs,
                message: description,
              })
            );
          });
        return;
      }

      // 2. Create Razorpay Order via official Razorpay Node SDK
      if ((routePath === '/api/razorpay/create-order' || routePath === '/api/create-order') && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        if (!checkRazorpayRate(25)) {
          res.statusCode = 429;
          res.end(JSON.stringify({ success: false, error: 'Too many payment requests. Please wait a moment.' }));
          return;
        }
        if (!isConfigured) {
          res.statusCode = 401;
          res.end(
            JSON.stringify({
              success: false,
              error: 'Razorpay is not configured on the server yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Settings → Secrets.',
            })
          );
          return;
        }

        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 16_384) tooLarge = true;
        });
        req.on('end', async () => {
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
            return;
          }
          if (!(await verifyCustomerOrAdminBearer())) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Authentication required to create a payment order.' }));
            return;
          }
          let payload: any;
          try {
            payload = JSON.parse(body || '{}');
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON request payload.' }));
            return;
          }

          const rawAmount = payload.amountPaise !== undefined ? payload.amountPaise : payload.amount;
          const amountPaise = Math.round(Number(rawAmount));
          if (!Number.isFinite(amountPaise) || amountPaise < 100 || amountPaise > 100_000_000) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Invalid payment amount (must be at least 100 paise / ₹1 and at most ₹10,00,000).' }));
            return;
          }
          const currency = String(payload.currency || 'INR').toUpperCase();
          if (currency !== 'INR') {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Only INR currency is supported.' }));
            return;
          }
          const rawReceipt = String(payload.receipt || `FK_${Date.now()}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
          const receipt = rawReceipt || `FK_${Date.now()}`;

          const sanitizedNotes: Record<string, string> = {};
          if (payload.notes && typeof payload.notes === 'object' && !Array.isArray(payload.notes)) {
            for (const [k, v] of Object.entries(payload.notes).slice(0, 10)) {
              const cleanKey = String(k).replace(/[^A-Za-z0-9_]/g, '').slice(0, 32);
              const cleanVal = String(v ?? '').trim().slice(0, 120);
              if (cleanKey && cleanVal) sanitizedNotes[cleanKey] = cleanVal;
            }
          }

          try {
            const rzpClient = createRazorpayClient();
            const rzpData: any = await rzpClient.orders.create({
              amount: amountPaise,
              currency: 'INR',
              receipt,
              notes: sanitizedNotes,
            });

            if (!rzpData?.id) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: 'Failed to initialize Razorpay order.' }));
              return;
            }

            // Prune stale entries (> 2 hours) and store created order amount for integrity checks
            const now = Date.now();
            if (razorpayOrdersCache.size > 500) {
              for (const [oid, entry] of razorpayOrdersCache.entries()) {
                if (now - entry.createdAt > 2 * 60 * 60 * 1000) razorpayOrdersCache.delete(oid);
              }
            }
            razorpayOrdersCache.set(String(rzpData.id), {
              amountPaise: Number(rzpData.amount),
              receipt: String(rzpData.receipt || receipt),
              createdAt: now,
            });

            res.end(
              JSON.stringify({
                success: true,
                id: rzpData.id,
                order_id: rzpData.id,
                orderId: rzpData.id,
                amount: Number(rzpData.amount),
                amountPaise: Number(rzpData.amount),
                currency: rzpData.currency || 'INR',
                receipt: rzpData.receipt || receipt,
                status: rzpData.status || 'created',
                keyId,
                mode,
              })
            );
          } catch (err: any) {
            const statusCode = Number(err?.statusCode);
            res.statusCode = statusCode === 401 ? 401 : statusCode === 400 ? 400 : 500;
            res.end(
              JSON.stringify({
                success: false,
                error: err?.error?.description || err?.message || 'Razorpay order creation failed.',
              })
            );
          }
        });
        return;
      }

      // 3. Cryptographically verify Razorpay payment signature (Step 1.5: HMAC-SHA256 + timingSafeEqual)
      if ((routePath === '/api/razorpay/verify-payment' || routePath === '/api/verify-payment') && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        if (!checkRazorpayRate(30)) {
          res.statusCode = 429;
          res.end(JSON.stringify({ success: false, verified: false, error: 'Too many verification attempts.' }));
          return;
        }
        if (!isConfigured) {
          res.statusCode = 401;
          res.end(JSON.stringify({ success: false, verified: false, error: 'Razorpay is not configured on the server.' }));
          return;
        }

        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 16_384) tooLarge = true;
        });
        req.on('end', async () => {
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, verified: false, error: 'Payload too large' }));
            return;
          }
          if (!(await verifyCustomerOrAdminBearer())) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, verified: false, error: 'Authentication required to verify payment.' }));
            return;
          }
          try {
            const payload = JSON.parse(body || '{}');
            const clientOrderId = String(payload.razorpay_order_id || '').trim();
            const serverOrderId = String(payload.server_order_id || clientOrderId).trim();
            const paymentId = String(payload.razorpay_payment_id || '').trim();
            const signature = String(payload.razorpay_signature || '').trim();
            const expectedAmountPaise =
              payload.expectedAmountPaise !== undefined ? Math.round(Number(payload.expectedAmountPaise)) : null;

            if (!clientOrderId || !paymentId || !signature) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, verified: false, error: 'Missing required Razorpay payment verification fields.' }));
              return;
            }

            if (
              !/^order_[A-Za-z0-9]+$/.test(clientOrderId) ||
              !/^order_[A-Za-z0-9]+$/.test(serverOrderId) ||
              !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
              !/^[a-f0-9]{64}$/i.test(signature)
            ) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, verified: false, error: 'Invalid Razorpay verification parameters.' }));
              return;
            }

            if (serverOrderId !== clientOrderId) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, verified: false, error: 'Razorpay order ID does not match the created order.' }));
              return;
            }

            // Razorpay Step 1.5: Always compute HMAC-SHA256 using server-created order_id + "|" + razorpay_payment_id
            const expectedSignature = crypto
              .createHmac('sha256', keySecret)
              .update(`${serverOrderId}|${paymentId}`)
              .digest('hex');

            if (!timingSafeHexEqual(expectedSignature, signature)) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, verified: false, error: 'Payment signature verification failed.' }));
              return;
            }

            // Razorpay Step 1.6: Verify payment status & amount directly against Razorpay API via official SDK
            let verifiedMethod = 'razorpay';
            let paymentStatus = 'verified';
            let paidAmountPaise = razorpayOrdersCache.get(serverOrderId)?.amountPaise ?? expectedAmountPaise ?? 0;

            try {
              const rzpClient = createRazorpayClient();
              const payData: any = await rzpClient.payments.fetch(paymentId);
              if (payData) {
                if (payData.order_id && payData.order_id !== serverOrderId) {
                  res.statusCode = 400;
                  res.end(JSON.stringify({ success: false, verified: false, error: 'Payment does not match Razorpay order.' }));
                  return;
                }
                const statusLower = String(payData.status || '').toLowerCase();
                if (statusLower && !['captured', 'authorized'].includes(statusLower)) {
                  res.statusCode = 400;
                  res.end(JSON.stringify({ success: false, verified: false, error: `Payment status is ${payData.status}.` }));
                  return;
                }
                if (statusLower) paymentStatus = statusLower;
                if (Number.isFinite(Number(payData.amount))) {
                  paidAmountPaise = Number(payData.amount);
                }
                if (payData.method) {
                  verifiedMethod = String(payData.method);
                }
              }
            } catch {
              // Signature already verified cryptographically; fallback to cached order amount check
            }

            const cachedOrder = razorpayOrdersCache.get(serverOrderId);
            if (expectedAmountPaise && paidAmountPaise && paidAmountPaise !== expectedAmountPaise) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, verified: false, error: 'Paid amount does not match order total.' }));
              return;
            }
            if (cachedOrder && expectedAmountPaise && cachedOrder.amountPaise !== expectedAmountPaise) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, verified: false, error: 'Order amount mismatch.' }));
              return;
            }

            razorpayOrdersCache.delete(serverOrderId);
            razorpayVerifiedStatusCache.set(serverOrderId, {
              status: paymentStatus,
              paymentId,
              amountPaise: paidAmountPaise,
              method: verifiedMethod,
              updatedAt: Date.now(),
            });

            res.end(
              JSON.stringify({
                success: true,
                verified: true,
                signatureVerified: true,
                status: paymentStatus,
                order_id: serverOrderId,
                orderId: serverOrderId,
                payment_id: paymentId,
                paymentId,
                paymentMethod: verifiedMethod,
                amountPaise: paidAmountPaise,
              })
            );
          } catch (e: any) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, verified: false, error: e?.message || 'Verification failed' }));
          }
        });
        return;
      }

      // 3b. Step 1.6: Verify Order / Payment Status directly via Razorpay Orders & Payments API
      if (routePath === '/api/razorpay/order-status' && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        if (!checkRazorpayRate(30)) {
          res.statusCode = 429;
          res.end(JSON.stringify({ success: false, error: 'Too many status requests.' }));
          return;
        }
        verifyCustomerOrAdminBearer().then((authorized) => {
          if (!authorized) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Authentication required to query payment status.' }));
            return;
          }
          if (!isConfigured) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Razorpay is not configured on the server.' }));
            return;
          }
          const queryIdx = reqUrl.indexOf('?');
          const queryParams = new URLSearchParams(queryIdx >= 0 ? reqUrl.slice(queryIdx + 1) : '');
          const orderId = String(queryParams.get('order_id') || '').trim();
          if (!/^order_[A-Za-z0-9]+$/.test(orderId)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Valid Razorpay order_id is required.' }));
            return;
          }

          const rzpClient = createRazorpayClient();
          Promise.all([
            rzpClient.orders.fetch(orderId),
            rzpClient.orders.fetchPayments(orderId).catch(() => ({ items: [] })),
          ])
            .then(([orderData, paymentsData]: any[]) => {
              const itemsList = Array.isArray(paymentsData?.items) ? paymentsData.items : [];
              const paidPayment =
                itemsList.find((p: any) => ['captured', 'authorized'].includes(String(p?.status || '').toLowerCase())) ||
                itemsList[0] ||
                null;
              const orderStatus = String(orderData?.status || 'unknown').toLowerCase();
              const paid = orderStatus === 'paid' || Boolean(paidPayment && ['captured', 'authorized'].includes(String(paidPayment.status || '').toLowerCase()));
              res.end(
                JSON.stringify({
                  success: true,
                  paid,
                  orderId,
                  orderStatus,
                  paymentId: paidPayment?.id || razorpayVerifiedStatusCache.get(orderId)?.paymentId || null,
                  paymentStatus: paidPayment?.status || razorpayVerifiedStatusCache.get(orderId)?.status || null,
                  paymentMethod: paidPayment?.method || razorpayVerifiedStatusCache.get(orderId)?.method || null,
                  amountPaise: Number(paidPayment?.amount ?? orderData?.amount ?? 0),
                })
              );
            })
            .catch((err: any) => {
              const cached = razorpayVerifiedStatusCache.get(orderId);
              if (cached) {
                res.end(
                  JSON.stringify({
                    success: true,
                    paid: ['captured', 'authorized', 'paid', 'verified'].includes(cached.status),
                    orderId,
                    orderStatus: cached.status,
                    paymentId: cached.paymentId || null,
                    paymentStatus: cached.status,
                    paymentMethod: cached.method || null,
                    amountPaise: cached.amountPaise || 0,
                  })
                );
                return;
              }
              res.statusCode = Number(err?.statusCode) === 401 ? 401 : 502;
              res.end(JSON.stringify({ success: false, error: err?.error?.description || err?.message || 'Failed to fetch Razorpay order status.' }));
            });
        });
        return;
      }

      // 4. Razorpay Webhook receiver (verifies x-razorpay-signature over raw request body)
      if (routePath === '/api/razorpay/webhook' && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        if (!webhookSecret) {
          res.statusCode = 503;
          res.end(JSON.stringify({ success: false, error: 'RAZORPAY_WEBHOOK_SECRET is not configured.' }));
          return;
        }
        let rawBody = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          rawBody += chunk;
          if (rawBody.length > 65_536) tooLarge = true;
        });
        req.on('end', () => {
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
            return;
          }
          const providedSig = String(req.headers['x-razorpay-signature'] || '').trim();
          const computedSig = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
          if (!timingSafeHexEqual(computedSig, providedSig)) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Invalid webhook signature' }));
            return;
          }
          try {
            const eventPayload = JSON.parse(rawBody || '{}');
            const eventName = String(eventPayload.event || 'unknown');
            const paymentEntity = eventPayload?.payload?.payment?.entity;
            const orderEntity = eventPayload?.payload?.order?.entity;
            const orderId = String(paymentEntity?.order_id || orderEntity?.id || '').trim();

            if (orderId && /^order_[A-Za-z0-9]+$/.test(orderId)) {
              if (razorpayVerifiedStatusCache.size > 500) {
                const now = Date.now();
                for (const [oid, entry] of razorpayVerifiedStatusCache.entries()) {
                  if (now - entry.updatedAt > 2 * 60 * 60 * 1000) razorpayVerifiedStatusCache.delete(oid);
                }
              }
              if (eventName === 'order.paid' || eventName === 'payment.captured') {
                razorpayVerifiedStatusCache.set(orderId, {
                  status: 'captured',
                  paymentId: paymentEntity?.id ? String(paymentEntity.id) : undefined,
                  amountPaise: Number(paymentEntity?.amount ?? orderEntity?.amount ?? 0),
                  method: paymentEntity?.method ? String(paymentEntity.method) : undefined,
                  updatedAt: Date.now(),
                });
              } else if (eventName === 'payment.failed') {
                razorpayVerifiedStatusCache.set(orderId, {
                  status: 'failed',
                  paymentId: paymentEntity?.id ? String(paymentEntity.id) : undefined,
                  amountPaise: Number(paymentEntity?.amount ?? 0),
                  updatedAt: Date.now(),
                });
              }
            }

            res.end(JSON.stringify({ received: true, event: eventName }));
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Invalid webhook JSON' }));
          }
        });
        return;
      }
    }

    // =========================================================================
    // MULTI-PROVIDER PAYMENT GATEWAYS CONFIG & UNIFIED SERVER PROXY ROUTES
    // Supports Razorpay, Cashfree, Stripe, PhonePe, PayU (Server-side secrets only)
    // =========================================================================
    if (
      reqUrl === '/api/payment-providers-config' ||
      reqUrl.startsWith('/api/payment-providers-config?')
    ) {
      const providersConfigPath = path.resolve(process.cwd(), '.payment-providers-config.json');
      const allowedProviders = ['razorpay', 'cashfree', 'stripe', 'phonepe', 'payu'] as const;
      const defaultConfig = {
        defaultProvider: 'razorpay',
        providers: {
          razorpay: { enabled: true },
          cashfree: { enabled: false },
          stripe: { enabled: false },
          phonepe: { enabled: false },
          payu: { enabled: false },
        },
      };

      if (req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        try {
          if (fs.existsSync(providersConfigPath)) {
            const data = JSON.parse(fs.readFileSync(providersConfigPath, 'utf-8'));
            res.end(JSON.stringify(data));
            return;
          }
        } catch (e: any) {
          console.error('Error reading payment providers config:', e);
        }
        res.end(JSON.stringify(defaultConfig));
        return;
      }

      if (req.method === 'POST') {
        if (!requireAdminSession(false)) return;
        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 16_384) tooLarge = true;
        });
        req.on('end', async () => {
          res.setHeader('Content-Type', 'application/json');
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
            return;
          }
          try {
            const raw = JSON.parse(body || '{}');
            const providers: Record<string, { enabled: boolean; displayName?: string }> = {};
            for (const pid of allowedProviders) {
              const entry = raw?.providers?.[pid];
              const cleanName =
                typeof entry?.displayName === 'string'
                  ? entry.displayName.trim().slice(0, 48)
                  : undefined;
              providers[pid] = {
                enabled:
                  typeof entry?.enabled === 'boolean'
                    ? entry.enabled
                    : defaultConfig.providers[pid].enabled,
                ...(cleanName ? { displayName: cleanName } : {}),
              };
            }
            const defaultProvider = allowedProviders.includes(raw?.defaultProvider)
              ? raw.defaultProvider
              : 'razorpay';
            const sanitized = {
              defaultProvider,
              providers,
              updatedAt: new Date().toISOString(),
            };
            fs.writeFileSync(providersConfigPath, JSON.stringify(sanitized, null, 2), 'utf-8');
            await persistAdminConfigColumn('payment_providers_config', sanitized);
            res.end(JSON.stringify({ success: true, config: sanitized }));
          } catch (e: any) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: e?.message || 'Invalid JSON body' }));
          }
        });
        return;
      }
    }

    // Authenticated Admin Orders CSV Export / Sync Proxy (/api/sync-google-sheet)
    if (reqUrl === '/api/sync-google-sheet' || reqUrl.startsWith('/api/sync-google-sheet?')) {
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: 'Method not allowed' }));
        return;
      }
      const adminSession = requireAdminSession(true);
      if (!adminSession) return;

      let body = '';
      let tooLarge = false;
      req.on('data', (chunk: any) => {
        body += chunk;
        if (body.length > 32_768) tooLarge = true;
      });
      req.on('end', async () => {
        if (tooLarge) {
          res.statusCode = 413;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
          return;
        }
        try {
          const payload = JSON.parse(body || '{}');
          const mode = String(payload.mode || 'orders_export');
          if (mode !== 'orders_export') {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Use sync-google-sheet Edge Function for sheet sync.' }));
            return;
          }

          const sb = resolveServerSupabase();
          if (!sb.url || !sb.serviceRoleKey) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Server database key not configured.' }));
            return;
          }

          const scopedStoreId =
            adminSession.role === 'store_manager'
              ? adminSession.storeId
              : typeof payload.storeId === 'string' && payload.storeId.trim()
                ? payload.storeId.trim()
                : null;

          const storeFilter = scopedStoreId ? `&store_id=eq.${encodeURIComponent(scopedStoreId)}` : '';
          const orderRes = await fetch(
            `${sb.url}/rest/v1/orders?select=order_number,customer_name,customer_phone,customer_address,items_total,delivery_charge,grand_total,status,utr_number,delivery_partner,tracking_number,created_at&order=created_at.desc${storeFilter}`,
            {
              headers: {
                apikey: sb.serviceRoleKey,
                Authorization: `Bearer ${sb.serviceRoleKey}`,
              },
            }
          );
          if (!orderRes.ok) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Failed to load orders from database.' }));
            return;
          }
          const orders: any[] = await orderRes.json().catch(() => []);
          const csvCell = (val: unknown) => {
            const raw = String(val ?? '');
            const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
            return `"${safe.replace(/"/g, '""')}"`;
          };
          const csvLines = [
            'Order Number,Customer Name,Phone,Address,Items Total,Delivery Charge,Grand Total,Status,Payment Ref,Delivery Partner,Tracking Number,Date',
            ...orders.map((o) =>
              [
                csvCell(o.order_number),
                csvCell(o.customer_name),
                csvCell(o.customer_phone),
                csvCell(o.customer_address),
                Number(o.items_total) || 0,
                Number(o.delivery_charge) || 0,
                Number(o.grand_total) || 0,
                csvCell(o.status),
                csvCell(o.utr_number),
                csvCell(o.delivery_partner),
                csvCell(o.tracking_number),
                csvCell(o.created_at),
              ].join(',')
            ),
          ];
          res.setHeader('Content-Type', 'text/csv; charset=utf-8');
          res.end(csvLines.join('\n'));
        } catch (err: any) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, error: err?.message || 'Export failed' }));
        }
      });
      return;
    }

    if (reqUrl.startsWith('/api/payments/')) {
      const routePath = reqUrl.split('?')[0];
      const fileEnv = safeLoadEnv();
      const getSecret = (k: string) => (process.env[k] || fileEnv[k] || '').trim();

      const maskKey = (val: string) => {
        if (!val) return null;
        if (val.length <= 10) return `${val.slice(0, 4)}••••`;
        return `${val.slice(0, 8)}••••${val.slice(-4)}`;
      };

      const checkPaymentRate = (maxPerWindow: number) => {
        const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
          .split(',')[0]
          .trim();
        const now = Date.now();
        const hits = (razorpayRateMap.get(ip) || []).filter((ts) => now - ts < 60_000);
        if (hits.length >= maxPerWindow) return false;
        hits.push(now);
        razorpayRateMap.set(ip, hits);
        return true;
      };

      const safeReturnUrl = (rawUrl: unknown, fallbackPath = '/checkout') => {
        const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000');
        const proto = String(req.headers['x-forwarded-proto'] || (host.includes('localhost') ? 'http' : 'https'));
        const defaultUrl = `${proto}://${host}${fallbackPath}`;
        if (typeof rawUrl !== 'string' || !rawUrl.trim()) return defaultUrl;
        try {
          const parsed = new URL(rawUrl.trim());
          if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.host === host) {
            return parsed.toString();
          }
        } catch {
          // ignore malformed returnUrl
        }
        return defaultUrl;
      };

      // Resolve server-side credentials (never leaked to frontend)
      const rzpKeyId = getSecret('RAZORPAY_KEY_ID') || getSecret('VITE_RAZORPAY_KEY_ID');
      const rzpKeySecret = getSecret('RAZORPAY_KEY_SECRET');
      const rzpWebhookSecret = getSecret('RAZORPAY_WEBHOOK_SECRET');
      const rzpConfigured = Boolean(rzpKeyId && rzpKeySecret);
      const rzpMode = rzpKeyId.startsWith('rzp_live_')
        ? 'live'
        : rzpKeyId.startsWith('rzp_test_')
          ? 'test'
          : rzpKeyId
            ? 'custom'
            : null;

      const cfAppId = getSecret('CASHFREE_APP_ID');
      const cfSecretKey = getSecret('CASHFREE_SECRET_KEY');
      const cfEnvRaw = getSecret('CASHFREE_ENV').toLowerCase();
      const cfMode: 'production' | 'sandbox' =
        cfEnvRaw === 'production' || cfEnvRaw === 'live' ? 'production' : 'sandbox';
      const cfWebhookSecret = getSecret('CASHFREE_WEBHOOK_SECRET');
      const cfConfigured = Boolean(cfAppId && cfSecretKey);
      const cfBaseUrl =
        cfMode === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';

      const stripePubKey = getSecret('STRIPE_PUBLISHABLE_KEY');
      const stripeSecretKey = getSecret('STRIPE_SECRET_KEY');
      const stripeWebhookSecret = getSecret('STRIPE_WEBHOOK_SECRET');
      const stripeConfigured = Boolean(stripeSecretKey);
      const stripeMode = stripeSecretKey.startsWith('sk_live_')
        ? 'live'
        : stripeSecretKey.startsWith('sk_test_')
          ? 'test'
          : stripeSecretKey
            ? 'custom'
            : null;

      const phonepeMerchantId = getSecret('PHONEPE_MERCHANT_ID');
      const phonepeSaltKey = getSecret('PHONEPE_SALT_KEY');
      const phonepeSaltIndex = getSecret('PHONEPE_SALT_INDEX') || '1';
      const phonepeEnvRaw = getSecret('PHONEPE_ENV').toLowerCase();
      const phonepeMode: 'production' | 'sandbox' =
        phonepeEnvRaw === 'production' || phonepeEnvRaw === 'live' ? 'production' : 'sandbox';
      const phonepeConfigured = Boolean(phonepeMerchantId && phonepeSaltKey);
      const phonepeBaseUrl =
        phonepeMode === 'production'
          ? 'https://api.phonepe.com/apis/hermes'
          : 'https://api-preprod.phonepe.com/apis/pg-sandbox';

      const payuKey = getSecret('PAYU_MERCHANT_KEY');
      const payuSalt = getSecret('PAYU_MERCHANT_SALT');
      const payuEnvRaw = getSecret('PAYU_ENV').toLowerCase();
      const payuMode: 'live' | 'test' =
        payuEnvRaw === 'live' || payuEnvRaw === 'production' ? 'live' : 'test';
      const payuConfigured = Boolean(payuKey && payuSalt);
      const payuActionUrl =
        payuMode === 'live' ? 'https://secure.payu.in/_payment' : 'https://test.payu.in/_payment';
      const payuInfoUrl =
        payuMode === 'live'
          ? 'https://info.payu.in/merchant/postservice?form=2'
          : 'https://test.payu.in/merchant/postservice?form=2';

      // 1. GET /api/payments/providers — non-secret readiness & env checklist for all gateways
      if (routePath === '/api/payments/providers' && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            providers: [
              {
                id: 'razorpay',
                name: 'Razorpay',
                tagline: 'UPI, Cards, NetBanking & Wallets with Standard Modal Checkout',
                supportedMethods: ['UPI & QR', 'Cards', 'NetBanking', 'Wallets'],
                configured: rzpConfigured,
                mode: rzpConfigured ? rzpMode : null,
                keyPreview: maskKey(rzpKeyId),
                publicKey: rzpConfigured ? rzpKeyId : null,
                webhookConfigured: Boolean(rzpWebhookSecret),
                webhookPath: '/api/razorpay/webhook',
                envChecklist: [
                  { key: 'RAZORPAY_KEY_ID', required: true, isSet: Boolean(rzpKeyId), isSecret: false, description: 'Public Razorpay Key ID (rzp_test_... or rzp_live_...)' },
                  { key: 'RAZORPAY_KEY_SECRET', required: true, isSet: Boolean(rzpKeySecret), isSecret: true, description: 'Server-only Razorpay Key Secret' },
                  { key: 'RAZORPAY_WEBHOOK_SECRET', required: false, isSet: Boolean(rzpWebhookSecret), isSecret: true, description: 'Webhook signing secret (optional)' },
                ],
              },
              {
                id: 'cashfree',
                name: 'Cashfree Payments',
                tagline: 'Cashfree PG v2023-08-01 with Drop-in Modal (UPI, Cards, NetBanking)',
                supportedMethods: ['UPI Intent & QR', 'Cards', 'NetBanking', 'PayLater'],
                configured: cfConfigured,
                mode: cfConfigured ? (cfMode === 'production' ? 'live' : 'sandbox') : null,
                keyPreview: maskKey(cfAppId),
                publicKey: null,
                webhookConfigured: Boolean(cfWebhookSecret),
                webhookPath: '/api/payments/webhook/cashfree',
                envChecklist: [
                  { key: 'CASHFREE_APP_ID', required: true, isSet: Boolean(cfAppId), isSecret: false, description: 'Cashfree x-client-id / App ID' },
                  { key: 'CASHFREE_SECRET_KEY', required: true, isSet: Boolean(cfSecretKey), isSecret: true, description: 'Server-only Cashfree x-client-secret' },
                  { key: 'CASHFREE_ENV', required: false, isSet: Boolean(cfEnvRaw), isSecret: false, description: 'sandbox or production (defaults to sandbox)' },
                  { key: 'CASHFREE_WEBHOOK_SECRET', required: false, isSet: Boolean(cfWebhookSecret), isSecret: true, description: 'Webhook signature verification key (optional)' },
                ],
              },
              {
                id: 'stripe',
                name: 'Stripe',
                tagline: 'Global Cards, Apple Pay & Hosted Stripe Checkout Sessions',
                supportedMethods: ['International & Indian Cards', 'Link', 'Wallets'],
                configured: stripeConfigured,
                mode: stripeConfigured ? stripeMode : null,
                keyPreview: maskKey(stripePubKey || stripeSecretKey),
                publicKey: stripeConfigured && stripePubKey ? stripePubKey : null,
                webhookConfigured: Boolean(stripeWebhookSecret),
                webhookPath: '/api/payments/webhook/stripe',
                envChecklist: [
                  { key: 'STRIPE_SECRET_KEY', required: true, isSet: Boolean(stripeSecretKey), isSecret: true, description: 'Server-only Stripe Secret Key (sk_test_... or sk_live_...)' },
                  { key: 'STRIPE_PUBLISHABLE_KEY', required: false, isSet: Boolean(stripePubKey), isSecret: false, description: 'Public Stripe Publishable Key (pk_test_... or pk_live_...)' },
                  { key: 'STRIPE_WEBHOOK_SECRET', required: false, isSet: Boolean(stripeWebhookSecret), isSecret: true, description: 'Stripe Webhook signing secret (whsec_...)' },
                ],
              },
              {
                id: 'phonepe',
                name: 'PhonePe PG',
                tagline: 'Direct PhonePe UPI, Cards & NetBanking with SHA-256 X-VERIFY signing',
                supportedMethods: ['PhonePe UPI', 'UPI Apps', 'Cards', 'NetBanking'],
                configured: phonepeConfigured,
                mode: phonepeConfigured ? (phonepeMode === 'production' ? 'live' : 'sandbox') : null,
                keyPreview: maskKey(phonepeMerchantId),
                publicKey: null,
                webhookConfigured: false,
                webhookPath: '/api/payments/webhook/phonepe',
                envChecklist: [
                  { key: 'PHONEPE_MERCHANT_ID', required: true, isSet: Boolean(phonepeMerchantId), isSecret: false, description: 'PhonePe PG Merchant ID' },
                  { key: 'PHONEPE_SALT_KEY', required: true, isSet: Boolean(phonepeSaltKey), isSecret: true, description: 'Server-only PhonePe Salt Key' },
                  { key: 'PHONEPE_SALT_INDEX', required: false, isSet: Boolean(getSecret('PHONEPE_SALT_INDEX')), isSecret: false, description: 'Salt index (defaults to 1)' },
                  { key: 'PHONEPE_ENV', required: false, isSet: Boolean(phonepeEnvRaw), isSecret: false, description: 'sandbox or production (defaults to sandbox)' },
                ],
              },
              {
                id: 'payu',
                name: 'PayU India',
                tagline: 'PayU Hosted Checkout with Server-Signed SHA-512 Hash Verification',
                supportedMethods: ['UPI', 'Credit/Debit Cards', 'EMI', 'NetBanking'],
                configured: payuConfigured,
                mode: payuConfigured ? payuMode : null,
                keyPreview: maskKey(payuKey),
                publicKey: null,
                webhookConfigured: false,
                webhookPath: '/api/payments/webhook/payu',
                envChecklist: [
                  { key: 'PAYU_MERCHANT_KEY', required: true, isSet: Boolean(payuKey), isSecret: false, description: 'PayU Merchant Key' },
                  { key: 'PAYU_MERCHANT_SALT', required: true, isSet: Boolean(payuSalt), isSecret: true, description: 'Server-only PayU Merchant Salt' },
                  { key: 'PAYU_ENV', required: false, isSet: Boolean(payuEnvRaw), isSecret: false, description: 'test or live (defaults to test)' },
                ],
              },
            ],
          })
        );
        return;
      }

      // 2. POST /api/payments/test-connection — live server-side auth check per provider (Admin only)
      if (routePath === '/api/payments/test-connection' && req.method === 'POST') {
        if (!requireAdminSession(false)) return;
        res.setHeader('Content-Type', 'application/json');
        if (!checkPaymentRate(15)) {
          res.statusCode = 429;
          res.end(JSON.stringify({ success: false, message: 'Too many test requests. Please wait a minute.' }));
          return;
        }
        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 8_192) tooLarge = true;
        });
        req.on('end', async () => {
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, message: 'Payload too large.' }));
            return;
          }
          let provider = 'razorpay';
          try {
            const parsed = JSON.parse(body || '{}');
            provider = String(parsed.provider || 'razorpay').toLowerCase();
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, message: 'Invalid JSON request body.' }));
            return;
          }

          const startedAt = Date.now();

          try {
            if (provider === 'razorpay') {
              if (!rzpConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, provider, configured: false, mode: null, keyPreview: maskKey(rzpKeyId), latencyMs: 0, message: 'Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Settings → Secrets to test Razorpay.' }));
                return;
              }
              const client = new RazorpaySDK({ key_id: rzpKeyId, key_secret: rzpKeySecret });
              await client.orders.all({ count: 1 });
              const latencyMs = Date.now() - startedAt;
              res.end(JSON.stringify({ success: true, provider, configured: true, mode: rzpMode, keyPreview: maskKey(rzpKeyId), latencyMs, message: `Authenticated with Razorpay API (${rzpMode === 'live' ? 'Live' : 'Test'} Mode) in ${latencyMs}ms.` }));
              return;
            }

            if (provider === 'cashfree') {
              if (!cfConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, provider, configured: false, mode: null, keyPreview: maskKey(cfAppId), latencyMs: 0, message: 'Add CASHFREE_APP_ID and CASHFREE_SECRET_KEY in Settings → Secrets to test Cashfree.' }));
                return;
              }
              const cfRes = await fetch(`${cfBaseUrl}/orders/fk_health_check_probe`, {
                method: 'GET',
                headers: {
                  'x-api-version': '2023-08-01',
                  'x-client-id': cfAppId,
                  'x-client-secret': cfSecretKey,
                  Accept: 'application/json',
                },
              });
              const latencyMs = Date.now() - startedAt;
              const cfBody: any = await cfRes.json().catch(() => ({}));
              // Cashfree returns 404 (order not found) when auth credentials are valid; 401/403 when invalid
              if (cfRes.ok || cfRes.status === 404) {
                res.end(JSON.stringify({ success: true, provider, configured: true, mode: cfMode === 'production' ? 'live' : 'sandbox', keyPreview: maskKey(cfAppId), latencyMs, message: `Authenticated with Cashfree PG API (${cfMode}) in ${latencyMs}ms.` }));
              } else {
                res.statusCode = cfRes.status === 401 || cfRes.status === 403 ? 401 : 502;
                res.end(JSON.stringify({ success: false, provider, configured: true, mode: cfMode, keyPreview: maskKey(cfAppId), latencyMs, message: cfBody?.message || `Cashfree API returned HTTP ${cfRes.status}. Verify CASHFREE_APP_ID, CASHFREE_SECRET_KEY, and CASHFREE_ENV.` }));
              }
              return;
            }

            if (provider === 'stripe') {
              if (!stripeConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, provider, configured: false, mode: null, keyPreview: maskKey(stripePubKey), latencyMs: 0, message: 'Add STRIPE_SECRET_KEY in Settings → Secrets to test Stripe.' }));
                return;
              }
              const stRes = await fetch('https://api.stripe.com/v1/account', {
                method: 'GET',
                headers: { Authorization: `Bearer ${stripeSecretKey}` },
              });
              const latencyMs = Date.now() - startedAt;
              const stBody: any = await stRes.json().catch(() => ({}));
              if (stRes.ok) {
                res.end(JSON.stringify({ success: true, provider, configured: true, mode: stripeMode, keyPreview: maskKey(stripePubKey || stripeSecretKey), latencyMs, message: `Authenticated with Stripe API (${stripeMode === 'live' ? 'Live' : 'Test'} Mode) in ${latencyMs}ms.` }));
              } else {
                res.statusCode = stRes.status === 401 ? 401 : 502;
                res.end(JSON.stringify({ success: false, provider, configured: true, mode: stripeMode, keyPreview: maskKey(stripePubKey || stripeSecretKey), latencyMs, message: stBody?.error?.message || `Stripe API returned HTTP ${stRes.status}.` }));
              }
              return;
            }

            if (provider === 'phonepe') {
              if (!phonepeConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, provider, configured: false, mode: null, keyPreview: maskKey(phonepeMerchantId), latencyMs: 0, message: 'Add PHONEPE_MERCHANT_ID and PHONEPE_SALT_KEY in Settings → Secrets to test PhonePe PG.' }));
                return;
              }
              const probePath = `/pg/v1/status/${encodeURIComponent(phonepeMerchantId)}/FKPROBE001`;
              const xVerify = `${crypto.createHash('sha256').update(`${probePath}${phonepeSaltKey}`).digest('hex')}###${phonepeSaltIndex}`;
              const ppRes = await fetch(`${phonepeBaseUrl}${probePath}`, {
                method: 'GET',
                headers: {
                  'X-VERIFY': xVerify,
                  'X-MERCHANT-ID': phonepeMerchantId,
                  Accept: 'application/json',
                },
              });
              const latencyMs = Date.now() - startedAt;
              const ppBody: any = await ppRes.json().catch(() => ({}));
              if (ppRes.status === 401 || ppRes.status === 403 || ppBody?.code === 'UNAUTHORIZED') {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, provider, configured: true, mode: phonepeMode, keyPreview: maskKey(phonepeMerchantId), latencyMs, message: ppBody?.message || 'PhonePe PG rejected the Merchant ID / Salt Key signature.' }));
              } else {
                res.end(JSON.stringify({ success: true, provider, configured: true, mode: phonepeMode === 'production' ? 'live' : 'sandbox', keyPreview: maskKey(phonepeMerchantId), latencyMs, message: `Connected to PhonePe PG API (${phonepeMode}) with verified SHA-256 signing in ${latencyMs}ms.` }));
              }
              return;
            }

            if (provider === 'payu') {
              if (!payuConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, provider, configured: false, mode: null, keyPreview: maskKey(payuKey), latencyMs: 0, message: 'Add PAYU_MERCHANT_KEY and PAYU_MERCHANT_SALT in Settings → Secrets to test PayU.' }));
                return;
              }
              const cmd = 'verify_payment';
              const var1 = 'FK_HEALTH_CHECK';
              const hash = crypto.createHash('sha512').update(`${payuKey}|${cmd}|${var1}|${payuSalt}`).digest('hex');
              const formBody = new URLSearchParams({ key: payuKey, command: cmd, var1, hash });
              const puRes = await fetch(payuInfoUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: formBody.toString(),
              });
              const latencyMs = Date.now() - startedAt;
              const puBody: any = await puRes.json().catch(() => ({}));
              if (puRes.ok && String(puBody?.msg || '').toLowerCase().indexOf('invalid') === -1) {
                res.end(JSON.stringify({ success: true, provider, configured: true, mode: payuMode, keyPreview: maskKey(payuKey), latencyMs, message: `Authenticated with PayU API (${payuMode} mode) in ${latencyMs}ms.` }));
              } else {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, provider, configured: true, mode: payuMode, keyPreview: maskKey(payuKey), latencyMs, message: puBody?.msg || `PayU API returned HTTP ${puRes.status}. Verify PAYU_MERCHANT_KEY and PAYU_MERCHANT_SALT.` }));
              }
              return;
            }

            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, message: `Unsupported payment provider: ${provider}` }));
          } catch (err: any) {
            const latencyMs = Date.now() - startedAt;
            const statusCode = Number(err?.statusCode);
            res.statusCode = statusCode === 401 ? 401 : 502;
            res.end(JSON.stringify({ success: false, provider, configured: true, mode: null, keyPreview: null, latencyMs, message: err?.error?.description || err?.message || `Could not reach ${provider} API from server.` }));
          }
        });
        return;
      }

      // 3. POST /api/payments/create-order — unified server-side order creation across all 5 providers
      if (routePath === '/api/payments/create-order' && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        if (!checkPaymentRate(25)) {
          res.statusCode = 429;
          res.end(JSON.stringify({ success: false, error: 'Too many payment requests. Please wait a moment.' }));
          return;
        }
        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 16_384) tooLarge = true;
        });
        req.on('end', async () => {
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
            return;
          }
          if (!(await verifyCustomerOrAdminBearer())) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Authentication required to create a payment order.' }));
            return;
          }
          let payload: any;
          try {
            payload = JSON.parse(body || '{}');
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON request payload.' }));
            return;
          }

          const provider = String(payload.provider || 'razorpay').toLowerCase();
          const rawAmount = payload.amountPaise !== undefined ? payload.amountPaise : payload.amount;
          const amountPaise = Math.round(Number(rawAmount));
          if (!Number.isFinite(amountPaise) || amountPaise < 100 || amountPaise > 100_000_000) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Invalid payment amount (must be between ₹1 and ₹10,00,000).' }));
            return;
          }
          const receipt = String(payload.receipt || `FK_${Date.now()}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || `FK_${Date.now()}`;
          const customerName = String(payload.customerName || 'Customer').trim().slice(0, 80);
          const customerPhone = String(payload.customerPhone || '9999999999').replace(/\D/g, '').slice(-10) || '9999999999';
          const customerEmail = String(payload.customerEmail || 'customer@farmlykart.local').trim().slice(0, 120);
          const validatedReturnUrl = safeReturnUrl(payload.returnUrl, '/checkout');

          const sanitizedNotes: Record<string, string> = {};
          if (payload.notes && typeof payload.notes === 'object' && !Array.isArray(payload.notes)) {
            for (const [k, v] of Object.entries(payload.notes).slice(0, 10)) {
              const cleanKey = String(k).replace(/[^A-Za-z0-9_]/g, '').slice(0, 32);
              const cleanVal = String(v ?? '').trim().slice(0, 120);
              if (cleanKey && cleanVal) sanitizedNotes[cleanKey] = cleanVal;
            }
          }

          try {
            if (provider === 'razorpay') {
              if (!rzpConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, error: 'Razorpay is not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Settings → Secrets.' }));
                return;
              }
              const client = new RazorpaySDK({ key_id: rzpKeyId, key_secret: rzpKeySecret });
              const rzpData: any = await client.orders.create({
                amount: amountPaise,
                currency: 'INR',
                receipt,
                notes: sanitizedNotes,
              });
              razorpayOrdersCache.set(String(rzpData.id), { amountPaise: Number(rzpData.amount), receipt, createdAt: Date.now() });
              res.end(JSON.stringify({ success: true, provider: 'razorpay', orderId: rzpData.id, order_id: rzpData.id, amountPaise: Number(rzpData.amount), currency: 'INR', keyId: rzpKeyId, mode: rzpMode }));
              return;
            }

            if (provider === 'cashfree') {
              if (!cfConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, error: 'Cashfree is not configured. Add CASHFREE_APP_ID and CASHFREE_SECRET_KEY in Settings → Secrets.' }));
                return;
              }
              const cfOrderId = `CF_${receipt}_${Date.now().toString(36)}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 45);
              const cfRes = await fetch(`${cfBaseUrl}/orders`, {
                method: 'POST',
                headers: {
                  'x-api-version': '2023-08-01',
                  'x-client-id': cfAppId,
                  'x-client-secret': cfSecretKey,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  order_id: cfOrderId,
                  order_amount: Number((amountPaise / 100).toFixed(2)),
                  order_currency: 'INR',
                  customer_details: {
                    customer_id: `cust_${customerPhone}`,
                    customer_name: customerName,
                    customer_phone: customerPhone,
                    customer_email: customerEmail,
                  },
                  order_meta: {
                    return_url: `${validatedReturnUrl}${validatedReturnUrl.includes('?') ? '&' : '?'}payment_provider=cashfree&order_id={order_id}`,
                  },
                  order_note: `FarmlyKart Order ${receipt}`,
                }),
              });
              const cfData: any = await cfRes.json().catch(() => ({}));
              if (!cfRes.ok || !cfData?.payment_session_id) {
                res.statusCode = cfRes.status === 401 ? 401 : 500;
                res.end(JSON.stringify({ success: false, error: cfData?.message || 'Cashfree order creation failed.' }));
                return;
              }
              razorpayOrdersCache.set(cfOrderId, { amountPaise, receipt, createdAt: Date.now() });
              res.end(JSON.stringify({ success: true, provider: 'cashfree', orderId: cfOrderId, paymentSessionId: cfData.payment_session_id, amountPaise, currency: 'INR', mode: cfMode }));
              return;
            }

            if (provider === 'stripe') {
              if (!stripeConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, error: 'Stripe is not configured. Add STRIPE_SECRET_KEY in Settings → Secrets.' }));
                return;
              }
              const sep = validatedReturnUrl.includes('?') ? '&' : '?';
              const params = new URLSearchParams({
                mode: 'payment',
                'payment_method_types[0]': 'card',
                'line_items[0][price_data][currency]': 'inr',
                'line_items[0][price_data][unit_amount]': String(amountPaise),
                'line_items[0][price_data][product_data][name]': `FarmlyKart Order #${receipt}`,
                'line_items[0][quantity]': '1',
                success_url: `${validatedReturnUrl}${sep}payment_provider=stripe&session_id={CHECKOUT_SESSION_ID}`,
                cancel_url: `${validatedReturnUrl}${sep}payment_cancelled=1`,
                client_reference_id: receipt,
              });
              const stRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${stripeSecretKey}`,
                  'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: params.toString(),
              });
              const stData: any = await stRes.json().catch(() => ({}));
              if (!stRes.ok || !stData?.id || !stData?.url) {
                res.statusCode = stRes.status === 401 ? 401 : 500;
                res.end(JSON.stringify({ success: false, error: stData?.error?.message || 'Stripe checkout session creation failed.' }));
                return;
              }
              razorpayOrdersCache.set(String(stData.id), { amountPaise, receipt, createdAt: Date.now() });
              res.end(JSON.stringify({ success: true, provider: 'stripe', orderId: stData.id, checkoutUrl: stData.url, amountPaise, currency: 'INR', mode: stripeMode }));
              return;
            }

            if (provider === 'phonepe') {
              if (!phonepeConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, error: 'PhonePe PG is not configured. Add PHONEPE_MERCHANT_ID and PHONEPE_SALT_KEY in Settings → Secrets.' }));
                return;
              }
              const merchantTxId = `PP${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(0, 35);
              const sep = validatedReturnUrl.includes('?') ? '&' : '?';
              const payPayload = {
                merchantId: phonepeMerchantId,
                merchantTransactionId: merchantTxId,
                merchantUserId: `U${customerPhone}`,
                amount: amountPaise,
                redirectUrl: `${validatedReturnUrl}${sep}payment_provider=phonepe&merchant_tx_id=${merchantTxId}`,
                redirectMode: 'REDIRECT',
                callbackUrl: `${validatedReturnUrl}${sep}payment_provider=phonepe&merchant_tx_id=${merchantTxId}`,
                mobileNumber: customerPhone,
                paymentInstrument: { type: 'PAY_PAGE' },
              };
              const base64Body = Buffer.from(JSON.stringify(payPayload)).toString('base64');
              const xVerify = `${crypto.createHash('sha256').update(`${base64Body}/pg/v1/pay${phonepeSaltKey}`).digest('hex')}###${phonepeSaltIndex}`;
              const ppRes = await fetch(`${phonepeBaseUrl}/pg/v1/pay`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-VERIFY': xVerify,
                },
                body: JSON.stringify({ request: base64Body }),
              });
              const ppData: any = await ppRes.json().catch(() => ({}));
              const redirectUrl = ppData?.data?.instrumentResponse?.redirectInfo?.url;
              if (!ppRes.ok || !ppData?.success || !redirectUrl) {
                res.statusCode = ppRes.status === 401 ? 401 : 500;
                res.end(JSON.stringify({ success: false, error: ppData?.message || 'PhonePe payment initiation failed.' }));
                return;
              }
              razorpayOrdersCache.set(merchantTxId, { amountPaise, receipt, createdAt: Date.now() });
              res.end(JSON.stringify({ success: true, provider: 'phonepe', orderId: merchantTxId, checkoutUrl: redirectUrl, amountPaise, currency: 'INR', mode: phonepeMode }));
              return;
            }

            if (provider === 'payu') {
              if (!payuConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, error: 'PayU is not configured. Add PAYU_MERCHANT_KEY and PAYU_MERCHANT_SALT in Settings → Secrets.' }));
                return;
              }
              const txnid = `PU${Date.now()}`.slice(0, 25);
              const amountStr = (amountPaise / 100).toFixed(2);
              const productinfo = `FarmlyKart_${receipt}`.slice(0, 60);
              const firstname = customerName.replace(/[^A-Za-z0-9 ]/g, '').slice(0, 40) || 'Customer';
              const hashInput = `${payuKey}|${txnid}|${amountStr}|${productinfo}|${firstname}|${customerEmail}|||||||||||${payuSalt}`;
              const hash = crypto.createHash('sha512').update(hashInput).digest('hex');
              const sep = validatedReturnUrl.includes('?') ? '&' : '?';
              razorpayOrdersCache.set(txnid, { amountPaise, receipt, createdAt: Date.now() });
              res.end(
                JSON.stringify({
                  success: true,
                  provider: 'payu',
                  orderId: txnid,
                  payuActionUrl,
                  payuFields: {
                    key: payuKey,
                    txnid,
                    amount: amountStr,
                    productinfo,
                    firstname,
                    email: customerEmail,
                    phone: customerPhone,
                    surl: `${validatedReturnUrl}${sep}payment_provider=payu&txnid=${txnid}`,
                    furl: `${validatedReturnUrl}${sep}payment_cancelled=1`,
                    hash,
                  },
                  amountPaise,
                  currency: 'INR',
                  mode: payuMode,
                })
              );
              return;
            }

            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: `Unsupported payment provider: ${provider}` }));
          } catch (err: any) {
            const statusCode = Number(err?.statusCode);
            res.statusCode = statusCode === 401 ? 401 : 500;
            res.end(JSON.stringify({ success: false, error: err?.error?.description || err?.message || 'Payment order creation failed.' }));
          }
        });
        return;
      }

      // 4. POST /api/payments/verify — unified server-side verification across all 5 providers
      if (routePath === '/api/payments/verify' && req.method === 'POST') {
        res.setHeader('Content-Type', 'application/json');
        if (!checkPaymentRate(30)) {
          res.statusCode = 429;
          res.end(JSON.stringify({ success: false, verified: false, error: 'Too many verification attempts.' }));
          return;
        }
        let body = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          body += chunk;
          if (body.length > 16_384) tooLarge = true;
        });
        req.on('end', async () => {
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, verified: false, error: 'Payload too large' }));
            return;
          }
          if (!(await verifyCustomerOrAdminBearer())) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, verified: false, error: 'Authentication required to verify payment.' }));
            return;
          }
          let payload: any;
          try {
            payload = JSON.parse(body || '{}');
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, verified: false, error: 'Invalid JSON request payload.' }));
            return;
          }

          const provider = String(payload.provider || 'razorpay').toLowerCase();
          const expectedAmountPaise =
            payload.expectedAmountPaise !== undefined ? Math.round(Number(payload.expectedAmountPaise)) : null;

          try {
            if (provider === 'cashfree') {
              if (!cfConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Cashfree is not configured on server.' }));
                return;
              }
              const orderId = String(payload.orderId || '').trim();
              if (!/^[A-Za-z0-9_-]{4,50}$/.test(orderId)) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Invalid Cashfree order ID.' }));
                return;
              }
              const cfRes = await fetch(`${cfBaseUrl}/orders/${encodeURIComponent(orderId)}/payments`, {
                method: 'GET',
                headers: {
                  'x-api-version': '2023-08-01',
                  'x-client-id': cfAppId,
                  'x-client-secret': cfSecretKey,
                  Accept: 'application/json',
                },
              });
              const payments: any = await cfRes.json().catch(() => []);
              const paidEntry = Array.isArray(payments)
                ? payments.find((p: any) => String(p?.payment_status || '').toUpperCase() === 'SUCCESS')
                : null;
              if (!cfRes.ok || !paidEntry) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Cashfree payment has not been completed yet.' }));
                return;
              }
              const paidPaise = Math.round(Number(paidEntry.payment_amount || 0) * 100);
              if (expectedAmountPaise && paidPaise && paidPaise !== expectedAmountPaise) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Cashfree paid amount does not match order total.' }));
                return;
              }
              razorpayOrdersCache.delete(orderId);
              res.end(JSON.stringify({ success: true, verified: true, provider: 'cashfree', orderId, paymentId: String(paidEntry.cf_payment_id || orderId), paymentMethod: 'cashfree', amountPaise: paidPaise }));
              return;
            }

            if (provider === 'stripe') {
              if (!stripeConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Stripe is not configured on server.' }));
                return;
              }
              const sessionId = String(payload.sessionId || payload.orderId || '').trim();
              if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Invalid Stripe session ID.' }));
                return;
              }
              const stRes = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
                method: 'GET',
                headers: { Authorization: `Bearer ${stripeSecretKey}` },
              });
              const stData: any = await stRes.json().catch(() => ({}));
              if (!stRes.ok || stData?.payment_status !== 'paid') {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Stripe payment is not marked as paid.' }));
                return;
              }
              const paidPaise = Number(stData.amount_total || 0);
              if (expectedAmountPaise && paidPaise && paidPaise !== expectedAmountPaise) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Stripe paid amount does not match order total.' }));
                return;
              }
              razorpayOrdersCache.delete(sessionId);
              res.end(JSON.stringify({ success: true, verified: true, provider: 'stripe', orderId: sessionId, paymentId: String(stData.payment_intent || sessionId), paymentMethod: 'stripe', amountPaise: paidPaise }));
              return;
            }

            if (provider === 'phonepe') {
              if (!phonepeConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PhonePe PG is not configured on server.' }));
                return;
              }
              const txId = String(payload.merchantTransactionId || payload.orderId || '').trim();
              if (!/^[A-Za-z0-9_-]{4,40}$/.test(txId)) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Invalid PhonePe transaction ID.' }));
                return;
              }
              const statusPath = `/pg/v1/status/${encodeURIComponent(phonepeMerchantId)}/${encodeURIComponent(txId)}`;
              const xVerify = `${crypto.createHash('sha256').update(`${statusPath}${phonepeSaltKey}`).digest('hex')}###${phonepeSaltIndex}`;
              const ppRes = await fetch(`${phonepeBaseUrl}${statusPath}`, {
                method: 'GET',
                headers: { 'X-VERIFY': xVerify, 'X-MERCHANT-ID': phonepeMerchantId, Accept: 'application/json' },
              });
              const ppData: any = await ppRes.json().catch(() => ({}));
              if (!ppRes.ok || !ppData?.success || ppData?.code !== 'PAYMENT_SUCCESS') {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: ppData?.message || 'PhonePe payment is not completed.' }));
                return;
              }
              const paidPaise = Number(ppData?.data?.amount || 0);
              if (expectedAmountPaise && paidPaise && paidPaise !== expectedAmountPaise) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PhonePe paid amount does not match order total.' }));
                return;
              }
              razorpayOrdersCache.delete(txId);
              res.end(JSON.stringify({ success: true, verified: true, provider: 'phonepe', orderId: txId, paymentId: String(ppData?.data?.transactionId || txId), paymentMethod: 'phonepe', amountPaise: paidPaise }));
              return;
            }

            if (provider === 'payu') {
              if (!payuConfigured) {
                res.statusCode = 401;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PayU is not configured on server.' }));
                return;
              }
              const txnid = String(payload.orderId || '').trim();
              if (!/^[A-Za-z0-9_-]{4,40}$/.test(txnid)) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Invalid PayU transaction ID.' }));
                return;
              }
              const cmd = 'verify_payment';
              const hash = crypto.createHash('sha512').update(`${payuKey}|${cmd}|${txnid}|${payuSalt}`).digest('hex');
              const formBody = new URLSearchParams({ key: payuKey, command: cmd, var1: txnid, hash });
              const puRes = await fetch(payuInfoUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: formBody.toString(),
              });
              const puData: any = await puRes.json().catch(() => ({}));
              const txDetails = puData?.transaction_details?.[txnid];
              if (!puRes.ok || String(txDetails?.status || '').toLowerCase() !== 'success') {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PayU payment could not be verified as successful.' }));
                return;
              }
              const paidPaise = Math.round(Number(txDetails?.amt || 0) * 100);
              if (expectedAmountPaise && paidPaise && paidPaise !== expectedAmountPaise) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PayU paid amount does not match order total.' }));
                return;
              }
              razorpayOrdersCache.delete(txnid);
              res.end(JSON.stringify({ success: true, verified: true, provider: 'payu', orderId: txnid, paymentId: String(txDetails?.mihpayid || txnid), paymentMethod: 'payu', amountPaise: paidPaise }));
              return;
            }

            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, verified: false, error: `Unsupported provider verification: ${provider}` }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, verified: false, error: err?.message || 'Payment verification failed.' }));
          }
        });
        return;
      }

      // 5. Webhook Receivers for Cashfree & Stripe (HMAC-SHA256 verified)
      if (
        (routePath === '/api/payments/webhook/cashfree' || routePath === '/api/payments/webhook/stripe') &&
        req.method === 'POST'
      ) {
        res.setHeader('Content-Type', 'application/json');
        let rawBody = '';
        let tooLarge = false;
        req.on('data', (chunk: any) => {
          rawBody += chunk;
          if (rawBody.length > 65_536) tooLarge = true;
        });
        req.on('end', () => {
          if (tooLarge) {
            res.statusCode = 413;
            res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
            return;
          }
          if (routePath === '/api/payments/webhook/cashfree') {
            if (!cfWebhookSecret) {
              res.statusCode = 503;
              res.end(JSON.stringify({ success: false, error: 'CASHFREE_WEBHOOK_SECRET is not configured.' }));
              return;
            }
            const timestamp = String(req.headers['x-webhook-timestamp'] || '');
            const sig = String(req.headers['x-webhook-signature'] || '');
            const computed = crypto.createHmac('sha256', cfWebhookSecret).update(`${timestamp}${rawBody}`).digest('base64');
            const a = Buffer.from(computed);
            const b = Buffer.from(sig);
            if (!sig || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
              res.statusCode = 401;
              res.end(JSON.stringify({ success: false, error: 'Invalid Cashfree webhook signature' }));
              return;
            }
            res.end(JSON.stringify({ received: true, provider: 'cashfree' }));
            return;
          }

          if (routePath === '/api/payments/webhook/stripe') {
            if (!stripeWebhookSecret) {
              res.statusCode = 503;
              res.end(JSON.stringify({ success: false, error: 'STRIPE_WEBHOOK_SECRET is not configured.' }));
              return;
            }
            const sigHeader = String(req.headers['stripe-signature'] || '');
            const parts = Object.fromEntries(sigHeader.split(',').map((p) => p.split('=')));
            if (!parts.t || !parts.v1) {
              res.statusCode = 401;
              res.end(JSON.stringify({ success: false, error: 'Missing Stripe signature header' }));
              return;
            }
            const computed = crypto.createHmac('sha256', stripeWebhookSecret).update(`${parts.t}.${rawBody}`).digest('hex');
            const a = Buffer.from(computed, 'utf8');
            const b = Buffer.from(parts.v1, 'utf8');
            if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
              res.statusCode = 401;
              res.end(JSON.stringify({ success: false, error: 'Invalid Stripe webhook signature' }));
              return;
            }
            res.end(JSON.stringify({ received: true, provider: 'stripe' }));
            return;
          }
        });
        return;
      }
    }

    // =========================================================================
    // AUTHENTICATED CHECKOUT PAYMENT FUNCTION (/api/checkout-payment)
    // Mirrors supabase/functions/checkout-payment so checkout works with customer
    // sign-in and server-side order creation without direct browser order writes.
    // =========================================================================
    if (reqUrl === '/api/checkout-payment' || reqUrl.startsWith('/api/checkout-payment?')) {
      res.setHeader('Content-Type', 'application/json');
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end(JSON.stringify({ success: false, error: 'Method not allowed' }));
        return;
      }

      const clientIp =
        String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local')
          .split(',')[0]
          .trim() || 'local';
      const nowMs = Date.now();
      const recentHits = (checkoutPaymentRateMap.get(clientIp) || []).filter((t) => nowMs - t < 60_000);
      if (recentHits.length >= 40) {
        res.statusCode = 429;
        res.end(JSON.stringify({ success: false, error: 'Too many checkout requests. Please wait a moment.' }));
        return;
      }
      recentHits.push(nowMs);
      checkoutPaymentRateMap.set(clientIp, recentHits);

      const fileEnv = safeLoadEnv();
      const getEnv = (key: string) => (process.env[key] || fileEnv[key] || '').trim();
      const fileCfg = readConfig();

      const decodeJwtPayload = (rawToken: string): Record<string, any> | null => {
        try {
          const parts = rawToken.trim().split('.');
          if (parts.length !== 3) return null;
          return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        } catch {
          return null;
        }
      };

      const resolveNormalizedSupabaseUrl = (rawUrl: string, rawKey: string): string => {
        const trimmed = rawUrl.trim().replace(/\/+$/, '');
        const payload = decodeJwtPayload(rawKey);
        const jwtRef =
          payload &&
          payload.iss === 'supabase' &&
          typeof payload.ref === 'string' &&
          /^[a-z0-9]{15,30}$/i.test(payload.ref)
            ? payload.ref.toLowerCase()
            : null;
        if (!trimmed) return jwtRef ? `https://${jwtRef}.supabase.co` : '';
        try {
          const parsed = new URL(trimmed);
          const host = parsed.hostname.toLowerCase();
          const supabaseMatches = host.match(/\.supabase\./g) || [];
          const hasMalformed =
            supabaseMatches.length > 1 ||
            (host.includes('.supabase.') && !/^[a-z0-9-]+\.supabase\.(co|in|red)$/.test(host));
          if (hasMalformed) {
            if (jwtRef && host.startsWith(jwtRef)) return `https://${jwtRef}.supabase.co`;
            const m = host.match(/^([a-z0-9]{15,30})\.supabase\./);
            if (m?.[1]) return `https://${m[1]}.supabase.co`;
          }
          return `${parsed.protocol}//${parsed.host}`;
        } catch {
          return jwtRef ? `https://${jwtRef}.supabase.co` : '';
        }
      };

      const rawAnonKey =
        fileCfg?.anonKey || getEnv('VITE_SUPABASE_ANON_KEY') || getEnv('SUPABASE_ANON_KEY');
      const rawSupaUrl =
        fileCfg?.url || getEnv('VITE_SUPABASE_URL') || getEnv('SUPABASE_URL');
      const supabaseUrl = resolveNormalizedSupabaseUrl(rawSupaUrl, rawAnonKey);
      const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
      const tokenSecret = getEnv('PAYMENT_SESSION_SECRET') || serviceRoleKey || ephemeralCheckoutSecret;

      if (!supabaseUrl || !rawAnonKey) {
        res.statusCode = 500;
        res.end(JSON.stringify({ success: false, error: 'Supabase is not configured on the server.' }));
        return;
      }

      const authHeader = String(req.headers.authorization || '');
      const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
      const accessToken = bearerMatch?.[1]?.trim() || '';
      if (!accessToken || accessToken === rawAnonKey) {
        res.statusCode = 401;
        res.end(JSON.stringify({ success: false, error: 'Please sign in to complete checkout.' }));
        return;
      }

      let rawBody = '';
      let tooLarge = false;
      req.on('data', (chunk: any) => {
        rawBody += chunk;
        if (rawBody.length > 65_536) tooLarge = true;
      });
      req.on('end', async () => {
        if (tooLarge) {
          res.statusCode = 413;
          res.end(JSON.stringify({ success: false, error: 'Payload too large' }));
          return;
        }

        try {
          // 1. Authenticate customer via Google (Firebase ID token) OR Supabase Auth JWT
          const requestedAuthProvider = String(req.headers['x-auth-provider'] || '').trim().toLowerCase();

          let authIdentity = '';
          let supabaseUserId: string | null = null;
          let externalUserId: string | null = null;
          let authUserEmail = '';
          let verifiedAuthProvider: 'google' | 'supabase' = 'supabase';

          const tryVerifyFirebaseGoogleToken = async (): Promise<boolean> => {
            let fbApiKey = getEnv('FIREBASE_WEB_API_KEY');
            let fbProjectId = getEnv('FIREBASE_PROJECT_ID');
            if (!fbApiKey || !fbProjectId) {
              try {
                const fbCfgPath = fileURLToPath(new URL('./firebase-applet-config.json', import.meta.url));
                if (fs.existsSync(fbCfgPath)) {
                  const parsedFb = JSON.parse(fs.readFileSync(fbCfgPath, 'utf-8'));
                  if (!fbApiKey && typeof parsedFb?.apiKey === 'string') fbApiKey = parsedFb.apiKey.trim();
                  if (!fbProjectId && typeof parsedFb?.projectId === 'string') fbProjectId = parsedFb.projectId.trim();
                }
              } catch {
                // ignore
              }
            }
            if (!fbApiKey || !fbProjectId) return false;

            const decoded = decodeJwtPayload(accessToken);
            if (
              !decoded ||
              decoded.aud !== fbProjectId ||
              decoded.iss !== `https://securetoken.google.com/${fbProjectId}`
            ) {
              return false;
            }

            const lookupRes = await fetch(
              `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbApiKey)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken: accessToken }),
              }
            );
            if (!lookupRes.ok) return false;
            const lookupData: any = await lookupRes.json().catch(() => null);
            const fbAccount = Array.isArray(lookupData?.users) ? lookupData.users[0] : null;
            if (!fbAccount?.localId || !fbAccount?.email) return false;

            authIdentity = `firebase:${String(fbAccount.localId)}`;
            supabaseUserId = null;
            externalUserId = String(fbAccount.localId);
            authUserEmail = String(fbAccount.email).trim().toLowerCase();
            verifiedAuthProvider = 'google';
            return true;
          };

          const tryVerifySupabaseJwt = async (): Promise<boolean> => {
            const authUserRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
              method: 'GET',
              headers: {
                apikey: rawAnonKey,
                Authorization: `Bearer ${accessToken}`,
              },
            });
            if (!authUserRes.ok) return false;
            const authUser: any = await authUserRes.json().catch(() => null);
            if (!authUser?.id) return false;

            authIdentity = `supabase:${String(authUser.id)}`;
            supabaseUserId = String(authUser.id);
            externalUserId = null;
            authUserEmail = String(authUser.email || '').trim().toLowerCase();
            verifiedAuthProvider = 'supabase';
            return true;
          };

          const authenticated =
            requestedAuthProvider === 'firebase'
              ? (await tryVerifyFirebaseGoogleToken()) || (await tryVerifySupabaseJwt())
              : (await tryVerifySupabaseJwt()) || (await tryVerifyFirebaseGoogleToken());

          if (!authenticated || !authIdentity) {
            res.statusCode = 401;
            res.end(
              JSON.stringify({
                success: false,
                error: 'Invalid or expired customer sign-in session. Please sign in again.',
              })
            );
            return;
          }

          const authUserId = authIdentity;
          const postgrestBearer =
            serviceRoleKey || (verifiedAuthProvider === 'supabase' ? accessToken : rawAnonKey);

          const dbHeaders = (preferReturn = false): Record<string, string> => ({
            apikey: serviceRoleKey || rawAnonKey,
            Authorization: `Bearer ${postgrestBearer}`,
            'Content-Type': 'application/json',
            ...(preferReturn ? { Prefer: 'return=representation' } : {}),
          });

          const resilientRestInsert = async (table: string, payload: Record<string, unknown>) => {
            const working: Record<string, unknown> = { ...payload };
            for (let attempt = 0; attempt < 12; attempt++) {
              const r = await fetch(`${supabaseUrl}/rest/v1/${encodeURIComponent(table)}`, {
                method: 'POST',
                headers: dbHeaders(true),
                body: JSON.stringify(working),
              });
              const data: any = await r.json().catch(() => null);
              if (r.ok) {
                const row = Array.isArray(data) ? data[0] : data;
                return { data: row || null, error: null };
              }
              const errMsg = String(data?.message || data?.hint || '');
              if (data?.code === 'PGRST204' || errMsg.includes('schema cache')) {
                const m = errMsg.match(/Could not find the '([^']+)' column/i);
                if (m?.[1] && m[1] in working) {
                  delete working[m[1]];
                  continue;
                }
              }
              return { data: null, error: data || { message: `Insert failed (${r.status})` } };
            }
            return { data: null, error: { message: 'Max schema adaptation retries exceeded' } };
          };

          const signToken = (payload: Record<string, unknown>): string => {
            const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
            const sig = crypto.createHmac('sha256', tokenSecret).update(encoded).digest('hex');
            return `${encoded}.${sig}`;
          };

          const verifyToken = (token: string): Record<string, any> | null => {
            const parts = String(token || '').split('.');
            if (parts.length !== 2) return null;
            const [encoded, sig] = parts;
            if (!encoded || !sig || !/^[a-f0-9]{64}$/i.test(sig)) return null;
            const expected = crypto.createHmac('sha256', tokenSecret).update(encoded).digest('hex');
            const a = Buffer.from(expected, 'hex');
            const b = Buffer.from(sig, 'hex');
            if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
            try {
              const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
              if (!parsed || parsed.v !== 1 || !parsed.exp || Date.now() > Number(parsed.exp)) return null;
              return parsed;
            } catch {
              return null;
            }
          };

          const roundMoney = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

          const payload = JSON.parse(rawBody || '{}');
          const action = String(payload.action || '').trim().toLowerCase();

          // Gateway credentials (server-side only)
          const rzpKeyId = getEnv('RAZORPAY_KEY_ID') || getEnv('VITE_RAZORPAY_KEY_ID');
          const rzpKeySecret = getEnv('RAZORPAY_KEY_SECRET');
          const cfAppId = getEnv('CASHFREE_APP_ID');
          const cfSecretKey = getEnv('CASHFREE_SECRET_KEY');
          const cfEnv = (getEnv('CASHFREE_ENV') || 'sandbox').toLowerCase();
          const cfBaseUrl =
            cfEnv === 'production' || cfEnv === 'live'
              ? 'https://api.cashfree.com/pg'
              : 'https://sandbox.cashfree.com/pg';
          const stripeSecretKey = getEnv('STRIPE_SECRET_KEY');
          const phonepeMerchantId = getEnv('PHONEPE_MERCHANT_ID');
          const phonepeSaltKey = getEnv('PHONEPE_SALT_KEY');
          const phonepeSaltIndex = getEnv('PHONEPE_SALT_INDEX') || '1';
          const phonepeEnv = (getEnv('PHONEPE_ENV') || 'sandbox').toLowerCase();
          const phonepeBaseUrl =
            phonepeEnv === 'production' || phonepeEnv === 'live'
              ? 'https://api.phonepe.com/apis/hermes'
              : 'https://api-preprod.phonepe.com/apis/pg-sandbox';
          const payuKey = getEnv('PAYU_MERCHANT_KEY');
          const payuSalt = getEnv('PAYU_MERCHANT_SALT');
          const payuEnv = (getEnv('PAYU_ENV') || 'test').toLowerCase();
          const payuActionUrl =
            payuEnv === 'production' || payuEnv === 'live'
              ? 'https://secure.payu.in/_payment'
              : 'https://test.payu.in/_payment';
          const payuInfoUrl =
            payuEnv === 'production' || payuEnv === 'live'
              ? 'https://info.payu.in/merchant/postservice?form=2'
              : 'https://test.payu.in/merchant/postservice?form=2';

          // ACTION 1: INITIATE
          if (action === 'initiate') {
            const provider = String(payload.provider || 'razorpay').trim().toLowerCase();
            if (!['razorpay', 'cashfree', 'stripe', 'phonepe', 'payu'].includes(provider)) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: `Unsupported payment provider: ${provider}` }));
              return;
            }

            const storeId = String(payload.storeId || '').trim();
            const rawItems = Array.isArray(payload.items) ? payload.items : [];
            const rawDelivery = payload.delivery && typeof payload.delivery === 'object' ? payload.delivery : {};

            const delivery = {
              name: String(rawDelivery.name || '').trim().slice(0, 120),
              phone: String(rawDelivery.phone || '').replace(/[^\d+\s-]/g, '').trim().slice(0, 20),
              email: String(rawDelivery.email || authUserEmail).trim().slice(0, 160),
              address: String(rawDelivery.address || '').trim().slice(0, 400),
              pincode: String(rawDelivery.pincode || '').replace(/[^\d]/g, '').slice(0, 10),
              notes: String(rawDelivery.notes || '').trim().slice(0, 300),
            };

            if (!storeId) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'A valid store must be selected.' }));
              return;
            }
            if (!delivery.name || !delivery.phone || !delivery.address) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Name, phone number, and delivery address are required.' }));
              return;
            }
            if (rawItems.length === 0 || rawItems.length > 50) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Cart must contain between 1 and 50 items.' }));
              return;
            }

            const reqItems: Array<{ productId: string; quantity: number }> = [];
            for (const item of rawItems) {
              const productId = String(item?.productId || '').trim();
              const qty = Math.floor(Number(item?.quantity || 0));
              if (!productId || !Number.isFinite(qty) || qty < 1 || qty > 100) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, error: 'Invalid cart item or quantity.' }));
                return;
              }
              reqItems.push({ productId, quantity: qty });
            }

            // Fetch authoritative store & product records from Supabase
            const storeRes = await fetch(
              `${supabaseUrl}/rest/v1/stores?id=eq.${encodeURIComponent(storeId)}&select=*&limit=1`,
              { headers: dbHeaders() }
            );
            const storeList: any[] = storeRes.ok ? await storeRes.json().catch(() => []) : [];
            const store = storeList[0];
            if (!store) {
              res.statusCode = 404;
              res.end(JSON.stringify({ success: false, error: 'Selected store could not be found.' }));
              return;
            }

            const prodRes = await fetch(
              `${supabaseUrl}/rest/v1/products?store_id=eq.${encodeURIComponent(storeId)}&select=id,store_id,name,unit,price,is_active,stock`,
              { headers: dbHeaders() }
            );
            const prodList: any[] = prodRes.ok ? await prodRes.json().catch(() => []) : [];
            const dbProducts = new Map<string, any>();
            for (const p of prodList) dbProducts.set(String(p.id), p);

            const resolvedItems: Array<{
              productId: string;
              productName: string;
              unit: string;
              price: number;
              quantity: number;
              lineTotal: number;
            }> = [];
            let itemsTotal = 0;
            for (const ri of reqItems) {
              const prod = dbProducts.get(ri.productId);
              if (!prod || prod.is_active === false) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, error: 'One or more cart items are no longer available.' }));
                return;
              }
              const unitPrice = roundMoney(Number(prod.price || 0));
              const lineTotal = roundMoney(unitPrice * ri.quantity);
              itemsTotal = roundMoney(itemsTotal + lineTotal);
              resolvedItems.push({
                productId: String(prod.id),
                productName: String(prod.name || 'Item'),
                unit: String(prod.unit || 'unit'),
                price: unitPrice,
                quantity: ri.quantity,
                lineTotal,
              });
            }

            const minOrder = Number(store.min_order_value || 0);
            if (minOrder > 0 && itemsTotal < minOrder) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: `Minimum order value for this store is ₹${minOrder}.` }));
              return;
            }

            // Read authoritative checkout fee config (local file + Supabase admin_config, picking newest)
            let feesCfg: Record<string, any> = {};
            try {
              const feesFile = path.resolve(process.cwd(), '.checkout-fees-config.json');
              if (fs.existsSync(feesFile)) {
                feesCfg = JSON.parse(fs.readFileSync(feesFile, 'utf-8')) || {};
              }
            } catch {
              // ignore
            }
            try {
              const acRes = await fetch(
                `${supabaseUrl}/rest/v1/admin_config?id=eq.1&select=checkout_fees_config,updated_at&limit=1`,
                { headers: dbHeaders() }
              );
              const acList: any[] = acRes.ok ? await acRes.json().catch(() => []) : [];
              const dbFees = acList[0]?.checkout_fees_config;
              if (dbFees && typeof dbFees === 'object') {
                const fileTs = feesCfg.updatedAt ? Date.parse(String(feesCfg.updatedAt)) : 0;
                const dbTs = dbFees.updatedAt
                  ? Date.parse(String(dbFees.updatedAt))
                  : acList[0]?.updated_at
                    ? Date.parse(String(acList[0].updated_at))
                    : 0;
                if (dbTs >= fileTs) feesCfg = dbFees;
              }
            } catch {
              // ignore
            }

            const storeDeliveryCharge = Number(store.delivery_charge ?? 25);
            const storeFreeAbove = Number(store.free_delivery_above ?? 500);
            let storeDeliveryFee = storeFreeAbove > 0 && itemsTotal >= storeFreeAbove ? 0 : roundMoney(storeDeliveryCharge);
            let storeDeliveryLabel =
              storeDeliveryFee === 0
                ? `Free Delivery (Orders ₹${storeFreeAbove}+)`
                : `Store Delivery (₹${storeDeliveryFee})`;
            let storeAmountNeeded =
              storeFreeAbove > 0 && itemsTotal < storeFreeAbove ? Math.max(0, roundMoney(storeFreeAbove - itemsTotal)) : 0;

            if (Array.isArray(store.cart_delivery_tiers) && store.cart_delivery_tiers.length > 0) {
              const sorted = [...store.cart_delivery_tiers].sort(
                (a: any, b: any) => Number(a.min_cart_value || 0) - Number(b.min_cart_value || 0)
              );
              const matched = sorted.find(
                (t: any) => itemsTotal >= Number(t.min_cart_value || 0) && itemsTotal <= Number(t.max_cart_value || 999999)
              );
              if (matched) {
                storeDeliveryFee = Math.max(0, roundMoney(Number(matched.delivery_charge || 0)));
                storeDeliveryLabel =
                  matched.label || (storeDeliveryFee === 0 ? 'Free Delivery' : `Delivery (₹${storeDeliveryFee})`);
              }
              const freeTier = sorted.find((t: any) => Number(t.delivery_charge || 0) === 0);
              if (freeTier) {
                storeAmountNeeded = Math.max(0, roundMoney(Number(freeTier.min_cart_value || 0) - itemsTotal));
              }
            }

            const includeDeliveryCost = feesCfg.includeDeliveryCost !== false;
            const deliveryCostMode = feesCfg.deliveryCostMode === 'platform_flat' ? 'platform_flat' : 'store_rules';
            const platformDeliveryFee = Math.max(0, roundMoney(Number(feesCfg.platformDeliveryFee ?? 25)));
            const platformFreeAbove = Math.max(0, roundMoney(Number(feesCfg.platformFreeDeliveryAbove ?? 500)));

            let deliveryFee = 0;
            let deliveryLabel = storeDeliveryLabel;
            let amountNeededForFreeDelivery = storeAmountNeeded;
            if (includeDeliveryCost) {
              if (deliveryCostMode === 'platform_flat') {
                const qualifies = platformFreeAbove > 0 && itemsTotal >= platformFreeAbove;
                deliveryFee = qualifies ? 0 : platformDeliveryFee;
                deliveryLabel = qualifies
                  ? `Free delivery on orders ₹${platformFreeAbove}+`
                  : platformFreeAbove > 0
                    ? `Platform delivery (Free above ₹${platformFreeAbove})`
                    : 'Platform flat delivery';
                amountNeededForFreeDelivery =
                  !qualifies && platformFreeAbove > 0 ? Math.max(0, roundMoney(platformFreeAbove - itemsTotal)) : 0;
              } else {
                deliveryFee = storeDeliveryFee;
              }
            } else {
              deliveryFee = 0;
              deliveryLabel = 'Waived by Admin';
              amountNeededForFreeDelivery = 0;
            }

            const includeConvenienceCost = Boolean(feesCfg.includeConvenienceCost);
            const convenienceFeeType = feesCfg.convenienceFeeType === 'percentage' ? 'percentage' : 'fixed';
            const convenienceFeeValue = Math.max(0, Number(feesCfg.convenienceFeeValue ?? 10));
            const waiveConvenienceAbove = Math.max(0, Number(feesCfg.waiveConvenienceAbove ?? 0));
            const convenienceLabel = String(feesCfg.convenienceFeeLabel || 'Convenience Fee').trim().slice(0, 60);
            let convenienceFee = 0;
            let convenienceWaived = false;
            if (includeConvenienceCost && itemsTotal > 0) {
              if (waiveConvenienceAbove > 0 && itemsTotal >= waiveConvenienceAbove) {
                convenienceFee = 0;
                convenienceWaived = true;
              } else if (convenienceFeeType === 'percentage') {
                convenienceFee = roundMoney((itemsTotal * convenienceFeeValue) / 100);
              } else {
                convenienceFee = roundMoney(convenienceFeeValue);
              }
            }

            const includePaymentPlatformCost = Boolean(feesCfg.includePaymentPlatformCost);
            const paymentPlatformFeeType = feesCfg.paymentPlatformFeeType === 'fixed' ? 'fixed' : 'percentage';
            const paymentPlatformFeeValue = Math.max(0, Number(feesCfg.paymentPlatformFeeValue ?? 2));
            const paymentPlatformLabel = String(feesCfg.paymentPlatformFeeLabel || 'Payment Platform Fee').trim().slice(0, 60);
            let paymentPlatformFee = 0;
            if (includePaymentPlatformCost && itemsTotal > 0) {
              if (paymentPlatformFeeType === 'percentage') {
                paymentPlatformFee = roundMoney(((itemsTotal + deliveryFee + convenienceFee) * paymentPlatformFeeValue) / 100);
              } else {
                paymentPlatformFee = roundMoney(paymentPlatformFeeValue);
              }
            }

            const grandTotal = roundMoney(itemsTotal + deliveryFee + convenienceFee + paymentPlatformFee);
            const breakdown = {
              itemsTotal,
              deliveryFee,
              deliveryLabel,
              isDeliveryIncluded: includeDeliveryCost,
              amountNeededForFreeDelivery,
              convenienceFee,
              convenienceLabel,
              isConvenienceIncluded: includeConvenienceCost,
              convenienceWaived,
              paymentPlatformFee,
              paymentPlatformLabel,
              isPaymentPlatformIncluded: includePaymentPlatformCost,
              grandTotal,
            };

            const amountPaise = Math.round(grandTotal * 100);
            if (!Number.isFinite(amountPaise) || amountPaise < 100) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Minimum online payment amount is ₹1.' }));
              return;
            }

            const now = new Date();
            const datePart = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
            const orderNumber = `FK-${datePart}-${String(crypto.randomInt(0, 10000)).padStart(4, '0')}`;

            const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000');
            const proto = String(req.headers['x-forwarded-proto'] || 'http');
            let safeReturnBase = `${proto}://${host}/checkout`;
            if (typeof payload.returnUrl === 'string' && payload.returnUrl.trim()) {
              try {
                const parsed = new URL(payload.returnUrl.trim());
                if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))) {
                  safeReturnBase = `${parsed.origin}${parsed.pathname}`;
                }
              } catch {
                // use default
              }
            }

            const digitsPhone = delivery.phone.replace(/\D/g, '').slice(-10) || '9999999999';
            let gatewayOrder: Record<string, unknown> = {};
            let gatewayOrderId = orderNumber;

            if (provider === 'razorpay') {
              if (!rzpKeyId || !rzpKeySecret) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, error: 'Razorpay is not configured on the server.' }));
                return;
              }
              const rzpClient = new RazorpaySDK({ key_id: rzpKeyId, key_secret: rzpKeySecret });
              const rzpOrder: any = await rzpClient.orders.create({
                amount: amountPaise,
                currency: 'INR',
                receipt: orderNumber,
                notes: {
                  order_number: orderNumber,
                  store_id: storeId,
                  store_name: String(store.name || '').slice(0, 120),
                  user_id: authUserId,
                  customer_name: delivery.name.slice(0, 120),
                },
              });
              gatewayOrderId = String(rzpOrder.id);
              gatewayOrder = {
                provider: 'razorpay',
                orderId: gatewayOrderId,
                keyId: rzpKeyId,
                amountPaise: Number(rzpOrder.amount ?? amountPaise),
                currency: String(rzpOrder.currency || 'INR'),
                receipt: orderNumber,
              };
            } else if (provider === 'cashfree') {
              if (!cfAppId || !cfSecretKey) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, error: 'Cashfree is not configured on the server.' }));
                return;
              }
              const cfOrderId = `FKCF_${Date.now()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
              const cfRes = await fetch(`${cfBaseUrl}/orders`, {
                method: 'POST',
                headers: {
                  'x-client-id': cfAppId,
                  'x-client-secret': cfSecretKey,
                  'x-api-version': '2023-08-01',
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  order_id: cfOrderId,
                  order_amount: Number((amountPaise / 100).toFixed(2)),
                  order_currency: 'INR',
                  customer_details: {
                    customer_id: `u_${authUserId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32)}`,
                    customer_name: delivery.name,
                    customer_email: delivery.email || authUserEmail || 'customer@farmlykart.app',
                    customer_phone: digitsPhone,
                  },
                  order_meta: {
                    return_url: `${safeReturnBase}?payment_provider=cashfree&order_id={order_id}`,
                  },
                  order_note: `Order ${orderNumber}`,
                }),
              });
              const cfData: any = await cfRes.json().catch(() => ({}));
              if (!cfRes.ok || !cfData?.payment_session_id) {
                res.statusCode = 502;
                res.end(JSON.stringify({ success: false, error: cfData?.message || 'Failed to create Cashfree order.' }));
                return;
              }
              gatewayOrderId = String(cfData.order_id || cfOrderId);
              gatewayOrder = {
                provider: 'cashfree',
                orderId: gatewayOrderId,
                paymentSessionId: String(cfData.payment_session_id),
                mode: cfEnv === 'production' || cfEnv === 'live' ? 'production' : 'sandbox',
                amountPaise,
                currency: 'INR',
              };
            } else if (provider === 'stripe') {
              if (!stripeSecretKey) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, error: 'Stripe is not configured on the server.' }));
                return;
              }
              const formParams = new URLSearchParams();
              formParams.append('mode', 'payment');
              formParams.append('success_url', `${safeReturnBase}?payment_provider=stripe&session_id={CHECKOUT_SESSION_ID}`);
              formParams.append('cancel_url', `${safeReturnBase}?payment_cancelled=1`);
              formParams.append('line_items[0][price_data][currency]', 'inr');
              formParams.append('line_items[0][price_data][unit_amount]', String(amountPaise));
              formParams.append('line_items[0][price_data][product_data][name]', `FarmlyKart Order #${orderNumber}`);
              formParams.append('line_items[0][quantity]', '1');
              formParams.append('metadata[order_number]', orderNumber);
              formParams.append('metadata[user_id]', authUserId);

              const stRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${stripeSecretKey}`,
                  'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: formParams.toString(),
              });
              const stData: any = await stRes.json().catch(() => ({}));
              if (!stRes.ok || !stData?.id || !stData?.url) {
                res.statusCode = 502;
                res.end(JSON.stringify({ success: false, error: stData?.error?.message || 'Failed to create Stripe Checkout session.' }));
                return;
              }
              gatewayOrderId = String(stData.id);
              gatewayOrder = {
                provider: 'stripe',
                orderId: gatewayOrderId,
                checkoutUrl: String(stData.url),
                amountPaise,
                currency: 'INR',
              };
            } else if (provider === 'phonepe') {
              if (!phonepeMerchantId || !phonepeSaltKey) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, error: 'PhonePe is not configured on the server.' }));
                return;
              }
              const txId = `FKPP${Date.now()}${crypto.randomInt(100, 999)}`;
              const ppPayload = {
                merchantId: phonepeMerchantId,
                merchantTransactionId: txId,
                merchantUserId: `MUID_${authUserId.slice(0, 12)}`,
                amount: amountPaise,
                redirectUrl: `${safeReturnBase}?payment_provider=phonepe&merchant_tx_id=${encodeURIComponent(txId)}`,
                redirectMode: 'REDIRECT',
                callbackUrl: `${safeReturnBase}?payment_provider=phonepe&merchant_tx_id=${encodeURIComponent(txId)}`,
                mobileNumber: digitsPhone,
                paymentInstrument: { type: 'PAY_PAGE' },
              };
              const payloadBase64 = Buffer.from(JSON.stringify(ppPayload), 'utf8').toString('base64');
              const xVerify = `${crypto.createHash('sha256').update(`${payloadBase64}/pg/v1/pay${phonepeSaltKey}`).digest('hex')}###${phonepeSaltIndex}`;
              const ppRes = await fetch(`${phonepeBaseUrl}/pg/v1/pay`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-VERIFY': xVerify,
                  Accept: 'application/json',
                },
                body: JSON.stringify({ request: payloadBase64 }),
              });
              const ppData: any = await ppRes.json().catch(() => ({}));
              const redirectUrl = ppData?.data?.instrumentResponse?.redirectInfo?.url;
              if (!ppRes.ok || !ppData?.success || !redirectUrl) {
                res.statusCode = 502;
                res.end(JSON.stringify({ success: false, error: ppData?.message || 'Failed to initiate PhonePe payment.' }));
                return;
              }
              gatewayOrderId = txId;
              gatewayOrder = {
                provider: 'phonepe',
                orderId: txId,
                checkoutUrl: String(redirectUrl),
                amountPaise,
                currency: 'INR',
              };
            } else if (provider === 'payu') {
              if (!payuKey || !payuSalt) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, error: 'PayU is not configured on the server.' }));
                return;
              }
              const txnid = `FKPU${Date.now()}`;
              const amountStr = (amountPaise / 100).toFixed(2);
              const productinfo = `FarmlyKart Order ${orderNumber}`;
              const firstname = delivery.name.slice(0, 60);
              const email = delivery.email || authUserEmail || 'customer@farmlykart.app';
              const hash = crypto
                .createHash('sha512')
                .update(`${payuKey}|${txnid}|${amountStr}|${productinfo}|${firstname}|${email}|||||||||||${payuSalt}`)
                .digest('hex');
              gatewayOrderId = txnid;
              gatewayOrder = {
                provider: 'payu',
                orderId: txnid,
                payuActionUrl,
                payuFields: {
                  key: payuKey,
                  txnid,
                  amount: amountStr,
                  productinfo,
                  firstname,
                  email,
                  phone: digitsPhone,
                  surl: `${safeReturnBase}?payment_provider=payu&txnid=${encodeURIComponent(txnid)}`,
                  furl: `${safeReturnBase}?payment_cancelled=1`,
                  hash,
                },
                amountPaise,
                currency: 'INR',
              };
            }

            const checkoutToken = signToken({
              v: 1,
              userId: authUserId,
              userEmail: authUserEmail,
              orderNumber,
              provider,
              gatewayOrderId,
              storeId: String(store.id),
              storeName: String(store.name || ''),
              defaultDeliveryPartner: String(store.default_delivery_partner || 'Cooperative Kisan Fleet'),
              amountPaise,
              breakdown,
              items: resolvedItems,
              delivery,
              exp: Date.now() + 45 * 60 * 1000,
            });

            res.end(
              JSON.stringify({
                success: true,
                orderNumber,
                provider,
                amountPaise,
                breakdown,
                gatewayOrder,
                checkoutToken,
              })
            );
            return;
          }

          // ACTION 2: VERIFY PAYMENT & PERSIST ORDER ON SERVER
          if (action === 'verify') {
            const pending = verifyToken(String(payload.checkoutToken || ''));
            if (!pending) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, verified: false, error: 'Checkout session expired or invalid. Please retry checkout.' }));
              return;
            }
            if (pending.userId !== authUserId) {
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, verified: false, error: 'Authenticated customer does not match this checkout session.' }));
              return;
            }

            // Idempotency check
            const existingRes = await fetch(
              `${supabaseUrl}/rest/v1/orders?order_number=eq.${encodeURIComponent(pending.orderNumber)}&select=*&limit=1`,
              { headers: dbHeaders() }
            );
            const existingList: any[] = existingRes.ok ? await existingRes.json().catch(() => []) : [];
            if (existingList[0]) {
              const ex = existingList[0];
              res.end(
                JSON.stringify({
                  success: true,
                  verified: true,
                  order: ex,
                  orderId: ex.id,
                  orderNumber: ex.order_number,
                  provider: pending.provider,
                  gatewayOrderId: pending.gatewayOrderId,
                  paymentId: ex.razorpay_payment_id || ex.utr_number || '',
                  breakdown: pending.breakdown,
                })
              );
              return;
            }

            let verifiedPaymentId = '';
            let verifiedSignature = '';

            if (pending.provider === 'razorpay') {
              if (!rzpKeyId || !rzpKeySecret) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Razorpay is not configured on the server.' }));
                return;
              }
              const rzpOrderId = String(payload.razorpay_order_id || '').trim();
              const rzpPaymentId = String(payload.razorpay_payment_id || '').trim();
              const rzpSignature = String(payload.razorpay_signature || '').trim();

              if (
                !/^order_[A-Za-z0-9]+$/.test(rzpOrderId) ||
                !/^pay_[A-Za-z0-9]+$/.test(rzpPaymentId) ||
                !/^[a-f0-9]{64}$/i.test(rzpSignature)
              ) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Invalid Razorpay payment fields.' }));
                return;
              }
              if (rzpOrderId !== pending.gatewayOrderId) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Razorpay order ID mismatch.' }));
                return;
              }

              const expectedSig = crypto
                .createHmac('sha256', rzpKeySecret)
                .update(`${pending.gatewayOrderId}|${rzpPaymentId}`)
                .digest('hex');
              const a = Buffer.from(expectedSig, 'hex');
              const b = Buffer.from(rzpSignature, 'hex');
              if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Razorpay payment signature verification failed.' }));
                return;
              }

              try {
                const rzpClient = new RazorpaySDK({ key_id: rzpKeyId, key_secret: rzpKeySecret });
                const payData: any = await rzpClient.payments.fetch(rzpPaymentId);
                if (payData) {
                  if (payData.order_id && payData.order_id !== pending.gatewayOrderId) {
                    res.statusCode = 400;
                    res.end(JSON.stringify({ success: false, verified: false, error: 'Payment does not match Razorpay order.' }));
                    return;
                  }
                  const st = String(payData.status || '').toLowerCase();
                  if (st && !['captured', 'authorized'].includes(st)) {
                    res.statusCode = 400;
                    res.end(JSON.stringify({ success: false, verified: false, error: `Payment status is ${payData.status}.` }));
                    return;
                  }
                  if (Number(payData.amount) && Number(payData.amount) !== pending.amountPaise) {
                    res.statusCode = 400;
                    res.end(JSON.stringify({ success: false, verified: false, error: 'Paid amount mismatch.' }));
                    return;
                  }
                }
              } catch {
                // Cryptographic HMAC signature already verified
              }

              verifiedPaymentId = rzpPaymentId;
              verifiedSignature = rzpSignature;
            } else if (pending.provider === 'cashfree') {
              if (!cfAppId || !cfSecretKey) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Cashfree is not configured on the server.' }));
                return;
              }
              const orderId = String(payload.orderId || pending.gatewayOrderId).trim();
              if (orderId !== pending.gatewayOrderId) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Cashfree order ID mismatch.' }));
                return;
              }
              const cfRes = await fetch(`${cfBaseUrl}/orders/${encodeURIComponent(orderId)}`, {
                headers: {
                  'x-client-id': cfAppId,
                  'x-client-secret': cfSecretKey,
                  'x-api-version': '2023-08-01',
                },
              });
              const cfData: any = await cfRes.json().catch(() => ({}));
              if (!cfRes.ok || String(cfData?.order_status || '').toUpperCase() !== 'PAID') {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Cashfree payment is not marked as PAID.' }));
                return;
              }
              if (Math.round(Number(cfData.order_amount || 0) * 100) !== pending.amountPaise) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Cashfree paid amount mismatch.' }));
                return;
              }
              verifiedPaymentId = String(cfData.cf_order_id || orderId);
            } else if (pending.provider === 'stripe') {
              if (!stripeSecretKey) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Stripe is not configured on the server.' }));
                return;
              }
              const sessionId = String(payload.sessionId || pending.gatewayOrderId).trim();
              if (sessionId !== pending.gatewayOrderId) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Stripe session ID mismatch.' }));
                return;
              }
              const stRes = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
                headers: { Authorization: `Bearer ${stripeSecretKey}` },
              });
              const stData: any = await stRes.json().catch(() => ({}));
              if (!stRes.ok || stData?.payment_status !== 'paid') {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Stripe payment is not marked as paid.' }));
                return;
              }
              if (Number(stData.amount_total || 0) !== pending.amountPaise) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'Stripe paid amount mismatch.' }));
                return;
              }
              verifiedPaymentId = String(stData.payment_intent || sessionId);
            } else if (pending.provider === 'phonepe') {
              if (!phonepeMerchantId || !phonepeSaltKey) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PhonePe is not configured on the server.' }));
                return;
              }
              const txId = String(payload.merchantTransactionId || payload.orderId || pending.gatewayOrderId).trim();
              if (txId !== pending.gatewayOrderId) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PhonePe transaction ID mismatch.' }));
                return;
              }
              const statusPath = `/pg/v1/status/${encodeURIComponent(phonepeMerchantId)}/${encodeURIComponent(txId)}`;
              const xVerify = `${crypto.createHash('sha256').update(`${statusPath}${phonepeSaltKey}`).digest('hex')}###${phonepeSaltIndex}`;
              const ppRes = await fetch(`${phonepeBaseUrl}${statusPath}`, {
                headers: {
                  'X-VERIFY': xVerify,
                  'X-MERCHANT-ID': phonepeMerchantId,
                  Accept: 'application/json',
                },
              });
              const ppData: any = await ppRes.json().catch(() => ({}));
              if (!ppRes.ok || !ppData?.success || ppData?.code !== 'PAYMENT_SUCCESS') {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PhonePe payment is not completed.' }));
                return;
              }
              if (Number(ppData?.data?.amount || 0) !== pending.amountPaise) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PhonePe paid amount mismatch.' }));
                return;
              }
              verifiedPaymentId = String(ppData?.data?.transactionId || txId);
            } else if (pending.provider === 'payu') {
              if (!payuKey || !payuSalt) {
                res.statusCode = 503;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PayU is not configured on the server.' }));
                return;
              }
              const txnid = String(payload.orderId || pending.gatewayOrderId).trim();
              if (txnid !== pending.gatewayOrderId) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PayU transaction ID mismatch.' }));
                return;
              }
              const cmd = 'verify_payment';
              const hash = crypto.createHash('sha512').update(`${payuKey}|${cmd}|${txnid}|${payuSalt}`).digest('hex');
              const formBody = new URLSearchParams({ key: payuKey, command: cmd, var1: txnid, hash });
              const puRes = await fetch(payuInfoUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: formBody.toString(),
              });
              const puData: any = await puRes.json().catch(() => ({}));
              const txDetails = puData?.transaction_details?.[txnid];
              if (!puRes.ok || String(txDetails?.status || '').toLowerCase() !== 'success') {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PayU payment could not be verified.' }));
                return;
              }
              if (Math.round(Number(txDetails?.amt || 0) * 100) !== pending.amountPaise) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, verified: false, error: 'PayU paid amount mismatch.' }));
                return;
              }
              verifiedPaymentId = String(txDetails?.mihpayid || txnid);
            }

            // Server-side persistence of customer, order, and order_items
            const { data: customer } = await resilientRestInsert('customers', {
              ...(supabaseUserId ? { user_id: supabaseUserId } : {}),
              ...(externalUserId ? { external_user_id: externalUserId } : {}),
              customer_email: pending.delivery.email || authUserEmail,
              auth_provider: verifiedAuthProvider,
              name: pending.delivery.name,
              phone: pending.delivery.phone,
              address: pending.delivery.address,
              pincode: pending.delivery.pincode || '',
            });

            const deliveryOtp = String(crypto.randomInt(1000, 10000));
            const deliveryPaymentMode = pending.breakdown.deliveryFee === 0 ? 'free' : 'standard';

            const { data: createdOrder, error: orderErr } = await resilientRestInsert('orders', {
              order_number: pending.orderNumber,
              store_id: pending.storeId,
              ...(supabaseUserId ? { user_id: supabaseUserId } : {}),
              ...(externalUserId ? { external_user_id: externalUserId } : {}),
              customer_email: pending.delivery.email || authUserEmail,
              auth_provider: verifiedAuthProvider,
              customer_id: customer?.id || null,
              customer_name: pending.delivery.name,
              customer_phone: pending.delivery.phone,
              customer_address: pending.delivery.address,
              customer_pincode: pending.delivery.pincode || '',
              items_total: pending.breakdown.itemsTotal,
              delivery_charge: pending.breakdown.deliveryFee,
              convenience_fee: pending.breakdown.convenienceFee,
              payment_platform_fee: pending.breakdown.paymentPlatformFee,
              grand_total: pending.breakdown.grandTotal,
              utr_number: verifiedPaymentId,
              payment_method: pending.provider,
              payment_status: 'verified',
              razorpay_order_id: pending.gatewayOrderId,
              razorpay_payment_id: verifiedPaymentId,
              ...(verifiedSignature ? { razorpay_signature: verifiedSignature } : {}),
              status: 'accepted',
              delivery_otp: deliveryOtp,
              delivery_partner: pending.defaultDeliveryPartner || 'Cooperative Kisan Fleet',
              delivery_partner_status: 'rider_assigned',
              estimated_delivery_time: '30 mins',
              delivery_payment_mode: deliveryPaymentMode,
              notes: pending.delivery.notes || '',
            });

            if (orderErr || !createdOrder) {
              res.statusCode = 500;
              res.end(
                JSON.stringify({
                  success: false,
                  verified: true,
                  error: orderErr?.message || 'Payment verified, but saving the order failed on the server.',
                })
              );
              return;
            }

            const orderItemsPayload = (pending.items || []).map((item: any) => ({
              order_id: createdOrder.id,
              product_id: item.productId,
              product_name: item.productName,
              unit: item.unit,
              price: item.price,
              quantity: item.quantity,
              line_total: item.lineTotal,
              total: item.lineTotal,
            }));

            if (orderItemsPayload.length > 0) {
              await fetch(`${supabaseUrl}/rest/v1/order_items`, {
                method: 'POST',
                headers: dbHeaders(false),
                body: JSON.stringify(orderItemsPayload),
              });
            }

            // Automatic Server-Side Email & WhatsApp Notifications (Customer + Store Manager)
            const dispatchOrderBookingNotifications = async () => {
              const escapeHtml = (val: unknown) =>
                String(val ?? '')
                  .replace(/&/g, '&amp;')
                  .replace(/</g, '&lt;')
                  .replace(/>/g, '&gt;')
                  .replace(/"/g, '&quot;')
                  .replace(/'/g, '&#39;');

              const cleanHeaderText = (val: unknown, maxLen = 200) =>
                String(val ?? '')
                  .replace(/[\r\n]+/g, ' ')
                  .trim()
                  .slice(0, maxLen);

              const normalizeWaPhone = (raw: unknown): string => {
                const digits = String(raw || '').replace(/\D/g, '');
                if (!digits) return '';
                if (digits.length === 10) return `91${digits}`;
                if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
                return digits.slice(0, 15);
              };

              const isValidEmail = (email: string) =>
                Boolean(email) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !email.endsWith('.internal');

              const isSafeWebhookUrl = (rawUrl: string) => {
                try {
                  const parsed = new URL(rawUrl);
                  if (parsed.protocol !== 'https:') return false;
                  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
                  if (
                    host === 'localhost' ||
                    host === '0.0.0.0' ||
                    host === '::1' ||
                    host.startsWith('127.') ||
                    host.startsWith('10.') ||
                    host.startsWith('192.168.') ||
                    host.startsWith('169.254.') ||
                    host.startsWith('fc') ||
                    host.startsWith('fd') ||
                    host.startsWith('fe80:') ||
                    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
                  ) {
                    return false;
                  }
                  return true;
                } catch {
                  return false;
                }
              };

              const formatInr = (n: unknown) => `₹${(Number(n) || 0).toFixed(2)}`;
              const providerDisplayMap: Record<string, string> = {
                razorpay: 'Razorpay',
                cashfree: 'Cashfree',
                stripe: 'Stripe',
                phonepe: 'PhonePe',
                payu: 'PayU',
              };
              const providerLabel = providerDisplayMap[String(pending.provider || '').toLowerCase()] || 'Online Payment';

              // Resolve safe app origin for tracking/admin links
              let appOrigin = 'https://farmlykart.app';
              const rawOrigin = String(req.headers.origin || '').trim();
              if (rawOrigin) {
                try {
                  const parsed = new URL(rawOrigin);
                  if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                    appOrigin = parsed.origin;
                  }
                } catch {
                  // fallback
                }
              }

              // Fetch authoritative store contact details from Supabase
              let storeRecord: any = null;
              try {
                const stRes = await fetch(
                  `${supabaseUrl}/rest/v1/stores?id=eq.${encodeURIComponent(pending.storeId)}&select=id,name,address,city,phone,whatsapp_number,manager_name,manager_phone,store_email,notify_email_on_payment,notify_whatsapp_on_payment&limit=1`,
                  { headers: dbHeaders() }
                );
                if (stRes.ok) {
                  const rows: any[] = await stRes.json().catch(() => []);
                  storeRecord = rows[0] || null;
                }
              } catch {
                // fallback to pending store name
              }

              const storeName = String(storeRecord?.name || pending.storeName || 'FarmlyKart Store');
              const storeCity = String(storeRecord?.city || '');
              const storeContactPhone = String(storeRecord?.whatsapp_number || storeRecord?.manager_phone || storeRecord?.phone || '').trim();
              const managerName = String(storeRecord?.manager_name || `${storeName} Manager`).trim();
              const managerEmail = String(storeRecord?.store_email || '').trim();
              const managerWhatsApp = normalizeWaPhone(
                storeRecord?.whatsapp_number || storeRecord?.manager_phone || storeRecord?.phone || ''
              );
              const sendManagerEmail = storeRecord?.notify_email_on_payment !== false;
              const sendManagerWhatsApp = storeRecord?.notify_whatsapp_on_payment !== false;

              const customerEmail = String(createdOrder.customer_email || pending.delivery.email || authUserEmail || '').trim();
              const customerWhatsApp = normalizeWaPhone(createdOrder.customer_phone || pending.delivery.phone || '');
              const customerName = String(pending.delivery.name || 'Customer').trim();
              const orderNumber = String(pending.orderNumber || createdOrder.order_number || '');
              const orderItems = Array.isArray(pending.items) ? pending.items : [];
              const trackOrderUrl = `${appOrigin}/track/${encodeURIComponent(String(createdOrder.id))}`;
              const adminOrderUrl = `${appOrigin}/admin/orders?search=${encodeURIComponent(orderNumber)}`;
              const orderTimeIst = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

              const itemsTextList = orderItems
                .map(
                  (item: any, idx: number) =>
                    `${idx + 1}. ${item.productName} (${item.quantity} ${item.unit || 'unit'}) — ${formatInr(item.lineTotal)}`
                )
                .join('\n');

              const itemsHtmlRows = orderItems
                .map(
                  (item: any) =>
                    `<tr>
                      <td style="padding:8px 0;border-bottom:1px solid #f3f4f6;color:#111827;font-size:13px;">${escapeHtml(item.productName)} <span style="color:#6b7280;">(${escapeHtml(item.quantity)} ${escapeHtml(item.unit || 'unit')})</span></td>
                      <td style="padding:8px 0;border-bottom:1px solid #f3f4f6;text-align:right;font-weight:600;color:#111827;font-size:13px;">${escapeHtml(formatInr(item.lineTotal))}</td>
                    </tr>`
                )
                .join('');

              const sendEmailViaProvider = async (params: {
                enabled: boolean;
                to: string;
                subject: string;
                textBody: string;
                htmlBody: string;
                audience: 'customer' | 'store_manager';
              }) => {
                if (!params.enabled) {
                  return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'disabled' };
                }
                if (!isValidEmail(params.to)) {
                  return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'invalid_or_missing_email' };
                }
                const emailFrom = getEnv('EMAIL_FROM') || 'FarmlyKart Orders <onboarding@resend.dev>';
                const resendKey = getEnv('RESEND_API_KEY');
                const brevoKey = getEnv('BREVO_API_KEY');
                const emailWebhookUrl = getEnv('EMAIL_WEBHOOK_URL');
                const safeSubject = cleanHeaderText(params.subject, 200);
                const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(8000) : undefined;

                try {
                  if (resendKey) {
                    const r = await fetch('https://api.resend.com/emails', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        from: emailFrom,
                        to: [params.to],
                        subject: safeSubject,
                        text: params.textBody,
                        html: params.htmlBody,
                      }),
                      signal,
                    });
                    return { attempted: true, sent: r.ok, provider: 'resend', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
                  }
                  if (brevoKey) {
                    const senderEmail = emailFrom.replace(/^.*<([^>]+)>.*$/, '$1');
                    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
                      method: 'POST',
                      headers: { 'api-key': brevoKey, 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        sender: { name: 'FarmlyKart Orders', email: senderEmail },
                        to: [{ email: params.to }],
                        subject: safeSubject,
                        textContent: params.textBody,
                        htmlContent: params.htmlBody,
                      }),
                      signal,
                    });
                    return { attempted: true, sent: r.ok, provider: 'brevo', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
                  }
                  if (emailWebhookUrl && isSafeWebhookUrl(emailWebhookUrl)) {
                    const r = await fetch(emailWebhookUrl, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        to: params.to,
                        subject: safeSubject,
                        text: params.textBody,
                        html: params.htmlBody,
                        orderNumber,
                        storeName,
                        audience: params.audience,
                      }),
                      signal,
                    });
                    return { attempted: true, sent: r.ok, provider: 'webhook', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
                  }
                  return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'provider_not_configured' };
                } catch {
                  return { attempted: true, sent: false, provider: 'error', recipient: params.to, reason: 'network_error' };
                }
              };

              const sendWhatsAppViaProvider = async (params: {
                enabled: boolean;
                to: string;
                message: string;
                audience: 'customer' | 'store_manager';
              }) => {
                if (!params.enabled) {
                  return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'disabled' };
                }
                if (!params.to || params.to.length < 10) {
                  return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'missing_whatsapp_number' };
                }
                const waCloudToken = getEnv('WHATSAPP_CLOUD_TOKEN');
                const waPhoneId = getEnv('WHATSAPP_PHONE_NUMBER_ID');
                const twilioSid = getEnv('TWILIO_ACCOUNT_SID');
                const twilioToken = getEnv('TWILIO_AUTH_TOKEN');
                const twilioFrom = getEnv('TWILIO_WHATSAPP_FROM');
                const waWebhookUrl = getEnv('WHATSAPP_WEBHOOK_URL');
                const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(8000) : undefined;

                try {
                  if (waCloudToken && waPhoneId) {
                    const r = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`, {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${waCloudToken}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        messaging_product: 'whatsapp',
                        recipient_type: 'individual',
                        to: params.to,
                        type: 'text',
                        text: { preview_url: false, body: params.message },
                      }),
                      signal,
                    });
                    return { attempted: true, sent: r.ok, provider: 'meta_cloud', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
                  }
                  if (twilioSid && twilioToken && twilioFrom) {
                    const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
                    const formParams = new URLSearchParams();
                    formParams.set('From', twilioFrom.startsWith('whatsapp:') ? twilioFrom : `whatsapp:+${twilioFrom.replace(/\D/g, '')}`);
                    formParams.set('To', `whatsapp:+${params.to}`);
                    formParams.set('Body', params.message);

                    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`, {
                      method: 'POST',
                      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
                      body: formParams.toString(),
                      signal,
                    });
                    return { attempted: true, sent: r.ok, provider: 'twilio', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
                  }
                  if (waWebhookUrl && isSafeWebhookUrl(waWebhookUrl)) {
                    const r = await fetch(waWebhookUrl, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        to: params.to,
                        phone: params.to,
                        message: params.message,
                        orderNumber,
                        storeName,
                        audience: params.audience,
                      }),
                      signal,
                    });
                    return { attempted: true, sent: r.ok, provider: 'webhook', recipient: params.to, reason: r.ok ? 'sent' : `http_${r.status}` };
                  }
                  return { attempted: false, sent: false, provider: null, recipient: params.to, reason: 'provider_not_configured' };
                } catch {
                  return { attempted: true, sent: false, provider: 'error', recipient: params.to, reason: 'network_error' };
                }
              };

              // 1. Customer confirmation content
              const customerSubject = `Order Confirmed #${orderNumber} — ${storeName} (FarmlyKart)`;
              const customerTextBody = [
                `Hi ${customerName},`,
                '',
                `Thank you for your order with FarmlyKart! Your payment has been verified and your order #${orderNumber} is confirmed.`,
                '',
                `Store: ${storeName}${storeCity ? ` (${storeCity})` : ''}`,
                `Order Time: ${orderTimeIst}`,
                `Payment Method: ${providerLabel} (Verified)`,
                `Payment Ref: ${verifiedPaymentId}`,
                `Delivery OTP: ${deliveryOtp} (Share only with your delivery rider)`,
                '',
                `Delivery Address: ${pending.delivery.address}${pending.delivery.pincode ? ` - ${pending.delivery.pincode}` : ''}`,
                '',
                `Items Ordered (${orderItems.length}):`,
                itemsTextList,
                '',
                `Items Subtotal: ${formatInr(pending.breakdown.itemsTotal)}`,
                `Delivery Fee: ${pending.breakdown.deliveryFee === 0 ? 'FREE' : formatInr(pending.breakdown.deliveryFee)}`,
                pending.breakdown.convenienceFee > 0 ? `Convenience Fee: ${formatInr(pending.breakdown.convenienceFee)}` : '',
                pending.breakdown.paymentPlatformFee > 0 ? `Payment Gateway Fee: ${formatInr(pending.breakdown.paymentPlatformFee)}` : '',
                `Total Paid: ${formatInr(pending.breakdown.grandTotal)}`,
                '',
                `Track your live shipment: ${trackOrderUrl}`,
                storeContactPhone ? `Store Support: ${storeContactPhone}` : '',
              ]
                .filter((line) => line !== '')
                .join('\n');

              const customerHtmlBody = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:14px;background:#ffffff;">
                <div style="background:#059669;color:#ffffff;padding:18px 20px;border-radius:10px;margin-bottom:18px;">
                  <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;opacity:0.9;">FarmlyKart Order Confirmed</div>
                  <h2 style="margin:6px 0 0;font-size:20px;">Order #${escapeHtml(orderNumber)}</h2>
                </div>
                <p style="color:#374151;font-size:14px;margin:0 0 12px;">Hi <strong>${escapeHtml(customerName)}</strong>, your payment of <strong>${escapeHtml(formatInr(pending.breakdown.grandTotal))}</strong> via <strong>${escapeHtml(providerLabel)}</strong> is verified and your order is being packed by <strong>${escapeHtml(storeName)}</strong>.</p>
                <div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:12px 16px;margin:14px 0;">
                  <div style="font-size:12px;color:#047857;font-weight:700;text-transform:uppercase;">Delivery Verification OTP</div>
                  <div style="font-size:24px;font-weight:800;letter-spacing:0.2em;color:#065f46;margin-top:4px;">${escapeHtml(deliveryOtp)}</div>
                  <div style="font-size:12px;color:#065f46;margin-top:2px;">Payment Ref: ${escapeHtml(verifiedPaymentId)}</div>
                </div>
                <table style="width:100%;border-collapse:collapse;margin:14px 0;">
                  <tbody>${itemsHtmlRows}</tbody>
                </table>
                <div style="font-size:13px;color:#374151;border-top:1px solid #e5e7eb;padding-top:10px;">
                  <div>Items Subtotal: <strong>${escapeHtml(formatInr(pending.breakdown.itemsTotal))}</strong></div>
                  <div>Delivery Fee: <strong>${pending.breakdown.deliveryFee === 0 ? 'FREE' : escapeHtml(formatInr(pending.breakdown.deliveryFee))}</strong></div>
                  ${pending.breakdown.convenienceFee > 0 ? `<div>Convenience Fee: <strong>${escapeHtml(formatInr(pending.breakdown.convenienceFee))}</strong></div>` : ''}
                  ${pending.breakdown.paymentPlatformFee > 0 ? `<div>Payment Gateway Fee: <strong>${escapeHtml(formatInr(pending.breakdown.paymentPlatformFee))}</strong></div>` : ''}
                  <div style="font-size:15px;margin-top:6px;color:#111827;">Total Paid: <strong>${escapeHtml(formatInr(pending.breakdown.grandTotal))}</strong></div>
                </div>
                <p style="font-size:13px;color:#4b5563;margin:14px 0;"><strong>Deliver To:</strong> ${escapeHtml(pending.delivery.address)}${pending.delivery.pincode ? ` - ${escapeHtml(pending.delivery.pincode)}` : ''}</p>
                <div style="margin-top:18px;">
                  <a href="${escapeHtml(trackOrderUrl)}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 18px;border-radius:8px;">Track Live Shipment</a>
                </div>
                ${storeContactPhone ? `<p style="font-size:12px;color:#6b7280;margin-top:16px;">Need help? Contact ${escapeHtml(storeName)}: ${escapeHtml(storeContactPhone)}</p>` : ''}
              </div>`;

              const customerWhatsAppMsg = [
                `✅ *Order Confirmed — FarmlyKart*`,
                `Order: *#${orderNumber}*`,
                `Store: *${storeName}*`,
                `Paid: *${formatInr(pending.breakdown.grandTotal)}* (${providerLabel})`,
                `Payment Ref: *${verifiedPaymentId}*`,
                `🔐 Delivery OTP: *${deliveryOtp}*`,
                '',
                `🛒 *Items (${orderItems.length}):*`,
                itemsTextList,
                '',
                `📍 *Delivering to:* ${pending.delivery.address}${pending.delivery.pincode ? ` - ${pending.delivery.pincode}` : ''}`,
                `📦 *Track live:* ${trackOrderUrl}`,
              ].join('\n');

              // 2. Store manager alert content
              const managerSubject = `🔔 [New Paid Order #${orderNumber}] ${formatInr(pending.breakdown.grandTotal)} received for ${storeName}`;
              const managerTextBody = [
                `Attention: ${managerName} (${storeName})`,
                '',
                `A new verified paid order #${orderNumber} has been booked on FarmlyKart and is ready for packing.`,
                '',
                `Order Number: #${orderNumber}`,
                `Order Time: ${orderTimeIst}`,
                `Payment Gateway: ${providerLabel} (Verified)`,
                `Payment Ref: ${verifiedPaymentId}`,
                `Amount Paid: ${formatInr(pending.breakdown.grandTotal)}`,
                `Delivery OTP: ${deliveryOtp}`,
                '',
                `Customer: ${customerName}`,
                `Phone: ${pending.delivery.phone}`,
                customerEmail ? `Email: ${customerEmail}` : '',
                `Address: ${pending.delivery.address}${pending.delivery.pincode ? ` - ${pending.delivery.pincode}` : ''}`,
                pending.delivery.notes ? `Notes: ${pending.delivery.notes}` : '',
                '',
                `Items (${orderItems.length}):`,
                itemsTextList,
                '',
                `Manage & pack order: ${adminOrderUrl}`,
              ]
                .filter((line) => line !== '')
                .join('\n');

              const managerHtmlBody = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;border:1px solid #e5e7eb;border-radius:12px;">
                <h2 style="color:#059669;margin-top:0;">${escapeHtml(managerSubject)}</h2>
                <p style="color:#374151;font-size:14px;">Store: <strong>${escapeHtml(storeName)}</strong> • Payment: <strong>${escapeHtml(providerLabel)} (Verified)</strong></p>
                <pre style="background:#f9fafb;padding:14px;border-radius:8px;white-space:pre-wrap;font-family:monospace;font-size:13px;color:#111827;">${escapeHtml(managerTextBody)}</pre>
                <div style="margin-top:14px;">
                  <a href="${escapeHtml(adminOrderUrl)}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;padding:10px 16px;border-radius:8px;">Open Order in Admin</a>
                </div>
              </div>`;

              const managerWhatsAppMsg = [
                `🔔 *NEW PAID ORDER — ${storeName}*`,
                `Order: *#${orderNumber}*`,
                `Amount Paid: *${formatInr(pending.breakdown.grandTotal)}* (${providerLabel} Verified)`,
                `Payment Ref: *${verifiedPaymentId}*`,
                '',
                `👤 *Customer:* ${customerName}`,
                `📞 *Phone:* ${pending.delivery.phone}`,
                `📍 *Address:* ${pending.delivery.address}${pending.delivery.pincode ? ` - ${pending.delivery.pincode}` : ''}`,
                pending.delivery.notes ? `📝 *Notes:* ${pending.delivery.notes}` : '',
                '',
                `🛒 *Items (${orderItems.length}):*`,
                itemsTextList,
                '',
                `🔐 Delivery OTP: *${deliveryOtp}*`,
                `✅ Pack & manage: ${adminOrderUrl}`,
              ]
                .filter((line) => line !== '')
                .join('\n');

              const [custEmailRes, custWaRes, mgrEmailRes, mgrWaRes] = await Promise.allSettled([
                sendEmailViaProvider({
                  enabled: true,
                  to: customerEmail,
                  subject: customerSubject,
                  textBody: customerTextBody,
                  htmlBody: customerHtmlBody,
                  audience: 'customer',
                }),
                sendWhatsAppViaProvider({
                  enabled: true,
                  to: customerWhatsApp,
                  message: customerWhatsAppMsg,
                  audience: 'customer',
                }),
                sendEmailViaProvider({
                  enabled: sendManagerEmail,
                  to: managerEmail,
                  subject: managerSubject,
                  textBody: managerTextBody,
                  htmlBody: managerHtmlBody,
                  audience: 'store_manager',
                }),
                sendWhatsAppViaProvider({
                  enabled: sendManagerWhatsApp,
                  to: managerWhatsApp,
                  message: managerWhatsAppMsg,
                  audience: 'store_manager',
                }),
              ]);

              const fallbackOutcome = (recipient: string) => ({
                attempted: true,
                sent: false,
                provider: 'error',
                recipient,
                reason: 'dispatch_error',
              });

              notifyDedupeMap.set(orderNumber, Date.now());

              return {
                dispatchedByServer: true,
                customer: {
                  email: custEmailRes.status === 'fulfilled' ? custEmailRes.value : fallbackOutcome(customerEmail),
                  whatsapp: custWaRes.status === 'fulfilled' ? custWaRes.value : fallbackOutcome(customerWhatsApp),
                },
                storeManager: {
                  email: mgrEmailRes.status === 'fulfilled' ? mgrEmailRes.value : fallbackOutcome(managerEmail),
                  whatsapp: mgrWaRes.status === 'fulfilled' ? mgrWaRes.value : fallbackOutcome(managerWhatsApp),
                },
              };
            };

            const notifications = await dispatchOrderBookingNotifications().catch(() => ({
              dispatchedByServer: true,
              customer: {
                email: { attempted: false, sent: false, provider: null, recipient: '', reason: 'dispatch_error' },
                whatsapp: { attempted: false, sent: false, provider: null, recipient: '', reason: 'dispatch_error' },
              },
              storeManager: {
                email: { attempted: false, sent: false, provider: null, recipient: '', reason: 'dispatch_error' },
                whatsapp: { attempted: false, sent: false, provider: null, recipient: '', reason: 'dispatch_error' },
              },
            }));

            res.end(
              JSON.stringify({
                success: true,
                verified: true,
                order: createdOrder,
                orderId: createdOrder.id,
                orderNumber: pending.orderNumber,
                provider: pending.provider,
                gatewayOrderId: pending.gatewayOrderId,
                paymentId: verifiedPaymentId,
                breakdown: pending.breakdown,
                notifications,
              })
            );
            return;
          }

          // Helper utilities for authenticated shipment tracking
          const normalizeTrackingPhone = (raw: string): string => {
            const digits = String(raw || '').replace(/\D/g, '');
            return digits.length >= 10 ? digits.slice(-10) : digits;
          };

          const maskTrackingPhone = (raw: string): string => {
            const d = normalizeTrackingPhone(raw);
            if (d.length < 4) return '••••••••••';
            return `+91 •••••••${d.slice(-3)}`;
          };

          const isCallerOrderOwner = (row: any): boolean => {
            if (!row || typeof row !== 'object') return false;
            if (supabaseUserId && row.user_id && String(row.user_id) === supabaseUserId) {
              return true;
            }
            if (externalUserId && row.external_user_id && String(row.external_user_id) === externalUserId) {
              return true;
            }
            if (
              authUserEmail &&
              row.customer_email &&
              String(row.customer_email).trim().toLowerCase() === authUserEmail
            ) {
              return true;
            }
            return false;
          };

          // ACTION 3: LIST SIGNED-IN CUSTOMER'S OWN SHIPMENTS
          if (action === 'list_orders') {
            const orderMap = new Map<string, any>();

            const collectRows = async (filterQuery: string) => {
              try {
                const r = await fetch(
                  `${supabaseUrl}/rest/v1/orders?${filterQuery}&select=id,order_number,store_id,status,grand_total,created_at,delivery_partner,delivery_partner_status,estimated_delivery_time,user_id,external_user_id,customer_email&order=created_at.desc&limit=25`,
                  { headers: dbHeaders() }
                );
                if (!r.ok) return;
                const rows: any[] = await r.json().catch(() => []);
                for (const row of rows) {
                  if (row?.id && isCallerOrderOwner(row) && !orderMap.has(String(row.id))) {
                    orderMap.set(String(row.id), row);
                  }
                }
              } catch {
                // Gracefully ignore missing optional columns on pre-migration schemas
              }
            };

            if (supabaseUserId) {
              await collectRows(`user_id=eq.${encodeURIComponent(supabaseUserId)}`);
            }
            if (externalUserId) {
              await collectRows(`external_user_id=eq.${encodeURIComponent(externalUserId)}`);
            }
            if (authUserEmail) {
              await collectRows(`customer_email=eq.${encodeURIComponent(authUserEmail)}`);
            }

            const ownedOrders = Array.from(orderMap.values())
              .sort((a, b) => Date.parse(String(b.created_at || 0)) - Date.parse(String(a.created_at || 0)))
              .slice(0, 25);

            // Attach store names for clear shipment display
            const storeNameMap = new Map<string, string>();
            const uniqueStoreIds = Array.from(
              new Set(ownedOrders.map((o) => String(o.store_id || '')).filter(Boolean))
            );
            if (uniqueStoreIds.length > 0) {
              try {
                const storesRes = await fetch(
                  `${supabaseUrl}/rest/v1/stores?select=id,name`,
                  { headers: dbHeaders() }
                );
                if (storesRes.ok) {
                  const storeRows: any[] = await storesRes.json().catch(() => []);
                  for (const s of storeRows) {
                    if (s?.id) storeNameMap.set(String(s.id), String(s.name || ''));
                  }
                }
              } catch {
                // ignore store lookup failure
              }
            }

            const summaries = ownedOrders.map((o) => ({
              id: String(o.id),
              order_number: String(o.order_number || ''),
              store_id: String(o.store_id || ''),
              store_name: storeNameMap.get(String(o.store_id || '')) || '',
              status: String(o.status || 'pending'),
              grand_total: Number(o.grand_total || 0),
              created_at: String(o.created_at || ''),
              delivery_partner: o.delivery_partner ? String(o.delivery_partner) : undefined,
              delivery_partner_status: o.delivery_partner_status ? String(o.delivery_partner_status) : undefined,
              estimated_delivery_time: o.estimated_delivery_time ? String(o.estimated_delivery_time) : undefined,
            }));

            res.end(JSON.stringify({ success: true, orders: summaries }));
            return;
          }

          // ACTION 4: TRACK SPECIFIC SHIPMENT (ACCOUNT OWNERSHIP OR PHONE VERIFICATION)
          if (action === 'track_order') {
            const rawIdentifier = String(payload.orderIdentifier || '').trim();
            if (!rawIdentifier || rawIdentifier.length > 80) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Please enter a valid Order ID or Order Number.' }));
              return;
            }

            const cleanOrderNumber = rawIdentifier.replace(/^#/, '').trim().toUpperCase();
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawIdentifier);

            let matchedOrder: any = null;
            const byNumRes = await fetch(
              `${supabaseUrl}/rest/v1/orders?order_number=eq.${encodeURIComponent(cleanOrderNumber)}&select=*&limit=1`,
              { headers: dbHeaders() }
            );
            if (byNumRes.ok) {
              const rows: any[] = await byNumRes.json().catch(() => []);
              if (rows[0]) matchedOrder = rows[0];
            }

            if (!matchedOrder && isUuid) {
              const byIdRes = await fetch(
                `${supabaseUrl}/rest/v1/orders?id=eq.${encodeURIComponent(rawIdentifier)}&select=*&limit=1`,
                { headers: dbHeaders() }
              );
              if (byIdRes.ok) {
                const rows: any[] = await byIdRes.json().catch(() => []);
                if (rows[0]) matchedOrder = rows[0];
              }
            }

            if (!matchedOrder) {
              res.statusCode = 404;
              res.end(
                JSON.stringify({
                  success: false,
                  error: `No shipment found matching "${rawIdentifier}". Please check your order confirmation.`,
                })
              );
              return;
            }

            let storeRecord: any = null;
            if (matchedOrder.store_id) {
              const storeRes = await fetch(
                `${supabaseUrl}/rest/v1/stores?id=eq.${encodeURIComponent(String(matchedOrder.store_id))}&select=*&limit=1`,
                { headers: dbHeaders() }
              );
              if (storeRes.ok) {
                const sRows: any[] = await storeRes.json().catch(() => []);
                storeRecord = sRows[0] || null;
              }
            }

            const ownedByAccount = isCallerOrderOwner(matchedOrder);
            let verifiedBy: 'account' | 'phone' | null = ownedByAccount ? 'account' : null;

            if (!verifiedBy) {
              const suppliedPhone = normalizeTrackingPhone(String(payload.phone || ''));
              const orderPhone = normalizeTrackingPhone(String(matchedOrder.customer_phone || ''));

              if (!suppliedPhone) {
                res.end(
                  JSON.stringify({
                    success: true,
                    verified: false,
                    requiresPhoneVerification: true,
                    preview: {
                      id: String(matchedOrder.id),
                      order_number: String(matchedOrder.order_number || ''),
                      created_at: String(matchedOrder.created_at || ''),
                      store_name: storeRecord?.name ? String(storeRecord.name) : '',
                      masked_phone: maskTrackingPhone(String(matchedOrder.customer_phone || '')),
                    },
                  })
                );
                return;
              }

              if (suppliedPhone.length < 10 || suppliedPhone !== orderPhone) {
                res.statusCode = 403;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: `Mobile number does not match Order #${matchedOrder.order_number}. Registered mobile ends with ••${orderPhone.slice(-3)}.`,
                  })
                );
                return;
              }

              verifiedBy = 'phone';
            }

            let orderItems: any[] = [];
            const itemsRes = await fetch(
              `${supabaseUrl}/rest/v1/order_items?order_id=eq.${encodeURIComponent(String(matchedOrder.id))}&select=*`,
              { headers: dbHeaders() }
            );
            if (itemsRes.ok) {
              orderItems = await itemsRes.json().catch(() => []);
            }

            res.end(
              JSON.stringify({
                success: true,
                verified: true,
                verifiedBy,
                order: matchedOrder,
                items: orderItems,
                store: storeRecord,
              })
            );
            return;
          }

          res.statusCode = 400;
          res.end(JSON.stringify({ success: false, error: `Unsupported action: ${action}` }));
        } catch (err: any) {
          res.statusCode = 500;
          res.end(JSON.stringify({ success: false, error: err?.message || 'Checkout payment request failed.' }));
        }
      });
      return;
    }

    next();
  };

  return {
    name: 'supabase-config-server',
    configureServer(server: any) {
      server.middlewares.use(handleMiddleware);
    },
    configurePreviewServer(server: any) {
      server.middlewares.use(handleMiddleware);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), supabaseConfigServerPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    sourcemap: false,
    minify: 'esbuild',
    rollupOptions: {
      output: {
        chunkFileNames: 'assets/[name]-[hash].js',
        entryFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]',
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('react-router')) {
              return 'vendor-router';
            }
            if (id.includes('@supabase')) {
              return 'vendor-supabase';
            }
            if (id.includes('i18next')) {
              return 'vendor-i18n';
            }
            if (id.includes('qrcode')) {
              return 'vendor-qrcode';
            }
            return 'vendor-utils';
          }
        },

      },
    },
  },

  optimizeDeps: {
    entries: ['index.html'],
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      'lucide-react',
      '@supabase/supabase-js',
      'firebase/app',
      'firebase/auth',
      'i18next',
      'react-i18next',
    ],
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
    hmr: false,
    cors: true,
    watch: {
      ignored: [
        '**/docs/**',
        '**/*.md',
        '**/package-lock.json',
        '**/bun.lock',
        '**/supabase/**',
        '**/cloudflare-worker/**',
        '**/dist/**',
        '**/.hero-slides-config.json',
        '**/.society-photos.json',
        '**/.checkout-fees-config.json',
        '**/.payment-providers-config.json',
        '**/.admin-security.json',
        '**/.supabase-config.json',
        '**/public/supabase-config.json',
        '**/vite.config.ts.timestamp-*',
      ],
    },
    proxy: {
      '/api/losung360': {
        target: 'https://appapi.losung360.com/external/v1',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/losung360/, ''),
      },
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
    cors: true,
    proxy: {
      '/api/losung360': {
        target: 'https://appapi.losung360.com/external/v1',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/losung360/, ''),
      },
    },
  },
});
