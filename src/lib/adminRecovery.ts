import { supabase, resilientUpdate } from './supabase';
import { getAdminAuthHeaders } from './adminSession';

export const ADMIN_RECOVERY_EMAIL_KEY = 'farmlykart_admin_recovery_email';
export const DEFAULT_FALLBACK_ADMIN_EMAIL = 'admin@farmlykart.internal';

function generateSecure6DigitCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

/**
 * Retrieves the currently linked admin recovery email from database or local storage cache
 */
export async function getLinkedAdminEmail(): Promise<string> {
  let cached = '';
  if (typeof window !== 'undefined') {
    cached = localStorage.getItem(ADMIN_RECOVERY_EMAIL_KEY) || '';
  }

  try {
    const { data } = await supabase
      .from('admin_config')
      .select('admin_email')
      .eq('id', 1)
      .maybeSingle();

    if (data?.admin_email && typeof data.admin_email === 'string') {
      const email = data.admin_email.trim();
      if (email && typeof window !== 'undefined') {
        localStorage.setItem(ADMIN_RECOVERY_EMAIL_KEY, email);
      }
      return email;
    }
  } catch {
    // ignore
  }

  return cached;
}

/**
 * Sets and links a new recovery email for the platform administrator
 */
export async function setLinkedAdminEmail(
  email: string
): Promise<{ success: boolean; message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { success: false, message: 'Please provide a valid email address.' };
  }

  if (typeof window !== 'undefined') {
    localStorage.setItem(ADMIN_RECOVERY_EMAIL_KEY, cleanEmail);
    window.dispatchEvent(
      new CustomEvent('farmlykart_admin_email_updated', {
        detail: { email: cleanEmail },
      })
    );
  }

  try {
    await resilientUpdate('admin_config', 'id', 1, {
      admin_email: cleanEmail,
    });
  } catch (err) {
    console.warn('[FarmlyKart] Database admin_email update notice:', err);
  }

  return { success: true, message: `Recovery email linked successfully to ${cleanEmail}` };
}

/**
 * Updates the signed-in Admin or Store Manager password strictly via the
 * server-side authenticated endpoint (hashed with scrypt on the server).
 */
export async function updateAuthenticatedAdminPassword(params: {
  newPassword: string;
  email?: string;
}): Promise<{ success: boolean; message: string }> {
  const newPass = params.newPassword.trim();
  if (newPass.length < 6 || newPass.length > 128) {
    return { success: false, message: 'Password must be between 6 and 128 characters.' };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...getAdminAuthHeaders(),
  };

  if (!headers.Authorization) {
    return {
      success: false,
      message: 'Your admin session has expired. Please sign in again to update your password.',
    };
  }

  try {
    const res = await fetch('/api/admin/update-password', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        newPassword: newPass,
        ...(params.email ? { email: params.email.trim().toLowerCase() } : {}),
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return {
        success: false,
        message: data?.error || 'Could not update password on the server.',
      };
    }

    return {
      success: true,
      message: data?.message || 'Password updated securely!',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Unable to reach server to update password.',
    };
  }
}

/**
 * Dispatches a test verification email to verify the linked recovery email address.
 * Never logs verification codes to localStorage or returns plaintext credentials.
 */
export async function sendRecoveryEmailTest(params: {
  role: 'admin' | 'store_manager';
  email: string;
  storeName?: string;
}): Promise<{
  success: boolean;
  message: string;
  email: string;
}> {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { success: false, message: 'Invalid email address provided.', email: '' };
  }

  const authHeaders = getAdminAuthHeaders();
  if (!authHeaders.Authorization) {
    return { success: false, message: 'Admin session required to send a test email.', email: cleanEmail };
  }

  const testReference = generateSecure6DigitCode();
  const subject = `[FarmlyKart Security] Recovery Email Verification (#${testReference})`;
  const textBody = [
    'FarmlyKart Security & Access Management',
    '',
    `Recovery email check requested for: ${
      params.role === 'admin' ? 'Platform Admin' : `Store Manager (${params.storeName || 'Store'})`
    }`,
    `Linked Address: ${cleanEmail}`,
    `Verification Reference: ${testReference}`,
    '',
    'If you received this email, your recovery address is configured properly.',
  ].join('\n');

  try {
    const res = await fetch('/api/notify-store-manager', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({
        orderNumber: `SEC-${testReference}`,
        storeName: params.storeName || 'Platform Admin',
        recipientEmail: cleanEmail,
        subject,
        textBody,
        sendEmail: true,
        sendWhatsApp: false,
        isTest: true,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.email?.sent) {
      return {
        success: true,
        message: `Test verification email delivered to ${cleanEmail}.`,
        email: cleanEmail,
      };
    }

    return {
      success: true,
      message: `Test request processed for ${cleanEmail}. Configure RESEND_API_KEY, BREVO_API_KEY, or EMAIL_WEBHOOK_URL in server secrets for live inbox delivery.`,
      email: cleanEmail,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Failed to dispatch test verification email.',
      email: cleanEmail,
    };
  }
}
