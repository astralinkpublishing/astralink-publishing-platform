#!/usr/bin/env node
/**
 * Astralink-Commerce — End-to-End Connectivity & Readiness Verifier
 *
 * Usage:
 *   node scripts/verify-medusa-connectivity.mjs \
 *     --medusa-url=https://astralink-commerce-zs2bc4aj2q-de.a.run.app \
 *     [--main-url=https://astralink.in]
 *
 * Optionally pass `MEDUSA_PUBLISHABLE_KEY` in the environment to also inspect
 * `/store/astralink/health` directly (never printed or logged).
 *
 * Probes read-only health/catalogue endpoints only. Never logs or prints secrets.
 */

const args = process.argv.slice(2)
function getArg(prefix, fallback = '') {
  const found = args.find((a) => a.startsWith(prefix))
  return found ? found.slice(prefix.length).trim() : fallback
}

function normalizeUrl(raw) {
  if (!raw) return ''
  try {
    const u = new URL(raw)
    if (
      u.protocol !== 'https:' &&
      !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))
    ) {
      throw new Error(`Unsupported URL scheme or non-local HTTP host: ${u.origin}`)
    }
    return u.origin + u.pathname.replace(/\/+$/, '')
  } catch (err) {
    throw new Error(`Invalid URL "${raw}": ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function probeJson(url, headers = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    const res = await fetch(url, {
      redirect: 'error',
      headers: { Accept: 'application/json', ...headers },
      signal: controller.signal,
    })
    const text = await res.text()
    let json = null
    try {
      json = JSON.parse(text)
    } catch {
      json = null
    }
    return { ok: res.ok, status: res.status, text: json ? undefined : text.slice(0, 120), json }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Request failed',
    }
  } finally {
    clearTimeout(timer)
  }
}

const medusaUrl = normalizeUrl(getArg('--medusa-url=', process.env.MEDUSA_BACKEND_URL || ''))
const mainUrl = normalizeUrl(getArg('--main-url=', process.env.VITE_PUBLISHING_API_URL || ''))
const publishableKey = (process.env.MEDUSA_PUBLISHABLE_KEY || '').trim()

if (!medusaUrl) {
  console.error(
    'Usage: node scripts/verify-medusa-connectivity.mjs --medusa-url=<URL> [--main-url=<URL>]',
  )
  process.exit(2)
}

const results = {
  medusaBackendUrl: medusaUrl,
  checks: {},
}

results.checks.medusaLiveness = await probeJson(`${medusaUrl}/health`)

const astralinkHealth = await probeJson(
  `${medusaUrl}/store/astralink/health`,
  publishableKey ? { 'x-publishable-api-key': publishableKey } : {},
)
const storeKeyRequiredOnly =
  !publishableKey &&
  astralinkHealth.status === 400 &&
  typeof astralinkHealth.json?.message === 'string' &&
  astralinkHealth.json.message.toLowerCase().includes('publishable api key')

results.checks.astralinkHealth = {
  ok: astralinkHealth.ok,
  status: astralinkHealth.status,
  keyGatedAsExpected: storeKeyRequiredOnly,
  serviceStatus: astralinkHealth.json?.status || null,
  readiness: astralinkHealth.json?.readiness || null,
  integrations: astralinkHealth.json?.integrations || null,
}

if (mainUrl) {
  results.mainUrl = mainUrl
  const mainLiveness = await probeJson(`${mainUrl}/healthz`)
  results.checks.mainLiveness = {
    ok: mainLiveness.ok,
    status: mainLiveness.status,
    service: mainLiveness.json?.service || null,
  }
  const mainConfig = await probeJson(`${mainUrl}/api/medusa/config`)
  results.checks.mainMedusaConfig = {
    ok: mainConfig.ok,
    status: mainConfig.status,
    configured: mainConfig.json?.configured ?? null,
    bookstoreConfigured: mainConfig.json?.bookstoreConfigured ?? null,
    currencyCode: mainConfig.json?.currencyCode ?? null,
    missingVars: mainConfig.json?.missingVars ?? null,
  }
  const mainHealth = await probeJson(`${mainUrl}/api/medusa/health`)
  results.checks.mainMedusaBridge = {
    ok: mainHealth.ok,
    status: mainHealth.status,
    configured: mainHealth.json?.configured ?? null,
    reachable: mainHealth.json?.reachable ?? null,
    statusLabel: mainHealth.json?.status ?? null,
    channels: mainHealth.json?.channels ?? null,
    missingVars: mainHealth.json?.missingVars ?? null,
  }
  const plans = await probeJson(`${mainUrl}/api/medusa/plans`)
  results.checks.mainPublishingPlans = {
    ok: plans.ok,
    status: plans.status,
    source: plans.json?.source || null,
    planCount: Array.isArray(plans.json?.plans) ? plans.json.plans.length : 0,
  }
  const bookstore = await probeJson(`${mainUrl}/api/bookstore/v1/catalogue`)
  results.checks.bookstoreCatalogue = {
    ok: bookstore.ok,
    status: bookstore.status,
    channel: bookstore.json?.channel || null,
    bookCount: Array.isArray(bookstore.json?.data?.books) ? bookstore.json.data.books.length : 0,
  }
}

console.log(JSON.stringify(results, null, 2))

const readiness = results.checks.astralinkHealth.readiness
const medusaReady =
  results.checks.medusaLiveness.ok &&
  (storeKeyRequiredOnly ||
    (results.checks.astralinkHealth.ok &&
      Boolean(readiness?.databaseReachable) &&
      Boolean(readiness?.indiaRegionConfigured) &&
      Boolean(readiness?.publishingChannelConfigured) &&
      Boolean(readiness?.bookstoreChannelConfigured)))

const mainReady = !mainUrl || (
  Boolean(results.checks.mainLiveness?.ok) &&
  Boolean(results.checks.mainMedusaConfig?.configured) &&
  Boolean(results.checks.mainMedusaBridge?.reachable) &&
  Boolean(results.checks.mainPublishingPlans?.ok) &&
  Boolean(results.checks.bookstoreCatalogue?.ok)
)

process.exit(medusaReady && mainReady ? 0 : 1)
