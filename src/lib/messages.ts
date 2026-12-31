import type { Locale } from "./i18n";
import { REASONS } from "./format";

// Серверные действия возвращают текст ошибки как есть. Этот модуль только
// отображает его на выбранном языке, не меняя логику и тексты в actions/lib.

function splitBilingual(text: string): { ru: string; uz: string | null } {
  const idx = text.lastIndexOf(" / ");
  if (idx < 0) return { ru: text, uz: null };
  const right = text.slice(idx + 3);
  // Слеш может быть частью формулы («120 / 10»), поэтому справа должна быть
  // только латиница без кириллицы.
  if (!/[a-z]/i.test(right) || /[а-яё]/i.test(right)) return { ru: text, uz: null };
  return { ru: text.slice(0, idx), uz: right };
}

const DYNAMIC_UZ: [RegExp, (m: RegExpMatchArray) => string][] = [
  [
    /Недостаточно свободного остатка: «(.+)»\. На складе (\d+), резерв (\d+), из них под этот заказ (\d+)/,
    (m) => `Yetarli bo'sh qoldiq yo'q: «${m[1]}». Omborda ${m[2]}, rezerv ${m[3]}, shu buyurtma uchun ${m[4]}.`,
  ],
  [/Недостаточно на складе: «(.+)»/, (m) => `Omborda yetarli emas: «${m[1]}»`],
  [
    /Нельзя зарезервировать (\d+): свободно только (\d+) \((.+)\)/,
    (m) => `${m[1]} ga rezerv qilib bo'lmaydi: bo'sh faqat ${m[2]} (${m[3]})`,
  ],
  [
    /Неверный формат коэффициента: «(.+)»\. Пример: (.+) \/ .+/,
    (m) => `«${m[1]}» uchun koeffitsiyent formati noto'g'ri. Masalan: ${m[2]}`,
  ],
  [/Единица «(.+)» указана дважды/, (m) => `«${m[1]}» birligi ikki marta kiritilgan`],
  [
    /Пересчёт даёт дробь: (.+) \/ (.+)\. Округление запрещено/,
    (m) => `Hisob butun son bo'lmaydi: ${m[1]} / ${m[2]}. Yaxlitlash taqiqlangan`,
  ],
  [/Не задан коэффициент для единицы "(.+)"/, (m) => `«${m[1]}» birligi uchun koeffitsiyent topilmadi`],
  [/Должно выполняться: .+/, () => "Bajarilishi kerak: past qoldiq kunlari < prognoz kunlari < eskirish kunlari"],
  [/За один раз можно импортировать не больше (\d+) товаров/, (m) => `Bir marta import qilishda ko'pi bilan ${m[1]} ta tovar bo'lishi mumkin`],
  [/Товар «(.+)» уже есть в базе/, (m) => `«${m[1]}» tovari bazada allaqachon bor`],
  [/Штрихкод «(.+)» уже есть в этой компании/, (m) => `«${m[1]}» shtrixkodi ushbu kompaniyada allaqachon bor`],
];

const STATIC_UZ: Record<string, string> = {
  "Количество должно быть целым числом больше нуля": "Miqdor butun son va noldan katta bo'lishi kerak",
  "Товар не найден": "Tovar topilmadi",
  "Заказ не найден или уже закрыт": "Buyurtma topilmadi yoki allaqachon yopilgan",
  "Заказ не найден": "Buyurtma topilmadi",
  "Это движение уже отменено": "Bu harakat allaqachon bekor qilingan",
  "Выберите хотя бы один товар для инвентаризации": "Inventarizatsiya uchun kamida bitta tovarni tanlang",
  "Не указан товар": "Tovar ko'rsatilmagan",
  "Один товар нельзя считать дважды в одной инвентаризации": "Bir tovarni bitta inventarizatsiyada ikki marta sanash mumkin emas",
  "Фактический остаток должен быть целым числом не меньше нуля": "Fakt qoldiq noldan kichik bo'lmagan butun son bo'lishi kerak",
  "Нет доступа к этому действию": "Bu amalga kirish huquqi yo'q",
  "Демо-режим: изменения недоступны": "Demo rejim: o'zgartirish mumkin emas",
  "Заполните все поля. Пароль не короче 6 символов": "Barcha maydonlarni to'ldiring. Parol kamida 6 ta belgi bo'lishi",
  "Проверьте номер телефона": "Telefon raqamini tekshiring",
  "Этот телефон уже зарегистрирован": "Bu telefon allaqachon ro'yxatdan o'tgan",
  "Неверный телефон или пароль": "Telefon yoki parol noto'g'ri",
  "Слишком много попыток. Попробуйте через 10 минут": "Juda ko'p urinish. 10 daqiqadan keyin qayta urining",
  "Слишком много запросов на вход. Попробуйте позже.": "Kirish so'rovlari juda ko'p. Keyinroq qayta urining.",
  "Демо-компания недоступна. Попробуйте регистрацию": "Demo kompaniya mavjud emas. Ro'yxatdan o'tishni sinang",
  "Укажите название и минимальный остаток (целое число, не меньше 0)": "Nomi va minimal qoldiqni kiriting (butun son, kamida 0)",
  "Начальный остаток — целое число, не меньше 0": "Boshlang'ich qoldiq butun son, kamida 0 bo'lishi kerak",
  "Целевой запас — целое число, не меньше 0": "Kerakli zaxira butun son, kamida 0 bo'lishi kerak",
  "Цены должны быть целыми числами в сумах": "Narxlar so'mda butun son bo'lishi kerak",
  "Товар с таким штрихкодом уже есть в этой компании": "Bu shtrixkodli tovar kompaniyada allaqachon bor",
  "Укажите имя клиента": "Mijoz ismini kiriting",
  "Заказ с таким номером уже есть": "Bu raqamli buyurtma allaqachon bor",
  "Укажите номер заказа и клиента": "Buyurtma raqami va mijozni kiriting",
  "Укажите имя и роль": "Ism va rolni kiriting",
  "Название компании не может быть пустым": "Kompaniya nomi bo'sh bo'lishi mumkin emas",
  "Укажите имя и телефон": "Ism va telefonni kiriting",
  "Новый пароль должен быть не короче 6 символов": "Yangi parol kamida 6 ta belgi bo'lishi kerak",
  "Пароли не совпадают": "Parollar mos kelmaydi",
  "Текущий пароль неверен": "Joriy parol noto'g'ri",
  "Сотрудник не найден": "Xodim topilmadi",
  "Привязка не найдена": "Bog'lanish topilmadi",
  "Выберите сотрудника, укажите телефон и пароль (не короче 6 символов)": "Xodimni tanlang, telefon va parolni kiriting (kamida 6 ta belgi)",
  "Этот телефон уже занят другим сотрудником": "Bu telefon boshqa xodimga biriktirilgan",
  "Проверьте пороговые значения": "Chegara qiymatlarini tekshiring",
  "Пороговые значения должны быть целыми числами": "Chegara qiymatlari butun son bo'lishi kerak",
  "Пороговые значения должны быть больше нуля": "Chegara qiymatlari noldan katta bo'lishi kerak",
  "День отчёта: с 1 по 28 или последний день месяца": "Hisobot kuni: 1 dan 28 gacha yoki oyning oxirgi kuni",
  "Час отчёта: от 0 до 23": "Hisobot soati: 0 dan 23 gacha",
  "План должен быть целым числом в сумах": "Reja so'mda butun son bo'lishi kerak",
  "Ссылка недействительна или устарела. Запросите новую в боте.": "Havola yaroqsiz yoki eskirgan. Botda yangisini so'rang.",
  "Не удалось сохранить строку": "Qatorni saqlab bo'lmadi",
  "Импорт доступен владельцу и кладовщику": "Import faqat egasi va omborchi uchun ochiq",
  "Нет строк для импорта": "Import uchun qatorlar yo'q",
  "Пустое или слишком длинное название": "Nomi bo'sh yoki juda uzun",
  "Остаток должен быть целым числом ≥ 0": "Qoldiq 0 dan katta yoki teng butun son bo'lishi kerak",
  "Минимум должен быть целым числом ≥ 0": "Minimum 0 dan katta yoki teng butun son bo'lishi kerak",
  "Штрихкод слишком длинный": "Shtrixkod juda uzun",
  "Цена должна быть целым числом ≥ 0": "Narx 0 dan katta yoki teng butun son bo'lishi kerak",
  // Успешные сообщения, которые приходят через ?ok=
  "Резерв снят": "Rezerv olib tashlandi",
  "Товар добавлен": "Tovar qo'shildi",
  "Товар обновлён": "Tovar yangilandi",
  "Товар перенесён в архив": "Tovar arxivga o'tkazildi",
  "Товар возвращён в работу": "Tovar ishga qaytarildi",
  "Заказ создан": "Buyurtma yaratildi",
  "Заказ обновлён": "Buyurtma yangilandi",
  "Приглашение создано": "Taklif yaratildi",
  "Приглашение отменено": "Taklif bekor qilindi",
  "Название обновлено": "Nomi yangilandi",
  "Профиль обновлён": "Profil yangilandi",
  "Пароль изменён": "Parol o'zgartirildi",
  "Telegram отвязан": "Telegram uzildi",
  "Доступ в веб-панель сохранён": "Veb-panelga kirish saqlandi",
  "Настройки сохранены": "Sozlamalar saqlandi",
  "Настройки месячного отчёта сохранены": "Oylik hisobot sozlamalari saqlandi",
  "План месяца сохранён": "Oylik reja saqlandi",
};

const RETURN_REASONS = ["Излишек", "Брак", "Ошибка выдачи", "Другое"];
const RETURN_REASONS_UZ = ["Ortiqcha", "Nuqson", "Berishda xato", "Boshqa"];
const REASONS_UZ = ["Umumiy ehtiyoj", "Ta'mirlash", "Nuqson", "Boshqa"];

// Системные примечания к движениям сохраняются в БД по-русски (как и коды
// операций), но в UZ-интерфейсе показываем их перевод. Произвольные заметки
// пользователей не переводим.
const SYSTEM_NOTES_UZ: Record<string, string> = {
  "Начальный остаток": "Boshlang'ich qoldiq",
  "Импорт из Excel": "Excel dan import",
};

/** Значение причины сохраняется как есть (БД/бот), на экране показываем перевод. */
export function localizeReason(raw: string, locale: Locale): string {
  if (locale === "ru") return raw;
  const ri = RETURN_REASONS.indexOf(raw);
  if (ri >= 0) return RETURN_REASONS_UZ[ri];
  const i = REASONS.indexOf(raw);
  if (i >= 0) return REASONS_UZ[i];
  return raw;
}

/** Переводит только известные системные примечания; пользовательские заметки остаются как есть. */
export function localizeNote(raw: string | null | undefined, locale: Locale): string {
  const text = (raw ?? "").trim();
  if (!text) return "";
  if (locale === "ru") return text;
  return SYSTEM_NOTES_UZ[text] ?? text;
}

export function localizeMessage(raw: string, locale: Locale): string {
  const text = (raw ?? "").trim();
  if (!text) return "";
  const bi = splitBilingual(text);
  if (locale === "ru") return bi.ru;
  for (const [re, build] of DYNAMIC_UZ) {
    const m = text.match(re);
    if (m) return build(m);
  }
  if (bi.uz) return bi.uz;
  return STATIC_UZ[text] ?? text;
}
