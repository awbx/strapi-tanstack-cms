/**
 * The newsletter's fixed words (forms, confirm and unsubscribe pages) in the
 * site's languages; English for any other locale. Editors set the section's
 * and footer's own title, text and labels in Strapi.
 */
const en = {
  emailLabel: 'Email address',
  emailPlaceholder: 'you@company.com',
  subscribe: 'Subscribe',
  subscribing: 'Subscribing…',
  consent: 'We email you to confirm. Unsubscribe at any time, in one click.',
  success: 'Almost there: check your inbox and click the link to confirm your subscription.',
  error: 'Something went wrong and you were not subscribed. Please try again in a moment.',
  confirmed: {
    title: 'You are subscribed',
    text: 'Thank you for confirming. Our next newsletter will reach your inbox.',
  },
  unsubscribe: {
    title: 'Unsubscribe from the newsletter?',
    text: 'You will stop receiving our newsletter at this address.',
    button: 'Unsubscribe',
    working: 'Unsubscribing…',
    missing: 'This page needs the link from one of our emails.',
  },
  unsubscribed: {
    title: 'You are unsubscribed',
    text: 'You will not receive our newsletter any more. Changed your mind? You can sign up again at any time.',
  },
  failed: {
    title: 'This link does not work',
    expired: 'This confirmation link has expired. Sign up again and we will send you a new one.',
    invalid: 'This link is not valid any more. Sign up again, or use the link from our latest email.',
  },
  home: 'Back to the home page',
}

type Copy = typeof en

const fr: Copy = {
  emailLabel: 'Adresse e-mail',
  emailPlaceholder: 'vous@entreprise.com',
  subscribe: "S'inscrire",
  subscribing: 'Inscription…',
  consent: 'Nous vous envoyons un e-mail de confirmation. Désabonnement à tout moment, en un clic.',
  success: 'Presque fini : ouvrez l’e-mail que nous venons d’envoyer et cliquez sur le lien pour confirmer votre inscription.',
  error: "Une erreur s'est produite et vous n'êtes pas inscrit. Réessayez dans un instant.",
  confirmed: {
    title: 'Vous êtes inscrit',
    text: 'Merci de votre confirmation. Notre prochaine newsletter arrivera dans votre boîte de réception.',
  },
  unsubscribe: {
    title: 'Se désabonner de la newsletter ?',
    text: 'Vous ne recevrez plus notre newsletter à cette adresse.',
    button: 'Se désabonner',
    working: 'Désabonnement…',
    missing: 'Cette page a besoin du lien de l’un de nos e-mails.',
  },
  unsubscribed: {
    title: 'Vous êtes désabonné',
    text: 'Vous ne recevrez plus notre newsletter. Vous avez changé d’avis ? Vous pouvez vous réinscrire à tout moment.',
  },
  failed: {
    title: 'Ce lien ne fonctionne pas',
    expired: 'Ce lien de confirmation a expiré. Inscrivez-vous de nouveau et nous vous en enverrons un autre.',
    invalid: 'Ce lien n’est plus valide. Inscrivez-vous de nouveau, ou utilisez le lien de notre dernier e-mail.',
  },
  home: "Retour à l'accueil",
}

const COPY: Record<string, Copy> = { en, fr }

export function newsletterCopy(locale: string | undefined): Copy {
  return COPY[(locale ?? 'en').slice(0, 2)] ?? en
}
