import jwtDecode from 'jwt-decode'

import { incrementCounter } from '../../utils/metrics'

const COUNTER = 'list_owner_mismatch_total'

type Operation =
  | 'list'
  | 'listsByOwner'
  | 'createList'
  | 'updateList'
  | 'deleteList'

const normalize = (email: string) => email.trim().toLowerCase()

/**
 * Master Data `where` has no escape for quotes or backslashes (`\"` is a 400,
 * `\` is a literal) and treats `*` as a wildcard. So the value is sanitized:
 * `"`, `\` and `*` are removed (never present in a real e-mail), and the rest
 * is double-quoted so operators and spaces stay literal.
 */
export const sanitizeOwner = (value: unknown) =>
  String(value ?? '').replace(/["\\*]/g, '')

export const ownerWhere = (owner: string) => `owner="${owner}"`

/**
 * The e-mail of the shopper session, read from the token claims without any
 * HTTP call. The signature is NOT validated, so the value can be forged: it is
 * only good for observation metrics and must never be used to allow or deny
 * access (the owner validation must validate the identity with VTEX ID).
 * Never throws.
 *
 * - `none`: there is no shopper token (anonymous visitor);
 * - `unreadable`: there is a token but no e-mail could be read from it;
 * - otherwise the e-mail.
 */
const sessionEmail = (context: Context): 'none' | 'unreadable' | string => {
  const token = context.vtex.storeUserAuthToken

  if (!token) return 'none'

  try {
    const sub = (jwtDecode(token) as any)?.sub

    return typeof sub === 'string' && sub.includes('@') ? sub : 'unreadable'
  } catch {
    return 'unreadable'
  }
}

/**
 * Observation only: counts and logs when the owner differs from the session
 * e-mail. Never denies, never throws, never logs or labels the e-mail.
 */
export const observeOwner = (
  context: Context,
  operation: Operation,
  owner: unknown
) => {
  try {
    if (typeof owner !== 'string' || !owner) return

    const email = sessionEmail(context)
    const outcome =
      email === 'none'
        ? 'anonymous'
        : email === 'unreadable'
        ? 'unreadable'
        : normalize(owner) === normalize(email)
        ? undefined
        : 'mismatch'

    if (!outcome) return

    incrementCounter(COUNTER, { operation, outcome })
    context.vtex.logger?.info({
      message: 'List owner does not match the session',
      operation,
      outcome,
    })
  } catch {
    // observation must never affect the request
  }
}
