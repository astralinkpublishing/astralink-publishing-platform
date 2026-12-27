#!/usr/bin/env node
/**
 * Astralink-Commerce — Safe Environment, Firebase & Cloud Readiness Inspector
 *
 * Default mode (read-only):
 *   Inspects existing Firebase configs, required M01-M05 env vars across Medusa,
 *   Main, Admin, and Bookstore, and checks local CLI/cloud tool availability.
 *   Never prints secret values, never provisions resources, never modifies Firebase.
 *
 * Optional local-only modes (gitignored files, chmod 0600, never echoes secrets):
 *   --generate-local-env     Creates Astralink-Commerce/.env for local Docker dev
 *   --generate-sandbox-env   Creates Astralink-Commerce/.env.sandbox for isolated tests
 *   --force                  Overwrite an existing local env file
 */

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const commerceRoot = path.resolve(__dirname, '..')
const mainRoot = path.resolve(commerceRoot, '..')
const repoRoot = path.resolve(mainRoot, '..', '..')
const adminRoot = path.resolve(repoRoot, 'apps', 'admin')

const args = new Set(process.argv.slice(2))
const generateLocalEnv = args.has('--generate-local-env')
const generateSandboxEnv = args.has('--generate-sandbox-env')
const forceOverwrite = args.has('--force')

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function commandExists(cmd) {
  try {
    const out = execFileSync('which', [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    return out.trim() || null
  } catch {
    return null
  }
}

function runCommandSafe(cmd, cmdArgs) {
  try {
    return execFileSync(cmd, cmdArgs, {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  } catch {
    return null
  }
}

function isEnvSet(name) {
  return Boolean((process.env[name] || '').trim())
}

function generateHexSecret(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex')
}

function generateInternalCommerceToken() {
  // Matches /^[A-Za-z0-9_-]{32,128}$/ in src/lib/internal-commerce-token.ts
  return crypto.randomBytes(36).toString('base64url')
}

const mainFirebase = readJsonSafe(path.join(mainRoot, 'firebase-applet-config.json'))
const adminFirebase = readJsonSafe(path.join(adminRoot, 'firebase-applet-config.json'))

const derived = {
  FIREBASE_PROJECT_ID: mainFirebase?.projectId || '',
  ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID: mainFirebase?.firestoreDatabaseId || '',
  ASTRALINK_ADMIN_EMAILS: 'astralinkpublishing@gmail.com',
  MEDUSA_CURRENCY_CODE: 'inr',
  MEDUSA_PAYMENT_PROVIDER_ID: 'pp_zoho-payments_zoho-payments',
  MEDUSA_PLANS_CATEGORY_HANDLE: 'publishing-plans',
  MEDUSA_PLANS_COLLECTION_HANDLE: 'astralink-publishing-plans',
  ZOHO_PAYMENTS_ENV: 'sandbox',
  ALLOW_LIVE_PAYMENTS: 'false',
}

const firebaseAligned = Boolean(
  mainFirebase?.projectId &&
    adminFirebase?.projectId &&
    mainFirebase.projectId === adminFirebase.projectId &&
    mainFirebase.firestoreDatabaseId === adminFirebase.firestoreDatabaseId,
)

const tools = {
  node: commandExists('node'),
  npm: commandExists('npm'),
  firebase: commandExists('firebase'),
  gcloud: commandExists('gcloud'),
  docker: commandExists('docker'),
  psql: commandExists('psql'),
  'redis-cli': commandExists('redis-cli'),
}

let gcloudProject = null
let existingCloudSqlInstances = null
if (tools.gcloud) {
  gcloudProject = runCommandSafe('gcloud', ['config', 'get-value', 'project'])
  if (gcloudProject && gcloudProject !== '(unset)') {
    const sqlOut = runCommandSafe('gcloud', [
      'sql',
      'instances',
      'list',
      '--project',
      gcloudProject,
      '--format=value(name,region,databaseVersion,state)',
    ])
    existingCloudSqlInstances = sqlOut ? sqlOut.split('\n').filter(Boolean) : []
  }
}

const envMatrix = {
  medusaBackend: [
    { key: 'DATABASE_URL', category: 'external_or_cloudsql', present: isEnvSet('DATABASE_URL') },
    { key: 'REDIS_URL', category: 'optional_recommended', present: isEnvSet('REDIS_URL') },
    { key: 'JWT_SECRET', category: 'generated_secret', present: isEnvSet('JWT_SECRET') },
    { key: 'COOKIE_SECRET', category: 'generated_secret', present: isEnvSet('COOKIE_SECRET') },
    {
      key: 'ASTRALINK_COMMERCE_INTERNAL_TOKEN',
      category: 'generated_secret',
      present: isEnvSet('ASTRALINK_COMMERCE_INTERNAL_TOKEN'),
    },
    { key: 'MEDUSA_BACKEND_URL', category: 'post_deploy_url', present: isEnvSet('MEDUSA_BACKEND_URL') },
    { key: 'FIREBASE_PROJECT_ID', category: 'auto_derived', present: isEnvSet('FIREBASE_PROJECT_ID') },
    {
      key: 'ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID',
      category: 'auto_derived',
      present: isEnvSet('ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID'),
    },
    { key: 'ASTRALINK_ADMIN_EMAILS', category: 'auto_derived', present: isEnvSet('ASTRALINK_ADMIN_EMAILS') },
    { key: 'ZOHO_PAYMENTS_ENV', category: 'auto_derived_deferred', present: isEnvSet('ZOHO_PAYMENTS_ENV') },
    { key: 'ALLOW_LIVE_PAYMENTS', category: 'auto_derived_deferred', present: isEnvSet('ALLOW_LIVE_PAYMENTS') },
  ],
  mainBffServer: [
    { key: 'MEDUSA_BACKEND_URL', category: 'post_deploy_url', present: isEnvSet('MEDUSA_BACKEND_URL') },
    { key: 'MEDUSA_PUBLISHABLE_KEY', category: 'post_seed_key', present: isEnvSet('MEDUSA_PUBLISHABLE_KEY') },
    {
      key: 'MEDUSA_BOOKSTORE_PUBLISHABLE_KEY',
      category: 'post_seed_key',
      present: isEnvSet('MEDUSA_BOOKSTORE_PUBLISHABLE_KEY'),
    },
    { key: 'MEDUSA_ADMIN_API_TOKEN', category: 'post_seed_secret', present: isEnvSet('MEDUSA_ADMIN_API_TOKEN') },
    {
      key: 'ASTRALINK_COMMERCE_INTERNAL_TOKEN',
      category: 'generated_secret',
      present: isEnvSet('ASTRALINK_COMMERCE_INTERNAL_TOKEN'),
    },
    { key: 'MEDUSA_REGION_ID', category: 'post_seed_id', present: isEnvSet('MEDUSA_REGION_ID') },
    { key: 'MEDUSA_SALES_CHANNEL_ID', category: 'post_seed_id', present: isEnvSet('MEDUSA_SALES_CHANNEL_ID') },
    {
      key: 'MEDUSA_BOOKSTORE_SALES_CHANNEL_ID',
      category: 'post_seed_id',
      present: isEnvSet('MEDUSA_BOOKSTORE_SALES_CHANNEL_ID'),
    },
    { key: 'MEDUSA_STOCK_LOCATION_ID', category: 'post_seed_id', present: isEnvSet('MEDUSA_STOCK_LOCATION_ID') },
    { key: 'MEDUSA_CURRENCY_CODE', category: 'auto_derived', present: isEnvSet('MEDUSA_CURRENCY_CODE') },
    {
      key: 'MEDUSA_PAYMENT_PROVIDER_ID',
      category: 'auto_derived',
      present: isEnvSet('MEDUSA_PAYMENT_PROVIDER_ID'),
    },
    {
      key: 'MEDUSA_PLANS_CATEGORY_HANDLE',
      category: 'auto_derived',
      present: isEnvSet('MEDUSA_PLANS_CATEGORY_HANDLE'),
    },
    {
      key: 'MEDUSA_PLANS_COLLECTION_HANDLE',
      category: 'auto_derived',
      present: isEnvSet('MEDUSA_PLANS_COLLECTION_HANDLE'),
    },
  ],
}

if (generateLocalEnv || generateSandboxEnv) {
  const targetFile = path.join(commerceRoot, generateSandboxEnv ? '.env.sandbox' : '.env')
  if (fs.existsSync(targetFile) && !forceOverwrite) {
    console.error(`[skip] ${targetFile} already exists. Pass --force to regenerate.`)
    process.exit(1)
  }

  const jwtSecret = generateHexSecret(32)
  const cookieSecret = generateHexSecret(32)
  const internalToken = generateInternalCommerceToken()

  const content = generateSandboxEnv
    ? [
        '# Auto-generated isolated sandbox env (chmod 600, gitignored). Never commit.',
        'NODE_ENV=development',
        'PORT=9000',
        'ASTRALINK_ISOLATED_SANDBOX=true',
        'GCLOUD_PROJECT=demo-astralink-m02',
        'FIREBASE_PROJECT_ID=demo-astralink-m02',
        'FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099',
        'FIRESTORE_EMULATOR_HOST=127.0.0.1:8080',
        'ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID=(default)',
        `ASTRALINK_ADMIN_EMAILS=${derived.ASTRALINK_ADMIN_EMAILS}`,
        'DATABASE_URL=postgresql://astralink_sandbox:sandbox_only_local@127.0.0.1:5433/astralink_medusa_sandbox',
        'REDIS_URL=redis://127.0.0.1:6380/1',
        'MEDUSA_BACKEND_URL=http://127.0.0.1:9000',
        `JWT_SECRET=${jwtSecret}`,
        `COOKIE_SECRET=${cookieSecret}`,
        `ASTRALINK_COMMERCE_INTERNAL_TOKEN=${internalToken}`,
        'ZOHO_PAYMENTS_ENV=sandbox',
        'ZOHO_PAYMENTS_DOMAIN=IN',
        'ALLOW_LIVE_PAYMENTS=false',
        '',
      ].join('\n')
    : [
        '# Auto-generated local Docker dev env (chmod 600, gitignored). Never commit.',
        'NODE_ENV=development',
        'PORT=9000',
        'MEDUSA_WORKER_MODE=shared',
        'MEDUSA_FF_CACHING=false',
        'DISABLE_MEDUSA_ADMIN=false',
        'RUN_MIGRATIONS_ON_STARTUP=false',
        'MEDUSA_TELEMETRY_DISABLED=1',
        'MEDUSA_BACKEND_URL=http://127.0.0.1:9000',
        'DATABASE_URL=postgresql://astralink:astralink_dev_local@127.0.0.1:5432/astralink_medusa_dev',
        'REDIS_URL=redis://127.0.0.1:6379/0',
        `JWT_SECRET=${jwtSecret}`,
        `COOKIE_SECRET=${cookieSecret}`,
        `ASTRALINK_COMMERCE_INTERNAL_TOKEN=${internalToken}`,
        'STORE_CORS=http://localhost:3000,http://localhost:8000,https://astralink.in,https://www.astralink.in,https://books.astralink.in',
        'ADMIN_CORS=http://localhost:9000,http://localhost:3000,http://localhost:5173,https://admin.astralink.in',
        'AUTH_CORS=http://localhost:9000,http://localhost:3000,https://astralink.in,https://www.astralink.in,https://books.astralink.in,https://admin.astralink.in',
        `FIREBASE_PROJECT_ID=${derived.FIREBASE_PROJECT_ID}`,
        `ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID=${derived.ASTRALINK_CUSTOMER_REGISTRY_DATABASE_ID}`,
        `ASTRALINK_ADMIN_EMAILS=${derived.ASTRALINK_ADMIN_EMAILS}`,
        'ZOHO_PAYMENTS_ENV=sandbox',
        'ALLOW_LIVE_PAYMENTS=false',
        'ZOHO_PAYMENTS_DOMAIN=IN',
        'ZOHO_BOOKS_DOMAIN=IN',
        '',
      ].join('\n')

  fs.writeFileSync(targetFile, content, { mode: 0o600 })
  console.log(
    `[ok] Wrote ${path.relative(repoRoot, targetFile)} with chmod 600 and freshly generated secrets (not printed to stdout).`,
  )
  process.exit(0)
}

const report = {
  firebase: {
    mainProjectId: mainFirebase?.projectId || null,
    adminProjectId: adminFirebase?.projectId || null,
    firestoreDatabaseId: mainFirebase?.firestoreDatabaseId || null,
    alignedAcrossMainAndAdmin: firebaseAligned,
  },
  derivedSafeDefaults: derived,
  localTools: tools,
  gcloud: {
    installed: Boolean(tools.gcloud),
    activeProject: gcloudProject,
    existingCloudSqlInstances,
  },
  envReadiness: envMatrix,
}

console.log(JSON.stringify(report, null, 2))
