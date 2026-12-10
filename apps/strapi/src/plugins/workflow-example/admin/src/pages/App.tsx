import { Page } from '@strapi/strapi/admin';
import { Route, Routes } from 'react-router-dom';

import { READ } from '../constants';
import { RequestPage } from './RequestPage';
import { RequestsPage } from './RequestsPage';

const App = () => (
  <Page.Protect permissions={[{ action: READ, subject: null }]}>
    <Routes>
      <Route index element={<RequestsPage />} />
      <Route path=":documentId" element={<RequestPage />} />
      <Route path="*" element={<Page.Error />} />
    </Routes>
  </Page.Protect>
);

export default App;
