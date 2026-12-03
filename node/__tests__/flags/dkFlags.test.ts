import { getPositiveIntFlag } from '../../utils/flags/dkFlags'

describe('getPositiveIntFlag', () => {
  it('returns the default when no FeatureHub key is configured', async () => {
    await expect(getPositiveIntFlag('any-flag', 'acc', 100)).resolves.toBe(100)
  })
})
