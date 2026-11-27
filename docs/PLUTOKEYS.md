# PLUTOKEYS – ativação de instalações

Gera códigos de ativação **assinados** (Ed25519) para a Gestão. A Recepção verifica a
assinatura offline com a chave pública; só a chave privada (offline) emite códigos.

## Formatos de código aceites pela Recepção
- `ABCD-EFGH-JKLM` – código local gerado pelo Super Admin (como antes).
- `GF1.<payload>.<assinatura>` – código assinado: ligado a **um** identificador de
  instalação e a **um** ginásio (slug), válido até 24 h (usado: 15–60 min), uso único.

A Recepção só aceita códigos assinados se tiver a chave pública, em
`ACTIVATION_PUBLIC_KEYS` (no `.env`) ou no ficheiro
`C:\ProgramData\GymFlow\activation-public-keys.txt` (uma chave base64 por linha).
Sem chave pública, os códigos `GF1.` são recusados.

## Configuração inicial (uma vez)
```powershell
cd server
$env:PLUTOKEYS_KEY_PASSPHRASE = '<frase longa, 12+ caracteres>'
node plutokeys\cli.mjs keygen --out D:\cofre\plutokeys-private.pem
```
Guarde a chave privada **offline** (cópia de segurança em local separado). Coloque a
chave pública impressa em `activation-public-keys.txt` de cada Recepção.

## Modos
| Assinatura | Licença | Como |
|---|---|---|
| Offline | Aprovação manual | `node plutokeys\cli.mjs sign --installation <uuid> --gym <slug> --minutes 60` |
| Online | Automática | Serviço `node plutokeys\server.mjs` + licença `--mode auto` |
| Online | Aprovação manual | Licença `--mode manual`; aprovar com `cli.mjs approve --id <pedido>` |

Variáveis: `PLUTOKEYS_PRIVATE_KEY` (ficheiro), `PLUTOKEYS_KEY_PASSPHRASE`,
`PLUTOKEYS_DATA` (ficheiro de dados), `PLUTOKEYS_PORT` (8787), `PLUTOKEYS_HOST`
(127.0.0.1), `PLUTOKEYS_ADMIN_TOKEN` (32+ caracteres), `PLUTOKEYS_BOT_SECRET`,
`PLUTOKEYS_TRUST_PROXY=1` (atrás de proxy HTTPS).

## Licenças
```powershell
node plutokeys\cli.mjs license-add --gym centro-fitness --mode auto --max 1 --expires 2027-12-31
node plutokeys\cli.mjs licenses
node plutokeys\cli.mjs license-revoke --id <id>
node plutokeys\cli.mjs pending
node plutokeys\cli.mjs approve --id <pedido>   # ou: deny --id <pedido>
```
A chave de licença é mostrada **uma só vez**; só o hash fica guardado.

## API do serviço
- `POST /v1/activate` `{licenseKey, installationId}` → `200 issued {code}`,
  `202 pending {requestId}`, `403 denied`, `429 locked`.
- `GET /v1/requests/:id` (cabeçalho `x-license-key`) → devolve o código aprovado **uma vez**.
- `/admin/pending`, `/admin/approve/:id`, `/admin/deny/:id` (`Authorization: Bearer <token>`).

## Bot Telegram
```powershell
$env:TELEGRAM_BOT_TOKEN='...'; $env:PLUTOKEYS_BOT_SECRET='...'; node plutokeys\telegram.mjs
```
Comando: `/ativar CHAVE-DE-LICENCA ID-DO-MANAGER` (só em conversa privada). O bot
envia o utilizador do Telegram ao serviço para limitar pedidos por pessoa.
Discord: não implementado; o mesmo `POST /v1/activate` serve qualquer adaptador.

## Limites e mitigações
- Por IP (ou por utilizador do bot): 10 pedidos / 15 min; global: 120 / min.
- Por licença: 10 pedidos / hora. Por instalação: 6 / hora e 3 códigos / dia.
- 5 falhas numa licença numa hora bloqueiam-na temporariamente.
- Licença com limite de instalações, validade e revogação.
- Recepção: 10 tentativas / 15 min por IP e 20 / hora por instalação.
- Códigos assinados são de uso único (o hash fica registado), expiram e só servem
  para a instalação e o ginásio indicados.
- Registo de auditoria (`plutokeys-data.json`, e `INSTALLATION_ACTIVATED_SIGNED_CODE` na Recepção).

## Segurança operacional
- Publique o serviço **só atrás de HTTPS** (proxy inverso) e não exponha `/admin`
  (restrinja por firewall/VPN). Mantenha `PLUTOKEYS_ADMIN_TOKEN` e a chave privada
  fora do repositório.
- A chave privada é um ficheiro cifrado, não a YubiKey: o PIV da YubiKey não suporta
  Ed25519 pelo Node. Guarde-a num disco cifrado/offline.
- Para rodar a chave: gere um par novo, junte a nova chave pública (separada por
  vírgula/linha) nas Recepções e só depois retire a antiga.
