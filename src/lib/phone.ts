// Телефон храним в одном виде, но при входе принимаем любые привычные варианты:
// +998 90 123-45-67, 998901234567, 901234567 и т. п.
export function phoneKey(input: string) {
  const digits = input.replace(/\D/g, "");
  return digits.length === 9 ? `998${digits}` : digits;
}

export function normalizePhone(input: string) {
  const raw = input.trim();
  const digits = raw.replace(/\D/g, "");
  if (!digits) return raw;
  if (digits.length === 9) return `+998${digits}`;
  if (digits.length === 12 && digits.startsWith("998")) return `+${digits}`;
  if (raw.startsWith("+")) return `+${digits}`;
  return digits;
}

export function phoneVariants(input: string) {
  const raw = input.trim();
  const digits = raw.replace(/\D/g, "");
  const out = new Set<string>();
  if (raw) out.add(raw);
  if (digits) {
    out.add(digits);
    out.add(`+${digits}`);
    if (digits.length === 9) {
      out.add(`998${digits}`);
      out.add(`+998${digits}`);
    }
    if (digits.length === 12 && digits.startsWith("998")) {
      const local = digits.slice(3);
      out.add(local);
      out.add(`+${local}`);
    }
  }
  return [...out];
}
