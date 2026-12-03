/**
 * DK Flags (FeatureHub via OpenFeature) for vtex.store-graphql.
 *
 * Same setup as vtex.graphql-server: one client-evaluated, read-only key per
 * FeatureHub environment, a vendored provider tarball (see node/vendor) and
 * an in-memory evaluation per account. Requests never wait for the provider:
 * until the first poll lands, or if FeatureHub is unreachable, every read
 * returns the default passed by the caller.
 *
 * Flags (FeatureHub application `store-graphql`):
 * - `store-graphql-max-items-with-simulation` (NUMBER): max items accepted by
 *   one `itemsWithSimulation` query.
 *
 * An empty key disables flags for that environment (defaults everywhere).
 * The key is picked at boot from `VTEX_PRODUCTION`: installed app in a
 * production workspace -> production, linked/dev workspace -> development.
 */
import type { Client } from '@openfeature/server-sdk'

const FEATUREHUB_EDGE_URL = 'https://flags.vtex.com'

// Read-only client-evaluated keys, one per FeatureHub environment of the
// `store-graphql` application. Empty = flags disabled for that environment.
const FEATUREHUB_CLIENT_API_KEYS = {
  development: '',
  production: '',
}

const FLAGS_ENVIRONMENT: keyof typeof FEATUREHUB_CLIENT_API_KEYS =
  process.env.VTEX_PRODUCTION === 'true' ? 'production' : 'development'

export const FLAG_MAX_ITEMS_WITH_SIMULATION =
  'store-graphql-max-items-with-simulation'

const POLLING_INTERVAL_MS = 30_000
const INIT_TIMEOUT_MS = 10_000
const INIT_RETRY_MS = 60_000

const apiKey = FEATUREHUB_CLIENT_API_KEYS[FLAGS_ENVIRONMENT]

let clientPromise: Promise<Client | null> | null = null
let readyClient: Client | null = null
let nextInitAttemptAt = 0

const stdout = (message: string) => process.stdout.write(`${message}\n`)

function initClient() {
  if (clientPromise || !apiKey || Date.now() < nextInitAttemptAt) {
    return
  }

  process.env.FEATUREHUB_EDGE_URL = FEATUREHUB_EDGE_URL
  process.env.FEATUREHUB_CLIENT_API_KEY = apiKey
  process.env.FEATUREHUB_POLLING_INTERVAL = String(POLLING_INTERVAL_MS)

  clientPromise = (async () => {
    try {
      // Loaded on demand: the SDK uses `node:` imports that the Jest 26 resolver
      // cannot load, and flags stay out of the way when no key is configured.
      const { OpenFeature } = await import('@openfeature/server-sdk')
      const { FeaturehubProvider } = await import(
        '@vtex/openfeature-featurehub-server'
      )

      // No metricsConfig on purpose: it would start an OTLP exporter that
      // needs its own outbound-access policy.
      const provider = await FeaturehubProvider.init(undefined, {
        initTimeoutMs: INIT_TIMEOUT_MS,
      })

      // The provider only reads the key during init.
      delete process.env.FEATUREHUB_CLIENT_API_KEY
      await OpenFeature.setProviderAndWait(provider)
      readyClient = OpenFeature.getClient('store-graphql')

      return readyClient
    } catch (err) {
      delete process.env.FEATUREHUB_CLIENT_API_KEY
      stdout(
        `[flags] FeatureHub init failed (${FLAGS_ENVIRONMENT}), using defaults: ${
          (err as Error)?.message ?? String(err)
        }`
      )
      clientPromise = null
      nextInitAttemptAt = Date.now() + INIT_RETRY_MS

      return null
    }
  })()
}

/**
 * Reads a positive integer flag for `account`. Falls back to `defaultValue`
 * when flags are disabled, not ready yet, failing, or the value is not a
 * positive integer.
 */
export async function getPositiveIntFlag(
  flag: string,
  account: string,
  defaultValue: number
): Promise<number> {
  if (!readyClient) {
    initClient()

    return defaultValue
  }

  try {
    const { value, reason } = await readyClient.getNumberDetails(
      flag,
      defaultValue,
      { targetingKey: account, account }
    )

    if (reason === 'ERROR' || !Number.isInteger(value) || value < 1) {
      return defaultValue
    }

    return value
  } catch {
    return defaultValue
  }
}
