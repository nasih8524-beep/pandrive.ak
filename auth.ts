export const AUTH_SESSION_KEY = "pendrive_ak_session";
export const VALID_USERNAMES = ["anshifak"];
export const VALID_PASSWORD = "12345678910";

export function validateCredentials(username: string, password: string): boolean {
  const normalizedUser = username.trim().toLowerCase();
  const normalizedPass = password.trim();
  return VALID_USERNAMES.includes(normalizedUser) && normalizedPass === VALID_PASSWORD;
}

export function getSavedSession(): string | null {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(AUTH_SESSION_KEY);
}

export function saveSession(displayName: string): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(AUTH_SESSION_KEY, displayName);
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(AUTH_SESSION_KEY);
}
