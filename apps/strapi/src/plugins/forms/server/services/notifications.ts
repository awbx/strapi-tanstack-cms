/**
 * After a submission is stored (never in its way): the staff emails (routes
 * whose condition holds), the submitter's confirmation in the language they
 * used, and the webhook deliveries (queued: ./webhooks.ts). What was done is
 * kept on the submission (`notified`).
 *
 * - Staff emails (answers, admin link) only go to admin users who may read
 *   this form's submissions now (a role or restriction may have changed
 *   since the form was saved), never to an address a visitor typed.
 * - Confirmations: only with Turnstile (unless lifted:
 *   FORMS_CONFIRMATION_WITHOUT_CAPTCHA), at most one per address and form
 *   per hour (`limited`), free text left out unless the editor opted in.
 * - Webhooks get the answers without password answers.
 */
import { resolveForm, translate, type ResolvedForm } from '@cms/forms';

import { SUBMISSION_UID } from '../../shared/constants';
import { confirmationEmail, maskPasswords, staffEmail, staffRecipients, submitterEmail, type FormRow } from '../rules';
import { errorText } from '../../../../utils/redact';
import { contactSettings, getService, settings, type Strapi } from '../utils';
import type { FileRow } from './files';

export interface StoredSubmission {
  id: number;
  documentId: string;
  createdAt: string | Date;
  answers: Record<string, unknown>;
  sourcePage: string | null;
  files: FileRow[];
}

export default ({ strapi }: { strapi: Strapi }) => {
  async function send(message: Record<string, unknown>): Promise<'sent' | 'failed'> {
    try {
      await strapi.plugin('email').service('email').send(message);
      return 'sent';
    } catch (error) {
      strapi.log.error(`[forms] email failed: ${errorText(error)}`);
      return 'failed';
    }
  }

  return {
    async afterSubmit(form: FormRow, resolved: ResolvedForm, submission: StoredSubmission) {
      const notified: Record<string, string> = {};
      const config = settings();
      // Staff read it in the form's default language.
      const definition = resolved.locale === resolved.defaultLocale || !form.notifications?.staff?.length ? null : await getService('forms').published(form);
      const staffForm = definition ? resolveForm(definition, resolved.defaultLocale) : resolved;
      const routed = staffRecipients(form.notifications, submission.answers, staffForm);
      const readers = routed.length ? new Set((await getService('forms').readers(form)).map((user: { email: string }) => user.email.toLowerCase())) : new Set<string>();
      const recipients = routed.filter((address) => readers.has(address));
      if (recipients.length < routed.length) {
        strapi.log.warn(`[forms] form ${form.id}: ${routed.length - recipients.length} staff address(es) skipped (not an admin user who may read this form)`);
      }
      if (recipients.length) {
        const adminUrl = config.publicUrl ? `${config.publicUrl}/admin/plugins/forms/forms/${form.id}/submissions/${submission.documentId}` : undefined;
        const replyTo = submitterEmail(resolved, submission.answers, form.duplicateField);
        notified.staff = await send({
          to: recipients.join(', '),
          ...(replyTo && { replyTo }),
          ...staffEmail({ formName: form.name, form: staffForm, answers: submission.answers, submissionId: submission.documentId, adminUrl, sourcePage: submission.sourcePage }),
        });
      }
      const confirmation = form.notifications?.confirmation;
      if (confirmation?.enabled) {
        const to = submitterEmail(resolved, submission.answers, confirmation.emailField);
        if (to && config.confirmations.requireCaptcha && !contactSettings().turnstileSecret) {
          notified.confirmation = 'skipped';
        } else if (to) {
          const throttle = getService('throttle');
          if (!(await throttle.take(throttle.key('confirm', form.id, to), config.confirmations.perAddressSeconds))) {
            notified.confirmation = 'limited';
          } else {
            const title = translate(form.title ?? form.name, resolved.locale, resolved.defaultLocale) || form.name;
            notified.confirmation = await send({ to, ...confirmationEmail(confirmation, { form: resolved, title, answers: submission.answers }) });
          }
        }
      }
      const queued = await getService('webhooks').enqueue(form, { ...submission, answers: maskPasswords(resolved, submission.answers) });
      if (queued) notified.webhooks = `${queued} queued`;
      if (Object.keys(notified).length) {
        await strapi.db.query(SUBMISSION_UID).update({ where: { id: submission.id }, data: { notified } });
      }
      return notified;
    },
  };
};
