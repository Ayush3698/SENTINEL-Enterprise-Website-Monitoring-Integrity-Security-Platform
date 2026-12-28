import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

class EmailService {
  private transporter: Transporter | null = null;

  constructor() {
    if (env.SMTP_ENABLED && env.SMTP_HOST) {
      this.transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
      });
    }
  }

  isConfigured(): boolean {
    return this.transporter !== null;
  }

  async send(message: EmailMessage): Promise<{ sent: boolean; reason?: string }> {
    if (!this.transporter) {
      logger.info({ to: message.to, subject: message.subject }, 'SMTP disabled; email delivery skipped');
      return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
    }
    try {
      await this.transporter.sendMail({
        from: env.SMTP_FROM,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      return { sent: true };
    } catch (err) {
      logger.error({ err, to: message.to, subject: message.subject }, 'Failed to deliver email');
      return { sent: false, reason: (err as Error).message };
    }
  }
}

export const emailService = new EmailService();
