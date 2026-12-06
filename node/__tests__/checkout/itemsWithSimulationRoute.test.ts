import { queries } from '../../resolvers/checkout'

const buildCtx = (forwardedPath?: string) =>
  ({
    request: {
      headers: forwardedPath ? { 'x-forwarded-path': forwardedPath } : {},
    },
    vtex: { account: 'myaccount', segment: {}, logger: { error: jest.fn() } },
    clients: {
      pvtCheckout: { simulation: jest.fn().mockResolvedValue({ items: [] }) },
    },
  } as any)

const items = [{ itemId: '1', sellers: [{ sellerId: '1' }] }]

describe('itemsWithSimulation route', () => {
  it('rejects the public GraphQL route without calling Checkout', async () => {
    const ctx = buildCtx('/_v/public/graphql/v1')

    await expect(
      queries.itemsWithSimulation({}, { items } as any, ctx)
    ).rejects.toThrow('not available on the public GraphQL route')
    expect(ctx.clients.pvtCheckout.simulation).not.toHaveBeenCalled()
  })

  it('rejects the public route when the path carries a query string', async () => {
    await expect(
      queries.itemsWithSimulation(
        {},
        { items } as any,
        buildCtx('/_v/public/graphql/v1?workspace=master')
      )
    ).rejects.toThrow('not available on the public GraphQL route')
  })

  it.each([
    '/_v/segment/graphql/v1',
    '/_v/private/graphql/v1',
    undefined,
  ])('serves %s', async (path) => {
    const ctx = buildCtx(path)
    const result = await queries.itemsWithSimulation({}, { items } as any, ctx)

    expect(result).toHaveLength(1)
    await Promise.all(result as any)
    expect(ctx.clients.pvtCheckout.simulation).toHaveBeenCalled()
  })
})
