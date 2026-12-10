/**
 * The plugin's component, registered from code in `register()` (before the
 * database schema is built) instead of a file under src/components, so it
 * lives and goes with the plugin. Same shape Strapi's component loader builds.
 */
import { EQUIPMENT_UID, ITEM_COMPONENT_UID } from './content-types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

/** A line of an equipment request: a relation inside a repeatable component. */
const requestItem = {
  collectionName: 'components_workflow_example_request_items',
  info: { displayName: 'Request item', icon: 'shoppingCart' },
  options: {},
  attributes: {
    equipment: { type: 'relation', relation: 'oneToOne', target: EQUIPMENT_UID },
    quantity: { type: 'integer', required: true, min: 1, max: 50 },
    note: { type: 'string', maxLength: 200 },
  },
};

export function registerComponents(strapi: Strapi) {
  const [category, modelName] = ITEM_COMPONENT_UID.split('.');
  if (strapi.get('components').get(ITEM_COMPONENT_UID)) return;
  const schema = JSON.parse(JSON.stringify(requestItem));
  strapi.get('components').set(ITEM_COMPONENT_UID, {
    ...schema,
    __schema__: JSON.parse(JSON.stringify(requestItem)),
    uid: ITEM_COMPONENT_UID,
    category,
    modelType: 'component',
    modelName,
    globalId: 'ComponentWorkflowExampleRequestItem',
  });
}
