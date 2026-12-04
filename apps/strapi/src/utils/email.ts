/**
 * Outgoing email (magic links, password resets, email confirmation) through
 * SMTP with @strapi/provider-email-nodemailer. Mailpit in docker compose
 * (`--profile dev`) catches everything in development. Without SMTP_HOST
 * Strapi keeps its default sendmail provider, and auth-extras refuses to
 * start magic links.
 */
type Env = Record<string, string | undefined>;

export function emailConfig(env: Env) {
  const host = env.SMTP_HOST;
  if (!host) return undefined;
  const from = env.EMAIL_FROM;
  if (!from) throw new Error('SMTP_HOST is set but EMAIL_FROM is not');
  const port = Number(env.SMTP_PORT || 587);
  return {
    config: {
      provider: 'nodemailer',
      providerOptions: {
        host,
        port,
        // Implicit TLS (465); otherwise STARTTLS when the server offers it.
        secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465,
        ...(env.SMTP_USERNAME && { auth: { user: env.SMTP_USERNAME, pass: env.SMTP_PASSWORD } }),
      },
      settings: {
        defaultFrom: from,
        defaultReplyTo: env.EMAIL_REPLY_TO || from,
      },
    },
  };
}
