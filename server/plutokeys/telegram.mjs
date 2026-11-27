// Minimal Telegram adapter (long polling, no dependencies) for the PLUTOKEYS service.
const token = process.env.TELEGRAM_BOT_TOKEN;
const service = process.env.PLUTOKEYS_URL ?? 'http://127.0.0.1:8787';
const botSecret = process.env.PLUTOKEYS_BOT_SECRET;
if (!token || !botSecret) {
  throw new Error('Set TELEGRAM_BOT_TOKEN and PLUTOKEYS_BOT_SECRET.');
}
const api = `https://api.telegram.org/bot${token}`;
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

async function send(chatId, text) {
  await fetch(`${api}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
}

async function relay(path, init, userId) {
  const response = await fetch(`${service}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'x-plutokeys-bot-secret': botSecret,
      'x-plutokeys-client': `telegram:${userId}`,
      ...init.headers,
    },
  });
  return { http: response.status, body: await response.json().catch(() => ({})) };
}

async function pollUntilDecided(chatId, userId, requestId, licenseKey) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 30_000));
    const { body } = await relay(
      `/v1/requests/${requestId}`,
      { method: 'GET', headers: { 'x-license-key': licenseKey } },
      userId,
    );
    if (body.status === 'issued') {
      await send(chatId, `Código de ativação (valido por 60 min):\n${body.code}`);
      return;
    }
    if (body.status === 'denied') {
      await send(chatId, 'O pedido foi recusado.');
      return;
    }
  }
  await send(chatId, 'O pedido continua pendente. Envie /ativar novamente mais tarde.');
}

async function handle(message) {
  const chatId = message.chat.id;
  const userId = message.from.id;
  const text = message.text ?? '';
  if (message.chat.type !== 'private') {
    return;
  }
  if (!text.startsWith('/ativar')) {
    await send(chatId, 'PLUTOKEYS\nUse: /ativar CHAVE-DE-LICENCA ID-DO-MANAGER');
    return;
  }
  const [, licenseKey, installationId] = text.split(/\s+/);
  if (!licenseKey || !uuid.test(installationId ?? '')) {
    await send(chatId, 'Formato: /ativar CHAVE-DE-LICENCA ID-DO-MANAGER');
    return;
  }
  const { http, body } = await relay(
    '/v1/activate',
    { method: 'POST', body: JSON.stringify({ licenseKey, installationId }) },
    userId,
  );
  if (body.status === 'issued') {
    await send(chatId, `Código de ativação (valido por 15 min):\n${body.code}`);
  } else if (body.status === 'pending') {
    await send(chatId, 'Pedido enviado para aprovação. Receberá o código aqui.');
    void pollUntilDecided(chatId, userId, body.requestId, licenseKey);
  } else {
    await send(chatId, http === 429 ? 'Demasiados pedidos. Tente mais tarde.' : 'Pedido recusado. Verifique a licença.');
  }
}

let offset = 0;
for (;;) {
  try {
    const response = await fetch(`${api}/getUpdates?timeout=50&offset=${offset}`);
    const { result = [] } = await response.json();
    for (const update of result) {
      offset = update.update_id + 1;
      if (update.message) {
        await handle(update.message).catch(() => undefined);
      }
    }
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}
