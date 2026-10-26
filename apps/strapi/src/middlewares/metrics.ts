import { createMetrics } from '../utils/metrics';

// global::metrics (config/middlewares.ts): one registry for the process.
const metrics = createMetrics();

export default () => metrics;
