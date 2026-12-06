-- Books on Devices (#100): which of the Account's signed-in Devices hold each
-- Book's file, so a Device can list the Books on its other Devices.
-- CreateTable
CREATE TABLE "BookOnDevice" (
    "accountId" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookOnDevice_pkey" PRIMARY KEY ("accountId","bookId","deviceId")
);

-- CreateIndex
CREATE INDEX "BookOnDevice_deviceId_idx" ON "BookOnDevice"("deviceId");

-- AddForeignKey
ALTER TABLE "BookOnDevice" ADD CONSTRAINT "BookOnDevice_accountId_bookId_fkey" FOREIGN KEY ("accountId", "bookId") REFERENCES "Book"("accountId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookOnDevice" ADD CONSTRAINT "BookOnDevice_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
