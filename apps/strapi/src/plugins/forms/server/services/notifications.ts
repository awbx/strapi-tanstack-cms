/**
 * After a submission is stored (never in its way): the staff emails (routes
 * whose condition holds), the submitter's confirmation in the language they
 * used, and the webhook deliveries (queued: ./webhooks.ts). What was done is
 * kept on the submission (`notified`).
 */
import { resolveForm, translate, type ResolvedForm } from '@cms/forms';

import { SUBMISSION_UID } from '../../shared/constants';
import { confirmationEmail, staffEmail, staffRecipients, submitterEmail, type FormRow } from '../rules';
import { errorText } from '../../../../utils/redact';
import { getService, settings, type Strapi } from '../utils';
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
      const recipients = staffRecipients(form.notifications, submission.answers, resolved);
      if (recipients.length) {
        const adminUrl = config.publicUrl ? `${config.publicUrl}/admin/plugins/forms/forms/${form.id}/submissions/${submission.documentId}` : undefined;
        // Staff read it in the form's default language.
        const definition = resolved.locale === resolved.defaultLocale ? null : await getService('forms').published(form);
        const staffForm = definition ? resolveForm(definition, resolved.defaultLocale) : resolved;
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
        if (to) {
          const title = translate(form.title ?? form.name, resolved.locale, resolved.defaultLocale) || form.name;
          notified.confirmation = await send({ to, ...confirmationEmail(confirmation, { form: resolved, title, answers: submission.answers }) });
        }
      }
      const queued = await getService('webhooks').enqueue(form, submission);
      if (queued) notified.webhooks = `${queued} queued`;
      if (Object.keys(notified).length) {
        await strapi.db.query(SUBMISSION_UID).update({ where: { id: submission.id }, data: { notified } });
      }
      return notified;
    },
  };
};
