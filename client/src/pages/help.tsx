import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Bug, Lightbulb, Mail, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { supportContacts } from '@/features/support/contacts';
import { createSupportRequest } from '@/features/reception/api';

type RequestType = 'problem' | 'suggestion';
type ContactChannel = 'email' | 'whatsapp';
type Ticket = {
  number: string;
  url: string;
  channel: ContactChannel;
  minimumResponseHours: number;
};

const fieldClass =
  'border-input bg-background placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-10 w-full rounded-md border px-3 py-2 text-sm outline-none focus-visible:ring-[3px]';
const textAreaClass =
  'border-input bg-background placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 min-h-32 w-full rounded-md border px-3 py-2 text-sm outline-none focus-visible:ring-[3px]';

function buildMessage(input: {
  type: RequestType;
  ticketNumber: string;
  name: string;
  email: string;
  category: string;
  impact: string;
  page: string;
  description: string;
  suggestionType: string;
  importance: string;
  title: string;
  reference: string;
  fileNames: string[];
}): { subject: string; body: string } {
  if (input.type === 'problem') {
    return {
      subject: `[GymFlow ${input.ticketNumber}] Problema: ${input.category}`,
      body: [
        `Ticket: ${input.ticketNumber}`,
        'Tipo: Relatório de problema',
        `Nome: ${input.name}`,
        `Email: ${input.email}`,
        `Categoria: ${input.category}`,
        `Impacto: ${input.impact}`,
        `Página/URL: ${input.page}`,
        '',
        'Descrição:',
        input.description,
        '',
        `Ficheiros selecionados (anexar manualmente): ${input.fileNames.join(', ')}`,
        'Prazo de resposta: aguarde pelo menos 36 horas.',
      ].join('\n'),
    };
  }
  return {
    subject: `[GymFlow ${input.ticketNumber}] Sugestão: ${input.title}`,
    body: [
      `Ticket: ${input.ticketNumber}`,
      'Tipo: Sugestão de funcionalidade ou serviço',
      `Nome: ${input.name}`,
      `Email: ${input.email}`,
      `Categoria: ${input.suggestionType}`,
      `Importância: ${input.importance}`,
      `Título: ${input.title}`,
      '',
      'Problema que resolve / funcionamento esperado:',
      input.description,
      `Referência: ${input.reference || 'Não indicada'}`,
      `Ficheiros selecionados (anexar manualmente): ${input.fileNames.join(', ') || 'Nenhum'}`,
      'Prazo de resposta inicial: aguarde pelo menos 36 horas.',
    ].join('\n'),
  };
}

function makeContactUrl(
  type: RequestType,
  channel: ContactChannel,
  subject: string,
  body: string,
): string {
  const contacts = supportContacts[type];
  if (channel === 'email') {
    return `mailto:${contacts.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
  return `https://wa.me/${contacts.whatsapp}?text=${encodeURIComponent(`${subject}\n\n${body}`)}`;
}

function HelpCard({
  type,
  onChoose,
}: {
  type: RequestType;
  onChoose: (type: RequestType) => void;
}) {
  const isProblem = type === 'problem';
  const Icon = isProblem ? Bug : Lightbulb;
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="bg-primary/10 text-primary mb-2 flex size-11 items-center justify-center rounded-xl">
          <Icon className="size-5" />
        </div>
        <CardTitle>
          {isProblem
            ? 'Reportar um problema ou erro'
            : 'Sugerir uma funcionalidade'}
        </CardTitle>
        <CardDescription>
          {isProblem
            ? 'Descreva o que aconteceu para a equipa de suporte poder investigar.'
            : 'Partilhe uma ideia para melhorar o GymFlow ou sugerir um novo serviço.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button className="w-full" onClick={() => onChoose(type)} type="button">
          {isProblem ? 'Pedir assistência' : 'Enviar sugestão'}
        </Button>
      </CardContent>
    </Card>
  );
}

export default function Help() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedType = searchParams.get('type');
  const type: RequestType | null =
    requestedType === 'problem' || requestedType === 'suggestion'
      ? requestedType
      : null;
  const formRef = useRef<HTMLFormElement>(null);
  const filesRef = useRef<HTMLInputElement>(null);
  const [confirmChannel, setConfirmChannel] = useState<ContactChannel | null>(
    null,
  );
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [createdTicket, setCreatedTicket] = useState<{
    payload: string;
    number: string;
    minimumResponseHours: number;
  } | null>(null);
  const [category, setCategory] = useState('');
  const [impact, setImpact] = useState('');
  const [page, setPage] = useState('');
  const [description, setDescription] = useState('');
  const [suggestionType, setSuggestionType] = useState('');
  const [importance, setImportance] = useState('');
  const [title, setTitle] = useState('');
  const [reference, setReference] = useState('');
  const returnPath = sessionStorage.getItem('accessToken')
    ? '/dashboard'
    : '/login';

  function chooseType(nextType: RequestType) {
    setTicket(null);
    setFormError('');
    setName('');
    setEmail('');
    setPhone('');
    setCreatedTicket(null);
    setImpact('');
    setPage('');
    setDescription('');
    setSuggestionType('');
    setImportance('');
    setTitle('');
    setReference('');
    setSelectedFiles([]);
    setSearchParams({ type: nextType });
  }

  function updateSelectedFiles(files: FileList | null) {
    const nextFiles = Array.from(files ?? []);
    setSelectedFiles(nextFiles);
    if (nextFiles.length > 5) {
      setFormError('Anexe no máximo cinco ficheiros.');
    } else if (nextFiles.some((file) => file.size > 20 * 1024 * 1024)) {
      setFormError('Cada ficheiro deve ter no máximo 20 MB.');
    } else {
      setFormError('');
    }
  }

  function requestContact(channel: ContactChannel) {
    if (!formRef.current?.reportValidity()) {
      return;
    }
    if (selectedFiles.length > 5) {
      setFormError('Anexe no máximo cinco ficheiros.');
      return;
    }
    if (selectedFiles.some((file) => file.size > 20 * 1024 * 1024)) {
      setFormError('Cada ficheiro deve ter no máximo 20 MB.');
      return;
    }
    if (channel === 'whatsapp' && !/^\+[\d\s()-]{8,24}$/.test(phone.trim())) {
      setFormError(
        'Indique o número de WhatsApp com indicativo internacional, por exemplo +258 84 000 0000.',
      );
      return;
    }
    setFormError('');
    setConfirmChannel(channel);
  }

  async function confirmRedirect() {
    if (!type || !confirmChannel || isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setFormError('');
    try {
      const payload = {
        type: type === 'problem' ? ('PROBLEM' as const) : ('SUGGESTION' as const),
        contactMethod:
          confirmChannel === 'email' ? ('EMAIL' as const) : ('WHATSAPP' as const),
        requesterName: name.trim(),
        requesterEmail: email.trim(),
        requesterPhone: phone.trim() || null,
        category: isProblem ? category : suggestionType,
        impact: isProblem ? impact : importance,
        page: isProblem ? page.trim() : null,
        title: isProblem ? null : title.trim(),
        description: description.trim(),
        referenceUrl: isProblem ? null : reference.trim() || null,
        attachmentNames: selectedFiles.map((file) => file.name),
        privacyConsent: true as const,
      };
      const signature = JSON.stringify(payload);
      // Reuse the ticket when nothing changed, so reopening the channel does not create duplicates.
      let saved = createdTicket?.payload === signature ? createdTicket : null;
      if (!saved) {
        const request = await createSupportRequest(payload);
        saved = {
          payload: signature,
          number: request.ticket.ticketNumber,
          minimumResponseHours: request.ticket.minimumResponseHours,
        };
        setCreatedTicket(saved);
      }
      const ticketNumber = saved.number;
      const message = buildMessage({
        type,
        ticketNumber,
        name: name.trim(),
        email: email.trim(),
        category,
        impact,
        page: page.trim(),
        description: description.trim(),
        suggestionType,
        importance,
        title: title.trim(),
        reference: reference.trim(),
        fileNames: selectedFiles.map((file) => file.name),
      });
      const url = makeContactUrl(
        type,
        confirmChannel,
        message.subject,
        message.body,
      );
      setTicket({
        number: ticketNumber,
        url,
        channel: confirmChannel,
        minimumResponseHours: saved.minimumResponseHours,
      });
      setConfirmChannel(null);
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : 'Não foi possível registar o pedido. Tente novamente.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const isProblem = type === 'problem';
  const channelLabel =
    confirmChannel === 'email' ? 'a aplicação de e-mail' : 'o WhatsApp';

  return (
    <main className="bg-muted/40 min-h-svh px-4 py-8 sm:px-6">
      <div className="mx-auto grid w-full max-w-3xl gap-6">
        <header className="flex items-center justify-between gap-4">
          <div>
            <p className="text-muted-foreground text-sm">GymFlow · Ajuda</p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Suporte e sugestões
            </h1>
          </div>
          <Button asChild variant="outline">
            <Link to={returnPath}>Voltar</Link>
          </Button>
        </header>

        {!type ? (
          <>
            <p className="text-muted-foreground">
              Escolha o que pretende enviar. As solicitações de suporte e as
              sugestões seguem para equipas de contacto diferentes.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <HelpCard type="problem" onChoose={chooseType} />
              <HelpCard type="suggestion" onChoose={chooseType} />
            </div>
          </>
        ) : (
          <>
            <Button
              className="w-fit px-0"
              onClick={() => {
                setTicket(null);
                setSearchParams({});
              }}
              type="button"
              variant="link"
            >
              <ArrowLeft />
              Voltar às opções
            </Button>

            <Card>
              <CardHeader>
                <p className="text-muted-foreground text-sm">
                  Tempo estimado de preenchimento: ~2 min
                </p>
                <CardTitle>
                  {isProblem
                    ? 'Reportar problema ou erro'
                    : 'Sugerir funcionalidade ou serviço'}
                </CardTitle>
                <CardDescription>
                  Os campos com * são obrigatórios. Primeiro guardaremos o
                  pedido e atribuiremos um ticket; depois poderá abrir o canal
                  escolhido e enviar a mensagem preenchida.
                </CardDescription>
              </CardHeader>
            </Card>

            <form
              className="grid gap-5"
              onSubmit={(event) => event.preventDefault()}
              ref={formRef}
            >
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">1. Identificação</CardTitle>
                  <CardDescription>
                    Estes dados permitem à equipa responder ao pedido.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2">
                  <label
                    className="grid gap-1.5 text-sm font-medium"
                    htmlFor="help-name"
                  >
                    Nome completo *
                    <Input
                      autoComplete="name"
                      id="help-name"
                      maxLength={120}
                      minLength={2}
                      onChange={(event) => setName(event.target.value)}
                      required
                      value={name}
                    />
                  </label>
                  <label
                    className="grid gap-1.5 text-sm font-medium"
                    htmlFor="help-email"
                  >
                    Email de contacto *
                    <Input
                      autoComplete="email"
                      id="help-email"
                      maxLength={254}
                      onChange={(event) => setEmail(event.target.value)}
                      required
                      type="email"
                      value={email}
                    />
                  </label>
                  <label
                    className="grid gap-1.5 text-sm font-medium sm:col-span-2"
                    htmlFor="help-phone"
                  >
                    Número de WhatsApp (obrigatório para contacto por WhatsApp)
                    <Input
                      autoComplete="tel"
                      id="help-phone"
                      maxLength={30}
                      onChange={(event) => setPhone(event.target.value)}
                      placeholder="+258 84 000 0000"
                      type="tel"
                      value={phone}
                    />
                  </label>
                  <label
                    className="flex items-start gap-2 text-sm sm:col-span-2"
                    htmlFor="help-consent"
                  >
                    <input
                      checked={consent}
                      className="mt-1"
                      id="help-consent"
                      onChange={(event) => setConsent(event.target.checked)}
                      required
                      type="checkbox"
                    />
                    <span>
                      Autorizo o tratamento do meu nome, email e telefone apenas
                      para responder a este pedido. Os dados ficam guardados
                      até 24 meses após a resolução e depois são arquivados. *
                    </span>
                  </label>
                </CardContent>
              </Card>

              {isProblem ? (
                <>
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">
                        2. Triagem e urgência
                      </CardTitle>
                      <CardDescription>
                        Ajuda a equipa a compreender e priorizar o impacto.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-5">
                      <label
                        className="grid gap-1.5 text-sm font-medium"
                        htmlFor="problem-category"
                      >
                        Categoria do problema *
                        <select
                          className={fieldClass}
                          id="problem-category"
                          onChange={(event) => setCategory(event.target.value)}
                          required
                          value={category}
                        >
                          <option value="">Selecione uma categoria</option>
                          <option value="Falha de acesso">
                            Falha de acesso
                          </option>
                          <option value="Erro técnico">Erro técnico</option>
                          <option value="Erro de pagamento">
                            Erro de pagamento
                          </option>
                          <option value="Outro">Outro</option>
                        </select>
                      </label>
                      <fieldset className="grid gap-2">
                        <legend className="text-sm font-medium">
                          Nível de impacto *
                        </legend>
                        <div className="grid gap-2 sm:grid-cols-3">
                          {[
                            ['Baixo', 'Apenas estético'],
                            ['Médio', 'Funcionalidade limitada'],
                            ['Alto', 'Sistema bloqueado/parado'],
                          ].map(([value, hint]) => (
                            <label
                              className={`cursor-pointer rounded-lg border p-3 transition-colors ${impact === value ? 'border-primary bg-primary/10' : 'hover:bg-accent'}`}
                              key={value}
                            >
                              <input
                                checked={impact === value}
                                className="sr-only"
                                name="problem-impact"
                                onChange={() => setImpact(value)}
                                required={value === 'Baixo'}
                                type="radio"
                                value={value}
                              />
                              <span className="block font-medium">{value}</span>
                              <span className="text-muted-foreground text-xs">
                                {hint}
                              </span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">
                        3. Detalhes do erro
                      </CardTitle>
                      <CardDescription>
                        Indique o que esperava e o que aconteceu.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-4">
                      <label
                        className="grid gap-1.5 text-sm font-medium"
                        htmlFor="problem-page"
                      >
                        Onde ocorreu (URL ou página) *
                        <Input
                          id="problem-page"
                          maxLength={500}
                          onChange={(event) => setPage(event.target.value)}
                          placeholder="Ex.: /members ou página de pagamentos"
                          required
                          value={page}
                        />
                      </label>
                      <label
                        className="grid gap-1.5 text-sm font-medium"
                        htmlFor="problem-description"
                      >
                        Descrição do erro *
                        <textarea
                          className={textAreaClass}
                          id="problem-description"
                          maxLength={3000}
                          minLength={10}
                          onChange={(event) =>
                            setDescription(event.target.value)
                          }
                          placeholder="O que esperava que acontecesse? O que aconteceu?"
                          required
                          value={description}
                        />
                      </label>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">4. Evidências *</CardTitle>
                      <CardDescription>
                        Selecione até cinco prints, vídeos ou logs. Depois do
                        redirecionamento, anexe-os manualmente à mensagem.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <label
                        className="border-input hover:bg-accent flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed p-5 text-center transition-colors"
                        htmlFor="problem-files"
                      >
                        <span className="font-medium">
                          Anexar print, vídeo ou log *
                        </span>
                        <span className="text-muted-foreground mt-1 text-xs">
                          PNG, JPG, PDF, MP4, WEBM, TXT ou LOG · máximo 20 MB
                          por ficheiro
                        </span>
                        <input
                          accept=".png,.jpg,.jpeg,.pdf,.mp4,.webm,.txt,.log"
                          className="mt-3 max-w-full text-sm"
                          id="problem-files"
                          multiple
                          onChange={(event) =>
                            updateSelectedFiles(event.target.files)
                          }
                          ref={filesRef}
                          required
                          type="file"
                        />
                      </label>
                      {selectedFiles.length > 0 && (
                        <p className="text-muted-foreground mt-2 text-sm">
                          {selectedFiles.map((file) => file.name).join(', ')}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                </>
              ) : (
                <>
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">
                        2. Classificação da ideia
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="grid gap-5">
                      <label
                        className="grid gap-1.5 text-sm font-medium"
                        htmlFor="suggestion-type"
                      >
                        Tipo de sugestão *
                        <select
                          className={fieldClass}
                          id="suggestion-type"
                          onChange={(event) =>
                            setSuggestionType(event.target.value)
                          }
                          required
                          value={suggestionType}
                        >
                          <option value="">Selecione uma opção</option>
                          <option value="Melhoria de recurso existente">
                            Melhoria de recurso existente
                          </option>
                          <option value="Novo serviço">Novo serviço</option>
                          <option value="Integração">Integração</option>
                        </select>
                      </label>
                      <fieldset className="grid gap-2">
                        <legend className="text-sm font-medium">
                          Importância para si *
                        </legend>
                        <div className="grid gap-2 sm:grid-cols-3">
                          {['Seria bom ter', 'Importante', 'Essencial'].map(
                            (value) => (
                              <label
                                className={`cursor-pointer rounded-lg border p-3 text-center transition-colors ${importance === value ? 'border-primary bg-primary/10' : 'hover:bg-accent'}`}
                                key={value}
                              >
                                <input
                                  checked={importance === value}
                                  className="sr-only"
                                  name="suggestion-importance"
                                  onChange={() => setImportance(value)}
                                  required={value === 'Seria bom ter'}
                                  type="radio"
                                  value={value}
                                />
                                <span className="font-medium">{value}</span>
                              </label>
                            ),
                          )}
                        </div>
                      </fieldset>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-lg">
                        3. Detalhes e contexto
                      </CardTitle>
                      <CardDescription>
                        Ajude-nos a entender a necessidade real e o valor da
                        ideia.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-4">
                      <label
                        className="grid gap-1.5 text-sm font-medium"
                        htmlFor="suggestion-title"
                      >
                        Título resumido da ideia *
                        <Input
                          id="suggestion-title"
                          maxLength={120}
                          minLength={4}
                          onChange={(event) => setTitle(event.target.value)}
                          required
                          value={title}
                        />
                      </label>
                      <label
                        className="grid gap-1.5 text-sm font-medium"
                        htmlFor="suggestion-description"
                      >
                        Que problema resolve ou como imagina que funcione? *
                        <textarea
                          className={textAreaClass}
                          id="suggestion-description"
                          maxLength={3000}
                          minLength={10}
                          onChange={(event) =>
                            setDescription(event.target.value)
                          }
                          required
                          value={description}
                        />
                      </label>
                      <label
                        className="grid gap-1.5 text-sm font-medium"
                        htmlFor="suggestion-reference"
                      >
                        Link de referência (opcional)
                        <Input
                          id="suggestion-reference"
                          maxLength={1000}
                          onChange={(event) => setReference(event.target.value)}
                          placeholder="https://..."
                          type="url"
                          value={reference}
                        />
                      </label>
                      <label
                        className="border-input hover:bg-accent flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed p-5 text-center transition-colors"
                        htmlFor="suggestion-files"
                      >
                        <span className="font-medium">
                          Anexar exemplo ou rascunho (opcional)
                        </span>
                        <span className="text-muted-foreground mt-1 text-xs">
                          Até cinco ficheiros, máximo 20 MB cada; anexe-os
                          manualmente depois de abrir o canal.
                        </span>
                        <input
                          accept=".png,.jpg,.jpeg,.pdf,.mp4,.webm,.txt,.log"
                          className="mt-3 max-w-full text-sm"
                          id="suggestion-files"
                          multiple
                          onChange={(event) =>
                            updateSelectedFiles(event.target.files)
                          }
                          ref={filesRef}
                          type="file"
                        />
                      </label>
                      {selectedFiles.length > 0 && (
                        <p className="text-muted-foreground text-sm">
                          {selectedFiles.map((file) => file.name).join(', ')}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                </>
              )}

              {formError && (
                <p className="text-destructive text-sm" role="alert">
                  {formError}
                </p>
              )}

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">
                    5. Escolha como contactar
                  </CardTitle>
                  <CardDescription>
                    O pedido de assistência e as sugestões usam contactos
                    diferentes. É necessária internet para enviar.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-2">
                  <Button
                    onClick={() => requestContact('email')}
                    type="button"
                    variant="outline"
                  >
                    <Mail />
                    Enviar por email
                  </Button>
                  <Button
                    onClick={() => requestContact('whatsapp')}
                    type="button"
                  >
                    <MessageCircle />
                    Continuar pelo WhatsApp
                  </Button>
                </CardContent>
              </Card>
            </form>
          </>
        )}
      </div>

      {confirmChannel && (
        <div
          aria-labelledby="contact-confirm-title"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
        >
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle id="contact-confirm-title">
                Abrir {channelLabel}?
              </CardTitle>
              <CardDescription>
                O ticket será guardado neste servidor do ginásio. Para a equipa
                receber a mensagem, será necessária internet e deverá confirmar
                o envio pelo canal escolhido.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <p className="text-muted-foreground text-sm">
                A primeira resposta pode levar pelo menos 36 horas. Os ficheiros
                selecionados não são enviados ao servidor; terá de os anexar
                manualmente no canal escolhido.
              </p>
              {formError && (
                <p className="text-destructive text-sm" role="alert">
                  {formError}
                </p>
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  disabled={isSubmitting}
                  onClick={() => {
                    setConfirmChannel(null);
                    setFormError('');
                  }}
                  type="button"
                  variant="outline"
                >
                  Cancelar
                </Button>
                <Button
                  disabled={isSubmitting}
                  onClick={() => void confirmRedirect()}
                  type="button"
                >
                  {isSubmitting ? 'A registar...' : 'Registar pedido'}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {ticket && (
        <div
          aria-labelledby="ticket-confirm-title"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
        >
          <Card className="w-full max-w-md shadow-xl">
            <CardHeader>
              <CardTitle id="ticket-confirm-title">
                Referência do seu pedido
              </CardTitle>
              <CardDescription>
                O ticket foi guardado neste servidor do ginásio. A equipa de
                suporte só receberá a mensagem quando a enviar pelo canal
                escolhido.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <p className="bg-muted rounded-lg p-4 text-center font-mono text-lg font-semibold">
                {ticket.number}
              </p>
              <p className="text-sm">
                Prazo mínimo para a primeira resposta:{' '}
                <strong>{ticket.minimumResponseHours} horas</strong>. Aguarde
                pelo menos esse período depois de enviar a mensagem.
              </p>
              <Button asChild>
                <a href={ticket.url} rel="noreferrer" target="_blank">
                  {ticket.channel === 'email'
                    ? 'Continuar por e-mail'
                    : 'Continuar pelo WhatsApp'}
                </a>
              </Button>
              <Button
                onClick={() => setTicket(null)}
                type="button"
                variant="outline"
              >
                Fechar
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </main>
  );
}
