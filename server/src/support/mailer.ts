import nodemailer from 'nodemailer';
import { config } from '../config.js';

const transport = config.smtp
  ? nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      // Port 465 uses implicit TLS; other ports must upgrade with STARTTLS.
      secure: config.smtp.port === 465,
      requireTLS: config.smtp.port !== 465,
      auth: { user: config.smtp.user, pass: config.smtp.pass },
      connectionTimeout: 10_000,
      socketTimeout: 20_000,
    })
  : null;

export function isMailerConfigured(): boolean {
  return transport !== null;
}

export function supportEmailSubject(ticketNumber: string): string {
  return `[GymFlow ${ticketNumber}] Resposta ao seu pedido`;
}

export function supportEmailText(body: string, ticketNumber: string): string {
  return `${body}\n\n--\nReferência: ${ticketNumber}\nResponda a este email para continuar a conversa.`;
}

export async function sendSupportEmail(input: {
  to: string;
  ticketNumber: string;
  body: string;
}): Promise<void> {
  if (!transport || !config.smtp) {
    throw new Error('Email delivery is not configured.');
  }
  await transport.sendMail({
    from: config.smtp.from,
    replyTo: config.smtp.replyTo,
    to: input.to,
    subject: supportEmailSubject(input.ticketNumber),
    text: supportEmailText(input.body, input.ticketNumber),
  });
}
