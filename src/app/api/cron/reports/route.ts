import { runMorningReports } from "../../../../../bot/app";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get("authorization");
  const key = new URL(req.url).searchParams.get("key");
  return header === `Bearer ${secret}` || key === secret;
}

// Вызывается по расписанию (GitHub Actions / Vercel Cron).
// Отправляет утреннюю сводку тем компаниям, у которых подошло время.
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) {
    return Response.json({ ok: false, error: "CRON_SECRET is not set" }, { status: 500 });
  }
  if (!authorized(req)) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  await runMorningReports();
  return Response.json({ ok: true, at: new Date().toISOString() });
}
