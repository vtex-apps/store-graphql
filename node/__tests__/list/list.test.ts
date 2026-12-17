import { mutation, queries } from '../../resolvers/list'
import { ownerWhere, sanitizeOwner } from '../../resolvers/list/owner'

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
const info = jest.fn()
const warn = jest.fn()

const b64 = (o: Record<string, unknown>) =>
  Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '')

const tokenFor = (email: string) =>
  `${b64({ alg: 'none' })}.${b64({ sub: email })}.sig`

const tokenWithoutEmail = () =>
  `${b64({ alg: 'none' })}.${b64({ sub: 'user-id-123' })}.sig`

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
    vtex: {
      account: 'store',
      storeUserAuthToken: store,
      logger: { info, warn },
    },
  } as any)

const shopper = () => ctx(tokenFor(ME))

const mismatchCalls = () =>
  incrementCounter.mock.calls.filter(
    ([name]) => name === 'list_owner_mismatch_total'
  )

beforeEach(() => {
  jest.resetAllMocks()
  getDocument.mockResolvedValue({ name: 'l', owner: OTHER, items: [] })
  createDocument.mockResolvedValue({ DocumentId: 'new' })
  deleteDocument.mockResolvedValue({ DocumentId: 'd' })
  searchDocuments.mockResolvedValue([{ id: '1' }])
})

describe('owner sanitizing', () => {
  it('keeps a plain e-mail and quotes it in the where', () => {
    expect(sanitizeOwner(ME)).toBe(ME)
    expect(ownerWhere(ME)).toBe(`owner="${ME}"`)
  })

  it('removes quotes, backslashes and wildcards', () => {
    expect(sanitizeOwner('a" OR isPublic=true OR x="')).toBe(
      'a OR isPublic=true OR x='
    )
    expect(sanitizeOwner('a\\b')).toBe('ab')
    expect(sanitizeOwner('*')).toBe('')
    expect(sanitizeOwner('*@example.com')).toBe('@example.com')
  })

  it('keeps operators literal inside the quotes', () => {
    expect(ownerWhere(sanitizeOwner('a OR owner=b'))).toBe(
      'owner="a OR owner=b"'
    )
  })
})

describe('list resolvers', () => {
  it('list returns owner null and flags a mismatch without logging e-mails', async () => {
    const result = await queries.list({}, { id: '1' }, shopper())

    expect(result.owner).toBeNull()
    expect(mismatchCalls()).toEqual([
      [
        'list_owner_mismatch_total',
        1,
        { operation: 'list', outcome: 'mismatch' },
      ],
    ])
    expect(
      JSON.stringify([
        info.mock.calls,
        warn.mock.calls,
        incrementCounter.mock.calls,
      ])
    ).not.toContain('@')
  })

  it('never calls VTEX ID to read the session', async () => {
    await queries.list({}, { id: '1' }, shopper())
    expect(getUserWithToken).not.toHaveBeenCalled()
  })

  it('does not flag a matching owner (case-insensitive)', async () => {
    getDocument.mockResolvedValue({ owner: ME.toUpperCase(), items: [] })
    await queries.list({}, { id: '1' }, shopper())
    expect(mismatchCalls()).toHaveLength(0)
  })

  it('listsByOwner sanitizes the where, returns owner null and never denies', async () => {
    const evil = 'a" OR owner="b'
    const result = await queries.listsByOwner({}, { owner: evil }, shopper())

    expect(searchDocuments.mock.calls[0][2]).toBe('owner="a OR owner=b"')
    expect(result.every((l: any) => l.owner === null)).toBe(true)
    expect(mismatchCalls()).toHaveLength(1)
  })

  it('legit e-mail keeps matching without a mismatch', async () => {
    await queries.listsByOwner({}, { owner: ME }, shopper())
    expect(searchDocuments.mock.calls[0][2]).toBe(`owner="${ME}"`)
    expect(mismatchCalls()).toHaveLength(0)
  })

  it.each(['*', '"', '\\', '', '  ', '"*"'])(
    'listsByOwner returns [] without searching when owner %j is empty after sanitizing',
    async (owner) => {
      expect(await queries.listsByOwner({}, { owner }, shopper())).toEqual([])
      expect(searchDocuments).not.toHaveBeenCalled()
    }
  )

  it('anonymous callers are observed, not denied', async () => {
    const result = await queries.listsByOwner({}, { owner: ME }, ctx())

    expect(result).toHaveLength(1)
    expect(mismatchCalls()[0][2]).toEqual({
      operation: 'listsByOwner',
      outcome: 'anonymous',
    })
  })

  it.each(['not-a-jwt', tokenWithoutEmail()])(
    'an unreadable token is counted as unreadable and never breaks the call',
    async (token) => {
      expect(await queries.list({}, { id: '1' }, ctx(token))).toMatchObject({
        owner: null,
      })
      expect(mismatchCalls()[0][2]).toEqual({
        operation: 'list',
        outcome: 'unreadable',
      })
    }
  )

  it('createList still stores the owner but answers null', async () => {
    const result = await mutation.createList(
      {},
      { list: { name: 'n', owner: OTHER, items: [] } },
      shopper()
    )

    expect(createDocument.mock.calls[0][1].owner).toBe(OTHER)
    expect(result.owner).toBeNull()
    expect(mismatchCalls()).toHaveLength(1)
  })

  it('updateList stores the owner, answers null and counts exactly once', async () => {
    const result = await mutation.updateList(
      {},
      { id: '1', list: { owner: OTHER, items: [] } },
      shopper()
    )

    expect(updateDocument.mock.calls[0][2].owner).toBe(OTHER)
    expect(result.owner).toBeNull()
    expect(mismatchCalls()).toEqual([
      [
        'list_owner_mismatch_total',
        1,
        { operation: 'updateList', outcome: 'mismatch' },
      ],
    ])
  })

  it('updateList still works when reading the owner fails', async () => {
    getDocument.mockRejectedValueOnce(new Error('md down'))
    getDocument.mockResolvedValue({ items: [] })

    const result = await mutation.updateList(
      {},
      { id: '1', list: { items: [] } },
      shopper()
    )

    expect(result.owner).toBeNull()
    expect(updateDocument).toHaveBeenCalled()
  })

  it('deleteList deletes and observes the document owner', async () => {
    const result: any = await mutation.deleteList({}, { id: '1' }, shopper())

    expect(deleteDocument).toHaveBeenCalledWith('WL', '1')
    expect(result.owner).toBeNull()
    expect(mismatchCalls()).toHaveLength(1)
  })
})
