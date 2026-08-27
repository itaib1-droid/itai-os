-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "moodleUid" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Task_moodleUid_key" ON "Task"("moodleUid");
