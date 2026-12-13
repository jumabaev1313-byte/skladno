import fs from "node:fs";
import { execSync } from "node:child_process";
import { writePostgresSchema } from "./prisma-schema.mjs";

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[match[1]]) process.env[match[1]] = value;
  }
}

loadEnv(".env.neon");

if (!process.env.DATABASE_URL?.startsWith("postgres")) {
  console.error("Задайте DATABASE_URL от Neon в .env.neon");
  process.exit(1);
}
if (!process.env.DATABASE_URL_UNPOOLED) {
  console.error("Задайте DATABASE_URL_UNPOOLED от Neon в .env.neon");
  process.exit(1);
}

const schema = writePostgresSchema();
console.log("Создаю таблицы в Neon…");
execSync(`npx prisma db push --schema "${schema}" --skip-generate`, {
  stdio: "inherit",
  env: process.env,
});
console.log("Готово: схема в Neon создана.");
