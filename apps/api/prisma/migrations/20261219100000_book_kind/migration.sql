-- Book kinds (#153): every Book stored before is an EPUB.
ALTER TABLE "Book" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'epub';
