import { Page } from '@strapi/strapi/admin';
import { Route, Routes } from 'react-router-dom';

import { BuilderPage } from '../builder/BuilderPage';
import { FormsPage } from './FormsPage';
import { SubmissionsPage } from './SubmissionsPage';

/** `forms/:id/submissions/:submissionId` is linked from the staff notification emails: keep it. */
const App = () => (
  <Routes>
    <Route index element={<FormsPage />} />
    <Route path="forms/:id" element={<BuilderPage />} />
    <Route path="forms/:id/submissions" element={<SubmissionsPage />} />
    <Route path="forms/:id/submissions/:submissionId" element={<SubmissionsPage />} />
    <Route path="*" element={<Page.Error />} />
  </Routes>
);

export default App;
