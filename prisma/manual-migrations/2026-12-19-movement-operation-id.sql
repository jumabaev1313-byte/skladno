-- №46 «Защита от дублей».
-- Выкат ТОЛЬКО по отдельному разрешению, после создания backup-ветки в Neon:
--   бэкап ветки -> этот SQL на main -> проверка счётчиков -> деплой кода.
-- Колонки nullable: старые движения и инвентаризации не изменяются.
-- Обычный UNIQUE(c.companyId, c.operationId) в Postgres разрешает несколько NULL,
-- поэтому старые записи без ключа продолжают спокойно создаваться.

BEGIN;

-- AlterTable
ALTER TABLE "Movement" ADD COLUMN IF NOT EXISTS "operationId" TEXT;

-- AlterTable
ALTER TABLE "InventorySession" ADD COLUMN IF NOT EXISTS "operationId" TEXT;

-- AddUniqueConstraint (только не-NULL ключи уникальны в рамках компании)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Movement_companyId_operationId_key'
  ) THEN
    ALTER TABLE "Movement"
      ADD CONSTRAINT "Movement_companyId_operationId_key" UNIQUE ("companyId", "operationId");
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'InventorySession_companyId_operationId_key'
  ) THEN
    ALTER TABLE "InventorySession"
      ADD CONSTRAINT "InventorySession_companyId_operationId_key" UNIQUE ("companyId", "operationId");
  END IF;
END
$$;

COMMIT;
