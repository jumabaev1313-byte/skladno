import { bot, botCommands, runMorningReports } from "./app";

// Локальный запуск бота через long polling (npm run bot).
// На Vercel используется вебхук: src/app/api/telegram/route.ts.
let reportTimer: ReturnType<typeof setInterval> | undefined;

bot.start({
  onStart: async (me) => {
    console.log(`Бот @${me.username} запущен`);
    try {
      await bot.api.setMyCommands(botCommands);
    } catch (error) {
      console.error("Не удалось обновить меню команд:", error);
    }
    void runMorningReports();
    reportTimer = setInterval(() => void runMorningReports(), 60_000);
  },
});

const stop = () => {
  if (reportTimer) clearInterval(reportTimer);
  try {
    bot.stop();
  } catch {
    // Бот уже остановлен.
  }
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
