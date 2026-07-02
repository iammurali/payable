-- AlterTable
ALTER TABLE "invoice" ADD COLUMN     "file_type" TEXT,
ADD COLUMN     "file_url" TEXT;

-- AlterTable
ALTER TABLE "invoice_extraction" ADD COLUMN     "file_type" TEXT,
ADD COLUMN     "raw_text" TEXT,
ALTER COLUMN "raw" DROP NOT NULL,
ALTER COLUMN "status" SET DEFAULT 'pending_ai';
