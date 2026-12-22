// Removed: previous hard-coded IDs were verified as CEO AI Thailand products,
// not Business 24 Steps. New Checkout and Webhook resolve a separate, reviewed
// server catalog via catalog-fence.ts, never a client-provided price.
export { readCatalog, priceMatches, productMatches, verifyCatalog, PROJECT_MARKER } from './catalog-fence'
export type { PaidPlan, Catalog } from './catalog-fence'
