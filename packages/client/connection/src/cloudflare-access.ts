/** Cloudflare Access JWT verification for authenticated remote management requests. */

import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { apiRequestHeader, type ApiTrustRequest } from './api-request-trust.ts'

/** Cloudflare Access application identity accepted by this deployment. */
export interface CloudflareAccessConfig {
  /** Team hostname such as `example.cloudflareaccess.com`, without a scheme or path. */
  readonly teamDomain: string
  /** Application Audience (AUD) tag shown by the Cloudflare Access application. */
  readonly audience: string
}

/** Asynchronous identity check applied after the browser-trust fence. */
export type ApiRequestAuthorizer = (request: ApiTrustRequest) => Promise<boolean>

interface ResolvedCloudflareAccess {
  readonly issuer: string
  readonly audience: string
  readonly certsUrl: URL
}

/**
 * Resolve and validate one Cloudflare Access application configuration.
 * @param config - deployment-provided team hostname and application audience.
 * @returns canonical issuer, audience, and JWKS URL.
 */
function resolveCloudflareAccess(config: CloudflareAccessConfig): ResolvedCloudflareAccess {
  const domain = config.teamDomain
  let teamUrl: URL
  try {
    teamUrl = new URL(`https://${domain}`)
  } catch {
    throw new Error('client-connection: cloudflareAccess.teamDomain must be a bare hostname')
  }
  if (domain === ''
    || domain !== domain.trim()
    || teamUrl.hostname !== domain.toLowerCase()
    || !teamUrl.hostname.endsWith('.cloudflareaccess.com')
    || teamUrl.port !== ''
    || teamUrl.pathname !== '/') {
    throw new Error('client-connection: cloudflareAccess.teamDomain must be a bare *.cloudflareaccess.com hostname')
  }
  if (config.audience === '' || config.audience !== config.audience.trim()) {
    throw new Error('client-connection: cloudflareAccess.audience must be a non-empty unpadded value')
  }
  return {
    issuer: teamUrl.origin,
    audience: config.audience,
    certsUrl: new URL('/cdn-cgi/access/certs', teamUrl),
  }
}

/**
 * Create a request authorizer that verifies Cloudflare's injected Access JWT.
 * Invalid, expired, or unverifiable assertions fail closed without exposing
 * verification details to the HTTP caller.
 * @param config - expected Cloudflare team and Access application audience.
 * @param keyResolver - JOSE key resolver; production downloads the team's rotating JWKS.
 * @returns authorizer accepting only a valid `Cf-Access-Jwt-Assertion`.
 */
export function createCloudflareAccessAuthorizer(
  config: CloudflareAccessConfig,
  keyResolver?: JWTVerifyGetKey,
): ApiRequestAuthorizer {
  const resolved = resolveCloudflareAccess(config)
  const keys = keyResolver ?? createRemoteJWKSet(resolved.certsUrl)
  return async (request) => {
    const assertion = apiRequestHeader(request.headers, 'cf-access-jwt-assertion')
    if (assertion === undefined) return false
    try {
      await jwtVerify(assertion, keys, {
        algorithms: ['RS256'],
        issuer: resolved.issuer,
        audience: resolved.audience,
      })
      return true
    } catch {
      return false
    }
  }
}
