import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export type Sess = { id: string; companyId: string; role: string; name: string };

const key = () => {
  const s = process.env.SESSION_SECRET ?? (process.env.NODE_ENV === "production" ? "" : "dev-only-secret-change-me-0123456789");
  if (s.length < 16) throw new Error("Задайте SESSION_SECRET (не короче 16 символов)");
  return new TextEncoder().encode(s);
};

export async function setSession(u: Sess) {
  const t = await new SignJWT({ ...u }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("7d").sign(key());
  // На сервере за Caddy всегда HTTPS. Для локального `next start` по http
  // можно временно поставить COOKIE_SECURE=false.
  const secure = process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE !== "false"
    : process.env.NODE_ENV === "production";
  (await cookies()).set("s", t, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 604800 });
}
export async function clearSession() { (await cookies()).delete("s"); }
export async function me(): Promise<Sess | null> {
  const t = (await cookies()).get("s")?.value;
  if (!t) return null;
  try { return (await jwtVerify(t, key())).payload as unknown as Sess; } catch { return null; }
}
export async function need() {
  const u = await me();
  if (!u) redirect("/login");
  return u;
}
