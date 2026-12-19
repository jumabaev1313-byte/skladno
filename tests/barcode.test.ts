import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { prisma } from "../src/lib/db";
import { isBarcodeConflict, normalizeBarcode } from "../src/lib/products";

let cid = "", otherCid = "";

beforeAll(() => {
  execSync("npx prisma db push --skip-generate --force-reset", {
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });
});

beforeEach(async () => {
  for (const m of [prisma.product, prisma.user, prisma.company]) await (m as any).deleteMany();
  cid = (await prisma.company.create({ data: { name: "A" } })).id;
  otherCid = (await prisma.company.create({ data: { name: "B" } })).id;
});

describe("нормализация штрихкода", () => {
  it("пустая строка и пробелы превращаются в null", () => {
    expect(normalizeBarcode("")).toBeNull();
    expect(normalizeBarcode("   \u00a0\t")).toBeNull();
    expect(normalizeBarcode(null)).toBeNull();
    expect(normalizeBarcode("  4601234567890  ")).toBe("4601234567890");
  });

  it("два товара без штрихкода в одной компании не конфликтуют", async () => {
    await prisma.product.create({
      data: { companyId: cid, name: "Первый", barcode: normalizeBarcode("   ") },
    });
    await prisma.product.create({
      data: { companyId: cid, name: "Второй", barcode: normalizeBarcode("") },
    });
    expect(await prisma.product.count({ where: { companyId: cid, barcode: null } })).toBe(2);
  });

  it("одинаковый штрихкод внутри компании конфликтует, в другой компании — нет", async () => {
    await prisma.product.create({ data: { companyId: cid, name: "Первый", barcode: "4601" } });
    await expect(
      prisma.product.create({ data: { companyId: cid, name: "Второй", barcode: "4601" } }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      prisma.product.create({ data: { companyId: otherCid, name: "Третий", barcode: "4601" } }),
    ).resolves.toMatchObject({ barcode: "4601" });
  });

  it("конфликт уникальности определяется как ошибка штрихкода", () => {
    expect(isBarcodeConflict({ code: "P2002", meta: { target: ["companyId", "barcode"] } })).toBe(true);
    expect(isBarcodeConflict({ code: "P2002", meta: { target: "Product_companyId_barcode_key" } })).toBe(true);
    expect(isBarcodeConflict({ code: "P2002", meta: { target: ["companyId", "code"] } })).toBe(false);
    expect(isBarcodeConflict(new Error("другая ошибка"))).toBe(false);
  });
});
