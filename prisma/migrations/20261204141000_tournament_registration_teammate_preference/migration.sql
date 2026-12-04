-- AlterTable
ALTER TABLE "TournamentRegistration"
ADD COLUMN "teammateUserId" TEXT;

-- AddForeignKey
ALTER TABLE "TournamentRegistration"
ADD CONSTRAINT "TournamentRegistration_teammateUserId_fkey"
FOREIGN KEY ("teammateUserId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
