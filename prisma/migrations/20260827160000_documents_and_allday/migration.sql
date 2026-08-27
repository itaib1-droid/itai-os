-- AlterEnum
ALTER TYPE "DocumentKind" ADD VALUE 'job_description';

-- DropIndex
DROP INDEX "Document_kind_key";

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "applicationId" TEXT,
ADD COLUMN     "fileName" TEXT,
ADD COLUMN     "storagePath" TEXT;

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "allDay" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Document_applicationId_idx" ON "Document"("applicationId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;
