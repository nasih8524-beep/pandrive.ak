import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { VALID_PASSWORD, VALID_USERNAMES } from "./auth";

export const AUTH_COOKIE_NAME = "pendrive_ak_token";

function getSigningSecret(): string {
  return process.env.VAULT_SECRET || `pendrive-ak:${VALID_USERNAMES[0]}:${VALID_PASSWORD}`;
}

export function createAuthToken(username: string): string {
  const payload = Buffer.from(
    JSON.stringify({ u: username, iat: Date.now() }),
    "utf8"
  ).toString("base64url");
  const sig = createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyAuthToken(token: string | undefined | null): string | null {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".", 2);
  if (!payload || !sig) return null;

  const expectedSig = createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u?: string };
    return parsed.u || null;
  } catch {
    return null;
  }
}

export async function getAuthenticatedUser(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  return verifyAuthToken(token);
}
