import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import { Modules } from '@medusajs/framework/utils'


/**
 * GET /store/astralink/health
 *
 * Lightweight readiness endpoint for Google Cloud Run and integration diagnostics.
 * Queries Medusa modules read-only to report database, India/INR region, and separate
 * Publishing Services / Bookstore sales channel readiness without exposing secrets.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {


  let databaseReachable = false
  let indiaRegionConfigured = false
  let publishingChannelConfigured = false
  let bookstoreChannelConfigured = false
  let stockLocationConfigured = false

  try {
    const regionModule = req.scope.resolve(Modules.REGION)
    const salesChannelModule = req.scope.resolve(Modules.SALES_CHANNEL)
    const stockLocationModule = req.scope.resolve(Modules.STOCK_LOCATION)

    const [regions, channels, locations] = await Promise.all([
      regionModule.listRegions({}, { take: 20 }),
      salesChannelModule.listSalesChannels({}, { take: 20 }),
      stockLocationModule.listStockLocations({}, { take: 10 }),
    ])

    databaseReachable = true
    indiaRegionConfigured = regions.some(
      (r) =>
        (r.currency_code || '').toLowerCase() === 'inr' ||
        (r.name || '').toLowerCase().includes('india'),
    )
    publishingChannelConfigured = channels.some((c) =>
      (c.name || '').toLowerCase().includes('publishing'),
    )
    bookstoreChannelConfigured = channels.some((c) =>
      (c.name || '').toLowerCase().includes('bookstore'),
    )
    stockLocationConfigured = locations.length > 0
  } catch {
    databaseReachable = false
  }

  const ready =
    databaseReachable &&
    indiaRegionConfigured &&
    publishingChannelConfigured &&
    bookstoreChannelConfigured

  res.status(databaseReachable ? 200 : 503).json({
    service: 'Astralink-Commerce',
    status: ready ? 'ok' : databaseReachable ? 'degraded' : 'unavailable',
    environment: process.env.NODE_ENV || 'development',
    currency: 'INR',
    region: 'India',
    readiness: {
      databaseReachable,
      indiaRegionConfigured,
      publishingChannelConfigured,
      bookstoreChannelConfigured,
      stockLocationConfigured,
      customerRegistryConfigured: Boolean(
        (process.env.ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID || '').trim(),
      ),
      internalTransportConfigured: /^[A-Za-z0-9_-]{32,128}$/.test(
        (process.env.ASTRALINK_COMMERCE_INTERNAL_TOKEN || '').trim(),
      ),
    },
    integrations: {
      firebaseAuth: Boolean(process.env.FIREBASE_PROJECT_ID),
      redisEnabled: Boolean(process.env.REDIS_URL),
      zohoPaymentsConfigured: false,
      zohoPaymentsMode: 'paused',
      zohoBooksConfigured: false,
    },
    timestamp: new Date().toISOString(),
  })
}
