/**
 * `plugin::auth-extras.can`: enforces the code-defined statements and roles
 * (`@cms/shared/auth-access`) on a route.
 *
 *   config: {
 *     policies: [{
 *       name: 'plugin::auth-extras.can',
 *       config: { resource: 'leadSubmission', action: 'read', uid: 'api::lead-submission.lead-submission' },
 *     }],
 *   }
 *
 * - `any` scope (`read`, `read:any` granted): allowed.
 * - `own` scope (`read:own` granted): a route with `:id` must target a
 *   document whose `ownerField` is the user (else 403); a list route only
 *   returns the user's documents (document-service middleware adds the
 *   filter); `assignOwner` sets the owner on create.
 * - `check`: an extra state check, e.g. "approve only pending submissions".
 */
import { scopeOf, type Scope } from '@cms/shared/auth-access';
import { errors } from '@strapi/utils';

import { getConfig } from '../utils';

export interface CanPolicyConfig {
  resource: string;
  action: string;
  /** Content type the route serves; required for `:own` grants. */
  uid?: string;
  /** Relation to the users-permissions user. Default `owner`. */
  ownerField?: string;
  /** On create with `own` scope (or any scope), set `ownerField` to the user. */
  assignOwner?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  check?: (args: { ctx: any; user: any; scope: Scope; strapi: any }) => boolean | Promise<boolean>;
}

/** Request state the document-service middleware reads (see register). */
export interface OwnershipState {
  uid: string;
  ownerField: string;
  userId: number;
  filter: boolean;
  assignOwner: boolean;
}

export const OWNERSHIP_STATE = 'authExtrasOwnership';

const deny = (config: CanPolicyConfig) =>
  new errors.PolicyError('You are not allowed to perform this action', {
    policy: 'can',
    resource: config.resource,
    action: config.action,
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async (policyContext: any, config: CanPolicyConfig, { strapi }: { strapi: any }) => {
  const access = getConfig().accessControl;
  if (!access) {
    throw new Error('plugin::auth-extras.can is used but access control is off (FEATURES.auth.accessControl)');
  }
  const user = policyContext.state.user;
  if (!user) throw new errors.UnauthorizedError('Missing authentication');

  const roleType: string | undefined = user.role?.type;
  const roleStatements = roleType ? access.roles[roleType] : undefined;
  const scope = scopeOf(roleStatements, config.resource, config.action);
  if (!scope) throw deny(config);

  const ownerField = config.ownerField ?? 'owner';
  if (scope === 'own' || config.assignOwner) {
    if (!config.uid) throw new Error(`plugin::auth-extras.can: "${config.resource}.${config.action}" needs \`uid\` for ownership`);
    const documentId = policyContext.params?.id ?? policyContext.params?.documentId;

    if (scope === 'own' && documentId) {
      const doc = await strapi.db.query(config.uid).findOne({
        where: { documentId },
        populate: { [ownerField]: { select: ['id'] } },
      });
      // No document: let the controller answer 404.
      if (doc && doc[ownerField]?.id !== user.id) throw deny(config);
    }

    const state: OwnershipState = {
      uid: config.uid,
      ownerField,
      userId: user.id,
      filter: scope === 'own',
      assignOwner: !!config.assignOwner,
    };
    policyContext.state[OWNERSHIP_STATE] = state;
  }

  if (config.check && !(await config.check({ ctx: policyContext, user, scope, strapi }))) throw deny(config);
  return true;
};
