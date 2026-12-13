import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { prisma } from "../src/lib/db";
import {
  consumeLoginToken,
  createLoginToken,
  verifyLoginToken,
} from "../src/lib/login-tokens";
import { AppError } from "../src/lib/movements";

let userId = "";
let otherId = "";

beforeAll(() => {
  execSync("npx prisma db push --skip-generate --force-reset", {
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });
});

beforeEach(async () => {
  for (const model of [prisma.loginToken, prisma.telegramLink, prisma.user, prisma.company]) {
    await (model as any).deleteMany();
  }
  const company = await prisma.company.create({
    data: {
      name: "Компания",
      users: {
        create: [
          { name: "Анна", phone: "1", role: "owner" },
          { name: "Борис", phone: "2", role: "warehouse" },
        ],
      },
    },
    include: { users: true },
  });
  userId = company.users.find((u) => u.name === "Анна")!.id;
  otherId = company.users.find((u) => u.name === "Борис")!.id;
});

describe("одноразовые ссылки входа", () => {
  it("ссылка действует один раз и возвращает своего пользователя", async () => {
    const { token } = await createLoginToken(userId, { limitPerHour: 0 });
    expect(await verifyLoginToken(token)).toBe(true);

    const claim = await consumeLoginToken(token);
    expect(claim?.user.id).toBe(userId);
    expect(claim?.user.role).toBe("owner");

    // Повторно использовать ссылку нельзя.
    expect(await consumeLoginToken(token)).toBeNull();
    expect(await verifyLoginToken(token)).toBe(false);
  });

  it("истёкшая ссылка не пускает в кабинет", async () => {
    const { token } = await createLoginToken(userId, { limitPerHour: 0 });
    await prisma.loginToken.updateMany({
      where: { userId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await verifyLoginToken(token)).toBe(false);
    expect(await consumeLoginToken(token)).toBeNull();
  });

  it("ссылка одного пользователя не даёт войти под другим", async () => {
    const a = await createLoginToken(userId, { limitPerHour: 0 });
    const b = await createLoginToken(otherId, { limitPerHour: 0 });
    const claimA = await consumeLoginToken(a.token);
    const claimB = await consumeLoginToken(b.token);
    expect(claimA?.user.id).toBe(userId);
    expect(claimB?.user.id).toBe(otherId);
    expect(claimA?.user.id).not.toBe(claimB?.user.id);
  });

  it("в базе хранится хэш, а не сам токен", async () => {
    const { token } = await createLoginToken(userId, { limitPerHour: 0 });
    const rows = await prisma.loginToken.findMany({ select: { tokenHash: true } });
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toBe(token);
    expect(rows[0].tokenHash).toHaveLength(64);
  });

  it("пятая ссылка за час разрешена, шестая — нет", async () => {
    for (let i = 0; i < 5; i += 1) {
      await createLoginToken(userId, { limitPerHour: 5 });
    }
    await expect(createLoginToken(userId, { limitPerHour: 5 })).rejects.toThrow(AppError);
  });
});
