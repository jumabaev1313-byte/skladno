-- №3 «Возврат материала», №12 «Резерв», №2 «Единицы измерения».
-- Выкат ТОЛЬКО по отдельному разрешению, после backup-ветки в Neon.
-- Все добавляемые колонки необязательны; существующие строки не изменяются.

BEGIN;

-- №3: возврат — приход с ссылкой на исходный расход и причиной.
ALTER TYPE "MovementKind" ADD VALUE IF NOT EXISTS 'return';

ALTER TABLE "Movement"
  ADD COLUMN IF NOT EXISTS "returnOfId" TEXT,
  ADD COLUMN IF NOT EXISTS "reason" TEXT;

CREATE INDEX IF NOT EXISTS "Movement_companyId_returnOfId_idx"
  ON "Movement"("companyId", "returnOfId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Movement_returnOfId_fkey') THEN
    ALTER TABLE "Movement"
      ADD CONSTRAINT "Movement_returnOfId_fkey"
      FOREIGN KEY ("returnOfId") REFERENCES "Movement"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$$;

-- №2: базовая единица товара. NULL означает старый товар без явной базы.
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "baseUnit" TEXT;

-- №12: позиция заказа (товар, количество) и связь резерва с позицией.
CREATE TABLE IF NOT EXISTS "OrderItem" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "OrderItem_orderId_productId_key"
  ON "OrderItem"("orderId", "productId");
CREATE INDEX IF NOT EXISTS "OrderItem_companyId_createdAt_idx"
  ON "OrderItem"("companyId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OrderItem_companyId_fkey') THEN
    ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OrderItem_orderId_fkey') THEN
    ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OrderItem_productId_fkey') THEN
    ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END
$$;

ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "orderItemId" TEXT;

CREATE INDEX IF NOT EXISTS "Reservation_orderItemId_idx"
  ON "Reservation"("orderItemId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Reservation_orderItemId_fkey') THEN
    ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_orderItemId_fkey"
      FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$$;

-- №2: коэффициенты. factor — сколько базовых единиц в одной единице ввода.
CREATE TABLE IF NOT EXISTS "UnitConversion" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "factor" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "UnitConversion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UnitConversion_companyId_productId_unit_key"
  ON "UnitConversion"("companyId", "productId", "unit");
CREATE INDEX IF NOT EXISTS "UnitConversion_companyId_productId_idx"
  ON "UnitConversion"("companyId", "productId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UnitConversion_companyId_fkey') THEN
    ALTER TABLE "UnitConversion" ADD CONSTRAINT "UnitConversion_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UnitConversion_productId_fkey') THEN
    ALTER TABLE "UnitConversion" ADD CONSTRAINT "UnitConversion_productId_fkey"
      FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;

COMMIT;
