/**
 * Outgoing email (magic links, password resets, email confirmation) through
 * SMTP with @strapi/provider-email-nodemailer. Mailpit in docker compose
 * (`--profile dev`) catches everything in development. Without SMTP_HOST
 * Strapi keeps its default sendmail provider, and auth-extras refuses to
 * start magic links. On the platform (`email: true`) the project's smtp Secret
 * names the sender MAIL_FROM and the user SMTP_USER: both are read too.
 * Any server but a local catcher (localhost, mailpit) gets TLS 1.2 at least,
 * and STARTTLS is required on a non-implicit-TLS port (587).
 */
type Env = Record<string, string | undefined>;

/** Mail catchers on this machine or the compose network: no TLS. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'mailpit']);

export function emailConfig(env: Env) {
  const host = env.SMTP_HOST;
  if (!host) return undefined;
  const from = env.EMAIL_FROM || env.MAIL_FROM;
  if (!from) throw new Error('SMTP_HOST is set but EMAIL_FROM (or MAIL_FROM) is not');
  const user = env.SMTP_USERNAME || env.SMTP_USER;
  const port = Number(env.SMTP_PORT || 587);
  const secure = env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465;
  // A local catcher (Mailpit) speaks plain SMTP; any other server must use TLS 1.2+.
  const local = LOCAL_HOSTS.has(host.toLowerCase());
  return {
    config: {
      provider: 'nodemailer',
      providerOptions: {
        host,
        port,
        // Implicit TLS (465); otherwise STARTTLS, required (no silent
        // fallback to clear text when a server or a man in the middle does
        // not offer it).
        secure,
        ...(!local && !secure && { requireTLS: true }),
        ...(!local && { tls: { minVersion: 'TLSv1.2' } }),
        ...(user && { auth: { user, pass: env.SMTP_PASSWORD } }),
      },
      settings: {
        defaultFrom: from,
        defaultReplyTo: env.EMAIL_REPLY_TO || from,
      },
    },
  };
}
