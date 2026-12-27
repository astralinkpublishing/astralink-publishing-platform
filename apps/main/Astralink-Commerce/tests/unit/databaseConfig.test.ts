import { describe, expect, it } from 'vitest'
import {
  buildMikroOrmConnectionPreview,
  formatDatabaseDiagnosticSummary,
  resolveDatabaseConfig,
} from '../../src/lib/database-config'

describe('Medusa v2.23.2 database configuration & Cloud SQL Unix socket resolution', () => {
  it('propagates Cloud SQL Unix socket host and disables TLS for MikroORM modules without altering Secret Manager DATABASE_URL', () => {
    const cloudSqlUrl =
      'postgres://medusa_app:super-secret-password@localhost/astralink_medusa?host=/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg'

    const resolved = resolveDatabaseConfig({
      NODE_ENV: 'production',
      DATABASE_URL: cloudSqlUrl,
    })

    expect(resolved.isUnixSocket).toBe(true)
    expect(resolved.connectionMode).toBe('unix-socket')
    expect(resolved.socketHost).toBe(
      '/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg',
    )
    expect(resolved.databaseUrl).toBe(cloudSqlUrl)
    expect(resolved.databaseDriverOptions).toEqual({
      connection: {
        host: '/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg',
        ssl: false,
      },
    })

    // Regression check: MikroORM v6 ignores ?host=/cloudsql/... from clientUrl and parses
    // hostname="localhost". Merging databaseDriverOptions.connection MUST override localhost
    // so module migrations never fail with ECONNREFUSED 127.0.0.1:5432.
    const mikroOrm = buildMikroOrmConnectionPreview(resolved)
    expect(mikroOrm).toEqual({
      host: '/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg',
      port: 5432,
      database: 'astralink_medusa',
      ssl: false,
    })
  })

  it('keeps TLS disabled for Cloud SQL Unix sockets even if DATABASE_SSL=true is set', () => {
    const resolved = resolveDatabaseConfig({
      NODE_ENV: 'production',
      DATABASE_SSL: 'true',
      DATABASE_URL:
        'postgres://medusa_app:pw@localhost/astralink_medusa?host=/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg/',
    })

    expect(resolved.isUnixSocket).toBe(true)
    expect(resolved.socketHost).toBe(
      '/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg',
    )
    expect(resolved.databaseDriverOptions).toEqual({
      connection: {
        host: '/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg',
        ssl: false,
      },
    })
  })

  it('supports libpq empty-host Cloud SQL URLs and INSTANCE_UNIX_SOCKET fallback', () => {
    const emptyHostResolved = resolveDatabaseConfig({
      NODE_ENV: 'production',
      DATABASE_URL:
        'postgres://medusa_app:pw@/astralink_medusa?host=/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg',
    })

    expect(emptyHostResolved.isUnixSocket).toBe(true)
    expect(emptyHostResolved.databaseUrl).toContain('@localhost/astralink_medusa')
    expect(buildMikroOrmConnectionPreview(emptyHostResolved)?.host).toBe(
      '/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg',
    )

    const envFallbackResolved = resolveDatabaseConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://medusa_app:pw@localhost/astralink_medusa',
      INSTANCE_UNIX_SOCKET: '/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg',
    })

    expect(envFallbackResolved.isUnixSocket).toBe(true)
    expect(envFallbackResolved.databaseDriverOptions).toEqual({
      connection: {
        host: '/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg',
        ssl: false,
      },
    })
  })

  it('preserves standard PostgreSQL TCP URL and TLS verification for future Neon migration', () => {
    const neonUrl =
      'postgresql://neondb_owner:neon-secret@ep-quiet-brook-123456.ap-southeast-1.aws.neon.tech/neondb?sslmode=require'

    const resolved = resolveDatabaseConfig({
      NODE_ENV: 'production',
      DATABASE_URL: neonUrl,
    })

    expect(resolved.isUnixSocket).toBe(false)
    expect(resolved.connectionMode).toBe('tcp-ssl')
    expect(resolved.socketHost).toBeNull()
    expect(resolved.databaseUrl).toBe(neonUrl)
    expect(resolved.databaseDriverOptions).toEqual({
      connection: {
        ssl: {
          rejectUnauthorized: true,
        },
      },
    })

    expect(buildMikroOrmConnectionPreview(resolved)).toEqual({
      host: 'ep-quiet-brook-123456.ap-southeast-1.aws.neon.tech',
      port: 5432,
      database: 'neondb',
      ssl: { rejectUnauthorized: true },
    })
  })

  it('respects DATABASE_SSL_REJECT_UNAUTHORIZED=false and DATABASE_SSL=false for TCP connections', () => {
    const selfSignedTcp = resolveDatabaseConfig({
      NODE_ENV: 'production',
      DATABASE_SSL_REJECT_UNAUTHORIZED: 'false',
      DATABASE_URL: 'postgresql://app:pw@10.10.0.5:5432/astralink_medusa',
    })

    expect(selfSignedTcp.databaseDriverOptions).toEqual({
      connection: {
        ssl: { rejectUnauthorized: false },
      },
    })

    const dockerNoSsl = resolveDatabaseConfig({
      NODE_ENV: 'production',
      DATABASE_SSL: 'false',
      DATABASE_URL: 'postgresql://app:pw@postgres:5432/astralink_medusa',
    })

    expect(dockerNoSsl.isUnixSocket).toBe(false)
    expect(dockerNoSsl.sslEnabled).toBe(false)
    expect(dockerNoSsl.databaseDriverOptions).toEqual({
      connection: {
        ssl: false,
      },
    })
  })

  it('keeps local development and isolated sandbox TCP URLs clean without forced SSL', () => {
    const localResolved = resolveDatabaseConfig({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgres://postgres:postgres@127.0.0.1:5433/astralink_medusa_sandbox',
    })

    expect(localResolved.isUnixSocket).toBe(false)
    expect(localResolved.connectionMode).toBe('tcp-plain')
    expect(localResolved.databaseDriverOptions).toBeUndefined()
    expect(buildMikroOrmConnectionPreview(localResolved)).toEqual({
      host: '127.0.0.1',
      port: 5433,
      database: 'astralink_medusa_sandbox',
      ssl: undefined,
    })
  })

  it('never leaks credentials or passwords in diagnostic summaries', () => {
    const secretPassword = 'UltraSecretPassword98765'
    const resolved = resolveDatabaseConfig({
      NODE_ENV: 'production',
      DATABASE_URL: `postgres://medusa_app:${secretPassword}@localhost/astralink_medusa?host=/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg`,
    })

    const summary = formatDatabaseDiagnosticSummary(resolved)
    expect(summary).toContain('mode=unix-socket')
    expect(summary).toContain(
      'host=/cloudsql/spartan-monument-v7cdj:asia-east1:astralink-commerce-pg',
    )
    expect(summary).toContain('database=astralink_medusa')
    expect(summary).not.toContain(secretPassword)
    expect(summary).not.toContain('medusa_app')
  })
})
