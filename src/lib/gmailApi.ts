const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export interface GmailProfile {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  snippet: string;
  labelIds: string[];
  subject: string;
  from: string;
  to: string;
  date: string;
  isUnread: boolean;
}

export interface GmailMessageDetail extends GmailMessageSummary {
  bodyText: string;
}

export interface GmailLabel {
  id: string;
  name: string;
  type: string;
}

interface RawGmailHeader {
  name?: string;
  value?: string;
}

interface RawGmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: RawGmailPart[];
}

interface RawGmailMessage {
  id: string;
  threadId: string;
  snippet?: string;
  labelIds?: string[];
  payload?: {
    headers?: RawGmailHeader[];
    mimeType?: string;
    body?: { data?: string };
    parts?: RawGmailPart[];
  };
}

function getHeader(headers: RawGmailHeader[] | undefined, name: string): string {
  if (!headers) return '';
  const match = headers.find((h) => (h.name || '').toLowerCase() === name.toLowerCase());
  return match?.value || '';
}

function decodeBase64UrlToUtf8(base64Url: string): string {
  try {
    const normalized = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const binary = atob(normalized + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function encodeUtf8ToBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractPlainTextFromPayload(payload?: RawGmailMessage['payload']): string {
  if (!payload) return '';

  const walk = (part: RawGmailPart, targetMime: string): string | null => {
    if (part.mimeType === targetMime && part.body?.data) {
      return decodeBase64UrlToUtf8(part.body.data);
    }
    if (Array.isArray(part.parts)) {
      for (const child of part.parts) {
        const found = walk(child, targetMime);
        if (found) return found;
      }
    }
    return null;
  };

  const plain = walk(payload, 'text/plain');
  if (plain) return plain.trim();

  const html = walk(payload, 'text/html');
  if (html) return stripHtmlToPlainText(html);

  if (payload.body?.data) {
    return decodeBase64UrlToUtf8(payload.body.data).trim();
  }

  return '';
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function encodeMimeHeader(value: string): string {
  const clean = sanitizeHeaderValue(value);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

function buildRawRfc2822Message(params: { to: string; subject: string; body: string }): string {
  const to = sanitizeHeaderValue(params.to);
  const subject = encodeMimeHeader(params.subject);
  const lines = [
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.body,
  ];
  return encodeUtf8ToBase64Url(lines.join('\r\n'));
}

async function gmailFetch<T>(accessToken: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    let errMsg = `Gmail request failed (${res.status})`;
    try {
      const errData = await res.json();
      if (errData?.error?.message) errMsg = errData.error.message;
    } catch {
      // ignore parse failure
    }
    const err = new Error(errMsg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  if (res.status === 204) return {} as T;
  return (await res.json()) as T;
}

export async function fetchGmailProfile(accessToken: string): Promise<GmailProfile> {
  return gmailFetch<GmailProfile>(accessToken, '/profile');
}

export async function listGmailLabels(accessToken: string): Promise<GmailLabel[]> {
  const data = await gmailFetch<{ labels?: GmailLabel[] }>(accessToken, '/labels');
  return data.labels || [];
}

export async function listGmailMessages(
  accessToken: string,
  options: { query?: string; labelIds?: string[]; maxResults?: number } = {}
): Promise<GmailMessageSummary[]> {
  const params = new URLSearchParams();
  params.set('maxResults', String(options.maxResults ?? 20));
  if (options.query?.trim()) {
    params.set('q', options.query.trim());
  }
  if (options.labelIds?.length) {
    for (const labelId of options.labelIds) {
      params.append('labelIds', labelId);
    }
  }

  const list = await gmailFetch<{ messages?: { id: string; threadId: string }[] }>(
    accessToken,
    `/messages?${params.toString()}`
  );

  const ids = (list.messages || []).slice(0, options.maxResults ?? 20);
  if (ids.length === 0) return [];

  const details = await Promise.all(
    ids.map((m) =>
      gmailFetch<RawGmailMessage>(
        accessToken,
        `/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`
      ).catch(() => null)
    )
  );

  return details
    .filter((d): d is RawGmailMessage => Boolean(d))
    .map((msg) => {
      const headers = msg.payload?.headers;
      const labelIds = msg.labelIds || [];
      return {
        id: msg.id,
        threadId: msg.threadId,
        snippet: msg.snippet || '',
        labelIds,
        subject: getHeader(headers, 'Subject') || '(No Subject)',
        from: getHeader(headers, 'From') || 'Unknown Sender',
        to: getHeader(headers, 'To') || '',
        date: getHeader(headers, 'Date') || '',
        isUnread: labelIds.includes('UNREAD'),
      };
    });
}

export async function getGmailMessageDetail(
  accessToken: string,
  messageId: string
): Promise<GmailMessageDetail> {
  const msg = await gmailFetch<RawGmailMessage>(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}?format=full`
  );
  const headers = msg.payload?.headers;
  const labelIds = msg.labelIds || [];

  return {
    id: msg.id,
    threadId: msg.threadId,
    snippet: msg.snippet || '',
    labelIds,
    subject: getHeader(headers, 'Subject') || '(No Subject)',
    from: getHeader(headers, 'From') || 'Unknown Sender',
    to: getHeader(headers, 'To') || '',
    date: getHeader(headers, 'Date') || '',
    isUnread: labelIds.includes('UNREAD'),
    bodyText: extractPlainTextFromPayload(msg.payload) || msg.snippet || '',
  };
}

export async function sendGmailMessage(
  accessToken: string,
  params: { to: string; subject: string; body: string }
): Promise<{ id: string; threadId: string }> {
  const raw = buildRawRfc2822Message(params);
  return gmailFetch<{ id: string; threadId: string }>(accessToken, '/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw }),
  });
}

export async function createGmailDraft(
  accessToken: string,
  params: { to: string; subject: string; body: string }
): Promise<{ id: string }> {
  const raw = buildRawRfc2822Message(params);
  return gmailFetch<{ id: string }>(accessToken, '/drafts', {
    method: 'POST',
    body: JSON.stringify({ message: { raw } }),
  });
}

export async function trashGmailMessage(accessToken: string, messageId: string): Promise<void> {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/trash`, {
    method: 'POST',
  });
}

export async function modifyGmailMessageLabels(
  accessToken: string,
  messageId: string,
  params: { addLabelIds?: string[]; removeLabelIds?: string[] }
): Promise<void> {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/modify`, {
    method: 'POST',
    body: JSON.stringify({
      addLabelIds: params.addLabelIds || [],
      removeLabelIds: params.removeLabelIds || [],
    }),
  });
}
