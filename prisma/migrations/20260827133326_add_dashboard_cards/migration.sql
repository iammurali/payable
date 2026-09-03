-- CreateTable
CREATE TABLE "dashboard_card" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dashboard_card_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dashboard_card_txn" (
    "card_id" TEXT NOT NULL,
    "txn_id" TEXT NOT NULL,

    CONSTRAINT "dashboard_card_txn_pkey" PRIMARY KEY ("card_id","txn_id")
);

-- CreateIndex
CREATE INDEX "dashboard_card_org_id_idx" ON "dashboard_card"("org_id");

-- CreateIndex
CREATE INDEX "dashboard_card_txn_txn_id_idx" ON "dashboard_card_txn"("txn_id");

-- AddForeignKey
ALTER TABLE "dashboard_card" ADD CONSTRAINT "dashboard_card_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "org"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dashboard_card_txn" ADD CONSTRAINT "dashboard_card_txn_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "dashboard_card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dashboard_card_txn" ADD CONSTRAINT "dashboard_card_txn_txn_id_fkey" FOREIGN KEY ("txn_id") REFERENCES "bank_transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
