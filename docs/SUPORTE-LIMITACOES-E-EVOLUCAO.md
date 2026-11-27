# Suporte: limitações conhecidas e evolução

Estado atual: instalações enviam tickets para a central por HTTP (fila na própria
base de dados, sincronização de uma só via). Funciona bem para poucas
instalações; os pontos abaixo são o que se deve resolver ao crescer.

## 1. Dual write (ticket local + envio para a central)

- **Hoje:** o ticket é gravado localmente e enviado depois por um processo
  periódico. A marca `hub_synced_at` só é gravada depois da resposta da central.
  Se a API falhar entre o envio e a marca, o ticket é reenviado; a central
  ignora o duplicado (chave `source_id + source_ticket_number`). Resultado:
  entrega pelo menos uma vez, sem duplicados visíveis.
- **Risco:** não há transação entre as duas bases. A central pode ficar
  momentaneamente atrás da instalação.
- **Evolução:** padrão _transactional outbox_ com tabela própria
  (evento + tentativas + próximo envio), em vez de usar a coluna no ticket.

## 2. Dead letter queue (DLQ)

- **Hoje:** um ticket que a central rejeite com 400 fica em fila e é tentado
  para sempre; vários inválidos podem ocupar o lote de 20 e bloquear os
  seguintes. Só há registo nos logs.
- **Evolução:** contador de tentativas, recuo exponencial e, depois de N falhas,
  estado `DEAD` com motivo, visível no painel, com botão "reenviar".

## 3. Message broker

- **Hoje:** sondagem a cada 60 s (`SUPPORT_HUB_SYNC_SECONDS`). Latência até 1
  minuto e carga constante, ainda que pequena.
- **Evolução:** só justifica broker (RabbitMQ, NATS, Redis Streams) com muitas
  instalações ou necessidade de tempo real. Antes disso, basta a outbox acima
  com `LISTEN/NOTIFY` do PostgreSQL.

## 4. Sincronização de uma só via

- Respostas, notas, estados e atribuições feitos na central **não voltam** à
  instalação. Trabalhe só na central.
- **Evolução:** pull por cursor (`updated_since`) com resolução de conflitos
  (a central é a fonte de verdade para estado e mensagens).

## 5. Outros pontos

- **Central única:** é um ponto único de falha (o computador do dono). Fazer
  cópia de segurança da base de dados e ter plano de recuperação.
- **Disponibilidade:** o túnel (Cloudflare/Tailscale) depende do computador estar
  ligado; as instalações acumulam tickets e sincronizam quando voltar.
- **Chaves das origens:** não rodam sozinhas; para trocar, revogar e criar
  nova origem (perde-se a ligação ao histórico por origem antiga).
- **Colisão de números de ticket:** a central acrescenta um sufixo da origem
  quando o número já existe.
- **Anexos:** só os nomes dos ficheiros são enviados, não os ficheiros.
- **Observabilidade:** sem métricas técnicas da sincronização (fila pendente,
  idade do ticket mais antigo); só logs `support.hub_*`.
- **SLA:** as métricas contam resposta e resolução a partir do registo na
  caixa. Resolvido "no 1.º contacto" = resolvido com exatamente uma resposta
  registada. Horas corridas, sem horário de expediente nem feriados.
- **Envio real:** email é enviado por SMTP (Brevo) quando `SMTP_HOST` está
  definido; sem SMTP volta ao mailto manual. Falhas ficam `FAILED` e só há
  reenvio manual (sem fila de retentativas). Respostas do cliente chegam à
  caixa Proton (Reply-To) e não são importadas para o GymFlow. WhatsApp
  continua manual (wa.me) até haver API.
- **Segurança:** a central deve estar apenas atrás de HTTPS; a chave da origem
  autentica a instalação, não os utilizadores finais.
