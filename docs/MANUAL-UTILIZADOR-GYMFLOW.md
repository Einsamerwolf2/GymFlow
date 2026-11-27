# Manual do Utilizador GymFlow

**Versão documentada:** 0.1.0-beta.3  
**Data:** 26 de novembro de 2026  
**Aplicações:** GymFlow Recepção e GymFlow Gestão

Este manual explica como instalar e utilizar as aplicações disponíveis nesta
versão. Os nomes de alguns menus e botões ainda aparecem em inglês.

> **Aviso de beta:** os instaladores foram compilados, mas ainda não foram
> validados numa máquina Windows limpa nem num piloto real. Não use dados
> pessoais reais antes de haver proteção dos dados, backup/restauro testados e
> validação de isolamento. A base de dados guarda atualmente dados pessoais
> legíveis; não há sincronização cloud nem backup automático.

## 1. Como as aplicações trabalham

- **GymFlow Recepção** instala a interface de atendimento, a API e o PostgreSQL
  local. Esse computador é o **servidor do ginásio** e guarda os dados.
- **GymFlow Gestão** é uma aplicação cliente. Liga-se ao servidor da Recepção
  através da rede local (LAN); não guarda uma cópia independente dos dados.
- A Gestão só funciona enquanto o computador servidor e a rede local estiverem
  disponíveis. A internet não é necessária para operações locais depois de a
  rede estar configurada, mas é necessária para enviar pedidos de assistência
  por email ou WhatsApp.
- Os dados são enviados à API e gravados no servidor. Se a operação não for
  confirmada ou aparecer um erro de ligação, **não assuma que foi gravada**.
  Verifique o histórico antes de repetir pagamentos ou vendas.
- Não exponha a porta da API à internet. Use apenas uma rede privada e protegida
  do ginásio.

## 2. Antes de instalar

1. Confirme que o computador servidor tem Windows x64 atualizado e uma conta
   Windows com permissão para instalar aplicações.
2. Descarregue o instalador da Recepção e mantenha-o numa pasta conhecida.
   O instalador inclui PostgreSQL e o runtime necessário; não instale outro
   PostgreSQL para o GymFlow.
3. O instalador cria uma instância PostgreSQL própria, sem alterar a existente,
   numa porta livre entre 55432 e 55531. A API usa a porta 3000 se estiver
   livre; caso contrário, escolhe uma porta livre entre 31000 e 31099.
   Um serviço GymFlow anterior ou uma configuração incompleta exige apoio
   técnico; não apague os dados existentes.
4. Escolha um computador que possa ficar ligado durante o horário de
   funcionamento. Não desligue o servidor enquanto outros postos estiverem a
   usar o GymFlow.
5. Para testar o produto, use nomes e contactos fictícios. Não copie a base de
   dados de produção para computadores de teste.

## 3. Instalar e configurar a Recepção

### 3.1 Primeira instalação

1. Abra `GymFlow Reception Setup` e confirme o pedido de permissão do Windows.
2. Escolha a pasta de instalação se o instalador a solicitar.
3. No formulário **Configuração inicial do GymFlow**, preencha:
   - **Nome do ginásio**: nome que será usado na instalação;
   - **Nome de utilizador**: de 3 a 64 caracteres; use letras sem acentos,
     números, ponto, hífen ou underscore;
   - **Email do Super Admin**: email válido;
   - **Palavra-passe** e **Confirmar palavra-passe**: de 12 a 256 caracteres.
4. Guarde a palavra-passe num gestor de palavras-passe. O Super Admin é a conta
   proprietária da instalação; não partilhe a sua palavra-passe.
5. Clique em **Configurar** e aguarde. O instalador configura o PostgreSQL,
   cria a base de dados, aplica as migrations, cria o ginásio e o Super Admin,
   prepara a ativação local e inicia a API.
6. Não feche o instalador nem desligue o computador durante essa configuração.
   A conclusão deve indicar que a base de dados e a API estão prontas.
7. Se a configuração falhar, anote a mensagem e consulte
   `%ProgramData%\GymFlow\logs\installer.log`. Não apague a pasta
   `%ProgramData%\GymFlow` e não execute comandos de reset da base. Contacte o
   responsável técnico com a mensagem e o log revisto para remover dados
   pessoais.

O instalador foi concebido para não depender de Node.js, PostgreSQL já
instalado ou internet no computador final, mas esse cenário ainda não foi
validado numa máquina limpa. Portanto, não trate a instalação offline como
garantida até o teste de beta estar concluído.

### 3.2 Primeiro arranque e reinício

1. No fim da instalação, abra **GymFlow Reception** pelo atalho criado.
2. A instalação inicial da Recepção é pré-ativada pelo bootstrap. Se surgir um
   ecrã de ativação inesperado, não use códigos de outra instalação; contacte
   o responsável técnico.
3. Reinicie o Windows durante a preparação do piloto e confirme que o serviço
   PostgreSQL, a API e a Recepção voltam a funcionar.
4. Consulte a porta em `%ProgramData%\GymFlow\api-port.txt`. No computador
   servidor, abra `http://127.0.0.1:PORTA/health/live` ou
   `http://127.0.0.1:PORTA/health/ready`, substituindo `PORTA` pelo valor
   desse ficheiro. O segundo endereço também verifica a ligação à base.
5. O arranque automático após reinício está configurado pelo instalador, mas
   precisa de ser validado na máquina do piloto antes de depender dele.

## 4. Criar os utilizadores e preparar o ginásio

O Super Admin inicial é uma conta de administração da plataforma. Para o
trabalho diário, crie contas próprias para o administrador, gerente e
recepcionistas. Não partilhe uma conta entre funcionários.

### 4.1 Entrar como Super Admin

1. Abra a aplicação Recepção no computador servidor.
2. No ecrã de login, escolha **Other staff (email/password)** (ou equivalente).
3. Introduza o nome de utilizador ou email e a palavra-passe definidos durante
   a instalação.
4. Abra **Ginásios e contas** (`/management`). O Super Admin pode gerir
   ginásios, contas, ativações e pedidos de suporte; não usa as páginas
   operacionais de membros e pagamentos.

### 4.2 Criar um ginásio adicional

O primeiro ginásio é criado na instalação. Para registar outro:

1. Em **Ginásios e contas**, localize o cartão **Ginásios**.
2. Introduza o **Nome do ginásio**.
3. Introduza um **Identificador (slug)** único, apenas com letras minúsculas
   sem acentos, números e hífens, por exemplo `centro-fitness`.
4. Clique em **Criar ginásio** e confirme que aparece na lista.
5. Selecione o ginásio antes de criar contas ou códigos de ativação.

Cada conta de ginásio pertence a um tenant. A API e as políticas da base de
dados devem impedir o acesso cruzado; a validação ponta a ponta dessa garantia
continua pendente antes de beta com dados reais.

### 4.3 Criar contas da equipa

1. Selecione o ginásio correto no campo **Ginásio selecionado** (necessário
   para o Super Admin).
2. No cartão **Contas da equipa**, preencha o nome de utilizador e email.
3. Escolha o cargo:
   - **Administrador (ADMIN)**: operação e gestão de contas permitidas no
     respetivo ginásio;
   - **Gerente (MANAGER)**: relatórios, planos e funções financeiras/de
     gestão disponíveis ao cargo;
   - **Recepcionista (RECEPTIONIST)**: atendimento, membros, check-in,
     pagamentos e vendas;
   - **Treinador (TRAINER)**: dashboard e consulta de membros.
4. Para recepcionista, defina um PIN individual de quatro dígitos. Para os
   outros cargos, defina uma senha inicial com pelo menos 12 caracteres.
5. Clique em **Criar conta**. Entregue a credencial ao funcionário por um
   canal privado; não a escreva num quadro público ou num ficheiro partilhado.
6. Peça ao utilizador que altere uma credencial temporária quando o sistema
   solicitar. Desative contas de funcionários que já não devem ter acesso.

Um ADMIN só pode gerir contas dentro do seu ginásio e não pode criar outro
ADMIN nem um SUPER_ADMIN. Só o Super Admin pode criar ginásios, atribuir ADMIN
e emitir códigos de ativação. As permissões são verificadas também pela API;
ocultar um menu não concede nem retira autorização no servidor.

### 4.4 Cargos e menus disponíveis

| Cargo         | Menus principais                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------- |
| Super Admin   | Ginásios e contas, ativações e pedidos de suporte                                               |
| Agente de suporte | Apenas a caixa de suporte (responder, atribuir, estados); criado pelo Super Admin             |
| Administrador | Dashboard, membros, check-in, pagamentos, produtos, promoções, configurações e gestão de contas |
| Gerente       | Dashboard, membros, pagamentos, produtos e configurações                                        |
| Recepcionista | Dashboard, membros, check-in, pagamentos e produtos                                             |
| Treinador     | Dashboard e membros                                                                             |

O menu **Promo** ainda não tem o fluxo de gestão implementado nesta versão.
As permissões podem ser alteradas em versões futuras; consulte sempre os menus
efetivamente apresentados na sua conta.

## 5. Instalar e ligar a Gestão

### 5.1 Preparar a rede

1. Ligue o computador da Gestão e o servidor da Recepção à mesma rede privada
   do ginásio.
2. No servidor, identifique o endereço IP local, por exemplo `192.168.1.10`.
   É recomendável reservar esse endereço no router para não mudar depois.
3. Consulte `%ProgramData%\GymFlow\api-port.txt` no servidor. Confirme que a
   rede Windows está configurada como **Privada** e que a regra de firewall
   do GymFlow permite essa porta TCP nessa rede.
4. Não crie redirecionamento de portas no router para a internet.

### 5.2 Instalar e ativar

1. Instale `GymFlow Management Setup` no computador da Gestão.
2. Abra a aplicação. No ecrã **Ativação do GymFlow**, copie o identificador
   apresentado nesse computador.
3. No computador servidor, abra **GymFlow Recepção** e entre como Super Admin.
4. Em **Ginásios e contas** > **Ativar uma instalação**, selecione o ginásio
   correto e cole o identificador da Gestão.
5. Clique em **Gerar código de ativação**. O código é mostrado apenas uma vez,
   expira em 15 minutos e só serve para o identificador e ginásio escolhidos.
   Envie-o ao operador da Gestão por um canal privado.
6. Na Gestão, introduza o endereço da API do servidor, por exemplo
   `http://192.168.1.10:3000/api`, substituindo IP e porta pelos valores do
   servidor, e clique em **Guardar endereço e verificar**.
   Use `http://` apenas numa LAN privada; não use `localhost` no computador da
   Gestão, porque isso apontaria para o próprio computador.
7. Introduza o código e clique em **Ativar instalação**.
8. Depois da ativação, entre com a conta individual da equipa do ginásio.

O código não pode ser consultado novamente nem reutilizado. Se expirar ou for
consumido noutra tentativa, gere um novo. A ativação é validada na base de
dados à qual o servidor local está ligado; não existe um serviço cloud que
imponha unicidade global entre bases de dados independentes.

## 6. Utilização diária da Recepção e da Gestão

As duas aplicações acedem aos mesmos dados quando estão ligadas ao mesmo
servidor. O Super Admin prepara a instalação e a equipa; as contas de
ADMIN/MANAGER/RECEPTIONIST fazem as operações do ginásio.

### 6.1 Entrar e sair

1. Na Recepção, escolha **Receptionist PIN** para uma conta de recepcionista e
   escreva o nome de utilizador e o PIN de quatro dígitos. Após 3 tentativas
   falhadas a conta bloqueia até um gerente a desbloquear. Outros cargos usam
   nome de utilizador ou email e senha.
2. Na Gestão, use nome de utilizador ou email e senha. O login por PIN não está
   disponível nessa aplicação.
3. Para proteger os dados, termine a sessão pelo menu do utilizador quando
   deixar o computador.
4. Se uma credencial for esquecida, peça a recuperação a um administrador
   autorizado. Uma credencial temporária expira em 15 minutos; entregue-a por
   canal seguro e altere-a imediatamente.

### 6.2 Dashboard

Abra **Dashboard** para ver o resumo do dia: membros registados, pessoas
presentes, mensalidades a expirar nos próximos sete dias, período de tolerância,
receita do dia e alertas de membros. Os dados atualizam periodicamente. Se
aparecer um erro, verifique a ligação ao servidor antes de tomar decisões.

### 6.3 Registar e localizar membros

1. Abra **Members** e, em **Register a member**, preencha o nome completo
   (obrigatório) e o género. Telefone, email, data de nascimento, endereço e
   contactos de emergência são opcionais.
2. Clique em **Register member** e aguarde a confirmação. O sistema atribui um
   código único de membro; anote-o ou entregue-o ao membro para facilitar o
   check-in.
3. Use a pesquisa por nome, telefone, email ou código para localizar alguém.
4. Filtre por estado de mensalidade. Abra **Edit details** para corrigir os
   dados disponíveis.
5. Administradores/gerentes autorizados podem cancelar uma mensalidade. O
   cancelamento bloqueia check-ins futuros, mas **não efetua reembolso**.
   Verifique a decisão antes de confirmar.

Colete apenas os dados necessários e informe o membro sobre o uso dos seus
dados pessoais. Nesta versão, os dados não estão cifrados na base de dados.

### 6.4 Configurar planos de mensalidade

1. Entre como ADMIN ou MANAGER e abra **Settings**.
2. Em **Create a plan**, indique nome, duração em meses e preço em MZN.
3. Assinale **Promotional membership package** se aplicável.
4. Clique em **Create plan**.
5. Para corrigir um plano, use **Edit**; para deixar de o oferecer em novas
   vendas, use **Deactivate**.

Desativar um plano não apaga o histórico. Alterações aos planos aplicam-se a
novas vendas; mensalidades já criadas mantêm o preço e a duração originais.

### 6.5 Registar pagamentos de mensalidade e emitir recibos

1. Abra **Payments** > **Vender uma mensalidade**.
2. Pesquise e selecione o membro.
3. Selecione o plano e confira duração e preço antes de avançar.
4. Escolha um método: dinheiro, POS, M-Pesa, e-Mola ou transferência bancária.
5. Se necessário, preencha o número do comprovativo externo, a referência e
   as observações.
6. Clique em **Registar pagamento** uma só vez e aguarde a confirmação.
7. Quando o pagamento for confirmado, confira o recibo apresentado. Use
   **Imprimir** para impressão compacta ou **Partilhar** quando o dispositivo
   disponibilizar essa opção.
8. Para reabrir um recibo, procure o pagamento no **Histórico de pagamentos**
   e escolha **Ver recibo**.

O recibo contém o ginásio, o cliente, o serviço, o valor em MZN, o método e a
data/hora local. É um comprovativo simples, não uma factura fiscal. Não há
pagamentos parciais de mensalidade. Se a ligação falhar depois de clicar,
pesquise o histórico antes de repetir para evitar uma cobrança duplicada.

### 6.6 Fazer check-in e check-out

1. Abra **Check-In**.
2. Introduza o código do membro e clique em **Check in**.
3. A aplicação só permite a entrada com mensalidade paga e ativa; há um
   período de tolerância de cinco dias nas condições mostradas pelo sistema.
4. Confira a confirmação e a lista **Currently in the gym**.
5. No fim da visita, encontre o membro na lista e clique em **Check out**. O
   sistema regista a duração da visita.

Se um check-in falhar por falta de rede/API, não assuma que ficou registado.
Verifique a lista de visitas antes de repetir.

### 6.7 Registar produtos e vendas

**Preparar o catálogo** (ADMIN, MANAGER):

1. Abra **Products** > **Adicionar produto**.
2. Preencha nome, SKU se usado, preço em MZN, stock e descrição.
3. Clique em **Adicionar produto**. Use **Editar** para atualizar os dados e
   **Desativar** para retirar um produto das vendas sem apagar o histórico.
4. Confirme o stock apresentado; o servidor volta a validar o stock ao vender.

**Vender no balcão** (RECEPTIONIST, ADMIN):

1. Em **Caixa**, clique em **Adicionar** junto de cada produto e ajuste as
   quantidades.
2. Para associar a venda, pesquise e selecione um membro. Uma venda paga
   imediatamente também pode ser feita sem membro, preenchendo o nome do
   cliente.
3. Escolha **Pagar agora**, indique o método e, se existir, o número do
   comprovativo. Confira o total e confirme a venda.
4. Imprima ou partilhe o recibo da venda confirmada.

**Lançar na conta do membro:**

1. Selecione o membro e os produtos.
2. Escolha **Lançar na conta do membro** e confira o total.
3. Esta opção só é permitida a um membro com mensalidade ativa e paga. A dívida
   vence na renovação da mensalidade e é liquidada na totalidade.
4. Para receber, selecione a cobrança pendente e registe a liquidação. O
   sistema emite um recibo quando a liquidação é confirmada.

Esta versão não suporta liquidação parcial, devolução ou cancelamento de vendas
de produtos. Verifique o membro, as quantidades e o total antes de confirmar.

### 6.8 Importar membros ou histórico

A importação fica na página **Ginásios e contas** de um ADMIN e aceita
ficheiros CSV, XLSX ou DOCX até 15 MB. Antes de importar, faça a conferência
dos dados e use ficheiros de teste. Não importe uma folha com dados pessoais
num computador partilhado.

1. Prepare um ficheiro com cabeçalho na primeira linha e uma linha por registo.
2. Para membros, use estes cabeçalhos:

   ```text
   legacyCode,name,gender,email,phone,birthDate,address,emergencyContact,emergencyPhone
   ```

3. Para mensalidades e pagamentos históricos, use:

   ```text
   legacyMemberCode,legacyMembershipCode,planName,months,price,startDate,endDate,status,paymentAmount,paymentDate,paymentMethod,receiptNumber,reference,notes
   ```

4. No ecrã de importação, indique a origem, escolha **Membros** ou
   **Mensalidades e pagamentos** e selecione o ficheiro. Revise e, se
   necessário, corrija os registos na pré-visualização antes de criar o lote.
   As alterações da pré-visualização não ficam guardadas até criar o lote.
5. Clique em **Validar**. Se houver erros, consulte todas as páginas de
   problemas e escolha **Corrigir em novo lote** para editar os registos e
   criar outro lote. O lote anterior permanece inalterado; valide novamente o
   novo lote antes de o executar. Também pode corrigir o ficheiro de origem.
   Os números identificam registos de dados, sem contar o cabeçalho ou linhas
   vazias do ficheiro.
6. Compare totais, nomes e referências com os documentos de origem. Só então
   clique em **Executar migração**.
7. A reversão só funciona se ainda não houver atividade operacional posterior
   ligada aos registos importados.

Para regras de formatos de data, métodos de pagamento, linhas duplicadas e
exemplos, consulte a secção de importação do
[Guia de Operação, Migrações e Utilizadores](./GUIA-OPERACAO-MIGRACOES-UTILIZADORES.md).
Pagamentos importados são marcados como históricos e não emitem um novo recibo.

### 6.9 Pedir assistência ou enviar uma sugestão

1. Abra **Ajuda e sugestões** no ecrã de login ou no menu lateral.
2. Escolha o formulário de assistência ou o de sugestão e preencha os campos
   obrigatórios. Para um problema, descreva o que aconteceu, o que esperava e
   a página onde ocorreu, e anexe pelo menos uma evidência (obrigatório; até
   cinco ficheiros). Para uma sugestão, anexos são opcionais.
3. Escolha **Enviar por email** ou **Continuar pelo WhatsApp**.
4. Leia a confirmação de redirecionamento. É necessária internet para abrir o
   canal externo.
5. Confirme o redirecionamento. O sistema cria e mostra o número do ticket;
   depois, envie a mensagem pré-preenchida na aplicação de email ou WhatsApp.
6. Os ficheiros selecionados não são enviados automaticamente: anexe-os
   manualmente à mensagem. Aguarde pelo menos 36 horas por uma primeira
   resposta.

O ticket fica guardado na base de dados local do ginásio. Se a instalação
estiver ligada ao servidor central (capítulo 10), o ticket é enviado
automaticamente para a equipa de suporte, que responde por email a partir da
caixa de suporte. Sem ligação à central, o ticket continua a ser enviado pelo
canal escolhido (email ou WhatsApp).

## 7. Trabalho sem internet, encerramento e incidentes

### Sem internet

Se o servidor e a LAN estiverem operacionais, Recepção e Gestão ligadas ao
servidor local podem continuar a trabalhar sem internet. Pedidos de ajuda por
email/WhatsApp não podem ser enviados. Não existe sincronização automática
quando a internet voltar.

### Sem ligação à LAN/API

Se a Gestão mostrar que não consegue alcançar o servidor:

1. Confirme que o computador servidor está ligado e que o GymFlow Recepção
   funciona nele.
2. Confirme que ambos os computadores estão na mesma rede privada.
3. Verifique se o endereço guardado na Gestão continua correto.
4. No servidor, abra `http://127.0.0.1:3000/health/ready`.
5. Não continue a registar vendas ou pagamentos a acreditar que serão guardados
   mais tarde; esta versão não tem fila offline nos postos clientes.
6. Se o servidor estiver indisponível, aguarde ou contacte o responsável
   técnico. Não instale uma segunda base de dados para contornar o problema.

### Reiniciar ou desligar

Feche as aplicações normalmente. Antes de reiniciar o servidor, avise os
utilizadores da Gestão. Após o arranque, confirme a API em
`http://127.0.0.1:3000/health/ready` antes de retomar. Uma operação que não
recebeu confirmação deve ser verificada no histórico antes de ser repetida.

### Logs para diagnóstico

No computador servidor, os registos ficam em:

- instalação: `%ProgramData%\GymFlow\logs\installer.log`;
- início do processo API: `%ProgramData%\GymFlow\logs\api-process.log`;
- API: `%ProgramData%\GymFlow\logs\gymflow-api.log`;
- PostgreSQL: `%ProgramData%\GymFlow\logs\postgresql`.

Os logs podem conter identificadores técnicos. Reveja-os antes de partilhar e
remova nomes, contactos, caminhos ou outras informações pessoais. Nunca envie
palavras-passe, PINs, tokens ou o ficheiro `.env`.

## 8. Painel do Super Admin

Ao entrar como Super Admin, a página **Ginásios e contas** abre com a **Visão
geral da plataforma** (atualiza a cada minuto):

- **Pedidos em aberto**, **Sem responsável**, **Sem resposta há mais de 36 h**
  e **Emails com falha de envio**. Valores a vermelho pedem ação.
- **Tabela por ginásio:** membros, planos ativos, receita dos últimos 30 dias
  (só pagamentos pagos e não históricos), equipa ativa e pedidos abertos.
- **Instalações ligadas à central:** última vez que cada instalação sincronizou.
  "Sem contacto há 24 h" indica que a instalação está desligada ou sem rede.

Abaixo ficam a gestão de ginásios, as contas da equipa, as importações e a
caixa de suporte.

## 9. Caixa de suporte (Super Admin e Agente de suporte)

### 9.1 Trabalhar um pedido

1. Filtre por atribuição, estado, canal, tipo ou pesquise por ticket, nome ou
   email. Por omissão só aparecem pedidos **ativos**; escolha **Arquivados**
   para ver os antigos.
2. Atribua um **Responsável** e mude o **Estado** (Aberto, Em curso, Resolvido,
   Fechado). Cada mudança fica no histórico da conversa.
3. Abra a conversa. O painel no topo indica se é o **primeiro contacto** do
   cliente ou um **cliente recorrente**, quantos pedidos tem, quantos estão em
   aberto e os últimos tickets. O cliente é reconhecido pelo email ou telefone.
4. Escolha uma **resposta padrão** (modelo), ajuste o texto e use **Enviar
   email** ou, no WhatsApp, **Registar e abrir WhatsApp**.
5. Use **Nota interna** para comentários que o cliente nunca vê.

### 9.2 Email e WhatsApp

- **Email:** com SMTP configurado, a resposta sai do GymFlow e cada mensagem
  mostra "enviada por email" ou "falhou o envio". Em caso de falha, use
  **Reenviar**. Sem SMTP, o botão abre o seu cliente de email.
- **WhatsApp:** o GymFlow abre a conversa (wa.me) com o texto preparado.
  Quando o cliente responder na app WhatsApp, copie a resposta e use
  **Registar resposta do cliente** para a guardar no ticket (mantém o
  histórico completo). A API oficial do WhatsApp não está integrada.
- **Resposta do cliente por email:** se a receção de email (Brevo Inbound) estiver
  configurada, as respostas entram sozinhas no ticket e reabrem-no se estava
  resolvido ou fechado.
- O assunto do email leva `[GymFlow <ticket>]`. Mantenha-o ao responder.

### 9.3 Respostas padrão

Em **Respostas padrão** crie modelos por canal e categoria. Variáveis
permitidas: `{{nome}}` e `{{ticket}}`.

### 9.4 Métricas e prazo (SLA)

O painel de métricas mostra, para o período escolhido, tempo até à primeira
resposta, tempo de resolução, percentagem respondida dentro de 36 h e
percentagem resolvida no primeiro contacto (resolvido com uma única resposta).
Só uma resposta enviada com sucesso conta como primeira resposta. As horas são
corridas (sem horário de expediente).

### 9.5 Arquivar

**Arquivar** tira um pedido da lista ativa sem apagar nada; **Restaurar**
devolve-o. Tickets resolvidos ou fechados há mais de 24 meses são arquivados
automaticamente.

## 10. Servidor central de suporte

Permite que vários ginásios enviem os seus pedidos para uma só caixa de suporte.

1. **Central** (o seu computador): execute o GymFlow com acesso HTTPS (túnel
   Cloudflare ou Tailscale). Em **Origens da central**, crie uma origem por
   instalação e copie a chave (mostrada uma só vez).
2. **Instalação do ginásio:** no `.env` defina `SUPPORT_HUB_URL`,
   `SUPPORT_HUB_SOURCE_ID` e `SUPPORT_HUB_KEY`, e reinicie. Os tickets
   pendentes sincronizam a cada 60 segundos.
3. Se a central estiver desligada, os tickets acumulam e seguem quando voltar.
4. Para trocar uma chave, revogue a origem e crie outra.

**Email de saída (Brevo):** no `.env` da central defina `SMTP_HOST`,
`SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (remetente validado) e
`SMTP_REPLY_TO` (o seu endereço de resposta). Detalhes no
[Guia de Operação](./GUIA-OPERACAO-MIGRACOES-UTILIZADORES.md).

## 11. Proteção e retenção de dados

- Tickets de suporte **nunca são apagados**: são arquivados. Registos de
  auditoria antigos são apagados após o prazo (por omissão 24 meses;
  `RETENTION_SUPPORT_MONTHS` e `RETENTION_AUDIT_MONTHS` no `.env`).
- Tickets de suporte **nunca são apagados**: são arquivados. Registos de
  auditoria antigos são apagados após o prazo (por omissão 24 meses;
  `RETENTION_SUPPORT_MONTHS` e `RETENTION_AUDIT_MONTHS` no `.env`). As linhas
  brutas de importações (dados pessoais) são apagadas 30 dias após a
  importação terminar (`RETENTION_IMPORT_DAYS`); a reversão não depende delas.
- O formulário de suporte e o registo de membros exigem o consentimento e a
  data fica guardada. Membros importados ficam sem data de consentimento.
  Modelos de [Política de Privacidade](./POLITICA-DE-PRIVACIDADE.md) e
  [Termos](./TERMOS-DE-UTILIZACAO.md) estão na pasta docs (reveja-os).
- **Bloqueio de conta:** 3 tentativas falhadas bloqueiam a conta até ser
  desbloqueada em *Gestão → Contas bloqueadas*: o pessoal da receção/treino por
  um gerente ou admin, um gerente por outro gerente, e o único gerente pelo
  suporte GymFlow (super admin).
- Guias: [Receção](./GUIA-RAPIDO-RECECAO.md) e
  [Runbook de incidentes](./RUNBOOK-INCIDENTES.md).
- Dê a cada pessoa a conta com o cargo mínimo necessário e desative contas de
  quem sai.
- Nunca partilhe palavras-passe, PINs nem o ficheiro `.env`.
- **Backups automáticos:** o instalador da Receção já inclui o `pg_dump`, cria
  um utilizador de backup dedicado e uma chave de cifragem. Todos os dias às
  02:00 o servidor faz um `pg_dump` cifrado (AES-256-GCM) em
  `C:\ProgramData\GymFlow\backups` e mantém 14 diários e 8 semanais. **Copie a
  chave (`BACKUP_ENCRYPTION_KEY` no `.env`) para um local seguro fora do
  computador**, copie a pasta para outro disco e **teste o restauro** (ver o
  Guia de Operação).

## 12. Boas práticas e resolução de problemas

**Rotina diária:** abrir a visão geral; tratar primeiro "sem resposta há mais
de 36 h" e "sem responsável"; reenviar emails falhados; arquivar o que estiver
concluído.

| Problema | O que fazer |
| --- | --- |
| Email com "falhou o envio" | Confirme as variáveis `SMTP_*`, o remetente validado no Brevo e a quota; depois **Reenviar**. |
| Instalação "sem contacto há 24 h" | Verifique internet, túnel HTTPS, a chave da origem e se a origem não foi revogada. |
| Ticket não aparece na central | Aguarde 1 minuto; confirme `SUPPORT_HUB_*` na instalação e os logs `support.hub_*`. |
| Lista de pagamentos/vendas incompleta | Use os botões **Anterior/Seguinte**; as listas têm 50 registos por página. |
| Email de membro "já existe" | O email é único dentro de cada ginásio; procure o membro existente. |
| Cliente não aparece como recorrente | A deteção usa o mesmo email ou telefone; contactos diferentes contam como clientes novos. |
| Erro após atualizar | Corra `npm run prisma:deploy` e `npm run prisma:generate` e reinicie a API. |

## 13. Limitações conhecidas desta versão

- Não há backup automático nem procedimento de restauro validado. Não trate
  uma reinicialização ou o log transacional do PostgreSQL como substituto de
  backup.
- Dados pessoais não estão cifrados em repouso na base de dados.
- Não há sincronização cloud, funcionamento offline em cada posto, nem acesso
  remoto seguro pela internet.
- Existe um servidor central de suporte opcional (capítulo 10), mas a
  sincronização é só num sentido (instalação para central) e não há fila de
  mensagens falhadas.
- O email de suporte é enviado por SMTP (Brevo); as respostas dos clientes
  chegam à caixa de email da equipa e não são importadas para o GymFlow.
  O WhatsApp é registado manualmente.
- A interface Promo ainda não implementa a gestão de promoções.
- Não há pagamentos parciais, reembolsos/devoluções de produtos ou recuperação
  automática de uma transação que ficou sem confirmação.
- Os instaladores não estão assinados e ainda não foram testados em Windows
  limpo. O estado atualizado e os bloqueadores para o beta estão no
  [Guia de Operação, Migrações e Utilizadores](./GUIA-OPERACAO-MIGRACOES-UTILIZADORES.md).
