/**
 * Four example forms, in English and French, built with the same helpers
 * the visual builder uses (@cms/forms). Pure (no relative imports): their
 * definitions and sample answers are checked in examples.test.ts; ./seed.ts
 * saves them.
 *
 * - event-registration: repeatable attendees, capacity (max submissions),
 *   confirmation email with piping.
 * - job-application: file uploads, consent, one application per email.
 * - satisfaction-survey: rating, NPS, matrix, ranking; "submit another".
 * - quote-request: four steps, conditions, skip logic, a calculated total,
 *   piping in the summary.
 */
import {
  addElement,
  addField,
  addStep,
  condition,
  createDefinition,
  setRequiredWhen,
  setRule,
  setStepNext,
  type AddFieldOptions,
  type DataFieldType,
  type ElementPath,
  type FormDefinition,
  type StructureType,
  type Translatable,
} from '@cms/forms';


/** Fluent wrapper over the pure builder helpers. */
class Draft {
  definition: FormDefinition = createDefinition({ locales: ['en', 'fr'] });
  paths = new Map<string, ElementPath>();

  field(type: DataFieldType, name: string, label: Translatable, options: Omit<AddFieldOptions, 'name' | 'label'> = {}) {
    const result = addField(this.definition, type, { name, label, ...options });
    this.definition = result.definition;
    if (result.elementPath) this.paths.set(result.path, result.elementPath);
    return result.elementPath!;
  }

  element(type: StructureType, text?: Translatable, options: { parent?: ElementPath; level?: number } = {}) {
    const result = addElement(this.definition, type, { text, ...options });
    this.definition = result.definition;
    return result.elementPath;
  }

  step(id: string, label: Translatable) {
    const result = addStep(this.definition, { id, label });
    this.definition = result.definition;
    return result.elementPath;
  }

  showWhen(path: string, when: ReturnType<typeof condition>) {
    this.definition = setRule(this.definition, this.paths.get(path)!, { effect: 'SHOW', condition: when });
  }

  requiredWhen(path: string, when: ReturnType<typeof condition>) {
    this.definition = setRequiredWhen(this.definition, this.paths.get(path)!, when);
  }
}

const t = (en: string, fr: string): Translatable => ({ en, fr });
const opt = (value: string, en: string, fr: string) => ({ value, label: t(en, fr) });
const CONTACT_EMAIL = 'forms@example.com';

function eventRegistration(): FormDefinition {
  const d = new Draft();
  d.element('heading', t('Your details', 'Vos coordonnées'));
  d.field('fullName', 'name', t('Your name', 'Votre nom'), { required: true });
  d.field('email', 'email', t('Email', 'E-mail'), { required: true, prefill: { profile: 'email' } });
  d.field('phone', 'phone', t('Phone', 'Téléphone'), { defaultCountry: 'FR' });
  d.field('radio', 'ticket', t('Ticket', 'Billet'), {
    required: true,
    options: [opt('standard', 'Standard (€40)', 'Standard (40 €)'), opt('student', 'Student (€15)', 'Étudiant (15 €)')],
  });
  const attendees = d.field('repeater', 'attendees', t('Other attendees', 'Autres participants'), { maxItems: 5, help: t('Up to five people coming with you.', 'Jusqu’à cinq personnes qui vous accompagnent.') });
  d.field('shortText', 'name', t('Name', 'Nom'), { parent: attendees, required: true });
  d.field('email', 'email', t('Email', 'E-mail'), { parent: attendees });
  d.field('select', 'diet', t('Dietary needs', 'Régime alimentaire'), {
    parent: attendees,
    options: [opt('none', 'None', 'Aucun'), opt('vegetarian', 'Vegetarian', 'Végétarien'), opt('vegan', 'Vegan', 'Végan'), opt('gluten-free', 'Gluten-free', 'Sans gluten')],
  });
  d.field('calculated', 'seats', t('Seats', 'Places'), { formula: '1 + count(attendees)' });
  d.field('consent', 'terms', t('I agree to the event terms.', 'J’accepte les conditions de l’événement.'), { required: true });
  return d.definition;
}

function jobApplication(): FormDefinition {
  const d = new Draft();
  d.field('fullName', 'name', t('Full name', 'Nom complet'), { required: true });
  d.field('email', 'email', t('Email', 'E-mail'), { required: true });
  d.field('phone', 'phone', t('Phone', 'Téléphone'), { required: true });
  d.field('select', 'position', t('Position', 'Poste'), {
    required: true,
    options: [opt('editor', 'Content editor', 'Rédacteur·rice'), opt('developer', 'Web developer', 'Développeur·se web'), opt('designer', 'Designer', 'Designer')],
  });
  d.field('file', 'cv', t('CV (PDF or Word)', 'CV (PDF ou Word)'), {
    required: true,
    accept: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    maxFileSize: 5 * 1024 * 1024,
  });
  d.field('url', 'portfolio', t('Portfolio link', 'Lien vers votre portfolio'));
  d.requiredWhen('portfolio', condition('position', 'equals', 'designer'));
  d.field('longText', 'motivation', t('Why this role?', 'Pourquoi ce poste ?'), { required: true, maxLength: 3000 });
  d.field('file', 'documents', t('Other documents', 'Autres documents'), { maxItems: 3, accept: ['application/pdf', 'image/jpeg', 'image/png'] });
  d.field('date', 'available', t('Available from', 'Disponible à partir du'));
  d.field('consent', 'privacy', t('I agree that my application is kept for 12 months.', 'J’accepte que ma candidature soit conservée 12 mois.'), { required: true });
  return d.definition;
}

function satisfactionSurvey(): FormDefinition {
  const d = new Draft();
  d.field('rating', 'overall', t('Overall, how satisfied are you?', 'Dans l’ensemble, êtes-vous satisfait·e ?'), { required: true });
  d.field('scale', 'nps', t('How likely are you to recommend us?', 'Recommanderiez-vous nos services ?'), { nps: true, required: true });
  d.field('matrix', 'aspects', t('Rate each aspect', 'Notez chaque aspect'), {
    rows: [opt('speed', 'Speed', 'Rapidité'), opt('quality', 'Quality', 'Qualité'), opt('support', 'Support', 'Assistance')],
    columns: [opt('1', 'Poor', 'Mauvais'), opt('2', 'Fair', 'Moyen'), opt('3', 'Good', 'Bon'), opt('4', 'Excellent', 'Excellent')],
  });
  d.field('ranking', 'priorities', t('Rank what matters most', 'Classez par ordre d’importance'), {
    options: [opt('price', 'Price', 'Prix'), opt('quality', 'Quality', 'Qualité'), opt('speed', 'Speed', 'Rapidité'), opt('service', 'Service', 'Service')],
  });
  d.field('longText', 'improve', t('What should we improve?', 'Que devrions-nous améliorer ?'));
  d.showWhen('improve', condition('overall', 'lessThan', 4));
  d.field('yesNo', 'contactMe', t('May we contact you about your answers?', 'Pouvons-nous vous recontacter ?'));
  d.field('email', 'email', t('Email', 'E-mail'));
  d.showWhen('email', condition('contactMe', 'isTrue'));
  d.requiredWhen('email', condition('contactMe', 'isTrue'));
  return d.definition;
}

function quoteRequest(): FormDefinition {
  const d = new Draft();
  d.step('contact', t('You', 'Vous'));
  d.field('shortText', 'company', t('Company', 'Entreprise'), { required: true });
  d.field('fullName', 'name', t('Your name', 'Votre nom'), { required: true });
  d.field('email', 'email', t('Email', 'E-mail'), { required: true });
  d.step('needs', t('Your project', 'Votre projet'));
  d.field('radio', 'service', t('What do you need?', 'De quoi avez-vous besoin ?'), {
    required: true,
    options: [opt('web', 'A website', 'Un site web'), opt('app', 'A mobile app', 'Une application mobile'), opt('consulting', 'Consulting', 'Du conseil')],
  });
  d.field('number', 'pages', t('Number of pages', 'Nombre de pages'), { integer: true, minimum: 1, maximum: 200 });
  d.showWhen('pages', condition('service', 'equals', 'web'));
  d.requiredWhen('pages', condition('service', 'equals', 'web'));
  d.field('number', 'screens', t('Number of screens', 'Nombre d’écrans'), { integer: true, minimum: 1, maximum: 100 });
  d.showWhen('screens', condition('service', 'equals', 'app'));
  d.requiredWhen('screens', condition('service', 'equals', 'app'));
  d.field('number', 'hours', t('Hours of consulting', 'Heures de conseil'), { integer: true, minimum: 1, maximum: 500 });
  d.showWhen('hours', condition('service', 'equals', 'consulting'));
  d.requiredWhen('hours', condition('service', 'equals', 'consulting'));
  d.field('yesNo', 'urgent', t('Is it urgent (under a month)?', 'Est-ce urgent (moins d’un mois) ?'));
  d.step('extras', t('Website extras', 'Options du site'));
  d.field('checkboxes', 'extras', t('Extras', 'Options'), {
    options: [opt('blog', 'Blog (+€600)', 'Blog (+600 €)'), opt('shop', 'Online shop (+€2,000)', 'Boutique en ligne (+2 000 €)'), opt('i18n', 'Second language (+€800)', 'Deuxième langue (+800 €)')],
  });
  d.step('summary', t('Summary', 'Récapitulatif'));
  d.field('calculated', 'estimate', t('Estimate (€)', 'Estimation (€)'), {
    formula:
      '(service == "web" ? pages * 350 + (contains(extras, "blog") ? 600 : 0) + (contains(extras, "shop") ? 2000 : 0) + (contains(extras, "i18n") ? 800 : 0) : service == "app" ? screens * 900 : hours * 120) * (urgent ? 1.25 : 1)',
    display: 'currency',
    currency: 'EUR',
  });
  // The estimate is piped formatted as currency (€2,000.00): no symbol around it.
  d.element('paragraph', t('{{name}}, here is our first estimate for {{company}}: {{estimate}}. We will confirm it by email.', '{{name}}, voici notre première estimation pour {{company}} : {{estimate}}. Nous vous la confirmerons par e-mail.'));
  d.field('longText', 'notes', t('Anything else?', 'Autre chose ?'));
  // Only websites have extras: the others go straight to the summary.
  d.definition = setStepNext(d.definition, 1, [{ when: condition('service', 'notEquals', 'web'), goto: 'summary' }]);
  return d.definition;
}

export const EXAMPLE_FORMS = [
  {
    slug: 'event-registration',
    name: 'Event registration (example)',
    title: t('Register for the open day', 'Inscription à la journée portes ouvertes'),
    description: t('Book your place and tell us who comes with you.', 'Réservez votre place et dites-nous qui vous accompagne.'),
    maxSubmissions: 50,
    closedMessage: t('Registrations are closed: the event is full.', 'Les inscriptions sont closes : l’événement est complet.'),
    success: { type: 'message', message: t('Thank you {{name.first}}! {{seats}} seat(s) booked.', 'Merci {{name.first}} ! {{seats}} place(s) réservée(s).') },
    notifications: { staff: [{ to: [CONTACT_EMAIL] }], confirmation: { enabled: true, includeAnswers: true } },
    duplicates: 'email',
    definition: eventRegistration,
  },
  {
    slug: 'job-application',
    name: 'Job application (example)',
    title: t('Apply', 'Postuler'),
    description: t('Send us your application.', 'Envoyez-nous votre candidature.'),
    success: { type: 'message', message: t('Thank you, we will get back to you within two weeks.', 'Merci, nous vous répondrons sous deux semaines.') },
    notifications: { staff: [{ to: [CONTACT_EMAIL] }], confirmation: { enabled: true } },
    duplicates: 'email',
    retentionDays: 365,
    definition: jobApplication,
  },
  {
    slug: 'satisfaction-survey',
    name: 'Satisfaction survey (example)',
    title: t('How did we do?', 'Votre avis compte'),
    description: t('Two minutes to help us improve.', 'Deux minutes pour nous aider à progresser.'),
    success: { type: 'another', message: t('Thank you for your feedback!', 'Merci pour votre retour !') },
    notifications: { staff: [{ to: [CONTACT_EMAIL], when: condition('overall', 'lessThan', 3) }] },
    duplicates: 'none',
    definition: satisfactionSurvey,
  },
  {
    slug: 'quote-request',
    name: 'Quote request (example)',
    title: t('Request a quote', 'Demander un devis'),
    description: t('Four short steps and you get a first estimate.', 'Quatre étapes rapides pour une première estimation.'),
    success: { type: 'message', message: t('Thank you {{name.first}}, we will send the detailed quote to {{email}}.', 'Merci {{name.first}}, nous enverrons le devis détaillé à {{email}}.') },
    notifications: { staff: [{ to: [CONTACT_EMAIL] }], confirmation: { enabled: true, includeAnswers: true } },
    duplicates: 'none',
    definition: quoteRequest,
  },
] as const;

