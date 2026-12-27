import { getApps, initializeApp, type App } from 'firebase-admin/app'
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth'

const APP_NAME = 'astralink-commerce-firebase'

function isIsolatedAuthEmulator(): boolean {
  return process.env.ASTRALINK_ISOLATED_SANDBOX === 'true' && process.env.FIREBASE_PROJECT_ID === 'demo-astralink-m02' && process.env.FIREBASE_AUTH_EMULATOR_HOST === '127.0.0.1:9099'
}

export interface VerifiedFirebaseUser {
  uid: string
  email?: string
  emailVerified: boolean
  phoneNumber?: string
  name?: string
  authMethod: 'mobile' | 'email' | 'google' | 'apple'
  isAdmin: boolean
}

export function getFirebaseAdminApp(): App {
  const existing = getApps().find((app) => app.name === APP_NAME)
  if (existing) {
    return existing
  }

  const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim()
  if (!projectId) {
    throw new Error(
      'FIREBASE_PROJECT_ID is required to verify customer Firebase Authentication tokens.',
    )
  }

  // Verifying Firebase ID tokens only needs projectId (public Google JWKS) — no service account secret required.
  return initializeApp({ projectId }, APP_NAME)
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') {
    return null
  }
  // Auth emulator issues unsigned JWTs; accept their format only in the exact demo environment.
  if(isIsolatedAuthEmulator()) {
    const local = authorizationHeader.match(/^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.)$/)
    if(local) return local[1]
  }
  const match = authorizationHeader.match(/^Bearer\s+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/)
  return match ? match[1] : null
}

export function isSyntheticMobileEmail(email: string | undefined): boolean {
  if (!email) return false
  return /^mobile\.\d{7,15}@phone\.astralink\.in$/i.test(email.trim())
}

export function extractMobileFromSyntheticEmail(email: string | undefined): string | undefined {
  if (!email) return undefined
  const match = email.trim().match(/^mobile\.(\d{7,15})@phone\.astralink\.in$/i)
  return match ? `+${match[1]}` : undefined
}

export function resolveAdminEmails(): Set<string> {
  const raw = process.env.ASTRALINK_ADMIN_EMAILS || 'astralinkpublishing@gmail.com'
  return new Set(
    raw
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  )
}

export function mapDecodedTokenToUser(decoded: DecodedIdToken): VerifiedFirebaseUser {
  const rawEmail = typeof decoded.email === 'string' ? decoded.email.trim() : undefined
  const syntheticMobile = isSyntheticMobileEmail(rawEmail)
  const phoneNumber =
    (typeof decoded.phone_number === 'string' && decoded.phone_number.trim()) ||
    extractMobileFromSyntheticEmail(rawEmail)
  const signInProvider = decoded.firebase?.sign_in_provider

  const authMethod: VerifiedFirebaseUser['authMethod'] = syntheticMobile
    ? 'mobile'
    : signInProvider === 'google.com'
      ? 'google'
      : signInProvider === 'apple.com'
        ? 'apple'
        : 'email'

  const email = syntheticMobile ? undefined : rawEmail
  const adminEmails = resolveAdminEmails()
  const isAdmin = Boolean(
    email && decoded.email_verified === true && adminEmails.has(email.toLowerCase()),
  )

  return {
    uid: decoded.uid,
    email,
    emailVerified: Boolean(decoded.email_verified),
    phoneNumber,
    name: typeof decoded.name === 'string' ? decoded.name.trim() : undefined,
    authMethod,
    isAdmin,
  }
}

export async function verifyFirebaseBearerToken(
  authorizationHeader: string | undefined,
): Promise<VerifiedFirebaseUser | null> {
  if(process.env.FIREBASE_AUTH_EMULATOR_HOST && !isIsolatedAuthEmulator()) throw Error('Unsafe Auth emulator configuration')
  const token = extractBearerToken(authorizationHeader)
  if (!token) return null

  const app = getFirebaseAdminApp()
  const decoded = await getAuth(app).verifyIdToken(token, false)
  return mapDecodedTokenToUser(decoded)
}
