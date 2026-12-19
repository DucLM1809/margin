-- Locations (#154): EPUB rows keep their CFI in "cfi", only other kinds go in
-- "location", so a server still on the previous version reads them while this one deploys.
ALTER TABLE "ReadingPosition" ALTER COLUMN "cfi" DROP NOT NULL,
ADD COLUMN "location" JSONB,
ADD CONSTRAINT "ReadingPosition_one_location" CHECK (("cfi" IS NULL) <> ("location" IS NULL));

ALTER TABLE "Highlight" ALTER COLUMN "cfi" DROP NOT NULL,
ADD COLUMN "location" JSONB,
ADD CONSTRAINT "Highlight_one_location" CHECK (("cfi" IS NULL) <> ("location" IS NULL));

ALTER TABLE "Bookmark" ALTER COLUMN "cfi" DROP NOT NULL,
ADD COLUMN "location" JSONB,
ADD CONSTRAINT "Bookmark_one_location" CHECK (("cfi" IS NULL) <> ("location" IS NULL));
