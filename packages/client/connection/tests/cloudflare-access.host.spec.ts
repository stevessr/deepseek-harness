import { generateKeyPair, SignJWT, type JWTVerifyGetKey } from 'jose'
import { beforeAll, describe, expect, it } from 'vitest'
import { createCloudflareAccessAuthorizer } from '../src/cloudflare-access.ts'
import { Config } from '../src/index.ts'

const TEAM_DOMAIN = 'example.cloudflareaccess.com'
const ISSUER = `https://${TEAM_DOMAIN}`
const AUDIENCE = 'access-app-audience'

let privateKey: CryptoKey
let publicKey: CryptoKey
let resolveKey: JWTVerifyGetKey

beforeAll(async () => {
  const pair = await generateKeyPair('RS256')
  privateKey = pair.privateKey
  publicKey = pair.publicKey
  resolveKey = async () => publicKey
})

async function assertion(overrides: {
  issuer?: string
  audience?: string
  expiresAt?: number
} = {}): Promise<string> {
  return new SignJWT({ email: 'operator@example.com' })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(overrides.issuer ?? ISSUER)
    .setAudience(overrides.audience ?? AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(overrides.expiresAt ?? Math.floor(Date.now() / 1000) + 300)
    .sign(privateKey)
}

describe('Cloudflare Access request authorization', () => {
  it('keeps Access configuration optional for ordinary local web starts', () => {
    const resolved = Config({ trustedHosts: [] })
    expect(resolved.cloudflareAccess).toBeUndefined()
  })

  it('accepts only a current assertion for the configured issuer and audience', async () => {
    const authorize = createCloudflareAccessAuthorizer({
      teamDomain: TEAM_DOMAIN,
      audience: AUDIENCE,
    }, resolveKey)
    const request = (token?: string) => ({
      headers: new Headers(token === undefined ? {} : { 'cf-access-jwt-assertion': token }),
    })

    await expect(authorize(request(await assertion()))).resolves.toBe(true)
    await expect(authorize(request())).resolves.toBe(false)
    await expect(authorize(request('not-a-jwt'))).resolves.toBe(false)
    await expect(authorize(request(await assertion({ issuer: 'https://other.cloudflareaccess.com' })))).resolves.toBe(false)
    await expect(authorize(request(await assertion({ audience: 'other-application' })))).resolves.toBe(false)
    await expect(authorize(request(await assertion({ expiresAt: Math.floor(Date.now() / 1000) - 1 })))).resolves.toBe(false)
  })

  it('reads the assertion from Node request headers', async () => {
    const authorize = createCloudflareAccessAuthorizer({
      teamDomain: TEAM_DOMAIN,
      audience: AUDIENCE,
    }, resolveKey)
    await expect(authorize({
      headers: { 'cf-access-jwt-assertion': await assertion() },
    })).resolves.toBe(true)
  })

  it.each([
    ['', AUDIENCE],
    ['https://example.cloudflareaccess.com', AUDIENCE],
    ['example.com', AUDIENCE],
    ['example.cloudflareaccess.com/path', AUDIENCE],
    [TEAM_DOMAIN, ''],
    [TEAM_DOMAIN, ' padded '],
  ])('rejects malformed deployment identity (%s, %s)', (teamDomain, audience) => {
    expect(() => createCloudflareAccessAuthorizer({ teamDomain, audience }, resolveKey))
      .toThrow(/cloudflareAccess/)
  })
})
