import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SignJWT } from "jose";
import { sessionKey } from "../src/lib/token";
import { prisma } from "../src/lib/db";

const { cookieStore } = vi.hoisted(() => ({
  cookieStore: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (cookieStore.has(k) ? { name: k, value: cookieStore.get(k)! } : undefined),
    set: (k: string, v: string) => cookieStore.set(k, v),
    delete: (k: string) => cookieStore.delete(k),
  }),
  headers: async () => ({
    get: () => null,
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/cache", () => ({
  unstable_noStore: () => {},
  revalidatePath: () => {},
}));

vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: ({ href, children, ...rest }: any) =>
      React.createElement("a", { href: typeof href === "string" ? href : "#", ...rest }, children),
  };
});

// Pages render the async Flash server component; renderToStaticMarkup cannot
// suspend on it, so page cases stub Flash and the real component is tested separately.
vi.mock("@/components/flash", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/flash")>();
  return { Flash: () => null, renderFlash: actual.Flash };
});

import { renderFlash } from "../src/components/flash";
import NotFoundPage from "../src/app/not-found";
import ErrorPage from "../src/app/error";
import LoginTgPage from "../src/app/login/tg/page";
import DashboardPage from "../src/app/(app)/dashboard/page";
import ProductsPage from "../src/app/(app)/products/page";
import ProductDetailPage from "../src/app/(app)/products/[id]/page";
import ProductImportPage from "../src/app/(app)/products/import/page";
import NewOperationPage from "../src/app/(app)/new/page";
import MovementsPage from "../src/app/(app)/movements/page";
import InventoryPage from "../src/app/(app)/inventory/page";
import ReturnNewPage from "../src/app/(app)/returns/new/page";
import OrdersPage from "../src/app/(app)/orders/page";
import OrderDetailPage from "../src/app/(app)/orders/[id]/page";
import ReportsPage from "../src/app/(app)/reports/page";
import StaffPage from "../src/app/(app)/staff/page";
import PurchasesPage from "../src/app/(app)/purchases/page";
import SettingsPage from "../src/app/(app)/settings/page";
import HelpPage from "../src/app/(app)/help/page";
import TariffPage from "../src/app/(app)/tariff/page";
import LoginPage from "../src/app/login/page";
import RegisterPage from "../src/app/register/page";
import ActivatePage from "../src/app/activate/[code]/page";
import IssuePage from "../src/app/(app)/issue/page";
import ReceiptPage from "../src/app/(app)/receipt/page";
import { AppShell } from "../src/components/app-shell";
import { ConfirmDialog } from "../src/components/confirm-dialog";
import { ImportProducts } from "../src/components/import-products";
import { InventoryForm } from "../src/components/inventory-form";
import { PurchaseActions } from "../src/components/purchase-actions";
import { dict } from "../src/lib/i18n";

type Locale = "ru" | "uz";
type Ctx = {
  companyId: string;
  ownerId: string;
  productId: string;
  lowProductId: string;
  orderId: string;
  outMovementId: string;
};

const SP = Promise.resolve({});
const spWith = (values: Record<string, string>) => Promise.resolve(values);

async function signIn(sess: { id: string; companyId: string; role: string; name: string }) {
  const token = await new SignJWT({ ...sess })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("7d")
    .sign(sessionKey());
  cookieStore.set("s", token);
}

async function resetDatabase() {
  await promisify(execFile)(
    process.execPath,
    ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate", "--force-reset"],
    {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: "file:./test.db" },
      windowsHide: true,
      timeout: 240_000,
    },
  );
}

async function seed(): Promise<Ctx> {
  const company = await prisma.company.create({
    data: {
      name: "Ombor Test MChJ",
      language: "uz",
      plan: "pro",
      paidUntil: new Date(Date.now() + 30 * 86_400_000),
      planInMonth: 10_000_000,
      planOutMonth: 6_000_000,
    },
  });
  const owner = await prisma.user.create({
    data: { companyId: company.id, name: "Alisher Karimov", role: "owner", phone: "+998900000001" },
  });
  await prisma.user.create({
    data: { companyId: company.id, name: "Dilnoza Yusupova", role: "warehouse", phone: "+998900000002" },
  });

  const product = await prisma.product.create({
    data: {
      companyId: company.id,
      name: "Profil oq 60 mm",
      code: "P-060",
      barcode: "4600000000001",
      category: "Profil",
      unit: "dona",
      baseUnit: "dona",
      minStock: 5,
      targetStock: 20,
      purchasePrice: 45_000,
      salePrice: 60_000,
      stock: { create: { quantity: 12 } },
    },
  });
  const lowProduct = await prisma.product.create({
    data: {
      companyId: company.id,
      name: "Plomba kulrang",
      code: "PL-08",
      category: "Plomba",
      unit: "dona",
      baseUnit: "dona",
      minStock: 10,
      targetStock: 30,
      purchasePrice: 3_000,
      salePrice: 4_500,
      stock: { create: { quantity: 2 } },
    },
  });

  const order = await prisma.order.create({
    data: {
      companyId: company.id,
      number: "A-101",
      clientName: "Mijoz Test",
      status: "in_work",
      dueDate: new Date(Date.now() + 3 * 86_400_000),
    },
  });
  await prisma.orderItem.create({
    data: { companyId: company.id, orderId: order.id, productId: product.id, quantity: 4 },
  });
  await prisma.reservation.create({
    data: { companyId: company.id, orderId: order.id, productId: product.id, quantity: 2 },
  });

  await prisma.movement.create({
    data: {
      companyId: company.id,
      productId: product.id,
      type: "IN",
      quantity: 20,
      userId: owner.id,
      source: "web",
      kind: "normal",
      reason: "Общие нужды",
    },
  });
  const outMovement = await prisma.movement.create({
    data: {
      companyId: company.id,
      productId: product.id,
      orderId: order.id,
      type: "OUT",
      quantity: 3,
      userId: owner.id,
      source: "web",
      kind: "normal",
      reason: "Брак",
      note: "Izoh matni",
    },
  });

  return {
    companyId: company.id,
    ownerId: owner.id,
    productId: product.id,
    lowProductId: lowProduct.id,
    orderId: order.id,
    outMovementId: outMovement.id,
  };
}

function decodeEntities(input: string): string {
  return input
    .replace(/&#x27;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

/** Visible text plus CSS-generated mobile labels and user-facing attributes. */
function extractVisibleText(html: string): string {
  let h = html.replace(/<!--[\s\S]*?-->/g, "");
  h = h.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, "");
  const attrs: string[] = [];
  h = h.replace(/<[^>]+>/g, (tag) => {
    for (const name of ["placeholder", "title", "aria-label", "alt", "data-label"]) {
      const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i"));
      if (m?.[1]) attrs.push(m[1]);
    }
    return "";
  });
  return decodeEntities(`${h}\n${attrs.join("\n")}`);
}

const CYRILLIC = /[\u0400-\u04FF\u0500-\u052F]/;
const ALLOWED_CYRILLIC = ["складно", "Складно"];

function stripAllowed(text: string): string {
  let out = text;
  for (const word of ALLOWED_CYRILLIC) out = out.split(word).join("");
  return out;
}

function assertRendered(html: string, locale: Locale, screen: string) {
  const visible = extractVisibleText(html);
  expect(visible, `${screen}: rendered output is empty`).toBeTruthy();
  expect(visible, `${screen}: contains undefined`).not.toContain("undefined");
  expect(visible, `${screen}: contains [object Object]`).not.toContain("[object Object]");
  expect(visible, `${screen}: contains NaN`).not.toContain("NaN");
  if (locale === "uz") {
    const offending = stripAllowed(visible);
    const lines = offending
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => CYRILLIC.test(line));
    expect(lines, `${screen}: Cyrillic remains in UZ UI:\n${lines.slice(0, 20).join("\n")}`).toEqual([]);
  }
}

type PageCase = {
  name: string;
  render: (ctx: Ctx) => Promise<unknown> | unknown;
};

const pageCases: PageCase[] = [
  { name: "dashboard", render: () => DashboardPage() },
  { name: "products", render: () => ProductsPage({ searchParams: SP }) },
  { name: "product-detail", render: (ctx) => ProductDetailPage({ params: Promise.resolve({ id: ctx.productId }), searchParams: SP }) },
  { name: "product-import", render: () => ProductImportPage() },
  { name: "new-in", render: () => NewOperationPage({ searchParams: spWith({ type: "in" }) }) },
  { name: "new-out", render: () => NewOperationPage({ searchParams: spWith({ type: "out" }) }) },
  { name: "movements", render: () => MovementsPage({ searchParams: SP }) },
  { name: "inventory", render: () => InventoryPage({ searchParams: SP }) },
  {
    name: "return-new",
    render: (ctx) => ReturnNewPage({ searchParams: spWith({ movementId: ctx.outMovementId, back: "/movements" }) }),
  },
  { name: "orders", render: () => OrdersPage({ searchParams: SP }) },
  { name: "order-detail", render: (ctx) => OrderDetailPage({ params: Promise.resolve({ id: ctx.orderId }), searchParams: SP }) },
  { name: "reports", render: () => ReportsPage({ searchParams: SP }) },
  { name: "staff", render: () => StaffPage({ searchParams: SP }) },
  { name: "purchases", render: () => PurchasesPage() },
  { name: "settings", render: () => SettingsPage({ searchParams: SP }) },
  { name: "help", render: () => HelpPage() },
  { name: "tariff", render: () => TariffPage({ searchParams: SP }) },
  { name: "activate-invalid", render: () => ActivatePage({ params: Promise.resolve({ code: "test" }), searchParams: SP }) },
];

let ctx: Ctx;

beforeAll(async () => {
  await resetDatabase();
  ctx = await seed();
}, 240_000);

afterAll(async () => {
  await prisma.$disconnect();
});

for (const locale of ["uz", "ru"] as Locale[]) {
  describe(`render ${locale.toUpperCase()}`, () => {
    beforeEach(async () => {
      cookieStore.clear();
      cookieStore.set("ui_lang", locale);
      await signIn({ id: ctx.ownerId, companyId: ctx.companyId, role: "owner", name: "Alisher Karimov" });
    });

    it.each(pageCases)("$name", async (pageCase) => {
      const tree = await pageCase.render(ctx);
      const html = renderToStaticMarkup(tree as any);
      assertRendered(html, locale, pageCase.name);
    });

    it("flash localizes server errors, ok and duplicate messages", async () => {
      const html = renderToStaticMarkup(
        await renderFlash({
          sp: spWith({
            e: "Нет доступа к этому действию",
            ok: "Товар добавлен",
            dup: "Недостаточно на складе: «Profil oq 60 mm»",
          }),
          locale,
        }) as any,
      );
      assertRendered(html, locale, "flash");
    });

    it("flash localizes settings validation error", async () => {
      const html = renderToStaticMarkup(
        await renderFlash({
          sp: spWith({ e: "Должно выполняться: дни низкого остатка < дней прогноза < дней залежалости" }),
          locale,
        }) as any,
      );
      assertRendered(html, locale, "flash-settings");
    });

    it("import-products client labels", () => {
      const html = renderToStaticMarkup(
        createElement(ImportProducts, { existingNames: [], locale }),
      );
      assertRendered(html, locale, "import-products-client");
    });

    it("inventory form and confirm dialog labels", () => {
      const form = renderToStaticMarkup(
        createElement(InventoryForm, {
          rows: [{ productId: "p1", name: "Sement M500", code: "S-01", unit: "dona", systemQty: 10 }],
          operationId: "op-1",
          startedAt: "2026-12-31T00:00:00.000Z",
          locale,
        }),
      );
      assertRendered(form, locale, "inventory-form");
      const d = dict[locale].dialog;
      const dialog = renderToStaticMarkup(
        createElement(
          ConfirmDialog,
          {
            title: d.inventoryTitle,
            description: d.inventoryText,
            confirmLabel: d.inventoryConfirm,
            cancelLabel: d.inventoryDismiss,
            locale,
            onConfirm: () => {},
          },
          createElement("button", { type: "button" }, d.inventorySubmit),
        ),
      );
      assertRendered(dialog, locale, "confirm-dialog");
    });

    it("purchase actions client labels", () => {
      const actions = renderToStaticMarkup(
        createElement(PurchaseActions, { text: "Sement M500 x 10", locale }),
      );
      assertRendered(actions, locale, "purchase-actions");
    });

    it("product form default unit matches locale", async () => {
      const html = renderToStaticMarkup(await ProductsPage({ searchParams: SP }) as any);
      const expected = locale === "uz" ? "dona" : "шт.";
      expect(html, `products: default unit should be ${expected}`).toContain(`name="unit" value="${expected}"`);
    });

    it("not-found page", async () => {
      assertRendered(renderToStaticMarkup(await NotFoundPage() as any), locale, "not-found");
    });

    it("error page uses ui_lang cookie immediately", () => {
      const prev = (globalThis as any).document;
      (globalThis as any).document = { cookie: `ui_lang=${locale}` };
      try {
        const html = renderToStaticMarkup(
          createElement(ErrorPage, { error: new Error("boom"), reset: () => {} }),
        );
        assertRendered(html, locale, "error-page");
      } finally {
        (globalThis as any).document = prev;
      }
    });

    it("login/tg page", async () => {
      const html = renderToStaticMarkup(
        await LoginTgPage({ searchParams: spWith({ e: "Ссылка недействительна или устарела. Запросите новую в боте." }) }) as any,
      );
      assertRendered(html, locale, `login-tg-${locale}`);
    });

    it("app-shell navigation and chrome", () => {
      const tree = createElement(
        AppShell,
        {
          user: { name: "Alisher Karimov", role: "owner" },
          company: "Ombor Test MChJ",
          lowCount: 1,
          locale,
          billing: { state: "active", paidUntil: new Date(Date.now() + 30 * 86_400_000).toISOString() },
          isPlatformAdmin: false,
          children: createElement("div", null, "Page content"),
        },
      );
      const html = renderToStaticMarkup(tree);
      assertRendered(html, locale, "app-shell");
    });

    it("issue and receipt routes redirect to localized operation forms", () => {
      expect(() => IssuePage()).toThrow("NEXT_REDIRECT:/new?type=out");
      expect(() => ReceiptPage()).toThrow("NEXT_REDIRECT:/new?type=in");
    });
  });
}

describe("render anonymous pages", () => {
  beforeEach(() => {
    cookieStore.clear();
  });

  it.each(["uz", "ru"] as Locale[])("login (%s)", async (locale) => {
    cookieStore.set("ui_lang", locale);
    const html = renderToStaticMarkup(await LoginPage({ searchParams: SP }) as any);
    assertRendered(html, locale, `login-${locale}`);
  });

  it.each(["uz", "ru"] as Locale[])("register (%s)", async (locale) => {
    cookieStore.set("ui_lang", locale);
    const html = renderToStaticMarkup(await RegisterPage({ searchParams: SP }) as any);
    assertRendered(html, locale, `register-${locale}`);
  });
});
