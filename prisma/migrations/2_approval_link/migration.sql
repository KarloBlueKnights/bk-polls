ALTER TABLE "Poll" DROP CONSTRAINT "Poll_approvedById_fkey", DROP COLUMN "approvedById",
  ADD COLUMN "approvedByEmail" TEXT, ADD COLUMN "approvalTokenHash" TEXT;
CREATE UNIQUE INDEX "Poll_approvalTokenHash_key" ON "Poll"("approvalTokenHash");
UPDATE "Poll" SET "status" = 'DRAFT' WHERE "status" = 'PENDING_APPROVAL';
DELETE FROM "User" WHERE "role" = 'APPROVER' AND "id" NOT IN (SELECT "createdById" FROM "Poll");
ALTER TABLE "User" DROP COLUMN "role";
DROP TYPE "Role";
