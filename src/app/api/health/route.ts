import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Проверка после деплоя: база подключена и это PostgreSQL (Neon).
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const url = process.env.DATABASE_URL ?? "";
    return Response.json({
      ok: true,
      db: url.startsWith("postgres") ? "postgres" : url.startsWith("file:") ? "sqlite" : "unknown",
    });
  } catch {
    return Response.json({ ok: false, error: "database unavailable" }, { status: 500 });
  }
}
