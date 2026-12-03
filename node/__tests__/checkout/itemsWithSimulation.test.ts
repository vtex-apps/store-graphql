import { queries } from '../../resolvers/checkout'
import { getPositiveIntFlag } from '../../utils/flags/dkFlags'

jest.mock('../../utils/flags/dkFlags', () => ({
  FLAG_MAX_ITEMS_WITH_SIMULATION: 'store-graphql-max-items-with-simulation',
  getPositiveIntFlag: jest.fn(),
}))

const mockedFlag = getPositiveIntFlag as jest.Mock

const buildCtx = () =>
  ({
    vtex: { account: 'myaccount', segment: {}, logger: { error: jest.fn() } },
    clients: {
      pvtCheckout: { simulation: jest.fn().mockResolvedValue({ items: [] }) },
    },
  } as any)

const makeItems = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    itemId: String(i),
    sellers: [{ sellerId: '1', quantity: 1 }],
  }))

describe('itemsWithSimulation max items', () => {
  beforeEach(() => jest.clearAllMocks())

  it('rejects more items than the flag value', async () => {
    mockedFlag.mockResolvedValue(100)

    await expect(
      queries.itemsWithSimulation({}, { items: makeItems(101) } as any, buildCtx())
    ).rejects.toThrow('at most 100 items per query, received 101')
  })

  it('reads the flag for the request account with default 100', async () => {
    mockedFlag.mockResolvedValue(100)

    await queries.itemsWithSimulation({}, { items: [] } as any, buildCtx())

    expect(mockedFlag).toHaveBeenCalledWith(
      'store-graphql-max-items-with-simulation',
      'myaccount',
      100
    )
  })

  it('honors a lower value from the flag', async () => {
    mockedFlag.mockResolvedValue(10)

    await expect(
      queries.itemsWithSimulation({}, { items: makeItems(11) } as any, buildCtx())
    ).rejects.toThrow('at most 10 items per query')
  })

  it('accepts a list at the limit', async () => {
    mockedFlag.mockResolvedValue(100)

    const result = await queries.itemsWithSimulation(
      {},
      { items: makeItems(100) } as any,
      buildCtx()
    )

    expect(result).toHaveLength(100)
  })
})
