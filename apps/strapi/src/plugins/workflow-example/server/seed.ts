/**
 * Reference data, written once: 2 sites, 5 locations, 6 equipment items. Only
 * when the plugin is on (it is not loaded otherwise) and each table is empty,
 * so editors' changes are never overwritten.
 */
import { EQUIPMENT_UID, LOCATION_UID, SITE_UID } from './content-types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

const SITES = [
  {
    name: 'Headquarters',
    address: '1 Main Street',
    locations: [
      { name: 'Atlas meeting room', kind: 'room', capacity: 8 },
      { name: 'Board room', kind: 'room', capacity: 16 },
      { name: 'Auditorium', kind: 'venue', capacity: 120 },
    ],
  },
  {
    name: 'Riverside campus',
    address: '42 River Road',
    locations: [
      { name: 'Workshop', kind: 'venue', capacity: 40 },
      { name: 'Equipment store', kind: 'storage', capacity: null },
    ],
  },
];

const EQUIPMENT = [
  { name: 'Laptop', sku: 'EQ-LAPTOP', stock: 10 },
  { name: 'Projector', sku: 'EQ-PROJ', stock: 3 },
  { name: 'Video conference kit', sku: 'EQ-VC', stock: 2 },
  { name: 'Wireless microphone', sku: 'EQ-MIC', stock: 6 },
  { name: 'Folding chair', sku: 'EQ-CHAIR', stock: 50 },
  { name: 'Whiteboard', sku: 'EQ-BOARD', stock: 4 },
];

export async function seed(strapi: Strapi) {
  if ((await strapi.db.query(SITE_UID).count()) === 0 && (await strapi.db.query(LOCATION_UID).count()) === 0) {
    for (const { locations, ...site } of SITES) {
      const created = await strapi.documents(SITE_UID).create({ data: site });
      for (const location of locations) {
        await strapi.documents(LOCATION_UID).create({ data: { ...location, site: created.documentId } });
      }
    }
    strapi.log.info('[workflow-example] seeded sites and locations');
  }
  if ((await strapi.db.query(EQUIPMENT_UID).count()) === 0) {
    for (const item of EQUIPMENT) await strapi.documents(EQUIPMENT_UID).create({ data: item });
    strapi.log.info('[workflow-example] seeded equipment');
  }
}
