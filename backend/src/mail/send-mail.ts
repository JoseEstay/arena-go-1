import type { Env } from '../env.js';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
}

/** Envía con Resend. Devuelve false si no salió: sin RESEND_API_KEY no se intenta. */
export async function sendMail(
  env: Env,
  message: MailMessage,
  // El dominio del remitente tiene que estar verificado en Resend.
  from = 'Arena Go <no-reply@arenago.cl>',
): Promise<boolean> {
  if (!env.RESEND_API_KEY) return false;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, ...message }),
  });
  if (!response.ok) console.error(JSON.stringify({ level: 'error', context: 'Mail', message: `Resend respondió ${response.status}` }));
  return response.ok;
}
