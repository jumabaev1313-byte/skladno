import { SignJWT } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sessionKey, verifySessionToken, type Sess } from "./token";

export type { Sess };

export async function setSession(u: Sess) {
  const t = await new SignJWT({ ...u })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("7d")
    .sign(sessionKey());
  // На сервере за Caddy всегда HTTPS. Для локального `next start` по http
  // можно временно поставить COOKIE_SECURE=false.
  const secure = process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE !== "false"
    : process.env.NODE_ENV === "production";
  (await cookies()).set("s", t, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 604800 });
}

export async function clearSession() {
  (await cookies()).delete("s");
}

export async function me(): Promise<Sess | null> {
  const t = (await cookies()).get("s")?.value;
  return verifySessionToken(t);
}

export async function need() {
  const u = await me();
  if (!u) redirect("/login");
  return u;
}
