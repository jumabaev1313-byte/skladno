import { execSync } from "node:child_process";
import { usesPostgres, writePostgresSchema } from "./prisma-schema.mjs";

// На Vercel DATABASE_URL указывает на Neon, поэтому генерируем клиент Prisma
// под PostgreSQL. Локально (file:...) остаётся обычный SQLite-клиент.
const schema = usesPostgres() ? writePostgresSchema() : "prisma/schema.prisma";
console.log(`Prisma: ${usesPostgres() ? "PostgreSQL" : "SQLite"}`);
execSync(`npx prisma generate --schema "${schema}"`, { stdio: "inherit" });
