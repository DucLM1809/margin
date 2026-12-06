-- Shared Reading settings sync (#102): theme, typeface and page-turn style are
-- one set across an Account's Devices, the newest change to each winning.
-- CreateEnum
CREATE TYPE "SharedReadingSetting" AS ENUM ('theme', 'typeface', 'pageTurn');

-- AlterEnum
ALTER TYPE "ChangeEntity" ADD VALUE 'readingSettings';

-- CreateTable
CREATE TABLE "ReadingSetting" (
    "accountId" UUID NOT NULL,
    "setting" "SharedReadingSetting" NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deviceId" UUID NOT NULL,

    CONSTRAINT "ReadingSetting_pkey" PRIMARY KEY ("accountId","setting")
);

-- AddForeignKey
ALTER TABLE "ReadingSetting" ADD CONSTRAINT "ReadingSetting_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

