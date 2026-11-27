# GymFlow — Runbook de incidentes (para o gerente/técnico)

Registe sempre: hora, o que mudou antes (atualização, corte de energia), e
copie o `gymflow-api.log` (remova dados pessoais antes de o partilhar).

## 1. A aplicação não abre / "sem ligação"
Consulte a porta da API em `%ProgramData%\GymFlow\api-port.txt` no PC da
Receção. Em instalações antigas sem esse ficheiro, a porta padrão é 3000.

1. Abra `http://localhost:PORTA/health/live` no PC da Receção, substituindo
   `PORTA` pelo valor configurado.
   - Falha → a API não está a correr: reinicie o serviço/aplicação GymFlow.
2. Abra `http://localhost:PORTA/health/ready`.
   - Falha → a base de dados não responde: ver ponto 2.
3. Na Gestão (outro PC): confirme que está na mesma rede, o endereço do host e
   a firewall (porta da API permitida só na rede privada).

## 2. A base de dados não arranca
1. Veja o serviço PostgreSQL do GymFlow nos Serviços do Windows e inicie-o.
2. Verifique espaço livre em disco (disco cheio é a causa mais comum).
3. Se falhar após um corte de energia, **não apague a pasta de dados**. Copie-a
   para outro disco e contacte o suporte.

## 3. Conta bloqueada
Gestão → *Contas bloqueadas* → *Desbloquear* (gerente). Gerente bloqueado: outro
gerente. Único gerente: suporte GymFlow (super admin).

## 4. Restaurar uma cópia de segurança
1. Pare a API. Guarde uma cópia da base atual, mesmo que esteja danificada.
2. `set BACKUP_ENCRYPTION_KEY=<chave>` e
   `node dist/restore-backup.js gymflow-XXXX.dump.enc restauro.dump`.
3. `pg_restore --clean --no-owner -d <base> restauro.dump`.
4. Arranque a API e confirme `health/ready`. Teste este processo antes do
   piloto, numa base vazia.

## 5. Atualização falhou
Não repita a instalação várias vezes. Restaure a cópia anterior à atualização
(ponto 4) e contacte o suporte com o log.

## 6. Suspeita de acesso indevido
Desative a conta suspeita (*Gestão → Pessoal*), reponha as credenciais e avise
o suporte. Registos de auditoria ajudam a ver quem fez o quê. Se houver dados
pessoais expostos, avise o suporte para avaliar a notificação aos titulares.

## 7. Email do suporte não chega
Veja o estado do envio na conversa ("falhou o envio") e use *Reenviar*. Se
persistir, confirme as credenciais Brevo no `.env` e o domínio verificado.

**Suporte GymFlow:** [email] · [WhatsApp]
