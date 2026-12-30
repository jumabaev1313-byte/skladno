import { prisma } from "./db";
import { isMissingExpenseTableError, EXPENSE_CATEGORIES, type ExpenseCategory } from "./admin-metrics";
import { AppError } from "./errors";

export type CreateExpenseInput = {
  actorUserId: string;
  date: Date;
  category: string;
  amount: number;
  note?: string | null;
};

export async function createExpense(input: CreateExpenseInput) {
  const category = String(input.category ?? "").trim();
  const note = String(input.note ?? "").trim() || null;
  const amount = input.amount;
  const date = input.date;

  if (!EXPENSE_CATEGORIES.includes(category as ExpenseCategory)) {
    throw new AppError("Некорректная категория расхода");
  }
  if (!Number.isSafeInteger(amount) || amount === 0) {
    throw new AppError("Сумма должна быть целым числом (не 0). Для корректировки используйте отрицательную сумму");
  }
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new AppError("Некорректная дата");
  }
  if (note && note.length > 500) {
    throw new AppError("Примечание слишком длинное (до 500 символов)");
  }

  try {
    const row = await (prisma as any).expense.create({
      data: {
        date,
        category,
        amount,
        note,
        createdBy: input.actorUserId,
      },
      select: { id: true },
    });
    return row as { id: string };
  } catch (error) {
    if (isMissingExpenseTableError(error)) {
      throw new AppError("Таблица расходов ещё не создана. Примените SQL-миграцию вручную.");
    }
    throw error;
  }
}
