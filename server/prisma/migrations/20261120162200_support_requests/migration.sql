CREATE TYPE "SupportRequestType" AS ENUM ('PROBLEM', 'SUGGESTION');
CREATE TYPE "SupportContactMethod" AS ENUM ('EMAIL', 'WHATSAPP');
CREATE TYPE "SupportRequestStatus" AS ENUM (
    'OPEN',
    'IN_PROGRESS',
    'RESOLVED',
    'CLOSED'
);

CREATE TABLE "support_requests" (
    "id" SERIAL NOT NULL,
    "ticket_number" TEXT NOT NULL,
    "submission_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "type" "SupportRequestType" NOT NULL,
    "contact_method" "SupportContactMethod" NOT NULL,
    "requester_name" TEXT NOT NULL,
    "requester_email" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "impact" TEXT NOT NULL,
    "page" TEXT,
    "title" TEXT,
    "description" TEXT NOT NULL,
    "reference_url" TEXT,
    "attachment_names" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "status" "SupportRequestStatus" NOT NULL DEFAULT 'OPEN',
    "gym_id" INTEGER,
    "submitted_by_account_id" INTEGER,
    "handled_by_account_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "support_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "support_requests_requester_name_check"
        CHECK (length(trim("requester_name")) BETWEEN 2 AND 120),
    CONSTRAINT "support_requests_requester_email_check"
        CHECK (length("requester_email") BETWEEN 3 AND 254),
    CONSTRAINT "support_requests_description_check"
        CHECK (length(trim("description")) BETWEEN 10 AND 3000),
    CONSTRAINT "support_requests_attachment_names_check"
        CHECK (jsonb_typeof("attachment_names") = 'array'
            AND jsonb_array_length("attachment_names") <= 5),
    CONSTRAINT "support_requests_type_fields_check"
        CHECK (
            ("type" = 'PROBLEM'
                AND "category" IN ('Falha de acesso', 'Erro técnico', 'Erro de pagamento', 'Outro')
                AND "impact" IN ('Baixo', 'Médio', 'Alto')
                AND "page" IS NOT NULL
                AND length(trim("page")) BETWEEN 1 AND 500
                AND "title" IS NULL
                AND "reference_url" IS NULL
                AND jsonb_array_length("attachment_names") BETWEEN 1 AND 5)
            OR
            ("type" = 'SUGGESTION'
                AND "category" IN ('Melhoria de recurso existente', 'Novo serviço', 'Integração')
                AND "impact" IN ('Seria bom ter', 'Importante', 'Essencial')
                AND "page" IS NULL
                AND "title" IS NOT NULL
                AND length(trim("title")) BETWEEN 4 AND 120
                AND ("reference_url" IS NULL OR length("reference_url") <= 1000))
        )
);

CREATE UNIQUE INDEX "support_requests_ticket_number_key"
    ON "support_requests"("ticket_number");
CREATE UNIQUE INDEX "support_requests_submission_key_key"
    ON "support_requests"("submission_key");
CREATE INDEX "support_requests_status_created_at_idx"
    ON "support_requests"("status", "created_at");
CREATE INDEX "support_requests_gym_id_created_at_idx"
    ON "support_requests"("gym_id", "created_at");

ALTER TABLE "support_requests"
    ADD CONSTRAINT "support_requests_gym_id_fkey"
    FOREIGN KEY ("gym_id") REFERENCES "gyms"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "support_requests"
    ADD CONSTRAINT "support_requests_submitted_by_account_id_fkey"
    FOREIGN KEY ("submitted_by_account_id") REFERENCES "accounts"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "support_requests"
    ADD CONSTRAINT "support_requests_handled_by_account_id_fkey"
    FOREIGN KEY ("handled_by_account_id") REFERENCES "accounts"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
