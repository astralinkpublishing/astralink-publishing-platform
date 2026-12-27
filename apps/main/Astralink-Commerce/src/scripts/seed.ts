import type { ExecArgs } from '@medusajs/framework/types'
import { ContainerRegistrationKeys, Modules, ProductStatus } from '@medusajs/framework/utils'
import {
  createApiKeysWorkflow,
  createCollectionsWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  createPromotionsWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateStoresWorkflow,
} from '@medusajs/medusa/core-flows'
import {
  ASTRALINK_BOOKSTORE_TITLES,
  ASTRALINK_PUBLISHING_PLANS,
  CATEGORY_HANDLES,
  COLLECTION_HANDLES,
  DEFAULT_PROMOTIONS_SEED,
  INDIA_REGION_CONFIG,
  SALES_CHANNEL_NAMES,
  ZOHO_PAYMENT_PROVIDER_ID,
} from '../data/astralink-catalog'

export default async function seedAstralinkCommerce({ container }: ExecArgs): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const storeModuleService = container.resolve(Modules.STORE)
  const salesChannelModuleService = container.resolve(Modules.SALES_CHANNEL)
  const regionModuleService = container.resolve(Modules.REGION)
  const productModuleService = container.resolve(Modules.PRODUCT)
  const fulfillmentModuleService = container.resolve(Modules.FULFILLMENT)
  const stockLocationModuleService = container.resolve(Modules.STOCK_LOCATION)
  const apiKeyModuleService = container.resolve(Modules.API_KEY)
  const taxModuleService = container.resolve(Modules.TAX)
  const promotionModuleService = container.resolve(Modules.PROMOTION)

  logger.info('=== Seeding Astralink-Commerce (Medusa v2) ===')

  // 1. Configure Store Currencies (INR default)
  const [store] = await storeModuleService.listStores()
  if (!store) {
    throw new Error('Default Medusa store was not found. Run database migrations first.')
  }

  await updateStoresWorkflow(container).run({
    input: {
      selector: { id: store.id },
      update: {
        name: 'Astralink Publishing & Bookstore',
        supported_currencies: [
          {
            currency_code: INDIA_REGION_CONFIG.currency_code,
            is_default: true,
          },
        ],
      },
    },
  })

  // 2. Ensure Two Separate Sales Channels Exist
  const existingChannels = await salesChannelModuleService.listSalesChannels({})
  const ensureSalesChannel = async (name: string, description: string) => {
    const existing = existingChannels.find((sc) => sc.name === name)
    if (existing) return existing
    const { result } = await createSalesChannelsWorkflow(container).run({
      input: {
        salesChannelsData: [{ name, description }],
      },
    })
    return result[0]
  }

  const publishingChannel = await ensureSalesChannel(
    SALES_CHANNEL_NAMES.PUBLISHING_SERVICES,
    'Astralink Publishing Services — eBook & Paperback publishing packages (Elite & Infinity series)',
  )
  const bookstoreChannel = await ensureSalesChannel(
    SALES_CHANNEL_NAMES.BOOKSTORE,
    'Astralink Official Bookstore — Printed paperbacks (0% GST) and digital eBooks (18% GST)',
  )

  await updateStoresWorkflow(container).run({
    input: {
      selector: { id: store.id },
      update: {
        default_sales_channel_id: publishingChannel.id,
      },
    },
  })

  // 3. Ensure India Region (INR) with Verified Zoho Payments Provider
  const existingRegions = await regionModuleService.listRegions({ name: INDIA_REGION_CONFIG.name })
  let indiaRegion = existingRegions[0]
  if (!indiaRegion) {
    const { result } = await createRegionsWorkflow(container).run({
      input: {
        regions: [
          {
            name: INDIA_REGION_CONFIG.name,
            currency_code: INDIA_REGION_CONFIG.currency_code,
            countries: [...INDIA_REGION_CONFIG.countries],
            payment_providers: [ZOHO_PAYMENT_PROVIDER_ID],
            automatic_taxes: true,
          },
        ],
      },
    })
    indiaRegion = result[0]
  }

  // 4. Ensure India Tax Region (18% GST default; 0% HSN 4901 override for printed books)
  const existingTaxRegions = await taxModuleService.listTaxRegions({ country_code: 'in' })
  if (existingTaxRegions.length === 0) {
    await createTaxRegionsWorkflow(container).run({
      input: [
        {
          country_code: 'in',
          default_tax_rate: {
            name: 'GST 18%',
            code: 'GST18',
            rate: INDIA_REGION_CONFIG.default_gst_rate,
          },
        },
      ],
    })
  }

  // 5. Ensure Jaipur Stock Location & Shipping Profile
  const existingLocations = await stockLocationModuleService.listStockLocations({
    name: 'Astralink Jaipur Press & Warehouse',
  })
  let jaipurLocation = existingLocations[0]
  if (!jaipurLocation) {
    const { result } = await createStockLocationsWorkflow(container).run({
      input: {
        locations: [
          {
            name: 'Astralink Jaipur Press & Warehouse',
            address: {
              address_1: '16-A, Shankar Vihar Vistar, Behind Riddhi Siddhi, Gopalpura Bypass',
              city: 'Jaipur',
              province: 'Rajasthan',
              postal_code: '302018',
              country_code: 'IN',
            },
          },
        ],
      },
    })
    jaipurLocation = result[0]
  }

  await linkSalesChannelsToStockLocationWorkflow(container).run({
    input: {
      id: jaipurLocation.id,
      add: [publishingChannel.id, bookstoreChannel.id],
    },
  })

  const shippingProfiles = await fulfillmentModuleService.listShippingProfiles({ type: 'default' })
  let shippingProfile = shippingProfiles[0]
  if (!shippingProfile) {
    const { result } = await createShippingProfilesWorkflow(container).run({
      input: {
        data: [
          {
            name: 'Astralink Digital & Print Fulfillment',
            type: 'default',
          },
        ],
      },
    })
    shippingProfile = result[0]
  }

  // 6. Ensure Product Categories
  const existingCategories = await productModuleService.listProductCategories({})
  const categoryByHandle = new Map(existingCategories.map((c) => [c.handle, c]))

  const categoriesToCreate = [
    {
      name: 'Publishing Plans',
      handle: CATEGORY_HANDLES.PUBLISHING_PLANS,
      description: 'Official Astralink book publishing packages (Elite & Infinity series)',
      is_active: true,
    },
    {
      name: 'eBook Publishing Plans',
      handle: CATEGORY_HANDLES.EBOOK_PLANS,
      description: 'Elite series digital-only eBook publishing packages',
      is_active: true,
    },
    {
      name: 'Paperback + eBook Plans',
      handle: CATEGORY_HANDLES.PRINT_PLANS,
      description: 'Infinity series paperback and eBook publishing packages',
      is_active: true,
    },
    {
      name: 'Printed Books',
      handle: CATEGORY_HANDLES.PRINTED_BOOKS,
      description: 'Printed paperbacks (HSN 4901 — 0% GST Exempt in India)',
      is_active: true,
    },
    {
      name: 'eBooks',
      handle: CATEGORY_HANDLES.EBOOKS,
      description: 'Digital eBooks (SAC 998912 — 18% GST)',
      is_active: true,
    },
  ].filter((cat) => !categoryByHandle.has(cat.handle))

  if (categoriesToCreate.length > 0) {
    const { result } = await createProductCategoriesWorkflow(container).run({
      input: { product_categories: categoriesToCreate },
    })
    for (const cat of result) {
      categoryByHandle.set(cat.handle, cat)
    }
  }

  // 7. Ensure Product Collections
  const existingCollections = await productModuleService.listProductCollections({})
  const collectionByHandle = new Map(existingCollections.map((c) => [c.handle, c]))

  const collectionsToCreate = [
    {
      title: 'Astralink Publishing Plans',
      handle: COLLECTION_HANDLES.PUBLISHING_PLANS,
    },
    {
      title: 'Astralink Bookstore Catalog',
      handle: COLLECTION_HANDLES.BOOKSTORE_CATALOG,
    },
  ].filter((col) => !collectionByHandle.has(col.handle))

  if (collectionsToCreate.length > 0) {
    const { result } = await createCollectionsWorkflow(container).run({
      input: { collections: collectionsToCreate },
    })
    for (const col of result) {
      collectionByHandle.set(col.handle, col)
    }
  }

  const plansCategoryId = categoryByHandle.get(CATEGORY_HANDLES.PUBLISHING_PLANS)?.id
  const ebookPlansCategoryId = categoryByHandle.get(CATEGORY_HANDLES.EBOOK_PLANS)?.id
  const printPlansCategoryId = categoryByHandle.get(CATEGORY_HANDLES.PRINT_PLANS)?.id
  const printedBooksCategoryId = categoryByHandle.get(CATEGORY_HANDLES.PRINTED_BOOKS)?.id
  const ebooksCategoryId = categoryByHandle.get(CATEGORY_HANDLES.EBOOKS)?.id
  const plansCollectionId = collectionByHandle.get(COLLECTION_HANDLES.PUBLISHING_PLANS)?.id
  const bookstoreCollectionId = collectionByHandle.get(COLLECTION_HANDLES.BOOKSTORE_CATALOG)?.id

  // 8. Seed Astralink Publishing Plans (Channel: Astralink Publishing Services)
  const existingProducts = await productModuleService.listProducts({}, { take: 200 })
  const existingHandles = new Set(existingProducts.map((p) => p.handle))

  const missingPlans = ASTRALINK_PUBLISHING_PLANS.filter((plan) => !existingHandles.has(plan.handle))
  if (missingPlans.length > 0) {
    await createProductsWorkflow(container).run({
      input: {
        products: missingPlans.map((plan) => {
          const categoryIds = [
            plansCategoryId,
            plan.series === 'ebook' ? ebookPlansCategoryId : printPlansCategoryId,
          ].filter((id): id is string => Boolean(id))

          return {
            title: plan.name,
            handle: plan.handle,
            subtitle: plan.subtitle,
            description: plan.adTagline,
            status: ProductStatus.PUBLISHED,
            shipping_profile_id: shippingProfile.id,
            collection_id: plansCollectionId,
            category_ids: categoryIds,
            sales_channels: [{ id: publishingChannel.id }],
            options: [{ title: 'Edition', values: ['Standard Package'] }],
            metadata: {
              plan_id: plan.id,
              series: plan.series,
              best_for: plan.bestFor,
              ad_headline: plan.adHeadline,
              ad_tagline: plan.adTagline,
              ad_highlights: plan.adHighlights,
              original_price_inr: plan.originalPriceNumeric,
              discount_label: plan.discountLabel,
              price_note: plan.priceNote,
              royalty: plan.royalty,
              featured: Boolean(plan.featured),
              badge_text: plan.badgeText || '',
              features: plan.features,
              excluded_features: plan.excludedFeatures || [],
              comparison: plan.comparison,
              cta_label: plan.ctaLabel,
              agreement_required: true,
              hsn_sac: INDIA_REGION_CONFIG.publishing_sac,
              gst_rate_percent: INDIA_REGION_CONFIG.default_gst_rate,
            },
            variants: [
              {
                title: `${plan.name} Publishing Package`,
                sku: plan.sku,
                manage_inventory: false,
                options: { Edition: 'Standard Package' },
                prices: [
                  {
                    amount: plan.priceNumeric,
                    currency_code: INDIA_REGION_CONFIG.currency_code,
                  },
                ],
                metadata: {
                  plan_id: plan.id,
                  original_price_inr: plan.originalPriceNumeric,
                  agreement_required: true,
                },
              },
            ],
          }
        }),
      },
    })
  }

  const isProduction = (process.env.NODE_ENV || '').trim().toLowerCase() === 'production'
  const allowDemoProducts =
    !isProduction &&
    (process.env.ASTRALINK_SEED_DEMO_PRODUCTS || 'true').trim().toLowerCase() === 'true'
  const allowPromoSeed =
    !isProduction &&
    (process.env.ASTRALINK_SEED_PROMOTIONS || 'true').trim().toLowerCase() === 'true'

  // 9. Seed Demo Bookstore Catalog ONLY outside production (Channel: Astralink Bookstore)
  if (!allowDemoProducts) {
    logger.info(
      'Skipping demo Bookstore catalog products (disabled for production / ASTRALINK_SEED_DEMO_PRODUCTS=false).',
    )
  } else {
    const missingBooks = ASTRALINK_BOOKSTORE_TITLES.filter((book) => !existingHandles.has(book.handle))
    if (missingBooks.length > 0) {
      await createProductsWorkflow(container).run({
        input: {
          products: missingBooks.map((book) => {
            const categoryIds = [printedBooksCategoryId, ebooksCategoryId].filter(
              (id): id is string => Boolean(id),
            )
            return {
              title: book.title,
              handle: book.handle,
              subtitle: book.subtitle,
              description: book.synopsis,
              status: ProductStatus.PUBLISHED,
              shipping_profile_id: shippingProfile.id,
              collection_id: bookstoreCollectionId,
              category_ids: categoryIds,
              sales_channels: [{ id: bookstoreChannel.id }],
              options: [{ title: 'Format', values: ['Paperback', 'eBook'] }],
              metadata: {
                book_id: book.id,
                author: book.author,
                language: book.language,
                genre: book.genre,
                pages: book.pages,
                isbn_paperback: book.isbnPaperback,
                isbn_ebook: book.isbnEbook,
                highlights: book.highlights,
                agreement_required: false,
              },
              variants: [
                {
                  title: 'Paperback',
                  sku: `AST-PB-${book.id.toUpperCase()}`,
                  manage_inventory: false,
                  options: { Format: 'Paperback' },
                  prices: [
                    {
                      amount: book.paperbackPrice,
                      currency_code: INDIA_REGION_CONFIG.currency_code,
                    },
                  ],
                  metadata: {
                    edition: 'paperback',
                    isbn: book.isbnPaperback,
                    hsn_sac: INDIA_REGION_CONFIG.printed_book_hsn,
                    gst_rate_percent: INDIA_REGION_CONFIG.printed_books_gst_rate,
                  },
                },
                {
                  title: 'eBook',
                  sku: `AST-EB-${book.id.toUpperCase()}`,
                  manage_inventory: false,
                  options: { Format: 'eBook' },
                  prices: [
                    {
                      amount: book.ebookPrice,
                      currency_code: INDIA_REGION_CONFIG.currency_code,
                    },
                  ],
                  metadata: {
                    edition: 'ebook',
                    isbn: book.isbnEbook,
                    hsn_sac: INDIA_REGION_CONFIG.ebook_sac,
                    gst_rate_percent: INDIA_REGION_CONFIG.default_gst_rate,
                  },
                },
              ],
            }
          }),
        },
      })
    }
  }

  // M03 isolated-only runtime probe. Never use this fixture as public catalogue data.
  if (
    !isProduction &&
    process.env.ASTRALINK_ISOLATED_SANDBOX === 'true' &&
    process.env.GCLOUD_PROJECT === 'demo-astralink-m02' &&
    process.env.DATABASE_URL ===
      'postgresql://astralink_sandbox:sandbox_only_local@127.0.0.1:5433/astralink_medusa_sandbox' &&
    !existingHandles.has('m03-catalogue-runtime-fixture')
  ) {
    await createProductsWorkflow(container).run({
      input: {
        products: [
          {
            title: 'M03 isolated catalogue fixture',
            handle: 'm03-catalogue-runtime-fixture',
            status: ProductStatus.PUBLISHED,
            shipping_profile_id: shippingProfile.id,
            sales_channels: [{ id: bookstoreChannel.id }],
            options: [{ title: 'Format', values: ['Paperback', 'Hardcover', 'eBook'] }],
            metadata: {
              product_class: 'bookstore_edition',
              staticDemo: true,
              book_id: 'AST-M03-FIXTURE',
              project_id: 'AST-M03-PROJECT',
            },
            variants: [
              {
                title: 'Paperback',
                sku: 'AST-M03-FIXTURE-PB',
                manage_inventory: false,
                options: { Format: 'Paperback' },
                prices: [{ amount: 399.25, currency_code: 'inr' }],
                metadata: { format: 'paperback', isbn13: '9780306406157', edition_id: 'AST-M03-PB' },
              },
              {
                title: 'Hardcover',
                sku: 'AST-M03-FIXTURE-HC',
                manage_inventory: false,
                options: { Format: 'Hardcover' },
                prices: [{ amount: 599, currency_code: 'inr' }],
                metadata: { format: 'hardcover', isbn13: '9788196001018', edition_id: 'AST-M03-HC' },
              },
              {
                title: 'eBook',
                sku: 'AST-M03-FIXTURE-EB',
                manage_inventory: false,
                options: { Format: 'eBook' },
                prices: [{ amount: 199, currency_code: 'inr' }],
                metadata: { format: 'ebook', isbn13: '9780140449136', edition_id: 'AST-M03-EB' },
              },
            ],
          },
        ],
      },
    })
  }

  // 10. Seed Introductory Promo Codes ONLY outside production
  if (!allowPromoSeed) {
    logger.info(
      'Skipping introductory promotional seed data (disabled for production / ASTRALINK_SEED_PROMOTIONS=false).',
    )
  } else {
    const existingPromos = await promotionModuleService.listPromotions({})
    const existingPromoCodes = new Set(existingPromos.map((p) => (p.code || '').toUpperCase()))
    const missingPromos = DEFAULT_PROMOTIONS_SEED.filter(
      (p) => !existingPromoCodes.has(p.code.toUpperCase()),
    )
    if (missingPromos.length > 0) {
      await createPromotionsWorkflow(container).run({
        input: {
          promotionsData: missingPromos.map((promo) => ({
            code: promo.code,
            type: promo.type,
            is_automatic: promo.is_automatic,
            status: 'active',
            application_method: promo.application_method,
          })),
        },
      })
    }
  }

  // 11. Create Scoped Publishable API Keys (Storefronts) & Secret Admin API Key (Admin Store Server)
  const existingPublishableKeys = await apiKeyModuleService.listApiKeys({ type: 'publishable' })
  const ensurePublishableKey = async (title: string, salesChannelId: string) => {
    const existing = existingPublishableKeys.find((key) => key.title === title)
    if (existing) return existing

    const { result } = await createApiKeysWorkflow(container).run({
      input: {
        api_keys: [
          {
            title,
            type: 'publishable',
            created_by: 'astralink-seed-script',
          },
        ],
      },
    })
    const created = result[0]
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: {
        id: created.id,
        add: [salesChannelId],
      },
    })
    return created
  }

  const publishingKey = await ensurePublishableKey(
    'Astralink Publishing Services Storefront Key',
    publishingChannel.id,
  )
  const bookstoreKey = await ensurePublishableKey(
    'Astralink Bookstore Storefront Key',
    bookstoreChannel.id,
  )

  const existingSecretKeys = await apiKeyModuleService.listApiKeys({ type: 'secret' })
  const adminKeyTitle = 'Astralink Admin Store Server Key'
  let adminSecretKey = existingSecretKeys.find((key) => key.title === adminKeyTitle)
  let adminSecretCreatedNow = false
  if (!adminSecretKey) {
    const { result } = await createApiKeysWorkflow(container).run({
      input: {
        api_keys: [
          {
            title: adminKeyTitle,
            type: 'secret',
            created_by: 'astralink-seed-script',
          },
        ],
      },
    })
    adminSecretKey = result[0]
    adminSecretCreatedNow = true
  }

  // 12. Automated Secret Manager transfer for Main server secrets (Cloud Run Job; zero log exposure)
  const syncSecretManager =
    (process.env.ASTRALINK_SECRET_MANAGER_SYNC || '').trim().toLowerCase() === 'true'
  const gcpProjectId = (process.env.GCP_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || '').trim()
  if (syncSecretManager && gcpProjectId) {
    if (!/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(gcpProjectId)) {
      throw new Error('Invalid GCP_PROJECT_ID for Secret Manager sync.')
    }
    const tokenRes = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      { headers: { 'Metadata-Flavor': 'Google' } },
    )
    if (!tokenRes.ok) {
      throw new Error(
        `Could not obtain Cloud Run service account token for Secret Manager sync (HTTP ${tokenRes.status}).`,
      )
    }
    const tokenPayload = (await tokenRes.json()) as { access_token?: string }
    const accessToken = tokenPayload.access_token
    if (!accessToken) {
      throw new Error('Metadata server returned an empty access token.')
    }

    const addSecretVersion = async (secretName: string, secretValue: string): Promise<void> => {
      const url = `https://secretmanager.googleapis.com/v1/projects/${encodeURIComponent(
        gcpProjectId,
      )}/secrets/${encodeURIComponent(secretName)}:addVersion`
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          payload: {
            data: Buffer.from(secretValue, 'utf8').toString('base64'),
          },
        }),
      })
      if (!res.ok) {
        throw new Error(`Failed to add Secret Manager version for ${secretName} (HTTP ${res.status}).`)
      }
      logger.info(`[secret-sync] Stored new version in Secret Manager: ${secretName} (value suppressed).`)
    }

    if (process.env.MEDUSA_BACKEND_URL) {
      await addSecretVersion('astralink-main-medusa-backend-url', process.env.MEDUSA_BACKEND_URL.trim())
    }
    if (publishingKey?.token) {
      await addSecretVersion('astralink-main-medusa-publishable-key', publishingKey.token)
    }
    if (bookstoreKey?.token) {
      await addSecretVersion('astralink-main-medusa-bookstore-publishable-key', bookstoreKey.token)
    }
    if (adminSecretCreatedNow && adminSecretKey?.token) {
      await addSecretVersion('astralink-main-medusa-admin-api-token', adminSecretKey.token)
    } else {
      logger.info(
        '[secret-sync] Preserved existing astralink-main-medusa-admin-api-token (secret key already existed in Medusa).',
      )
    }
    await addSecretVersion('astralink-main-medusa-region-id', indiaRegion.id)
    await addSecretVersion('astralink-main-medusa-sales-channel-id', publishingChannel.id)
    await addSecretVersion('astralink-main-medusa-bookstore-sales-channel-id', bookstoreChannel.id)
    await addSecretVersion('astralink-main-medusa-stock-location-id', jaipurLocation.id)
  }

  // Optional restricted local file export (mode 0600) so secret tokens never appear in logs/stdout.
  const bootstrapEnvOut = (process.env.ASTRALINK_BOOTSTRAP_ENV_OUT || '').trim()
  if (bootstrapEnvOut) {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const resolvedOut = path.resolve(bootstrapEnvOut)
    const allowedBases = [path.resolve(process.cwd()), '/tmp']
    const isAllowedPath = allowedBases.some(
      (base) => resolvedOut === base || resolvedOut.startsWith(base + path.sep),
    )
    if (!isAllowedPath) {
      throw new Error(
        'ASTRALINK_BOOTSTRAP_ENV_OUT must stay inside the current working directory or /tmp.',
      )
    }
    const envLines = [
      '# Generated by Astralink-Commerce seed.ts — DO NOT COMMIT',
      `MEDUSA_BACKEND_URL=${process.env.MEDUSA_BACKEND_URL || 'http://localhost:9000'}`,
      `MEDUSA_REGION_ID=${indiaRegion.id}`,
      `MEDUSA_SALES_CHANNEL_ID=${publishingChannel.id}`,
      `MEDUSA_BOOKSTORE_SALES_CHANNEL_ID=${bookstoreChannel.id}`,
      `MEDUSA_STOCK_LOCATION_ID=${jaipurLocation.id}`,
      `MEDUSA_CURRENCY_CODE=${INDIA_REGION_CONFIG.currency_code}`,
      `MEDUSA_PAYMENT_PROVIDER_ID=${ZOHO_PAYMENT_PROVIDER_ID}`,
      `MEDUSA_PLANS_CATEGORY_HANDLE=${CATEGORY_HANDLES.PUBLISHING_PLANS}`,
      `MEDUSA_PLANS_COLLECTION_HANDLE=${COLLECTION_HANDLES.PUBLISHING_PLANS}`,
      `MEDUSA_PUBLISHABLE_KEY=${publishingKey.token}`,
      `MEDUSA_BOOKSTORE_PUBLISHABLE_KEY=${bookstoreKey.token}`,
      adminSecretCreatedNow && adminSecretKey?.token
        ? `MEDUSA_ADMIN_API_TOKEN=${adminSecretKey.token}`
        : '# MEDUSA_ADMIN_API_TOKEN=<already exists — create/rotate in Medusa Admin Dashboard -> Settings -> Secret API Keys>',
      '',
    ]
    fs.writeFileSync(resolvedOut, envLines.join('\n'), { mode: 0o600 })
    logger.info(`Bootstrap environment values written securely (chmod 600) to ${resolvedOut}`)
  }

  logger.info('=== Astralink-Commerce Seed Complete ===')
  logger.info(`Mode: ${isProduction ? 'production (demo products & promo seeds disabled)' : 'non-production'}`)
  logger.info('Non-secret derived IDs (safe for logs):')
  logger.info(`MEDUSA_BACKEND_URL=${process.env.MEDUSA_BACKEND_URL || 'http://localhost:9000'}`)
  logger.info(`MEDUSA_REGION_ID=${indiaRegion.id}`)
  logger.info(`MEDUSA_SALES_CHANNEL_ID=${publishingChannel.id}`)
  logger.info(`MEDUSA_BOOKSTORE_SALES_CHANNEL_ID=${bookstoreChannel.id}`)
  logger.info(`MEDUSA_STOCK_LOCATION_ID=${jaipurLocation.id}`)
  logger.info(`MEDUSA_CURRENCY_CODE=${INDIA_REGION_CONFIG.currency_code}`)
  logger.info(`MEDUSA_PAYMENT_PROVIDER_ID=${ZOHO_PAYMENT_PROVIDER_ID}`)
  logger.info(`MEDUSA_PLANS_CATEGORY_HANDLE=${CATEGORY_HANDLES.PUBLISHING_PLANS}`)
  logger.info(`MEDUSA_PLANS_COLLECTION_HANDLE=${COLLECTION_HANDLES.PUBLISHING_PLANS}`)
  logger.info(
    `Publishable Keys ready: publishing_key_id=${publishingKey.id}, bookstore_key_id=${bookstoreKey.id}`,
  )
  logger.info(
    `Admin Secret API Key ready: admin_key_id=${adminSecretKey?.id || 'unknown'} (redacted from logs; ${
      adminSecretCreatedNow
        ? 'newly created — transferred securely to Secret Manager / restricted export'
        : 'pre-existing — retrieve from Secret Manager or rotate in Medusa Admin Dashboard'
    })`,
  )
}
