import * as React from 'react';

import { Page } from '@strapi/strapi/admin';
import { Route, Routes } from 'react-router-dom';

// Each screen is its own chunk: opening the list does not load the builder (dnd, preview, editors).
const FormsPage = React.lazy(() => import('./FormsPage').then((module) => ({ default: module.FormsPage })));
const BuilderPage = React.lazy(() => import('../builder/BuilderPage').then((module) => ({ default: module.BuilderPage })));
const SubmissionsPage = React.lazy(() => import('./SubmissionsPage').then((module) => ({ default: module.SubmissionsPage })));

/** `forms/:id/submissions/:submissionId` is linked from the staff notification emails: keep it. */
const App = () => (
  <React.Suspense fallback={<Page.Loading />}>
    <Routes>
      <Route index element={<FormsPage />} />
      <Route path="forms/:id" element={<BuilderPage />} />
      <Route path="forms/:id/submissions" element={<SubmissionsPage />} />
      <Route path="forms/:id/submissions/:submissionId" element={<SubmissionsPage />} />
      <Route path="*" element={<Page.Error />} />
    </Routes>
  </React.Suspense>
);

export default App;
