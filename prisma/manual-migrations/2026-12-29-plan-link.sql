-- Активация тарифа по одноразовой ссылке (без подключения платёжных систем).
-- Add-only: добавляется только таблица PlanLink; существующие таблицы и данные не изменяются и не удаляются.
-- В базе хранится только SHA-256 хэш кода (tokenHash); сам код ссылки не сохраняется и не логируется.
-- Выполнить в Neon вручную ПОСЛЕ backup и ДО деплоя кода. В этой задаче миграция НЕ применяется.

BEGIN;

CREATE TABLE IF NOT EXISTS "PlanLink" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "plan" TEXT NOT NULL,
  "months" INTEGER NOT NULL,
  "amount" INTEGER NOT NULL,
  "note" TEXT,
  "companyId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "usedByCompanyId" TEXT,
  "revokedAt" TIMESTAMP(3),
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PlanLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PlanLink_tokenHash_key"
  ON "PlanLink"("tokenHash");

CREATE INDEX IF NOT EXISTS "PlanLink_createdAt_idx"
  ON "PlanLink"("createdAt");

CREATE INDEX IF NOT EXISTS "PlanLink_companyId_idx"
  ON "PlanLink"("companyId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PlanLink_plan_check'
  ) THEN
    ALTER TABLE "PlanLink"
      ADD CONSTRAINT "PlanLink_plan_check"
      CHECK ("plan" IN ('start', 'business'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PlanLink_months_check'
  ) THEN
    ALTER TABLE "PlanLink"
      ADD CONSTRAINT "PlanLink_months_check"
      CHECK ("months" >= 1 AND "months" <= 120);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PlanLink_amount_check'
  ) THEN
    ALTER TABLE "PlanLink"
      ADD CONSTRAINT "PlanLink_amount_check"
      CHECK ("amount" >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PlanLink_used_consistency_check'
  ) THEN
    ALTER TABLE "PlanLink"
      ADD CONSTRAINT "PlanLink_used_consistency_check"
      CHECK (
        ("usedAt" IS NULL AND "usedByCompanyId" IS NULL)
        OR ("usedAt" IS NOT NULL AND "usedByCompanyId" IS NOT NULL)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PlanLink_companyId_fkey'
  ) THEN
    ALTER TABLE "PlanLink"
      ADD CONSTRAINT "PlanLink_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PlanLink_usedByCompanyId_fkey'
  ) THEN
    ALTER TABLE "PlanLink"
      ADD CONSTRAINT "PlanLink_usedByCompanyId_fkey"
      FOREIGN KEY ("usedByCompanyId") REFERENCES "Company"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END
$$;

COMMIT;
