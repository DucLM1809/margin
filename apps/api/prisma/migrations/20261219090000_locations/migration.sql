-- Locations (#154): a Reading position, Highlight or Bookmark is in an EPUB
-- (its CFI in "cfi", as before) or in a PDF (its PDF location, whole, in
-- "location"). Exactly one of the two is set. Rows already stored are EPUB
-- ones and stay as they are, so a server still on the previous version reads
-- them while this one deploys.

-- AlterTable
ALTER TABLE "ReadingPosition" ALTER COLUMN "cfi" DROP NOT NULL,
ADD COLUMN "location" JSONB,
ADD CONSTRAINT "ReadingPosition_one_location" CHECK (("cfi" IS NULL) <> ("location" IS NULL));

-- AlterTable
ALTER TABLE "Highlight" ALTER COLUMN "cfi" DROP NOT NULL,
ADD COLUMN "location" JSONB,
ADD CONSTRAINT "Highlight_one_location" CHECK (("cfi" IS NULL) <> ("location" IS NULL));

-- AlterTable
ALTER TABLE "Bookmark" ALTER COLUMN "cfi" DROP NOT NULL,
ADD COLUMN "location" JSONB,
ADD CONSTRAINT "Bookmark_one_location" CHECK (("cfi" IS NULL) <> ("location" IS NULL));
