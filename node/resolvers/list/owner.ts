import { User } from '../../clients/identity'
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
 * Escapes a value to be used inside a double-quoted string of a Master Data
 * `where`, so it cannot close the quotes and inject operators.
 */
export const escapeWhereValue = (value: unknown) =>
  `"${String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')}"`

/** The e-mail of the shopper session, or undefined. Never throws. */
const sessionEmail = async (context: Context) => {
  const token = context.vtex.storeUserAuthToken

  if (!token) return undefined

  try {
    const user = await context.clients.identity.getUserWithToken(token)

    return user && 'user' in user && (user as User).user
      ? (user as User).user
      : undefined
  } catch {
    return undefined
  }
}

/**
 * Observation only: counts and logs when the owner differs from the session
 * e-mail. Never denies, never throws, never logs or labels the e-mail.
 */
export const observeOwner = async (
  context: Context,
  operation: Operation,
  owner: unknown
) => {
  try {
    if (typeof owner !== 'string' || !owner) return

    const email = await sessionEmail(context)
    const outcome = !email
      ? 'anonymous'
      : normalize(owner) === normalize(email)
      ? undefined
      : 'mismatch'

    if (!outcome) return

    incrementCounter(COUNTER, { operation, outcome })
    context.vtex.logger?.warn({
      message: 'List owner does not match the session',
      operation,
      outcome,
    })
  } catch {
    // observation must never affect the request
  }
}
