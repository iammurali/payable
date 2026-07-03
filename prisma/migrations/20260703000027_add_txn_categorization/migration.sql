-- AlterTable
ALTER TABLE "bank_transaction" ADD COLUMN     "auto_category" TEXT,
ADD COLUMN     "party_name" TEXT,
ADD COLUMN     "party_upi_id" TEXT,
ADD COLUMN     "txn_type" TEXT;

-- CreateIndex
CREATE INDEX "bank_transaction_org_id_direction_auto_category_idx" ON "bank_transaction"("org_id", "direction", "auto_category");
