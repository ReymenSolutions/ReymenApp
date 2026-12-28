CREATE TABLE "WorkshopMechanicDraft" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "authorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestKey" TEXT NOT NULL,
  "content" JSONB NOT NULL,
  "quoteId" TEXT REFERENCES "WorkshopQuote"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "WorkshopMechanicDraft_quoteId_key" ON "WorkshopMechanicDraft"("quoteId");
CREATE UNIQUE INDEX "WorkshopMechanicDraft_organizationId_requestKey_key" ON "WorkshopMechanicDraft"("organizationId", "requestKey");
CREATE INDEX "WorkshopMechanicDraft_organizationId_createdAt_idx" ON "WorkshopMechanicDraft"("organizationId","createdAt");
