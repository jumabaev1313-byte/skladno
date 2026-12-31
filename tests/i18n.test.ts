import { describe, expect, it } from "vitest";
import { dict } from "../src/lib/i18n";

type Tree = Record<string, unknown>;

function compareStructure(ru: unknown, uz: unknown, path = ""): string[] {
  const errors: string[] = [];
  if (Array.isArray(ru) || Array.isArray(uz)) {
    if (!Array.isArray(ru) || !Array.isArray(uz)) {
      return [`${path}: массив/не массив`];
    }
    if (ru.length !== uz.length) {
      errors.push(`${path}: разная длина массива (${ru.length} vs ${uz.length})`);
    }
    const n = Math.min(ru.length, uz.length);
    for (let i = 0; i < n; i++) errors.push(...compareStructure(ru[i], uz[i], `${path}[${i}]`));
    return errors;
  }
  if (ru && uz && typeof ru === "object" && typeof uz === "object") {
    const ruKeys = Object.keys(ru as Tree).sort();
    const uzKeys = Object.keys(uz as Tree).sort();
    for (const k of ruKeys) {
      if (!(k in (uz as Tree))) errors.push(`${path}.${k}: отсутствует в UZ`);
    }
    for (const k of uzKeys) {
      if (!(k in (ru as Tree))) errors.push(`${path}.${k}: отсутствует в RU`);
    }
    for (const k of ruKeys) {
      if (k in (uz as Tree)) {
        errors.push(...compareStructure((ru as Tree)[k], (uz as Tree)[k], path ? `${path}.${k}` : k));
      }
    }
    return errors;
  }
  if (typeof ru !== typeof uz) errors.push(`${path}: разный тип (${typeof ru} vs ${typeof uz})`);
  return errors;
}

function collectStrings(node: unknown, path: string, out: Array<{ path: string; value: string }>) {
  if (typeof node === "string") {
    out.push({ path, value: node });
  } else if (Array.isArray(node)) {
    node.forEach((v, i) => collectStrings(v, `${path}[${i}]`, out));
  } else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) collectStrings(v, path ? `${path}.${k}` : k, out);
  }
}

describe("i18n словари RU/UZ", () => {
  it("имеют одинаковую структуру ключей, массивов и типов", () => {
    expect(compareStructure(dict.ru, dict.uz)).toEqual([]);
  });

  it("не содержат пустых строк", () => {
    for (const locale of ["ru", "uz"] as const) {
      const strings: Array<{ path: string; value: string }> = [];
      collectStrings(dict[locale], "", strings);
      const empty = strings.filter((s) => s.value.trim() === "").map((s) => `${locale}.${s.path}`);
      expect(empty).toEqual([]);
    }
  });

  it("в UZ нет кириллицы (кроме названия языка «Ruscha» латиницей)", () => {
    const strings: Array<{ path: string; value: string }> = [];
    collectStrings(dict.uz, "", strings);
    const cyrillic = strings
      .filter((s) => /[А-Яа-яЁё]/.test(s.value))
      .map((s) => `${s.path} = ${s.value}`);
    expect(cyrillic).toEqual([]);
  });

  it("ключевые подписи ConfirmDialog переведены на узбекский", () => {
    expect(dict.uz.dialog.cancelConfirm).toBe("Ha, bekor qilish");
    expect(dict.uz.dialog.returnConfirm).toBe("Qaytarishga o'tish");
    expect(dict.uz.dialog.returnTrigger).toBe("Qaytarish");
    expect(dict.uz.dialog.inventoryConfirm).toBe("Tasdiqlash");
    expect(dict.uz.common.cancelAction).toBe("Bekor qilish");
    expect(dict.uz.common.confirm).toBe("Tasdiqlash");
  });
});
