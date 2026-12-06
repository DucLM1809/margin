-- Highlights, Notes and Bookmarks sync (#101): Highlights with their Notes,
-- their colour and Note changing field by field, and Bookmarks; both keep a
-- tombstone when deleted.
-- CreateEnum
CREATE TYPE "HighlightColour" AS ENUM ('YELLOW', 'GREEN', 'PINK');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ChangeEntity" ADD VALUE 'highlight';
ALTER TYPE "ChangeEntity" ADD VALUE 'bookmark';

-- CreateTable
CREATE TABLE "Highlight" (
    "accountId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "cfi" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "page" INTEGER,
    "chapter" INTEGER,
    "colour" "HighlightColour" NOT NULL,
    "colourUpdatedAt" TIMESTAMP(3) NOT NULL,
    "colourDeviceId" UUID NOT NULL,
    "note" TEXT,
    "noteUpdatedAt" TIMESTAMP(3) NOT NULL,
    "noteDeviceId" UUID NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Highlight_pkey" PRIMARY KEY ("accountId","id")
);

-- CreateTable
CREATE TABLE "Bookmark" (
    "accountId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "cfi" TEXT NOT NULL,
    "page" INTEGER NOT NULL,
    "snippet" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Bookmark_pkey" PRIMARY KEY ("accountId","id")
);

-- CreateIndex
CREATE INDEX "Highlight_accountId_bookId_idx" ON "Highlight"("accountId", "bookId");

-- CreateIndex
CREATE INDEX "Bookmark_accountId_bookId_idx" ON "Bookmark"("accountId", "bookId");

-- AddForeignKey
ALTER TABLE "Highlight" ADD CONSTRAINT "Highlight_accountId_bookId_fkey" FOREIGN KEY ("accountId", "bookId") REFERENCES "Book"("accountId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bookmark" ADD CONSTRAINT "Bookmark_accountId_bookId_fkey" FOREIGN KEY ("accountId", "bookId") REFERENCES "Book"("accountId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

