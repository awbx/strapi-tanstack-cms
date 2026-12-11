import bootstrap from './bootstrap';
import contentTypes from './content-types';
import auth from './controllers/auth';
import can from './policies/can';
import register from './register';
import routes from './routes';
import accounts from './services/accounts';
import oauth from './services/oauth';
import oidc from './services/oidc';
import privacy from './services/privacy';
import profile from './services/profile';
import session from './services/session';
import verification from './services/verification';

export default {
  register,
  bootstrap,
  config: {
    // `strapiAuth()` (../builder) builds the real config in config/plugins.ts.
    default: {},
    validator() {},
  },
  contentTypes,
  controllers: { auth },
  services: { accounts, oauth, oidc, privacy, profile, session, verification },
  policies: { can },
  routes,
};
