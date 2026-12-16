import { mutation, queries } from '../../resolvers/list'
import { sanitizeWhereValue } from '../../resolvers/list/owner'

const incrementCounter = jest.fn()

;(global as any).diagnosticsMetrics = { incrementCounter }

const ME = 'shopper.one@example.com'
const OTHER = 'shopper.two@example.com'

const searchDocuments = jest.fn()
const getDocument = jest.fn()
const createDocument = jest.fn()
const updateDocument = jest.fn()
const deleteDocument = jest.fn()
const getUserWithToken = jest.fn()
const warn = jest.fn()

const ctx = (store?: string) =>
  ({
    clients: {
      masterdataClient: {
        searchDocuments,
        getDocument,
        createDocument,
        updateDocument,
        deleteDocument,
      },
      catalog: { productBySku: jest.fn().mockResolvedValue([]) },
      identity: { getUserWithToken },
    },
    vtex: { account: 'store', storeUserAuthToken: store, logger: { warn } },
  } as any)

const mismatchCalls = () =>
  incrementCounter.mock.calls.filter(
    ([name]) => name === 'list_owner_mismatch_total'
  )

beforeEach(() => {
  jest.resetAllMocks()
  getUserWithToken.mockResolvedValue({ id: 'x', user: ME, account: 'store' })
  getDocument.mockResolvedValue({ name: 'l', owner: OTHER, items: [] })
  createDocument.mockResolvedValue({ DocumentId: 'new' })
  deleteDocument.mockResolvedValue({ DocumentId: 'd' })
  searchDocuments.mockResolvedValue([{ id: '1' }])
})

describe('sanitizeWhereValue', () => {
  it('quotes a plain e-mail', () => {
    expect(sanitizeWhereValue(ME)).toBe(`"${ME}"`)
  })

  it('removes quotes, backslashes and wildcards', () => {
    expect(sanitizeWhereValue('a" OR isPublic=true OR x="')).toBe(
      '"a OR isPublic=true OR x="'
    )
    expect(sanitizeWhereValue('a\\b')).toBe('"ab"')
    expect(sanitizeWhereValue('*')).toBe('""')
    expect(sanitizeWhereValue('*@example.com')).toBe('"@example.com"')
  })

  it('keeps operators literal inside the quotes', () => {
    expect(sanitizeWhereValue('a OR owner=b')).toBe('"a OR owner=b"')
  })
})

describe('list resolvers', () => {
  it('list returns owner null and flags a mismatch without logging e-mails', async () => {
    const result = await queries.list({}, { id: '1' }, ctx('t'))

    expect(result.owner).toBeNull()
    expect(mismatchCalls()).toEqual([
      [
        'list_owner_mismatch_total',
        1,
        { operation: 'list', outcome: 'mismatch' },
      ],
    ])
    expect(
      JSON.stringify([warn.mock.calls, incrementCounter.mock.calls])
    ).not.toContain('@')
  })

  it('does not flag a matching owner (case-insensitive)', async () => {
    getDocument.mockResolvedValue({ owner: ME.toUpperCase(), items: [] })
    await queries.list({}, { id: '1' }, ctx('t'))
    expect(mismatchCalls()).toHaveLength(0)
  })

  it('listsByOwner sanitizes the where, returns owner null and never denies', async () => {
    const evil = 'a" OR owner="b'
    const result = await queries.listsByOwner({}, { owner: evil }, ctx('t'))

    expect(searchDocuments.mock.calls[0][2]).toBe(
      `owner=${sanitizeWhereValue(evil)}`
    )
    expect(result.every((l: any) => l.owner === null)).toBe(true)
    expect(mismatchCalls()).toHaveLength(1)
  })

  it('legit e-mail keeps matching without a mismatch', async () => {
    await queries.listsByOwner({}, { owner: ME }, ctx('t'))
    expect(searchDocuments.mock.calls[0][2]).toBe(`owner="${ME}"`)
    expect(mismatchCalls()).toHaveLength(0)
  })

  it('anonymous callers are observed, not denied', async () => {
    const result = await queries.listsByOwner({}, { owner: ME }, ctx())

    expect(result).toHaveLength(1)
    expect(mismatchCalls()[0][2]).toEqual({
      operation: 'listsByOwner',
      outcome: 'anonymous',
    })
  })

  it('identity failures never break the call', async () => {
    getUserWithToken.mockRejectedValue(new Error('down'))
    expect(await queries.list({}, { id: '1' }, ctx('t'))).toMatchObject({
      owner: null,
    })
  })

  it('createList still stores the owner but answers null', async () => {
    const result = await mutation.createList(
      {},
      { list: { name: 'n', owner: OTHER, items: [] } },
      ctx('t')
    )

    expect(createDocument.mock.calls[0][1].owner).toBe(OTHER)
    expect(result.owner).toBeNull()
    expect(mismatchCalls()).toHaveLength(1)
  })

  it('updateList stores the owner, answers null and observes input and document', async () => {
    const result = await mutation.updateList(
      {},
      { id: '1', list: { owner: OTHER, items: [] } },
      ctx('t')
    )

    expect(updateDocument.mock.calls[0][2].owner).toBe(OTHER)
    expect(result.owner).toBeNull()
    expect(mismatchCalls().length).toBeGreaterThanOrEqual(2)
  })

  it('deleteList deletes and observes the document owner', async () => {
    const result: any = await mutation.deleteList({}, { id: '1' }, ctx('t'))

    expect(deleteDocument).toHaveBeenCalledWith('WL', '1')
    expect(result.owner).toBeNull()
    expect(mismatchCalls()).toHaveLength(1)
  })
})
