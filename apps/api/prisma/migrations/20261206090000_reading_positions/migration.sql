-- Reading positions sync (#96): Books by content hash, their Reading positions,
-- and the change log a Device's Sync cursor reads.
-- CreateEnum
CREATE TYPE "ChangeEntity" AS ENUM ('book', 'readingPosition');

-- CreateTable
CREATE TABLE "ChangeCounter" (
    "accountId" UUID NOT NULL,
    "seq" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ChangeCounter_pkey" PRIMARY KEY ("accountId")
);

-- CreateTable
CREATE TABLE "ChangeLog" (
    "accountId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "entity" "ChangeEntity" NOT NULL,
    "entityId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChangeLog_pkey" PRIMARY KEY ("accountId","seq")
);

-- CreateTable
CREATE TABLE "Book" (
    "accountId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "contentHash" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "language" TEXT,
    "chapterCount" INTEGER NOT NULL,
    "pageCount" INTEGER NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Book_pkey" PRIMARY KEY ("accountId","id")
);

-- CreateTable
CREATE TABLE "ReadingPosition" (
    "accountId" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "cfi" TEXT NOT NULL,
    "chapter" INTEGER,
    "page" INTEGER NOT NULL,
    "fraction" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deviceId" UUID NOT NULL,

    CONSTRAINT "ReadingPosition_pkey" PRIMARY KEY ("accountId","bookId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Book_accountId_contentHash_key" ON "Book"("accountId", "contentHash");

-- AddForeignKey
ALTER TABLE "ChangeCounter" ADD CONSTRAINT "ChangeCounter_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeLog" ADD CONSTRAINT "ChangeLog_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Book" ADD CONSTRAINT "Book_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReadingPosition" ADD CONSTRAINT "ReadingPosition_accountId_bookId_fkey" FOREIGN KEY ("accountId", "bookId") REFERENCES "Book"("accountId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

