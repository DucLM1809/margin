-- Sync controls and Devices (#103): when each Device last synced, for the
-- Devices list.
-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "lastSyncedAt" TIMESTAMP(3);
