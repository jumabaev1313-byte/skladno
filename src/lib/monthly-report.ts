import { prisma } from "./db";
import { appTimezone } from "./time";
import { fmtMoney, isLow, toCsv } from "./format";
import {
  dueReport,
  localDateLabel,
  manualReportPeriod,
  monthRange,
  periodTitle,
} from "./report-schedule";
import { createLoginToken, loginUrl } from "./login-tokens";
import { getAvailableStockMap } from "./reservations";
import { movementReportTotals } from "./reports";
import { appUrl, sendTelegram, sendTelegramDocument, type TelegramButton } from "./telegram";

export type MonthlyReport = Awaited<ReturnType<typeof buildMonthlyReport>>;

// Защита от дубля. Последний шанс не дать отправить один период дважды.
export async function claimReportLog(companyId: string, period: string) {
  try {
    return await prisma.reportLog.create({ data: { companyId, period, sentCount: 0 } });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return null;
    throw error;
  }
}

export async function buildMonthlyReport(companyId: string, period: string, now = new Date()) {
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) throw new Error("Компания не найдена");

  const timezone = appTimezone();
  const range = monthRange(period, timezone);
  const [products, movements] = await Promise.all([
    prisma.product.findMany({
      where: { companyId, isArchived: false },
      include: { stock: true },
      orderBy: { name: "asc" },
    }),
    prisma.movement.findMany({
      where: { companyId, createdAt: { gte: range.start, lt: range.end } },
      select: {
        type: true,
        kind: true,
        quantity: true,
        returnOfId: true,
        product: { select: { name: true, unit: true, purchasePrice: true } },
      },
    }),
  ]);

  const availableMap = await getAvailableStockMap(companyId, products.map((p) => p.id));
  const availableOf = (p: (typeof products)[number]) =>
    availableMap.get(p.id)?.available ?? (p.stock?.quantity ?? 0);

  const reportMoves = movements.map((m) => ({
    type: m.type as "IN" | "OUT",
    kind: m.kind as "normal" | "inventory" | "reversal" | "return",
    quantity: m.quantity,
    returnOfId: m.returnOfId,
    price: m.product.purchasePrice ?? 0,
  }));
  const totals = movementReportTotals(reportMoves, (m) => m.quantity * m.price);
  const stockValue = products.reduce(
    (sum, p) => sum + (p.stock?.quantity ?? 0) * (p.purchasePrice ?? 0),
    0,
  );
  const low = products.filter((p) => isLow(availableOf(p), p.minStock));

  return {
    company,
    period,
    now,
    timezone,
    stockDate: localDateLabel(now, timezone),
    products,
    availableOf,
    positions: products.length,
    stockValue,
    // Совместимость с существующими тестами/полями.
    incoming: movements.filter((m) => m.type === "IN" && m.kind === "normal"),
    outgoing: movements.filter((m) => m.type === "OUT" && m.kind === "normal"),
    inValue: totals.incomeValue,
    outValue: totals.expenseValue,
    outQty: totals.expenseQty,
    inQty: totals.incomeQty,
    outCount: totals.expenseCount,
    inCount: totals.incomeCount,
    low,
  };
}

export function buildReportCsv(report: MonthlyReport) {
  const rows: unknown[][] = [
    ["Код", "Название", "Остаток", "Доступно", "Минимум", "Закупочная цена", "Сумма", "Статус"],
    ...report.products.map((p) => {
      const qty = p.stock?.quantity ?? 0;
      const available = report.availableOf(p);
      return [
        p.code ?? "",
        p.name,
        qty,
        available,
        p.minStock,
        p.purchasePrice ?? "",
        qty * (p.purchasePrice ?? 0),
        isLow(available, p.minStock) ? "Ниже минимума" : "В норме",
      ];
    }),
  ];
  return "\uFEFF" + toCsv(rows);
}

export function buildReportMessage(report: MonthlyReport) {
  const { company, period } = report;
  const lines = [
    `📦 Месячный отчёт — ${company.name}`,
    `Период: ${periodTitle(period)}, остаток на ${report.stockDate}`,
    "",
    `Позиций на складе: ${report.positions}`,
    `Стоимость остатка: ${fmtMoney(report.stockValue)}`,
    `Приходы за месяц: ${report.inCount} · ${fmtMoney(report.inValue)}`,
    `Расходы за месяц: ${report.outQty} шт. · ${fmtMoney(report.outValue)}`,
    "",
  ];

  if (report.low.length === 0) {
    lines.push("Все товары в норме.");
  } else {
    lines.push(`Ниже минимума: ${report.low.length}`);
    for (const p of report.low.slice(0, 10)) {
      const line = `• ${p.code ? `${p.code} — ` : ""}${p.name}: ${report.availableOf(p)} ${p.unit} доступно, ${p.stock?.quantity ?? 0} ${p.unit} на складе (мин. ${p.minStock})`;
      if (lines.join("\n").length + line.length > 3800) break;
      lines.push(line);
    }
    if (report.low.length > 10) lines.push(`… ещё ${report.low.length - 10}`);
  }

  lines.push("", "Файлы приложены по кнопке ниже.");
  return lines.join("\n").slice(0, 4096);
}

async function reportButtons(userId: string): Promise<TelegramButton[][]> {
  if (!appUrl()) return [];
  try {
    const [cabinet, purchases] = await Promise.all([
      createLoginToken(userId, { redirectTo: "/dashboard", limitPerHour: 0 }),
      createLoginToken(userId, { redirectTo: "/purchases", limitPerHour: 0 }),
    ]);
    return [
      [{ text: "Открыть кабинет", url: loginUrl(cabinet.token) }],
      [{ text: "Список закупки", url: loginUrl(purchases.token) }],
    ];
  } catch (error) {
    console.error("Не удалось создать ссылки для отчёта:", error);
    return [];
  }
}

export async function sendMonthlyReport(
  companyId: string,
  options: { period?: string; manual?: boolean; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  const period = options.period ?? manualReportPeriod(now);
  const report = await buildMonthlyReport(companyId, period, now);
  const log = options.manual ? null : await claimReportLog(companyId, period);
  if (!options.manual && !log) return { ok: false as const, reason: "already_sent", period };

  const owners = await prisma.user.findMany({
    where: { companyId, role: "owner" },
    include: { telegramLinks: { where: { isActive: true } } },
  });
  const recipients = owners.flatMap((owner) =>
    owner.telegramLinks.map((link) => ({ ownerId: owner.id, telegramId: link.telegramId })),
  );

  const text = buildReportMessage(report);
  const csv = buildReportCsv(report);
  const filename = `sklad-${period}.csv`;
  let sent = 0;

  try {
    for (const recipient of recipients) {
      try {
        const buttons = await reportButtons(recipient.ownerId);
        const okText = await sendTelegram(recipient.telegramId, text, buttons);
        const okFile = await sendTelegramDocument(
          recipient.telegramId,
          filename,
          csv,
          `Файл товаров — ${periodTitle(period)}`,
        );
        if (okText || okFile) sent += 1;
        else console.error(`Месячный отчёт: не доставлен получателю ${recipient.telegramId}`);
      } catch (error) {
        // Ошибка одного получателя не останавливает отправку остальным.
        console.error(`Месячный отчёт: ошибка для ${recipient.telegramId}`, error);
      }
    }
  } finally {
    if (log) {
      if (recipients.length > 0 && sent === 0) {
        // Важная причина неуспеха: отпираем отметку, чтобы cron повторил попытку.
        await prisma.reportLog.delete({ where: { id: log.id } }).catch(() => undefined);
      } else {
        await prisma.reportLog
          .update({ where: { id: log.id }, data: { sentCount: sent } })
          .catch(() => undefined);
      }
    }
  }

  return { ok: true as const, period, sent, recipients: recipients.length };
}

// Cron: отправляет отчёт компаниям, у которых настало своё окно.
export async function runMonthlyReports(now = new Date()) {
  const timezone = appTimezone();
  const companies = await prisma.company.findMany({ where: { reportEnabled: true } });
  const results: Array<{ companyId: string; period: string; sent: number; skipped?: string }> = [];

  for (const company of companies) {
    const due = dueReport(company, now, timezone);
    if (!due) continue;
    const exists = await prisma.reportLog.findUnique({
      where: { companyId_period: { companyId: company.id, period: due.period } },
      select: { id: true },
    });
    if (exists) continue;

    try {
      const result = await sendMonthlyReport(company.id, { period: due.period, now });
      results.push({
        companyId: company.id,
        period: due.period,
        sent: result.ok ? result.sent : 0,
        ...(result.ok ? {} : { skipped: result.reason }),
      });
    } catch (error) {
      console.error(`Месячный отчёт: компания ${company.id}`, error);
      results.push({ companyId: company.id, period: due.period, sent: 0, skipped: "error" });
    }
  }

  return results;
}
