-- Расходы платформы (append-only). Add-only, существующие таблицы/данные не меняются.
-- Применять вручную в Neon ПОСЛЕ backup и ДО деплоя кода. Не применять в этой задаче.

BEGIN;

CREATE TABLE IF NOT EXISTS "Expense" (
  "id" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "category" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "note" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Expense_date_idx" ON "Expense"("date");
CREATE INDEX IF NOT EXISTS "Expense_createdAt_idx" ON "Expense"("createdAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Expense_category_check'
  ) THEN
    ALTER TABLE "Expense"
      ADD CONSTRAINT "Expense_category_check"
      CHECK ("category" IN ('hosting', 'database', 'domain', 'ads', 'other'));
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'Expense_append_only'
  ) THEN
    CREATE OR REPLACE FUNCTION "Expense_reject_mutation"()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $fn$
    BEGIN
      RAISE EXCEPTION 'Expense is append-only: write a correcting record instead of UPDATE/DELETE';
    END;
    $fn$;

    CREATE TRIGGER "Expense_append_only"
      BEFORE UPDATE OR DELETE ON "Expense"
      FOR EACH ROW
      EXECUTE FUNCTION "Expense_reject_mutation"();
  END IF;
END
$$;

COMMIT;
