-- Базовый контур тарифа и ручных оплат (без подключения Payme/Click).
-- Add-only: существующие таблицы и данные не изменяются и не удаляются.
-- У всех существующих компаний plan = 'trial', paidUntil = NULL (без ограничений срока).
-- Выполнить в Neon вручную ПОСЛЕ backup и ДО деплоя кода, ветку main не сливать без решения владельца.

BEGIN;

-- Company: тариф и срок оплаты. paidUntil = NULL означает «без ограничений», не просрочено.
ALTER TABLE "Company"
  ADD COLUMN IF NOT EXISTS "plan" TEXT NOT NULL DEFAULT 'trial',
  ADD COLUMN IF NOT EXISTS "paidUntil" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "billingNote" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Company_plan_check'
  ) THEN
    ALTER TABLE "Company"
      ADD CONSTRAINT "Company_plan_check"
      CHECK ("plan" IN ('trial', 'start', 'business', 'pro'));
  END IF;
END
$$;

-- PlanPayment: append-only журнал ручных платежей/продлений.
-- Исправление ошибки — только новой записью; UPDATE/DELETE запрещены на уровне БД.
CREATE TABLE IF NOT EXISTS "PlanPayment" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "plan" TEXT NOT NULL,
  "months" INTEGER NOT NULL,
  "amount" INTEGER NOT NULL,
  "method" TEXT NOT NULL,
  "note" TEXT,
  "operationId" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PlanPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PlanPayment_companyId_operationId_key"
  ON "PlanPayment"("companyId", "operationId");

CREATE INDEX IF NOT EXISTS "PlanPayment_companyId_createdAt_idx"
  ON "PlanPayment"("companyId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PlanPayment_companyId_fkey'
  ) THEN
    ALTER TABLE "PlanPayment"
      ADD CONSTRAINT "PlanPayment_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'PlanPayment_append_only'
  ) THEN
    CREATE OR REPLACE FUNCTION "PlanPayment_reject_mutation"()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $fn$
    BEGIN
      RAISE EXCEPTION 'PlanPayment is append-only: write a correcting record instead of UPDATE/DELETE';
    END;
    $fn$;

    CREATE TRIGGER "PlanPayment_append_only"
      BEFORE UPDATE OR DELETE ON "PlanPayment"
      FOR EACH ROW
      EXECUTE FUNCTION "PlanPayment_reject_mutation"();
  END IF;
END
$$;

COMMIT;
