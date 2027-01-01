import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dict } from "../src/lib/i18n";
import { localizeMessage, localizeNote, localizeReason } from "../src/lib/messages";

/** Извлекает однострочные русские литералы из исходников серверных сообщений. */
function cyrillicLiterals(files: string[], onlyThrows = false): string[] {
  const out = new Set<string>();
  for (const file of files) {
    const src = readFileSync(join(process.cwd(), file), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    for (const line of src.split(/\r?\n/)) {
      if (onlyThrows && !/throw new\s+\w+\(/.test(line)) continue;
      if (/\bconsole\./.test(line) || line.includes("${") || /defaultUnit/.test(line)) continue;
      for (const m of line.matchAll(/"([^"\\]*(?:\\.[^"\\]*)*)"/g)) {
        if (/[А-Яа-яЁё]/.test(m[1])) out.add(m[1]);
      }
    }
  }
  return [...out];
}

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

describe("локализация серверных ошибок и причин", () => {
  const cases: Array<{ name: string; raw: string; uzMustInclude: string[] }> = [
    {
      name: "возврат больше выданного",
      raw: "Нельзя вернуть больше выданного / Qaytarilgan miqdor berilgan miqdordan oshib ketmaydi",
      uzMustInclude: ["Qaytarilgan miqdor"],
    },
    {
      name: "чужая операция",
      raw: "Можно вернуть только свою операцию / Faqat o'z amalingizni qaytarishingiz mumkin",
      uzMustInclude: ["Faqat o'z amalingizni"],
    },
    {
      name: "недостаточно товара на складе",
      raw: "Недостаточно на складе: «Profil oq 60 mm»",
      uzMustInclude: ["Omborda yetarli emas", "Profil oq 60 mm"],
    },
    {
      name: "недостаточно свободного остатка под заказ",
      raw: "Недостаточно свободного остатка: «Profil oq 60 mm». На складе 12, резерв 2, из них под этот заказ 1. / Yetarli bo'sh qoldiq yo'q",
      uzMustInclude: ["Yetarli bo'sh qoldiq yo'q", "Omborda 12", "rezerv 2"],
    },
    {
      name: "недостаточно свободного остатка для резерва",
      raw: "Нельзя зарезервировать 5: свободно только 2 (Profil oq 60 mm) / 5 ga rezerv qilib bo'lmaydi: bo'sh faqat 2",
      uzMustInclude: ["rezerv qilib bo'lmaydi", "bo'sh faqat 2", "Profil oq 60 mm"],
    },
    {
      name: "просроченный тариф",
      raw: "Срок тарифа истёк. Доступны просмотр остатков, отчётов и экспорт; новые движения, возвраты, инвентаризации, резервы и заказы заблокированы. Для продолжения работы продлите тариф. / Tarif muddati tugadi. Faqat qoldiqlar, hisobotlar va eksport ochiq; yangi harakatlar, qaytarishlar, inventarizatsiya, rezerv va buyurtmalar bloklangan. Ishni davom ettirish uchun tarifni uzaytiring.",
      uzMustInclude: ["Tarif muddati tugadi", "tarifni uzaytiring"],
    },
    {
      name: "недействительная ссылка активации",
      raw: "Ссылка недействительна: истекла, уже использована, отозвана или код указан неверно / Havola yaroqsiz: muddati tugagan, allaqachon ishlatilgan, bekor qilingan yoki kod noto‘g‘ri kiritilgan",
      uzMustInclude: ["Havola yaroqsiz", "kod noto‘g‘ri kiritilgan"],
    },
    {
      name: "закрытый заказ",
      raw: "Заказ не найден или уже закрыт",
      uzMustInclude: ["Buyurtma topilmadi yoki allaqachon yopilgan"],
    },
  ];

  it.each(cases)("UZ: $name", ({ raw, uzMustInclude }) => {
    const uz = localizeMessage(raw, "uz");
    expect(/[А-Яа-яЁё]/.test(uz)).toBe(false);
    for (const part of uzMustInclude) expect(uz).toContain(part);
  });

  it("RU показывает русскую часть без bilingual-хвоста", () => {
    const raw = "Нельзя вернуть больше выданного / Qaytarilgan miqdor berilgan miqdordan oshib ketmaydi";
    const ru = localizeMessage(raw, "ru");
    expect(ru).toBe("Нельзя вернуть больше выданного");
    expect(ru).not.toContain(" / ");
  });

  it("причины операций переводятся для отображения", () => {
    expect(localizeReason("Брак", "uz")).toBe("Nuqson");
    expect(localizeReason("Общие нужды", "uz")).toBe("Umumiy ehtiyoj");
    expect(localizeReason("Излишек", "uz")).toBe("Ortiqcha");
    expect(localizeReason("Другое", "ru")).toBe("Другое");
  });

  it("ошибки импорта товаров переводятся без изменения текста действий", () => {
    const cases: Array<[string, string]> = [
      ["Импорт доступен владельцу и кладовщику", "Import faqat egasi"],
      ["Нет строк для импорта", "import uchun qatorlar yo'q"],
      ["За один раз можно импортировать не больше 500 товаров", "ko'pi bilan 500 ta"],
      ["Пустое или слишком длинное название", "Nomi bo'sh yoki juda uzun"],
      ["Товар «Profil» уже есть в базе", "«Profil» tovari bazada"],
      ["Остаток должен быть целым числом ≥ 0", "Qoldiq 0 dan katta"],
      ["Минимум должен быть целым числом ≥ 0", "Minimum 0 dan katta"],
      ["Штрихкод слишком длинный", "Shtrixkod juda uzun"],
      ["Цена должна быть целым числом ≥ 0", "Narx 0 dan katta"],
      ["Штрихкод «4601» уже есть в этой компании", "«4601» shtrixkodi"],
    ];
    for (const [raw, fragment] of cases) {
      const uz = localizeMessage(raw, "uz");
      expect(/[А-Яа-яЁё]/.test(uz), raw).toBe(false);
      expect(uz.toLowerCase()).toContain(fragment.toLowerCase());
    }
  });

  it("системные примечания движений переводятся, пользовательские — нет", () => {
    expect(localizeNote("Начальный остаток", "uz")).toBe("Boshlang'ich qoldiq");
    expect(localizeNote("Импорт из Excel", "uz")).toBe("Excel dan import");
    expect(localizeNote("Начальный остаток", "ru")).toBe("Начальный остаток");
    expect(localizeNote("Клиент попросил отложить", "uz")).toBe("Клиент попросил отложить");
    expect(localizeNote(null, "uz")).toBe("");
  });

  it("каждый русский литерал серверных действий имеет UZ-перевод (ловит новые непереведённые строки)", () => {
    // Канонические системные примечания хранятся по-русски в БД и переводятся при показе.
    const canonicalNotes = new Set(["Начальный остаток", "Импорт из Excel"]);
    const literals = cyrillicLiterals(["src/app/actions.ts"]).filter((s) => !canonicalNotes.has(s));
    expect(literals.length).toBeGreaterThan(40);
    const leaked = literals
      .map((raw) => ({ raw, uz: localizeMessage(raw, "uz") }))
      .filter((x) => /[А-Яа-яЁё]/.test(x.uz));
    expect(leaked).toEqual([]);
  });

  it("ошибки валидации в lib тоже переводятся в UZ", () => {
    const literals = cyrillicLiterals(
      [
        "src/lib/movements.ts",
        "src/lib/reservations.ts",
        "src/lib/returns.ts",
        "src/lib/units.ts",
        "src/lib/settings.ts",
      ],
      true,
    );
    expect(literals.length).toBeGreaterThan(10);
    const leaked = literals
      .map((raw) => ({ raw, uz: localizeMessage(raw, "uz") }))
      .filter((x) => /[А-Яа-яЁё]/.test(x.uz));
    expect(leaked).toEqual([]);
  });
});
