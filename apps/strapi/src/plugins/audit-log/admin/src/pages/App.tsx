import { Page } from '@strapi/strapi/admin';
import { Route, Routes } from 'react-router-dom';

import { READ_ACTION } from '../../../shared/types';
import { AuditLogPage } from './AuditLogPage';

const App = () => (
  <Page.Protect permissions={[{ action: READ_ACTION, subject: null }]}>
    <Routes>
      <Route index element={<AuditLogPage />} />
      <Route path="*" element={<Page.Error />} />
    </Routes>
  </Page.Protect>
);

export default App;
