/**
 * A form's submissions: the table (`forms/:id/submissions`, the Content
 * Manager's list view: search, filters, columns, bulk actions, exports,
 * statistics) and one submission (`forms/:id/submissions/:documentId`, the
 * staff emails' link; the edit view's layout). Each screen is its own
 * chunk, loaded when shown. Only for users who may read submissions; the
 * buttons inside follow the other rights (manage, export, delete).
 */
import * as React from 'react';

import { Page } from '@strapi/strapi/admin';
import { useParams } from 'react-router-dom';

import { ACTIONS } from '../../../shared/constants';

const ListView = React.lazy(() => import('../submissions/ListView'));
const Detail = React.lazy(() => import('../submissions/Detail'));

const READ = [{ action: ACTIONS.read, subject: null }];

export const SubmissionsPage = () => {
  const { submissionId } = useParams();
  return (
    <Page.Protect permissions={READ}>
      <React.Suspense fallback={<Page.Loading />}>{submissionId ? <Detail /> : <ListView />}</React.Suspense>
    </Page.Protect>
  );
};
