import { notFound } from "next/navigation";
import { need } from "./session";
import { isPlatformAdmin } from "./billing";

export async function requirePlatformAdmin() {
  const u = await need();
  if (!isPlatformAdmin(u.id)) notFound();
  return u;
}

export function logAdminAction(entry: {
  actorUserId: string;
  action: string;
  target?: string | null;
  meta?: Record<string, string | number | boolean | null>;
  at?: Date;
}) {
  // Structured server log only. No secrets, no personal data payloads, no codes.
  console.info("[admin-action]", {
    actorUserId: entry.actorUserId,
    action: entry.action,
    target: entry.target ?? null,
    meta: entry.meta ?? null,
    at: (entry.at ?? new Date()).toISOString(),
  });
}
