import { jwtVerify } from "jose";

export type Sess = { id: string; companyId: string; role: string; name: string };

export function sessionKey() {
  const s =
    process.env.SESSION_SECRET ??
    (process.env.NODE_ENV === "production" ? "" : "dev-only-secret-change-me-0123456789");
  if (s.length < 16) throw new Error("Задайте SESSION_SECRET (не короче 16 символов)");
  return new TextEncoder().encode(s);
}

export async function verifySessionToken(token: string | undefined): Promise<Sess | null> {
  if (!token) return null;
  try {
    return (await jwtVerify(token, sessionKey())).payload as unknown as Sess;
  } catch {
    return null;
  }
}
