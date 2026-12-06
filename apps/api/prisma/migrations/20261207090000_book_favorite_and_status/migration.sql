-- Favorites and Book status sync (#99): each Book's Favorite and Book status
-- (with its finished time), each with when and on which Device it last
-- changed. Books stored before hold time 0 and the nil Device id, so any
-- change a Device pushes wins over them.
-- CreateEnum
CREATE TYPE "BookStatus" AS ENUM ('NEW', 'READING', 'FINISHED');

-- AlterTable
ALTER TABLE "Book" ADD COLUMN     "favorite" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "favoriteUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT to_timestamp(0),
ADD COLUMN     "favoriteDeviceId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000',
ADD COLUMN     "status" "BookStatus" NOT NULL DEFAULT 'NEW',
ADD COLUMN     "finishedAt" TIMESTAMP(3),
ADD COLUMN     "statusUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT to_timestamp(0),
ADD COLUMN     "statusDeviceId" UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000';

-- The defaults were only for Books stored before; new ones are given every field.
ALTER TABLE "Book" ALTER COLUMN "favoriteUpdatedAt" DROP DEFAULT,
ALTER COLUMN "favoriteDeviceId" DROP DEFAULT,
ALTER COLUMN "statusUpdatedAt" DROP DEFAULT,
ALTER COLUMN "statusDeviceId" DROP DEFAULT;
