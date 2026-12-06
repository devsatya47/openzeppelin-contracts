/**
 * Outgoing email over SMTP (set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM).
 * Without SMTP settings, messages are written to the server log instead (Render → Logs),
 * so the owner can still recover an account before email is set up.
 */
import nodemailer from 'nodemailer';
import { config } from '../config';

export type Mail = { to: string; subject: string; text: string; html: string };
type Sender = (mail: Mail) => Promise<void>;

let sender: Sender | undefined;

export const mailEnabled = () => !!config.mail.host;

function defaultSender(): Sender {
  if (!mailEnabled()) {
    return async (mail) => {
      console.warn(`[mail not configured] To: ${mail.to} | ${mail.subject}\n${mail.text}`);
    };
  }
  const transport = nodemailer.createTransport({
    host: config.mail.host,
    port: config.mail.port,
    secure: config.mail.port === 465, // 465: TLS from the start; 587: upgraded with STARTTLS
    auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined,
  });
  return async (mail) => {
    await transport.sendMail({ from: config.mail.from, ...mail });
  };
}

export async function sendMail(mail: Mail) {
  sender ??= defaultSender();
  await sender(mail);
}

/** Replaces the sender (tests). Pass undefined to go back to the configured one. */
export function setMailSender(s: Sender | undefined) {
  sender = s;
}
