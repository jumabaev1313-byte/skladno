import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { prisma } from "../src/lib/db";
import {
  dueReport,
  lastDayOfMonth,
  monthRange,
  previousPeriod,
} from "../src/lib/report-schedule";
import { claimReportLog, sendMonthlyReport } from "../src/lib/monthly-report";

const TZ = "Asia/Tashkent";
// Ташкент = UTC+5, поэтому 06:00 UTC — это 11:00 местного времени.
const local = (iso: string) => new Date(iso);

beforeAll(() => {
  execSync("npx prisma db push --skip-generate --force-reset", {
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });
});

beforeEach(async () => {
  for (const model of [prisma.reportLog, prisma.movement, prisma.stock, prisma.product, prisma.user, prisma.company]) {
    await (model as any).deleteMany();
  }
});

describe("дата месячного отчёта", () => {
  it("последний день февраля: 28 в обычный год и 29 в високосный", () => {
    expect(lastDayOfMonth(2026, 2)).toBe(28);
    expect(lastDayOfMonth(2028, 2)).toBe(29);
    expect(lastDayOfMonth(2026, 4)).toBe(30);
    expect(lastDayOfMonth(2026, 12)).toBe(31);
  });

  it("отчёт за прошлый месяц уходит 28 февраля в выбранный час", () => {
    const company = { reportEnabled: true, reportDay: 28, reportHour: 9 };
    const before = dueReport(company, local("2026-02-28T03:59:00Z"), TZ); // 08:59 местного
    expect(before?.period).toBe("2025-12"); // последнее срабатывание — 28 января
    const after = dueReport(company, local("2026-02-28T04:00:00Z"), TZ); // 09:00 местного
    expect(after?.period).toBe("2026-01");
  });

  it("«последний день месяца» в феврале срабатывает 28-го, а не 30-го", () => {
    const company = { reportEnabled: true, reportDay: 0, reportHour: 9 };
    expect(dueReport(company, local("2026-02-27T06:00:00Z"), TZ)?.period).toBe("2025-12");
    const due = dueReport(company, local("2026-02-28T06:00:00Z"), TZ);
    expect(due?.period).toBe("2026-01");
    expect(due?.occurrence.toISOString()).toBe("2026-02-28T04:00:00.000Z");
  });

  it("пропущенный день не теряет отчёт: он отправится при следующей проверке", () => {
    const company = { reportEnabled: true, reportDay: 1, reportHour: 9 };
    // Cron не сработал 1 марта, проверка пришла 3 марта.
    const due = dueReport(company, local("2026-03-03T06:00:00Z"), TZ);
    expect(due?.period).toBe("2026-02");
  });

  it("выключенный отчёт не срабатывает", () => {
    expect(dueReport({ reportEnabled: false, reportDay: 1, reportHour: 9 }, local("2026-03-03T06:00:00Z"), TZ)).toBeNull();
  });

  it("период и границы месяца считаются по Ташкенту", () => {
    const { start, end } = monthRange("2026-02", TZ);
    expect(start.toISOString()).toBe("2026-01-31T19:00:00.000Z");
    expect(end.toISOString()).toBe("2026-02-28T19:00:00.000Z");
    expect(previousPeriod("2026-01")).toBe("2025-12");
    expect(previousPeriod("2026-03")).toBe("2026-02");
  });
});

describe("защита от повторного отчёта", () => {
  it("один период нельзя отметить дважды", async () => {
    const company = await prisma.company.create({ data: { name: "Отчётная" } });
    const first = await claimReportLog(company.id, "2026-02");
    expect(first).not.toBeNull();
    const second = await claimReportLog(company.id, "2026-02");
    expect(second).toBeNull();
    expect(await prisma.reportLog.count({ where: { companyId: company.id, period: "2026-02" } })).toBe(1);
  });

  it("повторная отправка за тот же период пропускается", async () => {
    const company = await prisma.company.create({ data: { name: "Отчётная" } });
    const now = local("2026-03-03T06:00:00Z");
    const first = await sendMonthlyReport(company.id, { period: "2026-02", now });
    expect(first.ok).toBe(true);
    const second = await sendMonthlyReport(company.id, { period: "2026-02", now });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe("already_sent");
    expect(await prisma.reportLog.count()).toBe(1);
  });

  it("другой период отправляется отдельно", async () => {
    const company = await prisma.company.create({ data: { name: "Отчётная" } });
    await claimReportLog(company.id, "2026-01");
    const next = await claimReportLog(company.id, "2026-02");
    expect(next).not.toBeNull();
    expect(await prisma.reportLog.count({ where: { companyId: company.id } })).toBe(2);
  });
});
