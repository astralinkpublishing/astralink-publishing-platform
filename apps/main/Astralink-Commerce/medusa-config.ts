import crypto from 'node:crypto'
import { resolveDatabaseConfig } from './src/lib/database-config'
import { assertIsolatedCommerce } from './src/lib/isolated-guard'
import { defineConfig, loadEnv } from '@medusajs/framework/utils'

const nodeEnv = process.env.NODE_ENV || 'development'
loadEnv(nodeEnv, process.cwd())
assertIsolatedCommerce(process.env)

const isProduction = nodeEnv === 'production'
const redisUrl = (process.env.REDIS_URL || '').trim()
const hasRedis = Boolean(redisUrl)
const enableRedisCaching =
  hasRedis && (process.env.MEDUSA_FF_CACHING || '').trim().toLowerCase() === 'true'
const databaseConfig = resolveDatabaseConfig(process.env)

if (databaseConfig.isUnixSocket && databaseConfig.socketHost && !process.env.PGHOST) {
  process.env.PGHOST = databaseConfig.socketHost
}

function resolveSecret(envName: 'JWT_SECRET' | 'COOKIE_SECRET'): string {
  const configured = (process.env[envName] || '').trim()
  if (configured && configured.length >= 32) {
    return configured
  }
  if (isProduction) {
    throw new Error(
      `[Astralink-Commerce] ${envName} must be set to a cryptographically strong secret (32+ chars) in production.`,
    )
  }
  // Ephemeral local/sandbox fallback only — never persisted or reused in production.
  return crypto.randomBytes(32).toString('hex')
}

const modules: Array<Record<string, unknown>> = [
  // Custom verified Zoho Payments provider (sandbox-first; blocks unverified or unpaid orders)
  {
    resolve: '@medusajs/medusa/payment',
    options: {
      providers: [
        {
          resolve: './src/modules/zoho-payments',
          id: 'zoho-payments',
          options: {
            accountId: process.env.ZOHO_PAYMENTS_ACCOUNT_ID || '',
            apiKey: process.env.ZOHO_PAYMENTS_API_KEY || '',
            signingKey: process.env.ZOHO_PAYMENTS_SIGNING_KEY || '',
            webhookSigningKey: process.env.ZOHO_PAYMENTS_WEBHOOK_SIGNING_KEY || '',
            clientId: process.env.ZOHO_PAYMENTS_CLIENT_ID || '',
            clientSecret: process.env.ZOHO_PAYMENTS_CLIENT_SECRET || '',
            refreshToken: process.env.ZOHO_PAYMENTS_REFRESH_TOKEN || '',
            accessToken: process.env.ZOHO_PAYMENTS_ACCESS_TOKEN || '',
            domain: process.env.ZOHO_PAYMENTS_DOMAIN || 'IN',
            env: process.env.ZOHO_PAYMENTS_ENV || 'sandbox',
            allowLivePayments: process.env.ALLOW_LIVE_PAYMENTS === 'true',
          },
        },
      ],
    },
  },
]

if (hasRedis) {
  // 1. Production Redis Event Bus (BullMQ + ioredis)
  modules.push({
    resolve: '@medusajs/medusa/event-bus-redis',
    options: {
      redisUrl,
      jobOptions: {
        removeOnComplete: { age: 3600, count: 500 },
        removeOnFail: { age: 86400, count: 1000 },
      },
    },
  })

  // 2. Production Redis Workflow Engine (durable async workflows & retries)
  modules.push({
    resolve: '@medusajs/medusa/workflow-engine-redis',
    options: {
      redis: {
        redisUrl,
      },
    },
  })

  // 3. Distributed Redis Locking (prevents double payment/webhook processing across Cloud Run instances)
  modules.push({
    resolve: '@medusajs/medusa/locking',
    options: {
      providers: [
        {
          resolve: '@medusajs/medusa/locking-redis',
          id: 'locking-redis',
          is_default: true,
          options: {
            redisUrl,
          },
        },
      ],
    },
  })

  // 4. Redis Caching Module Provider (enabled when MEDUSA_FF_CACHING=true)
  if (enableRedisCaching) {
    modules.push({
      resolve: '@medusajs/medusa/caching',
      options: {
        providers: [
          {
            resolve: '@medusajs/medusa/caching-redis',
            id: 'caching-redis',
            is_default: true,
            options: {
              redisUrl,
            },
          },
        ],
      },
    })
  }
}

export default defineConfig({
  projectConfig: {
    databaseUrl: databaseConfig.databaseUrl,
    databaseDriverOptions: databaseConfig.databaseDriverOptions as Record<string, unknown> | undefined,
    redisUrl: hasRedis ? redisUrl : undefined,
    workerMode: (process.env.MEDUSA_WORKER_MODE as 'shared' | 'server' | 'worker') || 'shared',
    http: {
      storeCors:
        process.env.STORE_CORS ||
        'http://localhost:3000,http://localhost:8000,https://astralink.in',
      adminCors:
        process.env.ADMIN_CORS ||
        'http://localhost:9000,http://localhost:7000,http://localhost:5173',
      authCors:
        process.env.AUTH_CORS ||
        'http://localhost:9000,http://localhost:3000,https://astralink.in',
      jwtSecret: resolveSecret('JWT_SECRET'),
      cookieSecret: resolveSecret('COOKIE_SECRET'),
    },
  },
  admin: {
    disable: process.env.DISABLE_MEDUSA_ADMIN === 'true',
    path: '/app',
    backendUrl: process.env.MEDUSA_BACKEND_URL || undefined,
  },
  modules,
})
