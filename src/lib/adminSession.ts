/**
 * In-memory store for the server-signed Admin / Store Manager Bearer token.
 * Intentionally kept strictly in JavaScript memory (never localStorage or sessionStorage)
 * so credentials cannot be forged or exfiltrated from browser storage.
 */

let inMemoryAdminToken: string | null = null;

export function setAdminSessionToken(token: string | null): void {
  inMemoryAdminToken = token && token.trim() ? token.trim() : null;
}

export function getAdminSessionToken(): string | null {
  return inMemoryAdminToken;
}

export function clearAdminSessionToken(): void {
  inMemoryAdminToken = null;
}

export function getAdminAuthHeaders(): Record<string, string> {
  if (!inMemoryAdminToken) return {};
  return {
    Authorization: `Bearer ${inMemoryAdminToken}`,
  };
}
