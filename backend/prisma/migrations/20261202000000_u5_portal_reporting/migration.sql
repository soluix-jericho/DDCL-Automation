-- U5 portal reporting: two indexes for the Dashboard list (NFR4.42). No column, table or data change.
-- sentAt is left unindexed on purpose (NFR Design Q3); the tables are small, so no CONCURRENTLY.

-- CreateIndex
CREATE INDEX "DdclDocument_createdAt_idx" ON "DdclDocument"("createdAt");

-- CreateIndex
CREATE INDEX "DdclDocument_status_idx" ON "DdclDocument"("status");
