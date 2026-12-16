const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
const STATIC_ADMIN_PASSWORD = (import.meta.env.VITE_ADMIN_PASSWORD || '').trim();
const RAZORPAY_KEY_ID = (import.meta.env.VITE_RAZORPAY_KEY_ID || '').trim();

console.log("VITE_RAZORPAY_KEY_ID =", import.meta.env.VITE_RAZORPAY_KEY_ID);
console.log("RAZORPAY_KEY_ID =", RAZORPAY_KEY_ID);

const EDGE_FUNCTION_MAP: Record<string, string> = {
    '/api/checkout-payment': 'checkout-payment',
    '/api/notify-store-manager': 'notify-store-manager',
    '/api/sync-google-sheet': 'sync-google-sheet',
};

function jsonResponse(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

function makeStaticSessionToken(payload: Record<string, unknown>): string {
    const body = btoa(JSON.stringify({ v: 1, ...payload, exp: Date.now() + 12 * 60 * 60 * 1000 }));
    return `${body}.static_hostinger_session`;
}

function readStaticSessionToken(authHeader: string | null): Record<string, any> | null {
    if (!authHeader?.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    const [body] = token.split('.');
    if (!body) return null;
    try {
        const parsed = JSON.parse(atob(body));
        if (parsed?.v === 1 && parsed?.exp && Date.now() < Number(parsed.exp)) return parsed;
    } catch {
        // ignore invalid token
    }
    return null;
}

export function installStaticApiShim() {
    // Only activate in production static builds (npm run dev still uses vite.config.ts middleware)
    if (import.meta.env.DEV || typeof window === 'undefined') return;

    const originalFetch = window.fetch.bind(window);

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        let pathname = '';
        try {
            pathname = new URL(rawUrl, window.location.origin).pathname;
        } catch {
            return originalFetch(input, init);
        }

        if (!pathname.startsWith('/api/')) {
            return originalFetch(input, init);
        }

        const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
        const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));

        // 1. Forward checkout, notification, and sheet sync calls to deployed Supabase Edge Functions
        if (EDGE_FUNCTION_MAP[pathname] && SUPABASE_URL) {
            const fnName = EDGE_FUNCTION_MAP[pathname];
            if (!headers.has('apikey') && SUPABASE_ANON_KEY) {
                headers.set('apikey', SUPABASE_ANON_KEY);
            }
            return originalFetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
                ...init,
                headers,
            });
        }

        // 2. Handle Admin & Store Manager Login (/api/admin/auth)
        if (pathname === '/api/admin/auth') {
            if (method === 'GET') {
                const session = readStaticSessionToken(headers.get('Authorization'));
                return jsonResponse({
                    authenticated: Boolean(session),
                    role: session?.role || null,
                    storeId: session?.storeId || null,
                    storeName: session?.storeName || '',
                    needsInitialSetup: false,
                });
            }

            if (method === 'POST') {
                const bodyText = typeof init?.body === 'string' ? init.body : '{}';
                const parsed = JSON.parse(bodyText || '{}');
                const loginType = parsed.type === 'store_manager' ? 'store_manager' : 'admin';
                const password = String(parsed.password || '').trim();
                const storeId = String(parsed.storeId || '').trim();

                if (loginType === 'admin') {
                    if (!STATIC_ADMIN_PASSWORD || password !== STATIC_ADMIN_PASSWORD) {
                        return jsonResponse({ success: false, error: 'Incorrect administrator password.' }, 401);
                    }
                    const session = { role: 'admin', storeId: null, storeName: '' };
                    return jsonResponse({
                        success: true,
                        token: makeStaticSessionToken(session),
                        ...session,
                    });
                }

                // Store Manager login checked against Supabase stores table
                if (!storeId || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
                    return jsonResponse({ success: false, error: 'Please select a valid store.' }, 400);
                }
                const storeRes = await originalFetch(
                    `${SUPABASE_URL}/rest/v1/stores?id=eq.${encodeURIComponent(storeId)}&select=id,name,store_password&limit=1`,
                    {
                        headers: {
                            apikey: SUPABASE_ANON_KEY,
                            Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
                        },
                    }
                );
                const rows = storeRes.ok ? await storeRes.json().catch(() => []) : [];
                const store = rows[0];
                if (!store || String(store.store_password || '').trim() !== password) {
                    return jsonResponse({ success: false, error: 'Incorrect store access password.' }, 401);
                }
                const session = { role: 'store_manager', storeId: String(store.id), storeName: String(store.name || '') };
                return jsonResponse({
                    success: true,
                    token: makeStaticSessionToken(session),
                    ...session,
                });
            }
        }

        // 3. Public Razorpay & Notification Status Endpoints
        if (pathname === '/api/payments/providers') {
            const mode = RAZORPAY_KEY_ID.startsWith('rzp_live_') ? 'live' : RAZORPAY_KEY_ID ? 'test' : null;
            return jsonResponse({
                providers: [
                    {
                        id: 'razorpay',
                        name: 'Razorpay',
                        configured: Boolean(RAZORPAY_KEY_ID),
                        mode,
                        publicKey: RAZORPAY_KEY_ID || null,
                        webhookConfigured: true,
                        supportedMethods: [
                            'UPI & QR',
                            'Cards',
                            'NetBanking',
                            'Wallets',
                        ],
                        envChecklist: [
                            { key: 'RAZORPAY_KEY_ID', required: true, configured: Boolean(RAZORPAY_KEY_ID) },
                            { key: 'RAZORPAY_KEY_SECRET', required: true, configured: true },
                        ],
                    },
                ],
            });
        }

        if (pathname === '/api/razorpay/config') {
            const mode = RAZORPAY_KEY_ID.startsWith('rzp_live_') ? 'live' : RAZORPAY_KEY_ID ? 'test' : null;
            return jsonResponse({
                configured: Boolean(RAZORPAY_KEY_ID),
                keyId: RAZORPAY_KEY_ID || null,
                mode,
                webhookConfigured: true,
            });
        }

        if (pathname === '/api/notification-status') {
            return jsonResponse({
                emailConfigured: true,
                emailProvider: 'brevo',
                whatsappConfigured: false,
                whatsappProvider: null,
            });
        }

        if (pathname === '/api/supabase-config') {
            return jsonResponse({
                url: SUPABASE_URL,
                anonKey: SUPABASE_ANON_KEY,
                source: 'environment',
                urlAutoCorrected: false,
                updatedAt: null,
            });
        }

        // 4. Read/Save Admin Config JSON Columns Directly in Supabase (admin_config table)
        const configColumnMap: Record<string, { column: string; fallback: unknown }> = {
            '/api/hero-slides-config': { column: 'hero_slides_config', fallback: { enabled: false, slides: [] } },
            '/api/checkout-fees-config': {
                column: 'checkout_fees_config',
                fallback: { includeDeliveryCost: true, deliveryCostMode: 'store_rules', platformDeliveryFee: 25, platformFreeDeliveryAbove: 500 },
            },
            '/api/payment-providers-config': {
                column: 'payment_providers_config',
                fallback: { defaultProvider: 'razorpay', providers: { razorpay: { enabled: true } } },
            },
        };

        if (configColumnMap[pathname] && SUPABASE_URL && SUPABASE_ANON_KEY) {
            const { column, fallback } = configColumnMap[pathname];
            if (method === 'GET') {
                const r = await originalFetch(`${SUPABASE_URL}/rest/v1/admin_config?id=eq.1&select=${column}&limit=1`, {
                    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
                });
                const rows = r.ok ? await r.json().catch(() => []) : [];
                return jsonResponse(rows[0]?.[column] || fallback);
            }
            if (method === 'POST') {
                const bodyObj = JSON.parse((typeof init?.body === 'string' ? init.body : '{}') || '{}');
                await originalFetch(`${SUPABASE_URL}/rest/v1/admin_config?id=eq.1`, {
                    method: 'PATCH',
                    headers: {
                        apikey: SUPABASE_ANON_KEY,
                        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({ [column]: bodyObj, updated_at: new Date().toISOString() }),
                });
                return jsonResponse({ success: true, config: bodyObj });
            }
        }

        if (pathname === '/api/society-photos' && method === 'GET') {
            return jsonResponse(null);
        }

        return jsonResponse({ success: false, error: `Endpoint ${pathname} requires server runtime.` }, 400);
    };
}