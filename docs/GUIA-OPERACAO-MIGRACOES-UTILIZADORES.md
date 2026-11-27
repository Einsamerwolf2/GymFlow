# GymFlow: instalação, migrações, utilizadores e diagnóstico

## Estado desta versão

Este guia documenta o piloto técnico atual. Existem builds NSIS separados para
Recepção e Gestão, criados com Electron. O build da Recepção prepara o runtime
PostgreSQL 18.7 x64, frontend, API, Prisma Client, CLI e migrations. O seu
instalador agora inclui um bootstrap que tenta configurar PostgreSQL como
serviço local, criar as credenciais e base de dados, aplicar migrations,
solicitar os dados do primeiro Super Admin, pré-ativar a instalação e iniciar
a API. O build da Gestão inclui o frontend e liga-se ao servidor configurado
na rede local.

Em 24 de novembro de 2026 foram reconstruídos os dois instaladores em
`client/release/reception` e `client/release/management`. A verificação do
pacote confirmou os arquivos ASAR, a ausência de mapas/testes no runtime da API
e o conjunto esperado de executáveis PostgreSQL. O build e essa inspeção não
substituem a instalação e operação numa máquina Windows limpa: o bootstrap,
reinício, ligação pela LAN, atualização e recuperação continuam sem validação
de ponta a ponta. Os instaladores não estão assinados.

O bootstrap escolhe uma porta livre entre 55432 e 55531 para a sua própria
instância PostgreSQL, sem utilizar ou modificar instâncias existentes. Para a
API escolhe 3000, ou uma porta livre entre 31000 e 31099 se 3000 estiver
ocupada. A porta da API fica em `%ProgramData%\GymFlow\api-port.txt`; informe-a
no endereço configurado na Gestão. Instalações existentes mantêm as portas
gravadas. Se o nome do serviço/tarefa GymFlow ou dados de uma instalação
incompleta já existirem, o instalador interrompe para evitar sobrescrevê-los.
As portas podem ser ocupadas mais tarde por outros processos; os testes de
instalação, reinício e operação com conflitos continuam necessários.

Consulte também o [Manual do Utilizador GymFlow](./MANUAL-UTILIZADOR-GYMFLOW.md)
para o procedimento de instalação e utilização. Não usar dados pessoais reais
nem distribuir amplamente antes de concluir os bloqueadores abaixo.

Os comandos abaixo são para a equipa que prepara o piloto, não para o uso diário
da recepção. As migrations não devem ser executadas pelo utilizador final.

As aplicações desktop exigem ativação na primeira abertura. Na fase atual, os
códigos são guardados na base de dados da instalação; bases independentes não
partilham o registo de uso único. A futura API central deverá ser a autoridade
comum antes de se prometer validação global entre ginásios.

### Proteção e distribuição beta

- A API já limita a emissão de códigos de ativação ao `SUPER_ADMIN` e valida
  formato, validade e uso único no servidor. A interface também restringe a
  entrada ao alfabeto e formato previstos.
- O build usa minificação, empacotamento ASAR e remove source maps e ficheiros
  de testes da cópia de produção. Isto dificulta inspeção casual, mas não
  impede engenharia reversa nem substitui controlo de acesso e proteção dos
  dados.
- Foi aprovado o desenho de criptografia AES-GCM na aplicação, chave local
  protegida por DPAPI, índices HMAC para pesquisa por prefixo e código de
  recuperação guardado offline. **Ainda não está implementado**; os dados
  atuais continuam legíveis diretamente na base.
- Foi aprovada a política de backups diários às 02:00, retenção de 14 diários
  e 8 semanais, com cópia para disco removível quando disponível.
  **Agendamento, cifragem e restauro ainda não estão implementados.**
- Os instaladores continuam sem assinatura digital. O proprietário ainda não
  tem certificado; não distribuir os builds até assinar e validar o fluxo.
- O teste de instalação limpa será feito num PC Windows disponibilizado pelo
  proprietário; esse computador ainda não está disponível nesta sessão.

### Decisões de acesso para o beta

- O `SUPER_ADMIN` pode criar ginásios, gerir contas de outros cargos, emitir
  ativações e gerir pedidos de suporte nesta instalação. A suspensão de
  ginásios e a criação ou gestão de outras contas `SUPER_ADMIN` pela interface
  ainda não estão implementadas.
- A Gestão do ginásio continua limitada ao seu próprio tenant e às permissões
  atuais do cargo. Não será acrescentado acesso entre ginásios.
- O beta não terá um serviço central de ativação nem exigirá internet na
  primeira execução. O fluxo pretendido é inicializar e pré-ativar a
  Recepção localmente; depois, o `SUPER_ADMIN` ativa a Gestão pela LAN.
- A configuração local de PostgreSQL/API, o primeiro Super Admin e a
  pré-ativação foram adicionados ao bootstrap do instalador da Recepção, mas
  ainda precisam de validação de instalação, recuperação e atualização. A
  ativação da Gestão continua a ser feita pela LAN.

## Requisitos para operar sem internet

- Se o PC da recepção estiver ligado e a API e o PostgreSQL locais estiverem a
  funcionar, o GymFlow pode operar sem acesso à internet.
- Outros computadores na mesma rede local podem aceder ao PC da recepção sem
  internet, desde que a rede local e o servidor continuem disponíveis.
- Se o PC servidor ou a rede local parar, os outros dispositivos não conseguem
  consultar nem registar operações.
- O modo escolhido para a evolução do produto é o PC da recepção como
  autoridade local, com sincronização para cloud quando a internet voltar.
- Essa sincronização ainda não está implementada nesta versão. Até ser
  construída e validada, quando a internet voltar não há sincronização
  automática para executar.

O modo escolhido não requer que cada dispositivo grave dados quando perde a
LAN: os dispositivos da recepção continuam a usar o servidor local enquanto
ele estiver acessível. Para sincronizar o servidor local com cloud será
necessário implementar uma outbox durável, retries idempotentes, confirmação
de operações sincronizadas, recuperação após reinício e monitorização de
conflitos. Não se deve prometer essa sincronização até esses fluxos serem
implementados e testados.

## Reinício e preservação de dados

Uma operação confirmada pelo servidor e gravada pelo PostgreSQL numa transação
fica persistida no banco local. Se o computador desligar durante uma transação,
o PostgreSQL recupera usando o seu log transacional; a operação incompleta
poderá ser revertida e a recepção deve confirmar o resultado antes de a repetir.

Esta versão ainda não preserva automaticamente formulários que não foram
submetidos. O build da Recepção abre quando o utilizador Windows inicia sessão
e tenta iniciar a API local. O novo bootstrap regista tarefas de arranque da
API e do PostgreSQL, mas isso ainda não foi validado após reinício. A Gestão
não hospeda dados: necessita que o PC da recepção e a LAN estejam disponíveis.
Não é recomendável iniciar uma sessão Windows automaticamente sem avaliar os
riscos físicos e de acesso ao computador.

Antes do teste real, é necessário implementar recuperação segura de operações
submetidas sem confirmação, testar desligamento forçado durante vendas e
check-ins, e testar backups/restauração. Um UPS reduz o risco de corrupção por
falha elétrica; não substitui backups.

## Preparação técnica e primeira migração

O Prisma Client e a CLI foram alinhados em `6.19.3`; a geração do client, a
validação do schema e os testes do backend passaram nesta versão.
Em 23 de novembro de 2026, `npm audit` não encontrou vulnerabilidades no
servidor; a auditoria de produção do cliente também está limpa. Restam 12
avisos moderados apenas na árvore completa de desenvolvimento/build do cliente
e zero avisos altos ou críticos.

1. Instalar as dependências de desenvolvimento nos diretórios `server` e
   `client`. Isto é apenas para preparar o piloto.
2. Copiar `.env.example` para `.env` e `.migration.env.example` para
   `.migration.env`, ambos na raiz. Colocar a conexão PostgreSQL administrativa
   apenas em `.migration.env`. O `.env` ficará com a URL da conta restrita da
   API após o provisionamento. São necessários, entre outros:
   `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `JWT_SECRET`, `CREDENTIALS_PEPPER`,
   `DEFAULT_ADMIN_EMAIL`, `DEFAULT_ADMIN_USERNAME` e
   `DEFAULT_ADMIN_PASSWORD`.
3. Executar `npm run db:provision-app-role` em `server`. O comando cria a conta
   PostgreSQL `gymflow_app`, sem `SUPERUSER`, `BYPASSRLS`, criação de roles ou
   criação de bases. Gera uma password aleatória, grava a conexão runtime em
   `.env` e mantém a conexão administrativa em `.migration.env`; não imprime
   a password. Não distribuir `.migration.env` com a API/instalador.
4. `JWT_SECRET` e `CREDENTIALS_PEPPER` devem ser valores aleatórios distintos,
   com pelo menos 32 bytes. A password inicial deve cumprir a política do
   sistema. Não publicar, enviar em mensagens ou guardar estes valores em logs.
5. Antes de atualizar um banco com dados, fazer e verificar um backup. Não usar
   `prisma:reset` num banco com dados reais.
6. No terminal entrar em `server` e executar:

   ```powershell
   npm run prisma:generate
   npm run prisma:migrate
   npm run seed
   ```

   `prisma:migrate` é para desenvolvimento e pode solicitar a criação de uma
   migration. Numa instalação já preparada, aplicar apenas migrations
   versionadas com `npm run prisma:deploy`.

7. Iniciar a API com `npm run dev` no piloto de desenvolvimento. O servidor
   valida no arranque que a conta runtime não é `SUPERUSER` nem tem
   `BYPASSRLS`, e que todas as tabelas aplicacionais têm RLS forçado e políticas.
   O instalador
   final deverá executar as migrations de forma controlada, registar a saída
   num log de instalação e impedir o uso se a migração falhar.

Nesta cópia de desenvolvimento, a migration RLS está aplicada à base local
`gymflow`. Antes de migrar qualquer outra instalação, confirmar a base com
`npm run prisma:deploy`/`prisma migrate status` e fazer backup antes de executar
migrations em bancos com dados.

## Criar os utilizadores

### Primeiro Super Admin

O comando `npm run seed`, executado depois da migration, cria o ginásio inicial
e o primeiro `SUPER_ADMIN` usando `DEFAULT_ADMIN_EMAIL`,
`DEFAULT_ADMIN_USERNAME` e `DEFAULT_ADMIN_PASSWORD` do `.env`. Se essa conta já
existir, o seed não substitui nem revela as credenciais.

Neste ambiente de desenvolvimento, o utilizador de teste `gymflow-admin` já
foi criado. A password continua apenas na configuração local e não deve ser
copiada para este guia, logs ou controlo de versão.

### Admin, gerente e recepcionista

Um `SUPER_ADMIN` ou `ADMIN` autenticado pode gerir contas na página
`/management`. O `SUPER_ADMIN` também cria e seleciona ginásios; o `ADMIN` só
gere contas do próprio ginásio. A API `GET /api/accounts` aplica o mesmo limite
de acesso. O `SUPER_ADMIN` pode criar todos os cargos abaixo de
`SUPER_ADMIN`; o `ADMIN` pode criar cargos abaixo de `ADMIN`, mas não outro
`ADMIN` nem `SUPER_ADMIN`. A página também permite desativar/reativar contas e
gerar uma credencial temporária de recuperação.

O `SUPER_ADMIN` da versão web gere ginásios, contas, ativações e suporte, mas
não tem permissões de aplicação para consultar membros, assiduidade,
mensalidades, pagamentos ou vendas. As políticas RLS também limitam esse papel
aos dados do seu próprio ginásio, exceto os metadados administrativos
necessários para gerir ginásios e contas.

### Ativar uma instalação desktop

1. Abra a aplicação instalada. O ecrã de ativação apresenta um identificador
   próprio da instalação; envie-o ao Super Admin por um canal privado.
2. Na versão web, o Super Admin seleciona o ginásio, introduz esse
   identificador e gera o código. O código fica vinculado ao identificador e
   ao ginásio escolhidos.
3. Introduza o código na aplicação desktop. Tem 12 caracteres alfanuméricos em
   três grupos de quatro, é de uso único e expira após 15 minutos. Depois de
   utilizado, não pode ser consultado nem usado noutra instalação.
4. A chave técnica da instalação é guardada cifrada pelo armazenamento seguro
   do sistema operativo; o código de ativação não é guardado em texto simples
   na base de dados.

Uma instalação sem ativação não pode usar as APIs de trabalho do ginásio. A
versão web destina-se à gestão da plataforma pelo `SUPER_ADMIN`; contas dos
ginásios usam as aplicações desktop instaladas. Nesta primeira fase, a
validação funciona apenas na base de dados/API à qual o Super Admin se liga.
Não existe ainda um serviço cloud que impeça reutilização entre bases
independentes. A Recepção depende da API/PostgreSQL locais; a Gestão depende do
endereço de servidor configurado.

Autenticar primeiro:

```powershell
$login = Invoke-RestMethod `
  -Method Post `
  -Uri 'http://localhost:3000/api/auth/login' `
  -ContentType 'application/json' `
  -Body (@{
    identifier = 'superadmin'
    password = '<password-do-super-admin>'
  } | ConvertTo-Json)

$headers = @{ Authorization = "Bearer $($login.accessToken)" }
```

Criar um gerente:

```powershell
$manager = @{
  username = 'gerente1'
  email = 'gerente@example.com'
  role = 'MANAGER'
  password = '<password-com-12-ou-mais-caracteres>'
}

Invoke-RestMethod `
  -Method Post `
  -Uri 'http://localhost:3000/api/accounts' `
  -Headers $headers `
  -ContentType 'application/json' `
  -Body ($manager | ConvertTo-Json)
```

Para um `ADMIN`, substituir `role` por `ADMIN`; esta atribuição só é permitida
ao `SUPER_ADMIN`.

Criar uma recepcionista:

```powershell
$receptionist = @{
  username = 'recepcao1'
  email = 'recepcao@example.com'
  role = 'RECEPTIONIST'
  pin = '<PIN-individual-de-4-digitos>'
}

Invoke-RestMethod `
  -Method Post `
  -Uri 'http://localhost:3000/api/accounts' `
  -Headers $headers `
  -ContentType 'application/json' `
  -Body ($receptionist | ConvertTo-Json)
```

Use um PIN individual, entregue por canal privado. O PIN está disponível na web
de desenvolvimento para testes e no build instalado da Recepção; o build da
Gestão não oferece login por PIN.

| Cargo          | Credencial                  | Acesso principal                                                          |
| -------------- | --------------------------- | ------------------------------------------------------------------------- |
| `SUPER_ADMIN`  | Username/email e password   | Ginásios, contas, ativações e suporte; sem dados operacionais dos membros |
| `ADMIN`        | Username/email e password   | Gestão operacional e de contas abaixo de Admin                            |
| `MANAGER`      | Username/email e password   | Relatórios, planos, cancelamentos e leitura financeira                    |
| `RECEPTIONIST` | PIN individual de 4 dígitos | Cadastro, venda, pagamentos e atendimento da recepção                     |

O `POST /api/accounts` valida os cargos e regista auditoria. Username, email e
PIN têm de ser únicos. Não guardar passwords ou PINs em ficheiros de
configuração, scripts ou logs.

### Recuperar credenciais

Um administrador autorizado pode usar `POST /api/accounts/:id/recovery`. A API
devolve uma credencial temporária válida por 15 minutos e exige a sua troca no
primeiro acesso. Não guardar a resposta em logs nem enviá-la por canal inseguro.

Se nenhum Super Admin conseguir entrar, executar `npm run recover:super-admin`
num terminal local confiável com acesso ao banco. O comando pede o email,
imprime uma password temporária e regista a recuperação na auditoria do banco.
Proteger a saída do terminal.

### Vender produtos

Um gerente ou administrador cadastra produtos em `POST /api/products`, define
preço e stock, e pode desativar produtos sem apagar o histórico. A recepção
vende em `POST /api/product-sales`: o pagamento pode ser feito no momento ou
lançado na conta de um membro. Vendas a crédito exigem uma mensalidade ativa e
paga; vencem na data de renovação dessa mensalidade e são liquidadas na
totalidade em `POST /api/product-sales/:id/settle`. O backend valida e baixa o
stock dentro da mesma transação da venda, e operações de venda são idempotentes.

O histórico de vendas e cobranças em aberto está disponível na área Produtos.
As vendas pagas de produtos também entram na receita diária do dashboard.
Cancelamentos, devoluções e pagamentos parciais ainda não estão disponíveis.

Cada pagamento confirmado de mensalidade, venda paga de produto ou liquidação
de uma cobrança em conta devolve um recibo electrónico com código, nome do
ginásio e do cliente, serviço, valor em MZN, método e data/hora de Maputo.
Depois da confirmação, a interface permite imprimir num formato compacto de
80 mm ou partilhar o conteúdo; os recibos também podem ser reabertos no
histórico de pagamentos/vendas disponível ao perfil financeiro. O código é
reconstruível a partir do ginásio e do registo de pagamento para permitir
reimpressão. Este documento é um comprovativo simples de pagamento, não uma
factura fiscal.

## Envio de email do suporte (Brevo + Proton)

No `.env` do servidor que envia as respostas (a central):

```
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=<login SMTP do Brevo>
SMTP_PASS=<chave SMTP do Brevo>
SMTP_FROM="GymFlow Suporte <suporte@o-seu-dominio>"
SMTP_REPLY_TO=<o-seu-endereço>@proton.me
```

- `SMTP_FROM` tem de ser um remetente validado no Brevo (idealmente domínio
  próprio com SPF/DKIM); não use o endereço proton.me como remetente.
- As respostas dos clientes chegam ao Proton através do Reply-To.
- Depois de alterar: `npm run prisma:deploy`, `npm run prisma:generate` e
  reiniciar a API. Sem `SMTP_HOST` o botão volta a abrir o cliente de email.

## Retenção de dados

Uma tarefa diária (`support/retention.ts`) **arquiva** (nunca apaga) tickets de
suporte resolvidos/fechados antigos e apaga registos de auditoria antigos.
Os arquivados saem da lista normal e ficam no filtro "Arquivados", com as
mensagens intactas; podem ser restaurados. Configurável no `.env`:

```
RETENTION_SUPPORT_MONTHS=24
RETENTION_AUDIT_MONTHS=24
RETENTION_IMPORT_DAYS=30
```

As linhas brutas de importação (`migration_rows`) são apagadas 30 dias após o
lote terminar; a reversão usa os ids guardados no lote.

## Backups automáticos

Instalação pelo instalador da Receção: tudo isto é configurado
automaticamente (pasta `C:\ProgramData\GymFlow\backups`, `pg_dump` incluído,
utilizador `gymflow_backup` com BYPASSRLS e leitura apenas). Configuração manual:

```
BACKUP_DIR=D:\backups\gymflow
BACKUP_ENCRYPTION_KEY=<64 hex: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))">
BACKUP_DATABASE_URL=postgresql://gymflow_backup:<senha>@127.0.0.1:5432/gymflow?schema=public
BACKUP_HOUR=2
BACKUP_KEEP_DAILY=14
BACKUP_KEEP_WEEKLY=8
PG_DUMP_PATH=C:\Program Files\PostgreSQL\16\bin\pg_dump.exe
```

O backup corre todos os dias à hora `BACKUP_HOUR` (e 2 min após o arranque se o
último tiver mais de 24 h). Tem de usar um utilizador com `BYPASSRLS` (não o
`gymflow_app`, que produziria um backup vazio por causa da segurança por linha).
Cada ficheiro `gymflow-*.dump.enc` é cifrado
com AES-256-GCM. Para restaurar:

```
npm run build
set BACKUP_ENCRYPTION_KEY=<a chave>
node dist/restore-backup.js gymflow-XXXX.dump.enc restauro.dump
pg_restore --clean --no-owner -d <base_de_dados> restauro.dump
```

Copie a pasta para outro disco e guarde a chave fora do servidor. Sem a chave
os backups não são recuperáveis. Teste o restauro numa base vazia.

## Receção de emails (Brevo Inbound)

1. Defina `SUPPORT_INBOUND_SECRET=<texto longo aleatório>` e reinicie.
2. No Brevo, em Inbound parsing, configure um subdomínio (ex.:
   `suporte.seudominio.com`) com o registo MX indicado e o webhook
   `https://<central>/api/support/inbound/email?token=<SUPPORT_INBOUND_SECRET>`.
3. Use esse endereço como `SMTP_REPLY_TO`. As respostas com `[GymFlow <ticket>]`
   no assunto entram no ticket, sem duplicados, e reabrem-no se estava
   resolvido/fechado. Emails sem ticket são ignorados e registados no log.

Numa instalação com central, só se arquivam tickets já sincronizados. Cada
conversa mostra se é o primeiro contacto do cliente (por email ou telefone) e
o histórico de pedidos anteriores.

## Servidor central de suporte (o seu computador)

O mesmo servidor GymFlow serve de central; não é preciso software extra.

1. No computador central, instale o GymFlow normalmente e exponha-o por HTTPS
   (ex.: Cloudflare Tunnel ou Tailscale Funnel, ambos gratuitos).
2. Em Gestão → Suporte → "Instalações ligadas", crie uma origem por instalação.
   Copie a chave (só aparece uma vez).
3. No `.env` de cada instalação defina `SUPPORT_HUB_URL` (endereço HTTPS da
   central), `SUPPORT_HUB_SOURCE_ID` e `SUPPORT_HUB_KEY`; opcionalmente
   `SUPPORT_HUB_SYNC_SECONDS` (mínimo 15, por omissão 60). Reinicie a API.
4. Os tickets novos (e os já existentes) são enviados automaticamente. Se a
   central estiver desligada, ficam em fila e seguem quando voltar.

A sincronização é de uma só via (instalação → central): responda e gira os
estados na central.

## Tickets de suporte e sugestões

Os formulários públicos enviam os dados para `POST /api/support/requests`. O
backend valida o conteúdo, limita pedidos repetidos por endereço, usa a chave
`Idempotency-Key` para evitar tickets duplicados em retries e guarda o número,
formulário, canal escolhido, nomes dos anexos, estado e timestamps em
`support_requests`. Quando existe uma sessão válida, o pedido também fica
associado ao ginásio e à conta.

O número devolvido pela API é persistente **no banco local desta instalação**.
Os anexos não são carregados: apenas os nomes ficam registados; o utilizador
continua a ter de anexar os ficheiros manualmente ao email/WhatsApp. A equipa
de suporte só recebe a mensagem quando o utilizador a envia pelo canal externo.
Não existe ainda sincronização destes tickets para um serviço central. O
`SUPER_ADMIN` pode consultar os pedidos em `/management` com paginação e filtros
(`GET /api/support/requests`), alterar o estado
(`PATCH /api/support/requests/:id/status`), registar respostas e notas internas
(`GET`/`POST /api/support/requests/:id/messages`) e gerir respostas padrão com
as variáveis `{{nome}}` e `{{ticket}}` (`/api/support/templates`). Uma resposta
fica apenas **registada**: o envio continua manual pelo email ou WhatsApp.

## Importação inicial de membros, mensalidades e pagamentos históricos

A área `/management` permite criar lotes para membros e para
mensalidades/pagamentos a partir de CSV, XLSX ou DOCX, até 15 MB. O XLSX deve
ter exatamente uma folha; o DOCX deve ter exatamente uma tabela. Em ambos, a
primeira linha da folha/tabela contém os cabeçalhos suportados abaixo e cada
linha seguinte representa um registo. Cada lote fica associado ao ginásio,
utilizador e origem informada. O conteúdo original de cada linha é preservado
para auditoria. Antes de importar dados reais, faça backup e teste numa cópia
da base.

### Membros

Cabeçalhos suportados:

```text
legacyCode,name,gender,email,phone,birthDate,address,emergencyContact,emergencyPhone
```

Os mesmos cabeçalhos são usados na folha XLSX e na primeira linha da tabela
DOCX. Cabeçalhos podem usar espaços ou sublinhados; por exemplo,
`legacy_code` corresponde a `legacyCode`.

`legacyCode`, `name` e `gender` são obrigatórios. `gender` usa `MALE` ou
`FEMALE`; `birthDate`, quando preenchida, usa `YYYY-MM-DD`. O código antigo é
preservado como código do membro. O lote só pode ser executado se todas as
linhas forem válidas e sem duplicados.

### Mensalidades e pagamentos históricos

Cabeçalhos suportados:

```text
legacyMemberCode,legacyMembershipCode,planName,months,price,startDate,endDate,status,paymentAmount,paymentDate,paymentMethod,receiptNumber,reference,notes
```

Para estes lotes, use os mesmos cabeçalhos na folha XLSX ou na primeira linha
da tabela DOCX.

Cada linha representa um pagamento histórico ou uma mensalidade sem pagamento
registado. Repita `legacyMembershipCode` e os mesmos dados da mensalidade para
cada pagamento associado à mesma mensalidade. Cada pagamento exige valor,
data e método juntos. Métodos aceites: `CASH`, `POS`, `MPESA`, `EMOLA` e
`BANK_TRANSFER`. Datas usam `YYYY-MM-DD`; o valor precisa ser positivo e ter
até duas casas decimais.

Exemplo de dois pagamentos da mesma mensalidade:

```csv
legacyMemberCode,legacyMembershipCode,planName,months,price,startDate,endDate,status,paymentAmount,paymentDate,paymentMethod,receiptNumber
MEM-ANTIGO-01,MAT-2024-01,Plano anual antigo,12,1200,2024-01-01,2025-01-01,EXPIRED,500,2024-01-01,CASH,REC-100
MEM-ANTIGO-01,MAT-2024-01,Plano anual antigo,12,1200,2024-01-01,2025-01-01,EXPIRED,700,2024-02-01,MPESA,REC-101
```

As linhas com a mesma referência devem ter os mesmos dados da mensalidade.
Pagamentos repetidos são rejeitados e a soma dos pagamentos não pode exceder o
preço. O membro referenciado precisa existir previamente no mesmo ginásio. Uma
referência já importada é sinalizada como duplicada.

Pagamentos importados preservam data, método e referências, são identificados
como históricos no histórico financeiro e não emitem um novo recibo GymFlow.
O acesso continua a depender do total pago comparado com o preço, bem como do
estado e período da mensalidade. A importação não cria vendas ou recibos fiscais.

### Execução e reversão

1. Selecionar o ficheiro e indicar a origem (por exemplo, livro de matrículas
   de 2024). Rever e corrigir os registos na pré-visualização e criar o lote.
   A pré-visualização não é guardada até criar o lote.
2. Validar o lote e conferir todas as páginas de erros ou duplicados. Para
   corrigir, usar **Corrigir em novo lote**, editar e criar outro lote, ou
   corrigir o ficheiro de origem. O lote anterior permanece inalterado e o
   novo lote precisa de nova validação.
3. Conferir os totais e referências com os documentos de origem.
4. Executar somente após a conferência humana.
5. A reversão está disponível apenas enquanto não houver atividade operacional
   posterior ligada às mensalidades/membros importados. Uma reversão bloqueada
   precisa ser analisada; não apague registos manualmente.

O importador atual ainda não inclui presenças retroativas, vendas antigas,
créditos, ajustes de stock ou anexos digitalizados. A aplicação de migrations
não substitui backup e não constitui validação dos dados em papel.

## Logs e diagnóstico

O backend escreve logs estruturados, com data/hora UTC, nível, evento e
detalhes técnicos:

- Em desenvolvimento, por padrão: `server/logs/gymflow-api.log`.
- Em produção Windows: `%ProgramData%\GymFlow\logs\gymflow-api.log`.
- Logs do bootstrap: `%ProgramData%\GymFlow\logs\installer.log`; PostgreSQL:
  `%ProgramData%\GymFlow\logs\postgresql`.
- Saída inicial do processo API: `%ProgramData%\GymFlow\logs\api-process.log`.
- Se a instalação da Recepção falhar, a janela mostra a etapa e o erro, e cria
  `%ProgramData%\GymFlow\logs\installer-error.txt`, um resumo sem credenciais
  que pode ser lido por utilizadores locais. O log técnico completo continua
  restrito a `SYSTEM` e administradores.
- A barra do bootstrap conta oito etapas concluídas; não estima tempo restante.
  Durante a execução de cada etapa, o indicador só avança quando o respetivo
  trabalho termina.
- O bootstrap coloca os logs em `%ProgramData%\GymFlow\logs` e restringe a
  configuração da base de dados a `SYSTEM` e administradores Windows. A
  identidade pré-ativada da Recepção é legível por utilizadores locais para
  permitir a inicialização do Electron; rever esta decisão antes de uma
  distribuição com requisitos de segurança mais estritos.

O ficheiro roda ao atingir aproximadamente 5 MB e mantém até cinco ficheiros
anteriores. Falhas de arranque, ligação ao banco, erros inesperados da API,
limpeza de idempotência e falhas não tratadas pelo processo são registadas.
Se a pasta não puder ser escrita, o erro e a linha de log são enviados para
`stderr`; verificar as permissões da pasta.

Os logs não devem conter bodies, passwords, PINs ou tokens. A redação de valores
óbvios de credenciais é uma proteção adicional, não substitui a revisão antes
de partilhar um ficheiro. Nunca enviar logs com dados de membros para terceiros
sem remover dados pessoais.

As migrations executadas diretamente pela CLI do Prisma mostram a sua saída
no terminal. O bootstrap do instalador regista a saída dos comandos e erros em
`%ProgramData%\GymFlow\logs\installer.log`. Para diagnóstico sem permissões de
administrador, partilhar apenas `installer-error.txt`; o log técnico completo
requer uma conta administradora. Não considerar uma instalação
concluída se a migration ou a criação inicial do Super Admin falhar. O script
tenta reverter a base de dados criada numa primeira instalação incompleta,
preservando os logs; este comportamento também deve ser testado antes do beta.

## Criar os instaladores de desenvolvimento

Com as dependências instaladas nos diretórios `client` e `server`, executar na
raiz:

```powershell
npm --prefix client run dist:reception
npm --prefix client run dist:management
```

Os executáveis são gravados em `client/release/reception` e
`client/release/management`. O processo de build precisa de acesso à internet
para obter dependências, ferramentas NSIS e, se ainda não estiver em cache, o
runtime oficial PostgreSQL 18.7. O build da Recepção também precisa do
redistribuível Microsoft Visual C++ x64; pode indicar o caminho com
`GYMFLOW_VCREDIST_X64` ou usar o ficheiro incluído na instalação local de
PostgreSQL 18. Essa exigência é apenas da máquina que prepara o instalador, não
deve ser transferida para o utilizador final.

## O que falta para distribuir como beta

Os instaladores foram compilados, mas isso não significa que estejam prontos
para uso real. Antes de um piloto fechado, concluir e registar estes testes:

1. Instalar a Recepção numa máquina Windows x64 limpa, sem Node.js nem
   PostgreSQL, testar o primeiro arranque com e sem internet, cancelamento e
   falhas de configuração/migration. Repetir numa máquina de teste com
   PostgreSQL e outro serviço na porta 3000, verificando que ambos continuam
   intactos e que a Recepção e a Gestão usam a porta selecionada.
2. Reiniciar e desligar forçadamente o host; confirmar o arranque automático do
   serviço PostgreSQL, da API e da aplicação, e conferir o resultado de
   operações interrompidas antes de tentar repeti-las.
3. Instalar a Gestão noutro computador; verificar ativação, endereço do host,
   firewall e ligação pela LAN sem internet. Confirmar o comportamento quando
   o host ou a rede ficam indisponíveis.
4. Executar testes ponta a ponta com contas e dois ginásios de teste,
   verificando no servidor (não apenas na interface) que nenhum utilizador lê
   ou altera dados de outro ginásio, e que cada cargo só pode executar as
   operações permitidas.
5. Implementar e testar backups e restauro antes de guardar dados reais. A
   política aprovada é diária às 02:00, retenção de 14 diários e 8 semanais,
   cifragem e cópia para disco removível quando disponível; nada disso está
   atualmente implementado.
6. Implementar a proteção aprovada para dados pessoais (AES-GCM, chave local
   protegida por DPAPI, pesquisa por HMAC e recuperação segura da chave), com
   migração dos dados existentes e testes de recuperação. Atualmente os dados
   pessoais continuam legíveis diretamente na base de dados.
7. Testar atualização sobre uma instalação com dados, incluindo backup prévio,
   migrations, falha a meio, nova tentativa e recuperação. Ainda não existe um
   processo validado de rollback/recuperação de atualização.
8. Obter e configurar um certificado de assinatura confiável antes de uma
   distribuição ampla. Sem assinatura, o Windows pode mostrar avisos ao
   utilizador; a chave privada e a senha do certificado nunca devem ir para o
   repositório ou para o instalador.

O âmbito operacional deste beta também deve ser comunicado claramente:

- Os dados ficam no servidor local da Recepção. A Gestão depende do host e da
  LAN; não há sincronização com cloud nem operação offline em cada computador.
- Os pedidos de suporte ficam na base local e o contacto por email/WhatsApp
  depende do envio pelo utilizador; ainda não há encaminhamento central
  automático nem upload de anexos.
- Não estão disponíveis pagamentos parciais, devoluções/cancelamentos de
  vendas de produtos nem um fluxo de backup/restauro automatizado.
- A interface de Promoções ainda não implementa o fluxo de gestão prometido.
  Foram definidas as regras para uma promoção por venda, com início e fim,
  desconto percentual ou fixo limitado ao preço do plano e seleção pela
  recepção. As regras de cálculo estão testadas isoladamente, mas ainda não
  estão integradas na base de dados nem na venda de mensalidades.
- Não expor a API à internet. Limitar a utilização à rede privada do ginásio
  enquanto não houver arquitetura remota, TLS e operação central testadas.

**Decisão de distribuição:** neste momento, os instaladores são candidatos de
build, não uma versão beta validada. Um piloto fechado só deve começar depois
dos testes de instalação, reinício, LAN, isolamento entre ginásios e restauro.
Até a criptografia e os backups estarem implementados, usar apenas dados
sintéticos ou dados de teste sem identificação pessoal. A sincronização cloud,
suporte central e assinatura são requisitos adicionais para distribuição
ampla, não funcionalidades que estes instaladores já ofereçam.

### Verificação rápida

1. Confirmar que o serviço/API está em execução.
2. Consultar a porta em `%ProgramData%\GymFlow\api-port.txt` e abrir
   `http://localhost:PORTA/health/live` para verificar o processo e
   `http://localhost:PORTA/health/ready` para verificar também o banco.
   Em instalações antigas sem esse ficheiro, a porta padrão é 3000.
3. Consultar o `gymflow-api.log` e procurar `ERROR` ou eventos como
   `api.startup_failed`, `api.database_connecting` e `api.request_failed`.
4. Antes de partilhar o log, rever e remover caminhos, endereços e quaisquer
   dados que identifiquem o ginásio ou os seus membros.
