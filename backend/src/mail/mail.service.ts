import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOUDFLARE_ENV } from 'nestjs-cloudflare';

import type { Env } from '../env.js';
import { type MailMessage, sendMail } from './send-mail.js';

/**
 * Correos con Resend (fetch). Úsalo con ctx.waitUntil o sin await en la petición:
 * si falla, se registra y la acción principal no se revierte.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(@Inject(CLOUDFLARE_ENV) private readonly env: Env) {}

  async send(message: MailMessage): Promise<void> {
    if (!(await sendMail(this.env, message))) this.logger.warn(`Correo a ${message.to} no enviado`);
  }
}
