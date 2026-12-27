export interface DatabaseDriverConnectionOptions {
  host?: string
  port?: number
  ssl?: false | { rejectUnauthorized: boolean }
}

export interface DatabaseDriverOptions {
  connection: DatabaseDriverConnectionOptions
}

export interface ResolvedDatabaseConfig {
  databaseUrl: string | undefined
  databaseDriverOptions: DatabaseDriverOptions | undefined
  isUnixSocket: boolean
  socketHost: string | null
  port: number
  databaseName: string | null
  sslEnabled: boolean
  connectionMode: 'unix-socket' | 'tcp-ssl' | 'tcp-plain' | 'unconfigured'
}

export interface MikroOrmConnectionPreview {
  host: string
  port: number
  database: string
  ssl: false | { rejectUnauthorized: boolean } | undefined
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

function normalizeUnixSocketPath(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/')) return null
  // Strip trailing slashes while preserving root slash.
  const normalized = trimmed.replace(/\/+$/, '')
  return normalized.length > 0 ? normalized : null
}

/**
 * Safely parse a PostgreSQL URL, tolerating libpq empty-host socket URLs
 * such as `postgres://user:pass@/dbname?host=/cloudsql/...` by temporarily
 * inserting a localhost placeholder for WHATWG URL parsing.
 */
function parsePostgresUrl(rawUrl: string): {
  url: URL | null
  hadEmptyAuthorityHost: boolean
  normalizedUrl: string
} {
  try {
    const parsed = new URL(rawUrl)
    return { url: parsed, hadEmptyAuthorityHost: false, normalizedUrl: rawUrl }
  } catch {
    // Handle libpq empty-host form: postgres://user:pass@/dbname?host=/cloudsql/...
    const emptyHostMatch = rawUrl.match(/^(postgres(?:ql)?:\/\/[^/@]*@)\/(.+)$/i)
    if (emptyHostMatch) {
      const candidate = `${emptyHostMatch[1]}localhost/${emptyHostMatch[2]}`
      try {
        const parsed = new URL(candidate)
        return { url: parsed, hadEmptyAuthorityHost: true, normalizedUrl: candidate }
      } catch {
        return { url: null, hadEmptyAuthorityHost: false, normalizedUrl: rawUrl }
      }
    }
    return { url: null, hadEmptyAuthorityHost: false, normalizedUrl: rawUrl }
  }
}

function extractSocketHostFromUrl(
  parsed: URL,
  env: Record<string, string | undefined>,
): string | null {
  // 1. Standard Cloud SQL / libpq query parameter: ?host=/cloudsql/project:region:instance
  const queryHost = normalizeUnixSocketPath(parsed.searchParams.get('host'))
  if (queryHost) {
    return queryHost
  }

  // 2. Percent-encoded Unix socket in authority host: postgres://user:pass@%2Fcloudsql%2F.../db
  if (parsed.hostname) {
    try {
      const decodedHostname = decodeURIComponent(parsed.hostname)
      const decodedSocket = normalizeUnixSocketPath(decodedHostname)
      if (decodedSocket) {
        return decodedSocket
      }
    } catch {
      // Ignore malformed percent-encoding.
    }
  }

  // 3. Explicit Cloud Run / Cloud SQL environment fallback when using Unix sockets
  const envSocket =
    normalizeUnixSocketPath(env.CLOUD_SQL_SOCKET_PATH) ||
    normalizeUnixSocketPath(env.INSTANCE_UNIX_SOCKET)
  if (envSocket && (!parsed.hostname || LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase()))) {
    return envSocket
  }

  return null
}

/**
 * Resolves Medusa v2.23.2 `databaseUrl` and `databaseDriverOptions`.
 *
 * Why this is required for Cloud SQL Unix sockets on Cloud Run:
 * - Medusa's core `createPgConnection` (`pg-connection-string`) respects `?host=/cloudsql/...`
 *   in `DATABASE_URL`, so the initial migration table succeeds.
 * - Individual Medusa modules initialize MikroORM v6 (`mikroOrmCreateConnection`), whose
 *   `BaseConnection.getConnectionOptions()` parses `clientUrl` via Node's `new URL()` and
 *   ignores `?host=/cloudsql/...`, falling back to `host: "localhost"` (`127.0.0.1:5432`).
 * - MikroORM v6 deep-merges `driverOptions` (`databaseDriverOptions`) onto its Knex config.
 *   Setting `databaseDriverOptions.connection = { host: socketHost, ssl: false }` overrides
 *   MikroORM's `localhost` fallback for all module migrations, seeding, and runtime queries
 *   without modifying the existing Cloud SQL Secret Manager `DATABASE_URL` or breaking
 *   standard TCP / Neon PostgreSQL URLs.
 */
export function resolveDatabaseConfig(
  env: Record<string, string | undefined>,
): ResolvedDatabaseConfig {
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

  const { url: parsed, hadEmptyAuthorityHost, normalizedUrl } = parsePostgresUrl(rawUrl)
  const effectiveUrl = hadEmptyAuthorityHost ? normalizedUrl : rawUrl
  const port = parsed?.port ? Number(parsed.port) || 5432 : 5432
  const databaseName = parsed?.pathname ? parsed.pathname.replace(/^\/+/, '') || null : null

  const socketHost = parsed
    ? extractSocketHostFromUrl(parsed, env)
    : normalizeUnixSocketPath(env.CLOUD_SQL_SOCKET_PATH) ||
      normalizeUnixSocketPath(env.INSTANCE_UNIX_SOCKET)

  // Cloud SQL Auth Proxy / Unix domain socket path (/cloudsql/...)
  // Transport encryption is handled by the Cloud SQL proxy socket; PostgreSQL TLS over the
  // Unix socket must be disabled (`ssl: false`), and `host` must be explicitly propagated
  // to MikroORM's `driverOptions.connection.host` so module migrations never fall back to localhost.
  if (socketHost) {
    return {
      databaseUrl: effectiveUrl,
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

  // Standard TCP PostgreSQL URLs (e.g., future Neon, Supabase, RDS, or local Docker/sandbox).
  const urlSslMode = (parsed?.searchParams.get('sslmode') || '').trim().toLowerCase()
  const hostname = (parsed?.hostname || '').trim().toLowerCase()
  const isLoopback = !hostname || LOOPBACK_HOSTS.has(hostname)

  if (sslEnv === 'false' || sslEnv === 'disable' || urlSslMode === 'disable') {
    return {
      databaseUrl: effectiveUrl,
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
      databaseUrl: effectiveUrl,
      databaseDriverOptions: {
        connection: {
          ssl: {
            rejectUnauthorized,
          },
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
    databaseUrl: effectiveUrl,
    databaseDriverOptions: undefined,
    isUnixSocket: false,
    socketHost: null,
    port,
    databaseName,
    sslEnabled: false,
    connectionMode: 'tcp-plain',
  }
}

/**
 * Simulates MikroORM v6's `BaseConnection.getConnectionOptions()` merged with
 * `driverOptions.connection` without exposing credentials. Used by unit tests
 * and safe diagnostics.
 */
export function buildMikroOrmConnectionPreview(
  config: ResolvedDatabaseConfig,
): MikroOrmConnectionPreview | null {
  if (!config.databaseUrl) return null
  const { url: parsed } = parsePostgresUrl(config.databaseUrl)
  if (!parsed) return null

  const baseHost = parsed.hostname || 'localhost'
  const basePort = parsed.port ? Number(parsed.port) || 5432 : 5432
  const baseDatabase = parsed.pathname.replace(/^\/+/, '')

  const driverConn = config.databaseDriverOptions?.connection
  return {
    host: driverConn?.host ?? baseHost,
    port: driverConn?.port ?? basePort,
    database: baseDatabase,
    ssl: driverConn?.ssl,
  }
}

/**
 * Returns a secret-free diagnostic summary suitable for logs and preflight output.
 * Never includes credentials, passwords, or raw DATABASE_URL values.
 */
export function formatDatabaseDiagnosticSummary(config: ResolvedDatabaseConfig): string {
  const hostTarget = config.isUnixSocket
    ? config.socketHost || 'unix-socket'
    : config.databaseUrl
      ? (() => {
          const { url } = parsePostgresUrl(config.databaseUrl)
          return url?.hostname || 'unknown'
        })()
      : 'unconfigured'

  const sslLabel = config.sslEnabled
    ? 'enabled'
    : config.databaseDriverOptions?.connection.ssl === false
      ? 'disabled'
      : 'default'

  return `mode=${config.connectionMode} host=${hostTarget} port=${config.port} database=${config.databaseName || 'unknown'} ssl=${sslLabel}`
}
