ALTER TABLE public.support_requests ADD COLUMN privacy_consent_at TIMESTAMP(3);
ALTER TABLE public.support_messages ADD COLUMN external_id TEXT;
CREATE UNIQUE INDEX support_messages_external_id_key ON public.support_messages (external_id);
