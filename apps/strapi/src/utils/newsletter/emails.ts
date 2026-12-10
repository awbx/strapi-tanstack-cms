/**
 * The newsletter's emails (confirmation, welcome) in English and French, and
 * the links and headers they carry. Fixed words only: nothing a visitor typed
 * goes into them. Every one carries `List-Unsubscribe` (the site's one-click
 * endpoint) and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
 * (RFC 8058), so mail clients show their own unsubscribe button.
 *
 * Self-contained so it is unit-tested directly.
 */

export const EMAIL_LOCALES = ['en', 'fr'] as const;
export type EmailLocale = (typeof EMAIL_LOCALES)[number];

export const emailLocale = (locale: string | null | undefined): EmailLocale =>
  (EMAIL_LOCALES as readonly string[]).includes(String(locale).slice(0, 2)) ? (String(locale).slice(0, 2) as EmailLocale) : 'en';

export interface NewsletterLinks {
  /** The site's confirm page, with the token. */
  confirm?: string;
  /** The site's unsubscribe page (a confirm button), with the token. */
  unsubscribePage: string;
  /** The one-click endpoint for List-Unsubscribe (POST with List-Unsubscribe=One-Click). */
  unsubscribeOneClick: string;
}

/**
 * The site's links. `localePrefix` is `''` for the default locale and
 * `/fr` for the others, as the site's routes expect.
 */
export function newsletterLinks(
  clientUrl: string,
  localePrefix: string,
  tokens: { confirm?: string; unsubscribe: string },
): NewsletterLinks {
  const base = clientUrl.replace(/\/+$/, '');
  const q = (token: string) => `?token=${encodeURIComponent(token)}`;
  return {
    ...(tokens.confirm && { confirm: `${base}${localePrefix}/newsletter/confirm${q(tokens.confirm)}` }),
    unsubscribePage: `${base}${localePrefix}/newsletter/unsubscribe${q(tokens.unsubscribe)}`,
    unsubscribeOneClick: `${base}/api/newsletter/unsubscribe${q(tokens.unsubscribe)}`,
  };
}

/** The headers of every newsletter email (RFC 2369, RFC 8058). */
export function listUnsubscribeHeaders(oneClickUrl: string): Record<string, string> {
  return {
    'List-Unsubscribe': `<${oneClickUrl}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const COPY = {
  en: {
    confirm: {
      subject: 'Confirm your newsletter subscription',
      intro: 'Please confirm that you want to receive our newsletter at this address.',
      button: 'Confirm my subscription',
      expires: (hours: number) => `This link works for ${hours} hours.`,
      ignore: 'If you did not sign up, ignore this email: you will not be subscribed.',
    },
    welcome: {
      subject: 'Welcome to our newsletter',
      intro: 'Your subscription is confirmed. Thank you!',
      body: 'You will receive our news at this address.',
    },
    unsubscribe: 'Unsubscribe',
    unsubscribeLine: 'You can unsubscribe at any time:',
  },
  fr: {
    confirm: {
      subject: 'Confirmez votre inscription à la newsletter',
      intro: 'Merci de confirmer que vous souhaitez recevoir notre newsletter à cette adresse.',
      button: 'Confirmer mon inscription',
      expires: (hours: number) => `Ce lien est valable ${hours} heures.`,
      ignore: "Si vous ne vous êtes pas inscrit, ignorez cet e-mail : vous ne serez pas abonné.",
    },
    welcome: {
      subject: 'Bienvenue dans notre newsletter',
      intro: 'Votre inscription est confirmée. Merci !',
      body: 'Vous recevrez nos actualités à cette adresse.',
    },
    unsubscribe: 'Se désabonner',
    unsubscribeLine: 'Vous pouvez vous désabonner à tout moment :',
  },
} as const;

export interface Email {
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
}

const button = (href: string, label: string) =>
  `<p style="margin:24px 0"><a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#111827;color:#ffffff;text-decoration:none;font-weight:600">${escapeHtml(label)}</a></p>`;

const footer = (href: string, locale: EmailLocale) =>
  `<p style="margin-top:32px;font-size:12px;color:#6b7280">${escapeHtml(COPY[locale].unsubscribeLine)} <a href="${escapeHtml(href)}" style="color:#6b7280">${escapeHtml(COPY[locale].unsubscribe)}</a></p>`;

const wrap = (body: string) =>
  `<div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:16px;line-height:1.5;color:#111827;max-width:560px">${body}</div>`;

export function confirmationEmail(locale: string | null | undefined, links: NewsletterLinks, ttlSeconds: number): Email {
  const l = emailLocale(locale);
  const copy = COPY[l];
  const hours = Math.round(ttlSeconds / 3600);
  const text = [
    copy.confirm.intro,
    '',
    `${copy.confirm.button}: ${links.confirm}`,
    '',
    copy.confirm.expires(hours),
    copy.confirm.ignore,
    '',
    '--',
    `${copy.unsubscribeLine} ${links.unsubscribePage}`,
  ].join('\n');
  const html = wrap(
    [
      `<p>${escapeHtml(copy.confirm.intro)}</p>`,
      button(links.confirm ?? '', copy.confirm.button),
      `<p style="color:#4b5563">${escapeHtml(copy.confirm.expires(hours))}<br>${escapeHtml(copy.confirm.ignore)}</p>`,
      footer(links.unsubscribePage, l),
    ].join(''),
  );
  return { subject: copy.confirm.subject, text, html, headers: listUnsubscribeHeaders(links.unsubscribeOneClick) };
}

export function welcomeEmail(locale: string | null | undefined, links: NewsletterLinks): Email {
  const l = emailLocale(locale);
  const copy = COPY[l];
  const text = [copy.welcome.intro, '', copy.welcome.body, '', '--', `${copy.unsubscribeLine} ${links.unsubscribePage}`].join('\n');
  const html = wrap(
    [`<p>${escapeHtml(copy.welcome.intro)}</p>`, `<p>${escapeHtml(copy.welcome.body)}</p>`, footer(links.unsubscribePage, l)].join(''),
  );
  return { subject: copy.welcome.subject, text, html, headers: listUnsubscribeHeaders(links.unsubscribeOneClick) };
}
