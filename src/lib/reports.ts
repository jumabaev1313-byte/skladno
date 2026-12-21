export type ReportMovement = {
  type: "IN" | "OUT";
  kind: "normal" | "inventory" | "reversal" | "return";
  quantity: number;
  returnOfId?: string | null;
};

export type MovementReportTotals = {
  incomeQty: number;
  incomeValue: number;
  incomeCount: number;
  expenseQty: number;
  expenseValue: number;
  expenseCount: number;
};

// Общий расчёт для отчётов.
// Расход = OUT kind=normal минус IN kind=return минус IN kind=reversal, отменяющий расход.
// Приход = только IN kind=normal.
// Корректировки инвентаризации в расход/приход отчёта не включать.
export function movementReportTotals<T extends ReportMovement>(
  movements: T[],
  valueOf: (m: T) => number = (m) => m.quantity,
) {
  let incomeQty = 0;
  let incomeValue = 0;
  let incomeCount = 0;
  let expenseQty = 0;
  let expenseValue = 0;
  let expenseCount = 0;

  for (const m of movements) {
    if (m.kind === "inventory") continue;
    const value = valueOf(m);

    if (m.type === "IN" && m.kind === "normal") {
      incomeQty += m.quantity;
      incomeValue += value;
      incomeCount += 1;
      continue;
    }
    if (m.type === "OUT" && m.kind === "normal") {
      expenseQty += m.quantity;
      expenseValue += value;
      expenseCount += 1;
      continue;
    }
    if (m.type === "IN" && m.kind === "return") {
      // Возврат материала уменьшает расход.
      expenseQty -= m.quantity;
      expenseValue -= value;
      continue;
    }
    // Отмена расхода: cancelMovement создаёт IN+reversal для исходного OUT.
    if (m.type === "IN" && m.kind === "reversal") {
      expenseQty -= m.quantity;
      expenseValue -= value;
      expenseCount = Math.max(0, expenseCount - 1);
      continue;
    }
    // Отмена возврата: cancelMovement создаёт OUT+reversal с returnOfId исходного расхода.
    // Это возвращает расход обратно (нейтрализует эффект возврата).
    if (m.type === "OUT" && m.kind === "reversal" && m.returnOfId) {
      expenseQty += m.quantity;
      expenseValue += value;
      continue;
    }
    // Отмена прихода: OUT+reversal без returnOfId.
    if (m.type === "OUT" && m.kind === "reversal" && !m.returnOfId) {
      incomeQty = Math.max(0, incomeQty - m.quantity);
      incomeValue = Math.max(0, incomeValue - value);
      incomeCount = Math.max(0, incomeCount - 1);
      continue;
    }
    // OUT+reversal без returnOfId отменяет приход (IN normal) — по правилу расход не меняем.
  }

  return {
    incomeQty,
    incomeValue,
    incomeCount,
    expenseQty: Math.max(0, expenseQty),
    expenseValue: Math.max(0, expenseValue),
    expenseCount,
  };
}

export function getProductReport<T extends ReportMovement>(movements: T[], valueOf?: (m: T) => number) {
  return movementReportTotals(movements, valueOf);
}

export function getTopProducts<T extends ReportMovement & { productId: string; productName?: string }>(
  movements: T[],
  limit = 10,
) {
  const byProduct = new Map<string, { productId: string; productName: string; expenseQty: number }>();
  for (const m of movements) {
    if (m.kind === "inventory") continue;
    const row = byProduct.get(m.productId) ?? {
      productId: m.productId,
      productName: m.productName ?? m.productId,
      expenseQty: 0,
    };
    if (m.type === "OUT" && m.kind === "normal") row.expenseQty += m.quantity;
    if (m.type === "IN" && (m.kind === "return" || m.kind === "reversal")) row.expenseQty -= m.quantity;
    if (m.type === "OUT" && m.kind === "reversal" && m.returnOfId) row.expenseQty += m.quantity;
    byProduct.set(m.productId, row);
  }
  return [...byProduct.values()]
    .map((r) => ({ ...r, expenseQty: Math.max(0, r.expenseQty) }))
    .filter((r) => r.expenseQty > 0)
    .sort((a, b) => b.expenseQty - a.expenseQty)
    .slice(0, limit);
}

export function getDemandForecast<T extends ReportMovement & { productId: string; productName?: string }>(
  movements: T[],
  days: number,
) {
  const safeDays = Number.isFinite(days) && days > 0 ? days : 30;
  return getTopProducts(movements, Number.MAX_SAFE_INTEGER).map((r) => ({
    ...r,
    avgPerDay: r.expenseQty / safeDays,
  }));
}

export function buildEveningDigest<T extends ReportMovement>(movements: T[]) {
  const totals = movementReportTotals(movements);
  return {
    ...totals,
    // Совместимость: поля, удобные для текстовой сводки.
    incoming: totals.incomeCount,
    outgoing: totals.expenseCount,
    netExpenseQty: totals.expenseQty,
  };
}
