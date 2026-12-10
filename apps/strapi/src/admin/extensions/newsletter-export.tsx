/**
 * "Export CSV" on the Newsletter subscriber list (Content Manager): every
 * subscriber, their status, consent and sync state, from
 * GET /admin/newsletter-subscribers/export.csv (src/utils/newsletter/bootstrap.ts).
 */
import { Button } from '@strapi/design-system';
import { Download } from '@strapi/icons';
import { useFetchClient, useNotification } from '@strapi/strapi/admin';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';

const UID = 'api::newsletter-subscriber.newsletter-subscriber';

export function NewsletterExport() {
  const { pathname } = useLocation();
  const { get } = useFetchClient();
  const { toggleNotification } = useNotification();
  const [busy, setBusy] = useState(false);
  if (!pathname.includes(`/collection-types/${UID}`)) return null;

  async function download() {
    setBusy(true);
    try {
      const { data } = await get<string>('/admin/newsletter-subscribers/export.csv', { responseType: 'text' });
      const url = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `newsletter-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toggleNotification({ type: 'danger', message: 'The export failed. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="secondary" startIcon={<Download />} loading={busy} onClick={() => void download()}>
      Export CSV
    </Button>
  );
}
