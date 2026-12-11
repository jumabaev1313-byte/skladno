import fs from "node:fs";
import path from "node:path";

// Prisma не умеет менять провайдера базы через переменную окружения.
// Локально и в тестах используем SQLite, а для Vercel/Neon генерируем
// временную схему с provider = "postgresql".
export const POSTGRES_SCHEMA = path.join("prisma", "schema.postgres.prisma");

export function usesPostgres(url = process.env.DATABASE_URL) {
  return typeof url === "string" && /^postgres(ql)?:\/\//.test(url);
}

export function writePostgresSchema() {
  const source = fs.readFileSync(path.join("prisma", "schema.prisma"), "utf8");
  const out = source
    .replace(/provider\s*=\s*"sqlite"/, 'provider = "postgresql"')
    .replace(
      /url\s*=\s*env\("DATABASE_URL"\)/,
      'url       = env("DATABASE_URL")\n  directUrl = env("DATABASE_URL_UNPOOLED")',
    );

  if (!out.includes('provider = "postgresql"') || !out.includes("directUrl")) {
    throw new Error("Не удалось подготовить PostgreSQL-схему Prisma");
  }

  fs.writeFileSync(POSTGRES_SCHEMA, out);
  return POSTGRES_SCHEMA;
}
