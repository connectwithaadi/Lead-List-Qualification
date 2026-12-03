-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "FitResult" AS ENUM ('PENDING', 'FIT', 'NO_FIT');

-- CreateEnum
CREATE TYPE "PipelineStage" AS ENUM ('IMPORT', 'PREPROCESS', 'PROMPT_GENERATION', 'COMPANY_FIT', 'TITLE_FIT', 'POST_FIT_CHECKS', 'FINALIZE', 'DONE');

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "icpFileName" TEXT,
    "icpText" TEXT,
    "companyFitPrompt" TEXT,
    "titleFitPrompt" TEXT,
    "totalImported" INTEGER NOT NULL DEFAULT 0,
    "droppedBlankEmail" INTEGER NOT NULL DEFAULT 0,
    "droppedMalformedEmail" INTEGER NOT NULL DEFAULT 0,
    "droppedDuplicateEmail" INTEGER NOT NULL DEFAULT 0,
    "afterPreprocessing" INTEGER NOT NULL DEFAULT 0,
    "companyFitCount" INTEGER NOT NULL DEFAULT 0,
    "companyNoFitCount" INTEGER NOT NULL DEFAULT 0,
    "titleFitCount" INTEGER NOT NULL DEFAULT 0,
    "titleNoFitCount" INTEGER NOT NULL DEFAULT 0,
    "droppedPersonalEmail" INTEGER NOT NULL DEFAULT 0,
    "droppedDomainMismatch" INTEGER NOT NULL DEFAULT 0,
    "finalQualified" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessingJob" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "stage" "PipelineStage" NOT NULL DEFAULT 'IMPORT',
    "lastBatchIndex" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'idle',
    "errorMessage" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProcessingJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "batchIndex" INTEGER NOT NULL DEFAULT 0,
    "rawEmail" TEXT,
    "rawFirstName" TEXT,
    "rawLastName" TEXT,
    "rawCompany" TEXT,
    "rawTitle" TEXT,
    "rawEmployeeCount" TEXT,
    "rawIndustry" TEXT,
    "rawCompanyDescription" TEXT,
    "rawCompanyDomain" TEXT,
    "rawLocation" TEXT,
    "rawExtra" JSONB,
    "cleanedFirstName" TEXT,
    "cleanedCompany" TEXT,
    "companyFit" "FitResult" NOT NULL DEFAULT 'PENDING',
    "titleFit" "FitResult" NOT NULL DEFAULT 'PENDING',
    "dropStage" TEXT,
    "dropReason" TEXT,
    "isQualified" BOOLEAN NOT NULL DEFAULT false,
    "importError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProcessingJob_campaignId_key" ON "ProcessingJob"("campaignId");

-- CreateIndex
CREATE INDEX "Lead_campaignId_idx" ON "Lead"("campaignId");

-- CreateIndex
CREATE INDEX "Lead_campaignId_dropStage_idx" ON "Lead"("campaignId", "dropStage");

-- CreateIndex
CREATE INDEX "Lead_campaignId_isQualified_idx" ON "Lead"("campaignId", "isQualified");

-- AddForeignKey
ALTER TABLE "ProcessingJob" ADD CONSTRAINT "ProcessingJob_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
