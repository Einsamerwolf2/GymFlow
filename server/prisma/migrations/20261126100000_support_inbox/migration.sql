CREATE TYPE "SupportMessageDirection" AS ENUM ('INBOUND', 'OUTBOUND', 'NOTE');

ALTER TABLE "support_requests" ADD COLUMN "first_response_at" TIMESTAMP(3);

CREATE TABLE "support_messages" (
    "id" SERIAL NOT NULL,
    "request_id" INTEGER NOT NULL,
    "direction" "SupportMessageDirection" NOT NULL,
    "channel" "SupportContactMethod",
    "body" TEXT NOT NULL,
    "author_account_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "support_messages_body_check"
        CHECK (char_length(btrim("body")) BETWEEN 1 AND 3000)
);

CREATE TABLE "support_reply_templates" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT,
    "channel" "SupportContactMethod",
    "body" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_reply_templates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "support_reply_templates_title_check"
        CHECK (char_length(btrim("title")) BETWEEN 1 AND 120),
    CONSTRAINT "support_reply_templates_body_check"
        CHECK (char_length(btrim("body")) BETWEEN 1 AND 3000)
);

CREATE INDEX "support_messages_request_id_created_at_idx"
    ON "support_messages"("request_id", "created_at");
CREATE INDEX "support_reply_templates_active_title_idx"
    ON "support_reply_templates"("active", "title");

ALTER TABLE "support_messages"
    ADD CONSTRAINT "support_messages_request_id_fkey"
    FOREIGN KEY ("request_id") REFERENCES "support_requests"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "support_messages"
    ADD CONSTRAINT "support_messages_author_account_id_fkey"
    FOREIGN KEY ("author_account_id") REFERENCES "accounts"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.support_reply_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_reply_templates FORCE ROW LEVEL SECURITY;

CREATE POLICY support_messages_super_admin_policy ON public.support_messages
  USING (public.gymflow_is_super_admin())
  WITH CHECK (public.gymflow_is_super_admin());
CREATE POLICY support_reply_templates_super_admin_policy
  ON public.support_reply_templates
  USING (public.gymflow_is_super_admin())
  WITH CHECK (public.gymflow_is_super_admin());

INSERT INTO "support_reply_templates" ("title", "category", "channel", "body") VALUES
  ('Receção do pedido', NULL, NULL,
   'Olá {{nome}}, recebemos o pedido {{ticket}} e vamos analisá-lo. Voltaremos a contactá-lo assim que possível.'),
  ('Pedir mais informação', 'Erro técnico', NULL,
   'Olá {{nome}}, para investigar o pedido {{ticket}} indique, por favor, os passos que realizou e a hora aproximada em que o erro ocorreu.'),
  ('Problema resolvido', NULL, NULL,
   'Olá {{nome}}, o pedido {{ticket}} foi tratado. Confirme, por favor, se o problema ficou resolvido.'),
  ('Sugestão recebida', 'Novo serviço', NULL,
   'Olá {{nome}}, obrigado pela sugestão {{ticket}}. A ideia foi registada para avaliação pela equipa.');
