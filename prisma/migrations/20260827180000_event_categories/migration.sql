-- AlterEnum: new categories for exams, study sessions, and personal appointments
ALTER TYPE "EventCategory" ADD VALUE 'exam';
ALTER TYPE "EventCategory" ADD VALUE 'study';
ALTER TYPE "EventCategory" ADD VALUE 'personal';
