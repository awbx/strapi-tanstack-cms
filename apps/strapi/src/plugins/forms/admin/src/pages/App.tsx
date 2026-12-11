import { Page } from '@strapi/strapi/admin';
import { Route, Routes } from 'react-router-dom';

import { FormEditPage } from './FormEditPage';
import { FormsPage } from './FormsPage';
import { SubmissionsPage } from './SubmissionsPage';

const App = () => (
  <Routes>
    <Route index element={<FormsPage />} />
    <Route path="forms/:id" element={<FormEditPage />} />
    <Route path="forms/:id/submissions" element={<SubmissionsPage />} />
    <Route path="forms/:id/submissions/:submissionId" element={<SubmissionsPage />} />
    <Route path="*" element={<Page.Error />} />
  </Routes>
);

export default App;
