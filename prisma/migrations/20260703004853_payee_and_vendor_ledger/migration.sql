-- DropForeignKey
ALTER TABLE "payment" DROP CONSTRAINT "payment_invoice_id_fkey";

-- AlterTable
ALTER TABLE "bank_transaction" ADD COLUMN     "category" TEXT,
ADD COLUMN     "payee_id" TEXT;

-- AlterTable
ALTER TABLE "match_suggestion" ADD COLUMN     "payment_id" TEXT;

-- AlterTable: add vendor_id as nullable, backfill from the payment's invoice, then enforce NOT NULL
ALTER TABLE "payment" ADD COLUMN     "vendor_id" TEXT,
ALTER COLUMN "invoice_id" DROP NOT NULL;

UPDATE "payment" p
SET "vendor_id" = i."vendor_id"
FROM "invoice" i
WHERE p."invoice_id" = i."id";

ALTER TABLE "payment" ALTER COLUMN "vendor_id" SET NOT NULL;

-- CreateTable
CREATE TABLE "payee" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "upi_id" TEXT,
    "category" TEXT,
    "category_confirmed" BOOLEAN NOT NULL DEFAULT false,
    "vendor_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payee_pkey" PRIMARY KEY ("id")
);

-- Backfill payees from existing bank transactions (key = UPI id, else normalized party name)
INSERT INTO "payee" ("id", "org_id", "key", "name", "upi_id", "category")
SELECT gen_random_uuid(),
       t."org_id",
       COALESCE(t."party_upi_id", UPPER(TRIM(t."party_name"))) AS key,
       COALESCE(MIN(t."party_name") FILTER (WHERE t."party_name" IS NOT NULL),
                COALESCE(t."party_upi_id", UPPER(TRIM(t."party_name")))) AS name,
       MIN(t."party_upi_id") AS upi_id,
       MIN(t."auto_category") AS category
FROM "bank_transaction" t
WHERE t."party_upi_id" IS NOT NULL OR t."party_name" IS NOT NULL
GROUP BY t."org_id", COALESCE(t."party_upi_id", UPPER(TRIM(t."party_name")));

UPDATE "bank_transaction" t
SET "payee_id" = p."id"
FROM "payee" p
WHERE p."org_id" = t."org_id"
  AND p."key" = COALESCE(t."party_upi_id", UPPER(TRIM(t."party_name")))
  AND (t."party_upi_id" IS NOT NULL OR t."party_name" IS NOT NULL);

-- CreateIndex
CREATE INDEX "payee_org_id_vendor_id_idx" ON "payee"("org_id", "vendor_id");

-- CreateIndex
CREATE UNIQUE INDEX "payee_org_id_key_key" ON "payee"("org_id", "key");

-- CreateIndex
CREATE INDEX "bank_transaction_payee_id_idx" ON "bank_transaction"("payee_id");

-- CreateIndex
CREATE INDEX "payment_vendor_id_idx" ON "payment"("vendor_id");

-- AddForeignKey
ALTER TABLE "payee" ADD CONSTRAINT "payee_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payee" ADD CONSTRAINT "payee_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_transaction" ADD CONSTRAINT "bank_transaction_payee_id_fkey" FOREIGN KEY ("payee_id") REFERENCES "payee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_suggestion" ADD CONSTRAINT "match_suggestion_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
