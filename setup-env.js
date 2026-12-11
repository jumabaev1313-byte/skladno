const fs = require("fs");
const crypto = require("crypto");

const token = process.argv[2];
if (!token || token.length < 20) {
  console.log('Запуск: node setup-env.js "ТОКЕН_ОТ_BOTFATHER"');
  process.exit(1);
}

const env = [
  'DATABASE_URL="file:./dev.db"',
  `SESSION_SECRET="${crypto.randomBytes(32).toString("hex")}"`,
  `TELEGRAM_BOT_TOKEN="${token}"`,
].join("\n") + "\n";

fs.writeFileSync(".env", env);
console.log("Файл .env создан.");
