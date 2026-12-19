// Пустой штрихкод не должен создавать запись с пустой строкой: в базе храним null.
export function normalizeBarcode(value: unknown): string | null {
  const v = String(value ?? "").trim();
  return v ? v : null;
}

// Уникальность (companyId, barcode) нарушается — показываем понятную ошибку.
export function isBarcodeConflict(error: unknown): boolean {
  const err = error as { code?: string; meta?: { target?: unknown } };
  const target = err?.meta?.target;
  const fields = Array.isArray(target) ? target.map(String) : [String(target ?? "")];
  return err?.code === "P2002" && fields.some((field) => field.toLowerCase().includes("barcode"));
}
