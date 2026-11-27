> **Historical reference only:** The SQL and Prisma schema below describe an
> earlier design and do not represent the current application. Do not use them
> for migrations or database setup. See [the current schema](server/prisma/schema.prisma),
> [versioned migrations](server/prisma/migrations/), and
> [the operational guide](docs/GUIA-OPERACAO-MIGRACOES-UTILIZADORES.md).

MIGRATION.SQL
-- CreateEnum
CREATE TYPE "GENDER" AS ENUM ('HOMEM', 'MULHER');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARTAO', 'CARTEIRAS_MOVEIS');

-- CreateEnum
CREATE TYPE "SCOPE" AS ENUM ('REGULAR', 'PASSAGEIRO', 'ESTUDANTE');

-- CreateTable
CREATE TABLE "Account" (
"id" SERIAL NOT NULL,
"name" TEXT NOT NULL,
"email" TEXT NOT NULL,
"password" TEXT NOT NULL,
"isAdmin" BOOLEAN NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")

);

-- CreateTable
CREATE TABLE "Goer" (
"id" SERIAL NOT NULL,
"full_name" TEXT NOT NULL,
"isStudent" BOOLEAN NOT NULL,
"gender" "GENDER" NOT NULL,
"birth_date" TIMESTAMP(3) NOT NULL,
"phone" TEXT,
"email" TEXT,

    CONSTRAINT "Goer_pkey" PRIMARY KEY ("id")

);

-- CreateTable
CREATE TABLE "Member" (
"id" SERIAL NOT NULL,
"goer_id" INTEGER NOT NULL,
"account_id" INTEGER NOT NULL,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")

);

-- CreateTable
CREATE TABLE "Walkin" (
"id" SERIAL NOT NULL,
"goer_id" INTEGER NOT NULL,

    CONSTRAINT "Walkin_pkey" PRIMARY KEY ("id")

);

-- CreateTable
CREATE TABLE "Attendance" (
"id" SERIAL NOT NULL,
"check_in" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
"check_out" TIMESTAMP(3),
"goer_id" INTEGER NOT NULL,

    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")

);

-- CreateTable
CREATE TABLE "Membership" (
"id" SERIAL NOT NULL,
"member_id" INTEGER NOT NULL,
"months" INTEGER NOT NULL,
"start_date" TIMESTAMP(3) NOT NULL,
"end_date" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")

);

-- CreateTable
CREATE TABLE "Payment" (
"id" SERIAL NOT NULL,
"goerId" INTEGER NOT NULL,
"amount" DECIMAL(10,2) NOT NULL,
"payment_method" "PaymentMethod" NOT NULL,
"time" TIMESTAMP(3) NOT NULL,
"membershipId" INTEGER,
"promoId" INTEGER,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")

);

-- CreateTable
CREATE TABLE "Promo" (
"id" SERIAL NOT NULL,
"title" TEXT NOT NULL,
"discount" INTEGER NOT NULL,
"start_date" TIMESTAMP(3) NOT NULL,
"end_date" TIMESTAMP(3) NOT NULL,
"scope" "SCOPE"[],

    CONSTRAINT "Promo_pkey" PRIMARY KEY ("id")

);

-- CreateIndex
CREATE INDEX "Member_goer_id_idx" ON "Member"("goer_id");

-- CreateIndex
CREATE INDEX "Member_account_id_idx" ON "Member"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "Member_goer_id_account_id_key" ON "Member"("goer_id", "account_id");

-- CreateIndex
CREATE INDEX "Walkin_goer_id_idx" ON "Walkin"("goer_id");

-- CreateIndex
CREATE INDEX "Attendance_goer_id_idx" ON "Attendance"("goer_id");

-- CreateIndex
CREATE INDEX "Payment_goerId_idx" ON "Payment"("goerId");

-- CreateIndex
CREATE INDEX "Payment_membershipId_idx" ON "Payment"("membershipId");

-- CreateIndex
CREATE INDEX "Payment_promoId_idx" ON "Payment"("promoId");

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_goer_id_fkey" FOREIGN KEY ("goer_id") REFERENCES "Goer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Walkin" ADD CONSTRAINT "Walkin_goer_id_fkey" FOREIGN KEY ("goer_id") REFERENCES "Goer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_goer_id_fkey" FOREIGN KEY ("goer_id") REFERENCES "Goer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_promoId_fkey" FOREIGN KEY ("promoId") REFERENCES "Promo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_goerId_fkey" FOREIGN KEY ("goerId") REFERENCES "Goer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

SCHEMA.PRISMA

// This is your Prisma schema file,
// learn more about it in the docs: https://pris.ly/d/prisma-schema

// Looking for ways to speed up your queries, or scale easily with your serverless or edge functions?
// Try Prisma Accelerate: https://pris.ly/cli/accelerate-init

generator client {
provider = "prisma-client-js"
output = "../src/generated/prisma"
}

datasource db {
provider = "postgresql"
url = env("DATABASE_URL")
}

enum GENDER {
FEMALE
MALE
}

enum PaymentMethod {
CASH
CARTAO
CARTEIRAS_MOVEIS
}

enum SCOPE {
REGULAR
PASSAGEIRO
ESTUDANTE
}

model Account {
id Int @id @default(autoincrement())
name String
email String
password String
isAdmin Boolean
Member Member[]
}

model Goer {
id Int @id @default(autoincrement())
full_name String
isStudent Boolean
gender GENDER
birth_date DateTime
phone String?
email String?
Member Member[]
Walkin Walkin[]
Attendance Attendance[]
Payment Payment[]
}

model Member {
id Int @id @default(autoincrement())
goer_id Int
account_id Int
goer Goer @relation(fields: [goer_id], references: [id])
account Account @relation(fields: [account_id], references: [id])
Membership Membership[]

@@unique([goer_id, account_id])
@@index([goer_id])
@@index([account_id])
}

model Walkin {
id Int @id @default(autoincrement())
goer_id Int
goer Goer @relation(fields: [goer_id], references: [id])

@@index([goer_id])
}

model Attendance {
id Int @id @default(autoincrement())
check_in DateTime @default(now())
check_out DateTime?
goer_id Int
goer Goer @relation(fields: [goer_id], references: [id])

@@index([goer_id])
}

model Membership {
id Int @id @default(autoincrement())
member_id Int
months Int
start_date DateTime
end_date DateTime
member Member @relation(fields: [member_id], references: [id])
Payment Payment[]
}

model Payment {
id Int @id @default(autoincrement())
goerId Int
amount Decimal @db.Decimal(10, 2)
payment_method PaymentMethod
time DateTime
Membership Membership? @relation(fields: [membershipId], references: [id])
Promo Promo? @relation(fields: [promoId], references: [id])
goer Goer @relation(fields: [goerId], references: [id])
membershipId Int?
promoId Int?

@@index([goerId])
@@index([membershipId])
@@index([promoId])
}

model Promo {
id Int @id @default(autoincrement())
title String
discount Int
start_date DateTime
end_date DateTime
scope SCOPE[]
Payment Payment[]
}
