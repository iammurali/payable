-- One bank transaction settles exactly one payment. Without this, a
-- double-click or overlapping bulk-confirm in Bank Reconciliation could
-- create two Payment rows for the same money. Postgres unique indexes allow
-- unlimited NULLs, so on-account payments (txn_id not yet set) are unaffected.
-- CreateIndex
CREATE UNIQUE INDEX "payment_txn_id_key" ON "payment"("txn_id");
