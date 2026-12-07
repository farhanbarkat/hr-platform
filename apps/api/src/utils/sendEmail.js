import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';

// Load the monorepo root .env (apps/api/src/utils -> ../../../../.env). Values
// already present in process.env (e.g. loaded by server.js) are not overridden.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env'), quiet: true });

const DEFAULT_FROM = 'OpsDeck <opsdeck@devstags.com>';

let transporter = null;

const isSecure = () =>
  process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465;

const getTransporter = () => {
  if (transporter) return transporter;
  if (!process.env.SMTP_HOST) return null;

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || (isSecure() ? 465 : 587),
    secure: isSecure(),
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
  });
  return transporter;
};

const htmlToText = (html = '') =>
  String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|tr|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/**
 * Send a transactional email through the configured SMTP server (Resend).
 * Never throws: SMTP failures are logged and reported in the return value so
 * an email problem can't break the API response that triggered it.
 *
 * @returns {Promise<{ success: boolean, messageId?: string, error?: string, skipped?: boolean }>}
 */
export async function sendEmail({ to, subject, html, text } = {}) {
  const recipients = (Array.isArray(to) ? to : [to]).filter(Boolean);
  const plainText = text || htmlToText(html);

  console.log('\n================ [OPSDECK EMAIL LOG] ================');
  console.log(`To:      ${recipients.join(', ') || '(none)'}`);
  console.log(`Subject: ${subject}`);
  console.log('Body:');
  console.log(plainText);
  console.log('=====================================================\n');

  if (recipients.length === 0) {
    console.warn('[OPSDECK EMAIL] Skipped: no recipient address.');
    return { success: false, skipped: true, error: 'No recipient address.' };
  }

  if (process.env.NODE_ENV === 'test') {
    return { success: true, skipped: true };
  }

  const mailer = getTransporter();
  if (!mailer) {
    console.warn('[OPSDECK EMAIL] Skipped SMTP delivery: SMTP_HOST is not configured.');
    return { success: false, skipped: true, error: 'SMTP is not configured.' };
  }

  try {
    const info = await mailer.sendMail({
      from: process.env.EMAIL_FROM || DEFAULT_FROM,
      to: recipients.join(', '),
      subject,
      text: plainText,
      html: html || undefined,
    });
    console.log(`[OPSDECK EMAIL] Sent "${subject}" to ${recipients.join(', ')} (id: ${info.messageId})`);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error(`[OPSDECK EMAIL] SMTP delivery failed for "${subject}" to ${recipients.join(', ')}: ${error.message}`);
    return { success: false, error: error.message };
  }
}

export const sendMail = sendEmail;

export default sendEmail;
