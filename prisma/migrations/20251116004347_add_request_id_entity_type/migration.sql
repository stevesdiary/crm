/*
  Warnings:

  - Added the required column `entity_type` to the `files` table without a default value. This is not possible if the table is not empty.
  - Added the required column `request_id` to the `files` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "files" ADD COLUMN     "entity_type" TEXT NOT NULL,
ADD COLUMN     "request_id" TEXT NOT NULL;
