/**
 * "Used on" panel in a shared section's edit view: the pages that place it
 * in the locale being edited, each a link to its edit view, from
 * GET /admin/shared-sections/:documentId/usage (src/utils/shared-sections.ts).
 * Publishing the shared section changes all of them.
 */
import { Flex, Typography } from '@strapi/design-system';
import { useFetchClient, useQueryParams } from '@strapi/strapi/admin';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const UID = 'api::shared-section.shared-section';

interface Usage {
  uid: string;
  documentId: string;
  locale: string | null;
  title: string | null;
}

function UsageList({ documentId, locale }: { documentId: string; locale: string | null }) {
  const { get } = useFetchClient();
  const [usage, setUsage] = useState<Usage[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    const query = locale ? `?locale=${encodeURIComponent(locale)}` : '';
    get<{ data: Usage[] }>(`/admin/shared-sections/${encodeURIComponent(documentId)}/usage${query}`)
      .then((res) => live && setUsage(res.data.data))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [get, documentId, locale]);

  if (failed) return <Typography variant="pi" textColor="danger600">Could not load where this section is used.</Typography>;
  if (!usage) return <Typography variant="pi" textColor="neutral600">Loading…</Typography>;
  const count = usage.length;
  return (
    <Flex direction="column" alignItems="stretch" gap={2} width="100%">
      <Typography variant="omega" fontWeight="semiBold">
        {count === 0 ? 'Not used on any page' : `Used on ${count} page${count === 1 ? '' : 's'}`}
        {locale ? ` (${locale})` : ''}
      </Typography>
      {usage.map((ref) => (
        <Typography key={`${ref.uid}:${ref.documentId}:${ref.locale}`} variant="pi">
          {ref.title === null ? (
            'A page you cannot open'
          ) : (
            <Link to={`/content-manager/collection-types/${ref.uid}/${ref.documentId}${ref.locale ? `?plugins[i18n][locale]=${ref.locale}` : ''}`}>{ref.title}</Link>
          )}
        </Typography>
      ))}
      {count > 0 && (
        <Typography variant="pi" textColor="neutral600">
          Publishing this section changes every page listed.
        </Typography>
      )}
    </Flex>
  );
}

/** The edit view's context (Strapi's EditViewContext). */
interface PanelProps {
  model: string;
  documentId?: string;
  document?: { locale?: string | null };
}

export const SharedSectionUsagePanel = ({ model, documentId, document }: PanelProps) => {
  const [{ query }] = useQueryParams<{ plugins?: { i18n?: { locale?: string } } }>();
  if (model !== UID) return null;
  const locale = document?.locale ?? query.plugins?.i18n?.locale ?? null;
  return {
    title: 'Used on',
    content: documentId ? (
      <UsageList key={`${documentId}:${locale}`} documentId={documentId} locale={locale} />
    ) : (
      <Typography variant="pi" textColor="neutral600">
        Save the section, then place it on pages with the “Shared section” block.
      </Typography>
    ),
  };
};
