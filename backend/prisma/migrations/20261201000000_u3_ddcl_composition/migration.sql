-- U3 DDCL composition (BR3.8, BR3.9, BR3.12, BR3.14, BR3.18). One transaction: a failure leaves nothing behind.
-- The new enum values are not used in this file (the constraints compare status::text), so PostgreSQL
-- does not raise "unsafe use of new value".

-- AlterEnum
ALTER TYPE "DdclStatus" ADD VALUE 'Tereksekusi';
ALTER TYPE "DdclStatus" ADD VALUE 'Di-rollback';

-- CreateEnum
CREATE TYPE "ItemSource" AS ENUM ('step', 'bundle');

-- AlterTable: new columns, nullable first so existing rows can be filled.
ALTER TABLE "DdclDocument"
  ADD COLUMN "familyId" TEXT,
  ADD COLUMN "versionNumber" INTEGER DEFAULT 1,
  ADD COLUMN "parentDdclId" TEXT,
  ADD COLUMN "sentAt" TIMESTAMP(3),
  ADD COLUMN "executedAt" TIMESTAMP(3),
  ADD COLUMN "rolledBackAt" TIMESTAMP(3),
  ADD COLUMN "rollbackNote" VARCHAR(500),
  ADD COLUMN "lockedByUserId" TEXT,
  ADD COLUMN "lockedAt" TIMESTAMP(3);

-- Existing rows (U1/U4) are version 1 of their own family, without lock (BR3.18).
UPDATE "DdclDocument" SET "familyId" = "id", "versionNumber" = 1;
UPDATE "DdclDocument" SET "sentAt" = "createdAt" WHERE "status"::text = 'Sudah Dikirim';

ALTER TABLE "DdclDocument" ALTER COLUMN "familyId" SET NOT NULL;
ALTER TABLE "DdclDocument" ALTER COLUMN "versionNumber" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "DdclDocument_familyId_versionNumber_key" ON "DdclDocument"("familyId", "versionNumber");
CREATE INDEX "DdclDocument_parentDdclId_idx" ON "DdclDocument"("parentDdclId");

-- AddForeignKey
ALTER TABLE "DdclDocument" ADD CONSTRAINT "DdclDocument_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "DdclDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DdclDocument" ADD CONSTRAINT "DdclDocument_parentDdclId_fkey" FOREIGN KEY ("parentDdclId") REFERENCES "DdclDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DdclDocument" ADD CONSTRAINT "DdclDocument_lockedByUserId_fkey" FOREIGN KEY ("lockedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Constraints that PostgreSQL enforces even for code that forgets a rule.
ALTER TABLE "DdclDocument" ADD CONSTRAINT "DdclDocument_parent_not_self" CHECK ("parentDdclId" <> "id");
ALTER TABLE "DdclDocument" ADD CONSTRAINT "DdclDocument_dates_ordered" CHECK (
  ("executedAt" IS NULL OR "sentAt" IS NULL OR "sentAt" <= "executedAt")
  AND ("rolledBackAt" IS NULL OR "executedAt" IS NULL OR "executedAt" <= "rolledBackAt")
  AND ("rolledBackAt" IS NULL OR "sentAt" IS NULL OR "sentAt" <= "rolledBackAt")
);
ALTER TABLE "DdclDocument" ADD CONSTRAINT "DdclDocument_lock_pair" CHECK (("lockedByUserId" IS NULL) = ("lockedAt" IS NULL));
ALTER TABLE "DdclDocument" ADD CONSTRAINT "DdclDocument_status_dates" CHECK (
  CASE "status"::text
    WHEN 'Draft' THEN "sentAt" IS NULL AND "executedAt" IS NULL AND "rolledBackAt" IS NULL
    WHEN 'Sudah Dikirim' THEN "sentAt" IS NOT NULL AND "executedAt" IS NULL AND "rolledBackAt" IS NULL
    WHEN 'Tereksekusi' THEN "sentAt" IS NOT NULL AND "executedAt" IS NOT NULL AND "rolledBackAt" IS NULL
    WHEN 'Di-rollback' THEN "sentAt" IS NOT NULL AND "executedAt" IS NOT NULL AND "rolledBackAt" IS NOT NULL
    ELSE FALSE
  END
);

-- AlterTable
ALTER TABLE "ChecklistItem" ADD COLUMN "source" "ItemSource" NOT NULL DEFAULT 'step';

-- CreateTable
CREATE TABLE "RollbackItem" (
    "id" TEXT NOT NULL,
    "ddclId" TEXT NOT NULL,
    "checklistItemId" TEXT,
    "order" INTEGER NOT NULL,
    "source" "ItemSource" NOT NULL,
    "parameterValues" JSONB,
    "stepSnapshot" JSONB NOT NULL,

    CONSTRAINT "RollbackItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex (technical: every DDCL read selects rows by ddclId; the cascade goes through checklistItemId)
CREATE INDEX "ChecklistItem_ddclId_idx" ON "ChecklistItem"("ddclId");
CREATE INDEX "RollbackItem_ddclId_idx" ON "RollbackItem"("ddclId");
CREATE INDEX "RollbackItem_checklistItemId_idx" ON "RollbackItem"("checklistItemId");

-- AddForeignKey
ALTER TABLE "RollbackItem" ADD CONSTRAINT "RollbackItem_ddclId_fkey" FOREIGN KEY ("ddclId") REFERENCES "DdclDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RollbackItem" ADD CONSTRAINT "RollbackItem_checklistItemId_fkey" FOREIGN KEY ("checklistItemId") REFERENCES "ChecklistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
