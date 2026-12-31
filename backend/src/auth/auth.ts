import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';

import { limpiar } from '../common/texto.js';
import type { Env } from '../env.js';
import { sendMail } from '../mail/send-mail.js';

export const USER_ROLES = ['PLAYER', 'HOST', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** Sin Resend no hay cómo confirmar un correo, así que tampoco se exige. */
export const mustVerifyEmail = (env: Env, user: { emailVerified: boolean }) =>
  Boolean(env.RESEND_API_KEY) && !user.emailVerified;

/**
 * Revisa lo que entra directo por better-auth (registro y update-user), que no pasa por los DTO.
 * Sin límites, unas pocas cuentas con textos enormes llenan la base.
 */
function checkUser(user: { name?: unknown; email?: unknown; image?: unknown }) {
  const invalid = (code: string, message: string) => new APIError('BAD_REQUEST', { code, message });

  if (typeof user.email === 'string' && user.email.length > 254) {
    throw invalid('INVALID_EMAIL', 'El correo es demasiado largo');
  }
  if (user.image && !/^https:\/\/\S{1,500}$/.test(String(user.image))) {
    throw invalid('INVALID_IMAGE', 'La imagen debe ser un enlace https');
  }
  if (user.name === undefined) return;

  const name = typeof user.name === 'string' ? limpiar(user.name) : '';
  if (!name || name.length > 60) {
    throw invalid('INVALID_NAME', 'El nombre debe tener entre 1 y 60 caracteres');
  }
  return { data: { name } };
}

/**
 * better-auth usa D1 directamente (detecta el binding y usa su dialecto para D1).
 * Las tablas están en migrations/0001_auth.sql.
 */
export function createAuth(env: Env) {
  return betterAuth({
    database: env.DB,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: '/api/auth',
    trustedOrigins: [env.FRONTEND_URL],
    emailAndPassword: { enabled: true },
    emailVerification: {
      sendOnSignUp: Boolean(env.RESEND_API_KEY),
      sendVerificationEmail: async ({ user, url }) => {
        const { success } = await env.MAIL_LIMIT.limit({ key: user.email });
        if (!success) {
          throw new APIError('TOO_MANY_REQUESTS', {
            code: 'TOO_MANY_REQUESTS',
            message: 'Ya te enviamos un correo. Espera un minuto para pedir otro',
          });
        }
        // Al confirmar se vuelve al perfil, sin importar qué pidió el cliente.
        const link = new URL(url);
        link.searchParams.set('callbackURL', `${env.FRONTEND_URL}/perfil`);
        // El correo no lleva el nombre: lo escribe quien se registra, y podría ser el correo de otro.
        const sent = await sendMail(env, {
          to: user.email,
          subject: 'Confirma tu correo en Arena Go',
          html: `<p>Confirma tu correo para inscribirte en los torneos:</p>
<p><a href="${link.href.replaceAll('&', '&amp;')}">Confirmar mi correo</a></p>
<p>El enlace dura una hora. Si no creaste una cuenta en Arena Go, ignora este mensaje.</p>`,
        });
        if (!sent) {
          throw new APIError('BAD_GATEWAY', {
            code: 'MAIL_NOT_SENT',
            message: 'No pudimos enviar el correo. Inténtalo más tarde',
          });
        }
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Cambiar la clave siempre cierra las demás sesiones, aunque el cliente no lo pida.
        if (ctx.path === '/change-password') {
          return { context: { body: { revokeOtherSessions: true } } };
        }
      }),
    },
    databaseHooks: {
      user: {
        create: { before: async (user) => checkUser(user) },
        update: { before: async (user) => checkUser(user) },
      },
      session: {
        create: {
          before: async (session) => ({ data: { userAgent: session.userAgent?.slice(0, 300) } }),
        },
      },
    },
    user: {
      additionalFields: {
        // input: false -> nadie puede asignarse un rol al registrarse
        role: { type: 'string', defaultValue: 'PLAYER', input: false },
        riotId: { type: 'string', required: false, input: false },
      },
    },
    // Para compartir la sesión entre app.tudominio.cl y api.tudominio.cl:
    // advanced: { crossSubDomainCookies: { enabled: true, domain: 'tudominio.cl' } },
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type SessionUser = Auth['$Infer']['Session']['user'];

const instances = new WeakMap<Env, Auth>();

/** Una instancia por entorno, reutilizada entre peticiones. */
export function getAuth(env: Env): Auth {
  let auth = instances.get(env);
  if (!auth) {
    auth = createAuth(env);
    instances.set(env, auth);
  }
  return auth;
}
