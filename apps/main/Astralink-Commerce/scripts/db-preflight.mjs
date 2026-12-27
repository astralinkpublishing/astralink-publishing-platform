#!/usr/bin/env node
/**
 * Strictly read-only PostgreSQL connectivity preflight for Astralink Commerce (Medusa v2.23.2).
 *
 * Verifies BOTH connection paths used by Medusa v2 before running migrations or startup:
 *   1. Core Knex/pg path (`connectionString` + `databaseDriverOptions.connection`)
 *   2. Module MikroORM v6 path (`new URL(databaseUrl)` merged with `databaseDriverOptions.connection`)
 *
 * Security & safety invariants:
 * - Read-only (`SELECT current_database()`, `SELECT 1`); never creates, modifies, or drops tables.
 * - Never prints `DATABASE_URL`, passwords, usernames, or secrets.
 */

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

function loadPgClient() {
  const candidates = [
    'pg',
    '/app/node_modules/pg',
    path.resolve(process.cwd(), 'node_modules/pg'),
    path.resolve(process.cwd(), '../../node_modules/pg'),
  ]
  for (const candidate of candidates) {
    try {
      const mod = require(candidate)
      if (mod?.Client) return mod.Client
    } catch {
      // Try next resolution path.
    }
  }
  throw new Error('Could not resolve "pg" PostgreSQL client package.')
}

function loadDatabaseConfigModule() {
  const compiledCandidates = [
    path.resolve(process.cwd(), 'src/lib/database-config.js'),
    '/app/.medusa/server/src/lib/database-config.js',
  ]
  for (const candidate of compiledCandidates) {
    if (fs.existsSync(candidate)) {
      try {
        const mod = require(candidate)
        if (typeof mod?.resolveDatabaseConfig === 'function') {
          return mod
        }
      } catch {
        // Fall back to inline parity implementation below.
      }
    }
  }
  return null
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

function normalizeUnixSocketPath(raw) {
  if (!raw) return null
  const trimmed = String(raw).trim()
  if (!trimmed.startsWith('/')) return null
  const normalized = trimmed.replace(/\/+$/, '')
  return normalized.length > 0 ? normalized : null
}

function parsePostgresUrl(rawUrl) {
  try {
    return { url: new URL(rawUrl), normalizedUrl: rawUrl }
  } catch {
    const emptyHostMatch = rawUrl.match(/^(postgres(?:ql)?:\/\/[^/@]*@)\/(.+)$/i)
    if (emptyHostMatch) {
      const candidate = `${emptyHostMatch[1]}localhost/${emptyHostMatch[2]}`
      return { url: new URL(candidate), normalizedUrl: candidate }
    }
    throw new Error('DATABASE_URL could not be parsed as a valid PostgreSQL connection URL.')
  }
}

function fallbackResolveDatabaseConfig(env) {
  const rawUrl = (env.DATABASE_URL || '').trim()
  const isProduction = (env.NODE_ENV || 'development').trim().toLowerCase() === 'production'
  const sslEnv = (env.DATABASE_SSL || '').trim().toLowerCase()
  const rejectUnauthorized = env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false'

  if (!rawUrl) {
    return {
      databaseUrl: undefined,
      databaseDriverOptions: undefined,
      isUnixSocket: false,
      socketHost: null,
      port: 5432,
      databaseName: null,
      sslEnabled: false,
      connectionMode: 'unconfigured',
    }
  }

  const { url: parsed, normalizedUrl } = parsePostgresUrl(rawUrl)
  const port = parsed.port ? Number(parsed.port) || 5432 : 5432
  const databaseName = parsed.pathname.replace(/^\/+/, '') || null

  let socketHost = normalizeUnixSocketPath(parsed.searchParams.get('host'))
  if (!socketHost && parsed.hostname) {
    try {
      socketHost = normalizeUnixSocketPath(decodeURIComponent(parsed.hostname))
    } catch {
      socketHost = null
    }
  }
  if (
    !socketHost &&
    (!parsed.hostname || LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase()))
  ) {
    socketHost =
      normalizeUnixSocketPath(env.CLOUD_SQL_SOCKET_PATH) ||
      normalizeUnixSocketPath(env.INSTANCE_UNIX_SOCKET)
  }

  if (socketHost) {
    return {
      databaseUrl: normalizedUrl,
      databaseDriverOptions: {
        connection: {
          host: socketHost,
          ssl: false,
        },
      },
      isUnixSocket: true,
      socketHost,
      port,
      databaseName,
      sslEnabled: false,
      connectionMode: 'unix-socket',
    }
  }

  const urlSslMode = (parsed.searchParams.get('sslmode') || '').trim().toLowerCase()
  const hostname = (parsed.hostname || '').trim().toLowerCase()
  const isLoopback = !hostname || LOOPBACK_HOSTS.has(hostname)

  if (sslEnv === 'false' || sslEnv === 'disable' || urlSslMode === 'disable') {
    return {
      databaseUrl: normalizedUrl,
      databaseDriverOptions: isLoopback ? undefined : { connection: { ssl: false } },
      isUnixSocket: false,
      socketHost: null,
      port,
      databaseName,
      sslEnabled: false,
      connectionMode: 'tcp-plain',
    }
  }

  const urlRequiresSsl =
    urlSslMode === 'require' ||
    urlSslMode === 'verify-ca' ||
    urlSslMode === 'verify-full' ||
    urlSslMode === 'prefer'
  const envRequiresSsl = sslEnv === 'true' || sslEnv === 'require'

  if (envRequiresSsl || urlRequiresSsl || (isProduction && !isLoopback)) {
    return {
      databaseUrl: normalizedUrl,
      databaseDriverOptions: {
        connection: {
          ssl: { rejectUnauthorized },
        },
      },
      isUnixSocket: false,
      socketHost: null,
      port,
      databaseName,
      sslEnabled: true,
      connectionMode: 'tcp-ssl',
    }
  }

  return {
    databaseUrl: normalizedUrl,
    databaseDriverOptions: undefined,
    isUnixSocket: false,
    socketHost: null,
    port,
    databaseName,
    sslEnabled: false,
    connectionMode: 'tcp-plain',
  }
}

async function runReadOnlyProbe(Client, label, clientConfig) {
  const client = new Client({
    ...clientConfig,
    connectionTimeoutMillis: Number(process.env.DB_PREFLIGHT_TIMEOUT_MS || 10000),
  })
  try {
    await client.connect()
    const res = await client.query(
      "SELECT current_database() AS db, current_setting('server_version') AS version",
    )
    const row = res.rows[0] || {}
    console.log(
      `[db-preflight] ${label}: OK (database=${row.db || 'unknown'}, postgres=${row.version || 'unknown'})`,
    )
  } finally {
    await client.end().catch(() => {})
  }
}

async function main() {
  const compiled = loadDatabaseConfigModule()
  const resolveDatabaseConfig = compiled?.resolveDatabaseConfig || fallbackResolveDatabaseConfig
  const config = resolveDatabaseConfig(process.env)

  if (!config.databaseUrl) {
    console.error('[db-preflight] ERROR: DATABASE_URL is not set.')
    process.exit(1)
  }

  const { url: parsed } = parsePostgresUrl(config.databaseUrl)
  const summary =
    typeof compiled?.formatDatabaseDiagnosticSummary === 'function'
      ? compiled.formatDatabaseDiagnosticSummary(config)
      : `mode=${config.connectionMode} host=${config.isUnixSocket ? config.socketHost : parsed.hostname} port=${config.port} database=${config.databaseName || 'unknown'} ssl=${config.sslEnabled ? 'enabled' : config.databaseDriverOptions?.connection?.ssl === false ? 'disabled' : 'default'}`

  console.log(`[db-preflight] Target: ${summary}`)

  if (config.isUnixSocket && config.socketHost) {
    if (!fs.existsSync(config.socketHost)) {
      console.error(
        `[db-preflight] ERROR: Cloud SQL Unix socket directory not found at ${config.socketHost}. Verify Cloud Run --add-cloudsql-instances is attached.`,
      )
      process.exit(1)
    }
    const socketFile = path.join(config.socketHost, `.s.PGSQL.${config.port}`)
    if (!fs.existsSync(socketFile)) {
      console.error(
        `[db-preflight] ERROR: PostgreSQL Unix socket file not found at ${socketFile}. Verify the Cloud SQL instance is running and reachable.`,
      )
      process.exit(1)
    }
  }

  const Client = loadPgClient()
  const driverConnection = config.databaseDriverOptions?.connection || {}

  // Path 1: Medusa core Knex/pg connection (`connectionString` + `databaseDriverOptions.connection`)
  await runReadOnlyProbe(Client, 'core-pg-path', {
    connectionString: config.databaseUrl,
    ...driverConnection,
  })

  // Path 2: Medusa module MikroORM v6 connection (`new URL(clientUrl)` merged with `driverOptions.connection`)
  const mikroOrmConnection = {
    host: parsed.hostname || 'localhost',
    port: config.port,
    user: decodeURIComponent(parsed.username || ''),
    password: decodeURIComponent(parsed.password || ''),
    database: config.databaseName || '',
    ...driverConnection,
  }

  if (config.isUnixSocket && LOOPBACK_HOSTS.has(String(mikroOrmConnection.host).toLowerCase())) {
    console.error(
      '[db-preflight] ERROR: MikroORM module connection resolved to loopback instead of Cloud SQL Unix socket.',
    )
    process.exit(1)
  }

  await runReadOnlyProbe(Client, 'mikroorm-module-path', mikroOrmConnection)
  console.log('[db-preflight] All read-only database connectivity checks passed.')
}

main().catch((err) => {
  const code = err?.code ? ` (${err.code})` : ''
  const message = err?.message || 'Unknown database connection error'
  console.error(`[db-preflight] FAILED${code}: ${message}`)
  process.exit(1)
})
