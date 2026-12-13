// Supabase Edge Function: Automatic WhatsApp & Email Notification to Store Manager on Customer Payment
// Deploy with: supabase functions deploy notify-store-manager
// Configure secrets with:
//   supabase secrets set RESEND_API_KEY=... EMAIL_FROM=... WHATSAPP_CLOUD_TOKEN=... WHATSAPP_PHONE_NUMBER_ID=...

import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

function getAllowedOrigins(): string[] {
  const raw = Deno.env.get('ALLOWED_ORIGINS') || '';
  return raw
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

function getCorsHeaders(req: Request): Record<string, string> {
  const requestOrigin = (req.headers.get('Origin') || '').trim();
  const allowedOrigins = getAllowedOrigins();
  let allowOrigin = '';

  if (allowedOrigins.length > 0) {
    if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
      allowOrigin = requestOrigin;
    }
  } else if (requestOrigin) {
    try {
      const parsed = new URL(requestOrigin);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        allowOrigin = parsed.origin;
      }
    } catch {
      allowOrigin = '';
    }
  }

  return {
    ...(allowOrigin ? { 'Access-Control-Allow-Origin': allowOrigin, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-proxy-secret, x-auth-provider, x-admin-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

async function verifySignedAdminToken(token: string): Promise<boolean> {
  const secret = (Deno.env.get('ADMIN_SESSION_SECRET') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (!secret) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [body, sig] = parts;
  if (!body || !sig || !/^[a-f0-9]{64}$/i.test(sig)) return false;

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
    const expectedHex = Array.from(new Uint8Array(mac))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    if (!timingSafeEqualStr(expectedHex, sig.toLowerCase())) return false;

    const padded = body.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (body.length % 4)) % 4);
    const parsed = JSON.parse(atob(padded));
    return Boolean(
      parsed &&
        parsed.v === 1 &&
        parsed.exp &&
        Date.now() <= Number(parsed.exp) &&
        (parsed.role === 'admin' || parsed.role === 'store_manager')
    );
  } catch {
    return false;
  }
}

async function verifyCaller(req: Request): Promise<boolean> {
  const notifySecret = (Deno.env.get('ADMIN_NOTIFY_SECRET') || Deno.env.get('ADMIN_SYNC_SECRET') || '').trim();
  const providedSecret = (req.headers.get('X-Admin-Secret') || '').trim();
  if (notifySecret && providedSecret && timingSafeEqualStr(providedSecret, notifySecret)) {
    return true;
  }

  const authHeader = (req.headers.get('Authorization') || '').trim();
  if (!authHeader.startsWith('Bearer ')) {
    return false;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return false;

  if (await verifySignedAdminToken(token)) {
    return true;
  }

  const providerHint = (req.headers.get('X-Auth-Provider') || '').trim().toLowerCase();

  // 1. Firebase Google ID token check
  const firebaseApiKey = (Deno.env.get('FIREBASE_WEB_API_KEY') || '').trim();
  const firebaseProjectId = (Deno.env.get('FIREBASE_PROJECT_ID') || '').trim();
  if (firebaseApiKey && (providerHint === 'firebase' || !providerHint)) {
    try {
      const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: token }),
        }
      );
      if (lookupRes.ok) {
        const data = await lookupRes.json();
        const user = Array.isArray(data?.users) ? data.users[0] : null;
        if (user?.localId && user?.email) {
          if (!firebaseProjectId) return true;
          const parts = token.split('.');
          if (parts.length === 3) {
            const payloadJson = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
            const payload = JSON.parse(payloadJson);
            if (payload?.aud === firebaseProjectId) return true;
          }
        }
      }
    } catch {
      // fall through
    }
  }

  // 2. Supabase Auth JWT check
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').trim();
  const supabaseServiceKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (supabaseUrl && supabaseServiceKey) {
    try {
      const supabase = createClient(supabaseUrl, supabaseServiceKey);
      const { data, error } = await supabase.auth.getUser(token);
      if (!error && data?.user?.id) {
        return true;
      }
    } catch {
      // fall through
    }
  }

  return false;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizePhoneDigits(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host === '::1' ||
      host === '0.0.0.0' ||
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
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const authorized = await verifyCaller(req);
  if (!authorized) {
    return new Response(
      JSON.stringify({ success: false, error: 'Authentication required to dispatch store notifications.' }),
      {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  try {
    const body = await req.json();
    const orderNumber = String(body.orderNumber || '').trim().slice(0, 64);
    const storeName = String(body.storeName || '').trim().slice(0, 120);
    const recipientEmail = String(body.recipientEmail || '').trim().slice(0, 160);
    const recipientWhatsApp = normalizePhoneDigits(String(body.recipientWhatsApp || ''));
    const subject = String(body.subject || `New Paid Order #${orderNumber}`).replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
    const textBody = String(body.textBody || '').slice(0, 8000);
    const whatsappMessage = String(body.whatsappMessage || textBody).slice(0, 4000);
    const sendEmail = body.sendEmail !== false;
    const sendWhatsApp = body.sendWhatsApp !== false;

    if (!orderNumber || !storeName) {
      return new Response(JSON.stringify({ success: false, error: 'Missing required orderNumber or storeName' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const emailFrom = Deno.env.get('EMAIL_FROM') || 'FarmlyKart Orders <onboarding@resend.dev>';
    const resendKey = Deno.env.get('RESEND_API_KEY') || '';
    const brevoKey = Deno.env.get('BREVO_API_KEY') || '';
    const emailWebhookUrl = Deno.env.get('EMAIL_WEBHOOK_URL') || '';

    const waCloudToken = Deno.env.get('WHATSAPP_CLOUD_TOKEN') || '';
    const waPhoneId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') || '';
    const twilioSid = Deno.env.get('TWILIO_ACCOUNT_SID') || '';
    const twilioToken = Deno.env.get('TWILIO_AUTH_TOKEN') || '';
    const twilioFrom = Deno.env.get('TWILIO_WHATSAPP_FROM') || '';
    const waWebhookUrl = Deno.env.get('WHATSAPP_WEBHOOK_URL') || '';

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

      if (resendKey) {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from: emailFrom, to: [recipientEmail], subject, text: textBody, html: htmlBody }),
        });
        return {
          attempted: true,
          sent: res.ok,
          provider: 'resend',
          recipient: recipientEmail,
          reason: res.ok ? 'sent' : `http_${res.status}`,
        };
      }

      if (brevoKey) {
        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: { 'api-key': brevoKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sender: { name: 'FarmlyKart Orders', email: emailFrom.replace(/^.*<([^>]+)>.*$/, '$1') },
            to: [{ email: recipientEmail }],
            subject,
            textContent: textBody,
            htmlContent: htmlBody,
          }),
        });
        return {
          attempted: true,
          sent: res.ok,
          provider: 'brevo',
          recipient: recipientEmail,
          reason: res.ok ? 'sent' : `http_${res.status}`,
        };
      }

      if (emailWebhookUrl && isSafeWebhookUrl(emailWebhookUrl)) {
        const res = await fetch(emailWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: recipientEmail, subject, text: textBody, html: htmlBody, orderNumber, storeName }),
        });
        return {
          attempted: true,
          sent: res.ok,
          provider: 'webhook',
          recipient: recipientEmail,
          reason: res.ok ? 'sent' : `http_${res.status}`,
        };
      }

      return { attempted: false, sent: false, provider: null, recipient: recipientEmail, reason: 'provider_not_configured' };
    };

    const dispatchWhatsApp = async () => {
      if (!sendWhatsApp) {
        return { attempted: false, sent: false, provider: null, recipient: recipientWhatsApp, reason: 'disabled' };
      }
      if (!recipientWhatsApp || recipientWhatsApp.length < 10) {
        return { attempted: false, sent: false, provider: null, recipient: recipientWhatsApp, reason: 'missing_whatsapp_number' };
      }

      if (waCloudToken && waPhoneId) {
        const res = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`, {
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
        return {
          attempted: true,
          sent: res.ok,
          provider: 'meta_cloud',
          recipient: recipientWhatsApp,
          reason: res.ok ? 'sent' : `http_${res.status}`,
        };
      }

      if (twilioSid && twilioToken && twilioFrom) {
        const auth = btoa(`${twilioSid}:${twilioToken}`);
        const formParams = new URLSearchParams();
        formParams.set('From', twilioFrom.startsWith('whatsapp:') ? twilioFrom : `whatsapp:+${twilioFrom.replace(/\D/g, '')}`);
        formParams.set('To', `whatsapp:+${recipientWhatsApp}`);
        formParams.set('Body', whatsappMessage);

        const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`, {
          method: 'POST',
          headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: formParams.toString(),
        });
        return {
          attempted: true,
          sent: res.ok,
          provider: 'twilio',
          recipient: recipientWhatsApp,
          reason: res.ok ? 'sent' : `http_${res.status}`,
        };
      }

      if (waWebhookUrl && isSafeWebhookUrl(waWebhookUrl)) {
        const res = await fetch(waWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: recipientWhatsApp, phone: recipientWhatsApp, message: whatsappMessage, orderNumber, storeName }),
        });
        return {
          attempted: true,
          sent: res.ok,
          provider: 'webhook',
          recipient: recipientWhatsApp,
          reason: res.ok ? 'sent' : `http_${res.status}`,
        };
      }

      return { attempted: false, sent: false, provider: null, recipient: recipientWhatsApp, reason: 'provider_not_configured' };
    };

    const [emailResult, whatsappResult] = await Promise.all([dispatchEmail(), dispatchWhatsApp()]);

    return new Response(
      JSON.stringify({
        success: true,
        email: emailResult,
        whatsapp: whatsappResult,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ success: false, error: err instanceof Error ? err.message : 'Notification dispatch failed' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
