import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { addMovement } from "../src/lib/movements";

const prisma = new PrismaClient();
const DEMO = "Оконное производство";

type P = [name: string, code: string, category: string, unit: string, min: number, qty: number];

const products: P[] = [
  ["Профиль белый 60 мм", "PR-060", "Профиль", "шт.", 20, 112],
  ["Профиль белый 70 мм", "PR-070", "Профиль", "шт.", 15, 38],
  ["Профиль серый 60 мм", "PR-060G", "Профиль", "шт.", 10, 32],
  ["Профиль ламинированный под дерево", "PR-LAM", "Профиль", "шт.", 10, 8],
  ["Армирующий профиль 40 мм", "AR-040", "Армирование", "м", 100, 240],
  ["Армирующий профиль 60 мм", "AR-060", "Армирование", "м", 100, 180],
  ["Стеклопакет 24 мм", "GL-024", "Стеклопакеты", "шт.", 10, 14],
  ["Стеклопакет 32 мм", "GL-032", "Стеклопакеты", "шт.", 10, 24],
  ["Стеклопакет 40 мм", "GL-040", "Стеклопакеты", "шт.", 8, 12],
  ["Стекло 4 мм", "GL-004", "Стеклопакеты", "м²", 30, 80],
  ["Фурнитура поворотная", "FR-001", "Фурнитура", "компл.", 10, 38],
  ["Фурнитура поворотно-откидная", "FR-002", "Фурнитура", "компл.", 10, 22],
  ["Ручка оконная белая", "FR-012", "Фурнитура", "шт.", 30, 30],
  ["Петля оконная", "FR-018", "Фурнитура", "шт.", 20, 45],
  ["Замок балконный", "FR-025", "Фурнитура", "шт.", 10, 16],
  ["Уплотнитель чёрный", "UP-001", "Уплотнители", "м", 50, 120],
  ["Уплотнитель серый", "UP-002", "Уплотнители", "м", 50, 30],
  ["Уплотнитель белый", "UP-003", "Уплотнители", "м", 50, 90],
  ["Саморез 3.9×25", "CR-025", "Крепёж", "шт.", 200, 150],
  ["Саморез 4.5×35", "CR-035", "Крепёж", "шт.", 200, 600],
  ["Дюбель-гвоздь 6×40", "CR-040", "Крепёж", "шт.", 200, 420],
  ["Подкладка стеклопакета", "PL-001", "Расходники", "шт.", 100, 340],
  ["Герметик силиконовый", "SM-001", "Расходники", "шт.", 20, 24],
  ["Уголок соединительный", "CR-090", "Крепёж", "шт.", 50, 70],
];

const orders = [
  ["020", "Кафе «Навруз»", "ready", 11],
  ["021", "Бахтиёр Саидов", "in_work", 9],
  ["022", "Магазин «Барака»", "in_work", 7],
  ["023", "Офис «Ориент»", "ready", 7],
  ["024", "Малика Усманова", "in_work", 5],
  ["025", "Акмал Рахимов", "in_work", 4],
  ["026", "Дилшод Набиев", "in_work", 2],
  ["027", "Феруза Алиева", "in_work", 2],
  ["028", "Салон «Аист»", "shipped", 15],
  ["029", "ИП Каримов", "cancelled", 16],
] as const;

const daysAgo = (n: number, h: number, m: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(h, m, 0, 0);
  return d;
};

async function main() {
  const old = await prisma.company.findFirst({ where: { name: DEMO } });
  if (old) {
    await prisma.movement.deleteMany({ where: { companyId: old.id } });
    await prisma.stock.deleteMany({ where: { product: { companyId: old.id } } });
    await prisma.order.deleteMany({ where: { companyId: old.id } });
    await prisma.product.deleteMany({ where: { companyId: old.id } });
    await prisma.invitation.deleteMany({ where: { companyId: old.id } });
    await prisma.user.deleteMany({ where: { companyId: old.id } });
    await prisma.company.delete({ where: { id: old.id } });
  }

  const owner = { name: "Азиз Каримов" };
  const company = await prisma.company.create({
    data: {
      name: DEMO,
      users: {
        create: [
          { ...owner, role: "owner", phone: "+998900000000", passwordHash: await bcrypt.hash("demo1234", 10) },
          { name: "Рустам Алиев", role: "warehouse" },
          { name: "Тимур Юсупов", role: "production" },
          { name: "Сардор Хасанов", role: "production" },
        ],
      },
    },
    include: { users: true },
  });

  const byName = new Map(company.users.map((u) => [u.role + ":" + u.name, u]));
  const warehouse = company.users.find((u) => u.role === "warehouse")!;
  const prod = company.users.filter((u) => u.role === "production");
  const ownerUser = company.users[0];

  const created: { id: string; name: string; unit: string }[] = [];
  for (const [name, code, category, unit, minStock, qty] of products) {
    const p = await prisma.product.create({ data: { companyId: company.id, name, code, category, unit, minStock } });
    await prisma.stock.create({ data: { productId: p.id, quantity: qty } });
    await prisma.movement.create({
      data: { companyId: company.id, productId: p.id, userId: warehouse.id, type: "IN", quantity: qty, note: "Начальный остаток", createdAt: daysAgo(20, 9, 0) },
    });
    created.push({ id: p.id, name, unit });
  }

  const orderRows: { id: string }[] = [];
  for (const [number, clientName, status, createdDaysAgo] of orders) {
    const due = new Date();
    due.setDate(due.getDate() + (6 - createdDaysAgo));
    orderRows.push(await prisma.order.create({
      data: { companyId: company.id, number, clientName, status, createdAt: daysAgo(createdDaysAgo, 10, 0), dueDate: due },
    }));
  }

  const pick = (name: string) => created.find((p) => p.name === name)!;
  const out = async (orderIdx: number, productName: string, qty: number, who: number, day: number, h: number, m: number, note?: string) => {
    const mv = await addMovement({
      companyId: company.id,
      userId: (prod[who % prod.length] ?? warehouse).id,
      productId: pick(productName).id,
      type: "OUT",
      quantity: qty,
      orderId: orderRows[orderIdx].id,
      note,
    });
    await prisma.movement.update({ where: { id: mv.id }, data: { createdAt: daysAgo(day, h, m) } });
  };
  const restock = async (productName: string, qty: number, day: number, h: number, m: number, note: string) => {
    const mv = await addMovement({ companyId: company.id, userId: warehouse.id, productId: pick(productName).id, type: "IN", quantity: qty, note });
    await prisma.movement.update({ where: { id: mv.id }, data: { createdAt: daysAgo(day, h, m) } });
  };

  await out(4, "Стеклопакет 24 мм", 6, 0, 0, 12, 42);
  await out(4, "Профиль белый 60 мм", 4, 0, 0, 12, 44);
  await out(4, "Фурнитура поворотная", 4, 0, 0, 12, 46);
  await out(3, "Уплотнитель чёрный", 12, 1, 0, 11, 8);
  await out(3, "Ручка оконная белая", 6, 1, 0, 11, 12);
  await out(2, "Армирующий профиль 40 мм", 24, 0, 1, 10, 20);
  await out(2, "Саморез 3.9×25", 100, 0, 1, 10, 24);
  await out(1, "Стеклопакет 32 мм", 8, 1, 1, 9, 48);
  await out(1, "Петля оконная", 12, 2, 1, 9, 52);
  await out(5, "Профиль белый 70 мм", 10, 2, 2, 14, 20);
  await out(5, "Стеклопакет 24 мм", 2, 2, 2, 14, 25);
  await out(0, "Профиль белый 60 мм", 6, 0, 3, 15, 10);
  await out(0, "Фурнитура поворотная", 3, 0, 3, 15, 14);
  await out(3, "Замок балконный", 4, 1, 3, 16, 5);
  await out(6, "Уплотнитель серый", 20, 1, 4, 8, 50);
  await out(6, "Саморез 4.5×35", 80, 1, 4, 8, 54);
  await out(4, "Подкладка стеклопакета", 40, 2, 4, 13, 30);
  await out(5, "Уголок соединительный", 20, 2, 5, 9, 15);
  await out(0, "Стекло 4 мм", 12, 0, 5, 10, 5);
  await out(2, "Герметик силиконовый", 4, 0, 6, 11, 40);
  await out(7, "Профиль ламинированный под дерево", 4, 2, 6, 12, 10, "Пробная партия");
  await out(1, "Армирующий профиль 60 мм", 60, 1, 7, 9, 30);
  await out(3, "Уплотнитель белый", 30, 1, 7, 9, 36);
  await out(6, "Стеклопакет 40 мм", 6, 0, 8, 10, 12);
  await out(4, "Ручка оконная белая", 4, 2, 8, 14, 55);
  await out(5, "Дюбель-гвоздь 6×40", 60, 2, 9, 8, 20);
  await out(2, "Саморез 3.9×25", 50, 0, 9, 15, 45);

  await restock("Профиль белый 60 мм", 40, 2, 12, 0, "Поставка материалов");
  await restock("Стеклопакет 32 мм", 16, 3, 9, 10, "Поставка материалов");
  await restock("Саморез 3.9×25", 200, 5, 16, 0, "Поставка материалов");
  await restock("Уплотнитель чёрный", 100, 6, 12, 20, "Поставка материалов");

  await prisma.invitation.create({
    data: { companyId: company.id, name: "Новый кладовщик", role: "warehouse", code: "demo2026", expiresAt: new Date(Date.now() + 3 * 864e5) },
  });

  console.log(`Демо-данные готовы: ${DEMO}`);
  console.log(`Вход: +998900000000 / demo1234`);
  console.log(`Товаров: ${created.length}, заказов: ${orderRows.length}, владелец: ${ownerUser.name}, кладовщик: ${warehouse.name}, byName: ${byName.size}`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
