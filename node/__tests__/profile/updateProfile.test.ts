import { updateProfile } from '../../resolvers/profile/services'
import fieldResolvers from '../../resolvers/profile/fieldResolvers'

const currentProfile = { email: 'shopper@store.com', userId: 'user-1' }

const setup = () => {
  const updateProfileInfo = jest.fn().mockResolvedValue(undefined)
  const getProfileInfo = jest
    .fn()
    .mockResolvedValue({ email: currentProfile.email })

  const warn = jest.fn()

  const context = {
    clients: { profile: { updateProfileInfo, getProfileInfo } },
    vtex: { currentProfile, logger: { warn } },
  } as any

  const sentData = () => updateProfileInfo.mock.calls[0][1]
  const sentExtraFields = () => updateProfileInfo.mock.calls[0][3]

  return {
    context,
    updateProfileInfo,
    getProfileInfo,
    warn,
    sentData,
    sentExtraFields,
  }
}

describe('updateProfile', () => {
  describe('profile.email', () => {
    it('does not send the email in the payload', async () => {
      const { context, sentData } = setup()

      await updateProfile(
        context,
        { email: 'attacker@evil.com', firstName: 'Jane' } as any,
        undefined
      )

      expect(sentData()).not.toHaveProperty('email')
      expect(sentData().firstName).toBe('Jane')
    })
  })

  describe('customFields', () => {
    it.each([
      ['email', 'email'],
      ['Email', 'email'],
      ['EMAIL', 'email'],
      [' email ', 'email'],
      ['userId', 'userid'],
      ['USERID', 'userid'],
      ['id', 'id'],
      ['Id', 'id'],
      ['__proto__', '__proto__'],
      ['constructor', 'constructor'],
      ['prototype', 'prototype'],
    ])(
      'does not send the reserved key "%s" in the payload',
      async (key, normalized) => {
        const { context, sentData, sentExtraFields, warn } = setup()

        await updateProfile(context, { email: 'shopper@store.com' } as any, [
          { key, value: 'attacker@evil.com' },
        ])

        expect(Object.keys(sentData())).not.toContain(key)
        expect(JSON.stringify(sentData())).not.toContain('attacker@evil.com')
        expect(Object.getPrototypeOf(sentData())).toBe(Object.prototype)
        expect(sentExtraFields()).toBeUndefined()
        expect(warn).toHaveBeenCalledWith(
          expect.objectContaining({
            blockedKeys: [normalized],
            blockedCount: 1,
          })
        )
      }
    )

    it('blocks a reserved key hidden in a comma-separated key', async () => {
      const { context, sentData, sentExtraFields } = setup()

      await updateProfile(context, { email: 'a@b.com' } as any, [
        { key: 'custom,email', value: 'attacker@evil.com' },
      ])

      expect(JSON.stringify(sentData())).not.toContain('attacker@evil.com')
      expect(sentExtraFields()).toBeUndefined()
    })

    it('logs only the normalized reserved names, never the raw client key', async () => {
      const { context, warn } = setup()
      const noisy = `${'x'.repeat(5000)} secret-pii@mail.com,EMAIL`

      await updateProfile(context, { email: 'a@b.com' } as any, [
        { key: noisy, value: '1' },
        { key: 'Email', value: '2' },
        { key: ' email', value: '3' },
        { key: 'id', value: '4' },
      ])

      expect(warn).toHaveBeenCalledTimes(1)

      const [[logged]] = warn.mock.calls

      expect(logged.blockedCount).toBe(4)
      expect(logged.blockedKeys).toHaveLength(2)
      expect(logged.blockedKeys).toEqual(
        expect.arrayContaining(['email', 'id'])
      )
      expect(JSON.stringify(logged)).not.toContain('secret-pii')
    })

    it('ignores null items in customFields', async () => {
      const { context, sentData, sentExtraFields } = setup()

      await updateProfile(
        context,
        { email: 'a@b.com' } as any,
        [null, { key: 'loyaltyId', value: '123' }] as any
      )

      expect(sentData().loyaltyId).toBe('123')
      expect(sentExtraFields()).toBe('loyaltyId')
    })

    it.each([
      ['a null key', null],
      ['an empty key', ''],
      ['a whitespace-only key', '   '],
    ])('drops an item with %s', async (_, key) => {
      const { context, sentData, sentExtraFields } = setup()

      await updateProfile(
        context,
        { email: 'a@b.com' } as any,
        [{ key, value: 'x' }] as any
      )

      expect(Object.values(sentData())).not.toContain('x')
      expect(sentExtraFields()).toBeUndefined()
    })

    it('still works when customFields is an empty list', async () => {
      const { context, sentData, sentExtraFields } = setup()

      await updateProfile(
        context,
        { email: 'a@b.com', firstName: 'Jane' } as any,
        []
      )

      expect(sentData().firstName).toBe('Jane')
      expect(sentExtraFields()).toBeUndefined()
    })

    it('blocks a reserved key with spaces and mixed case inside a comma-separated key', async () => {
      const { context, sentData, sentExtraFields, warn } = setup()

      await updateProfile(context, { email: 'a@b.com' } as any, [
        { key: 'custom, EMAIL ,other', value: 'attacker@evil.com' },
      ])

      expect(JSON.stringify(sentData())).not.toContain('attacker@evil.com')
      expect(sentExtraFields()).toBeUndefined()
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ blockedKeys: ['email'], blockedCount: 1 })
      )
    })

    it('matches reserved names exactly, not as substrings', async () => {
      const { context, sentData, sentExtraFields, warn } = setup()

      await updateProfile(context, { email: 'a@b.com' } as any, [
        { key: 'secondaryEmail', value: 'other@store.com' },
        { key: 'userIdExternal', value: '42' },
      ])

      expect(sentData().secondaryEmail).toBe('other@store.com')
      expect(sentData().userIdExternal).toBe('42')
      expect(sentExtraFields()).toBe('secondaryEmail,userIdExternal')
      expect(warn).not.toHaveBeenCalled()
    })

    it('does not break the Profile.customFields field when every key was blocked', async () => {
      const { context } = setup()

      const profile = await updateProfile(
        context,
        { email: 'shopper@store.com' } as any,
        [{ key: 'email', value: 'attacker@evil.com' }]
      )

      const resolved = (fieldResolvers as any).Profile.customFields(profile)

      // a valid GraphQL list (or null), never an empty string
      expect(resolved === undefined || Array.isArray(resolved)).toBe(true)
    })

    it('resolves an empty customFields string as an empty list', () => {
      expect(
        (fieldResolvers as any).Profile.customFields({ customFields: '' })
      ).toEqual([])
    })

    it('keeps legitimate custom fields and drops only the reserved ones', async () => {
      const { context, sentData, sentExtraFields, getProfileInfo } = setup()

      await updateProfile(context, { email: 'a@b.com' } as any, [
        { key: 'loyaltyId', value: '123' },
        { key: 'email', value: 'attacker@evil.com' },
        { key: 'favoriteColor', value: 'blue' },
      ])

      expect(sentData().loyaltyId).toBe('123')
      expect(sentData().favoriteColor).toBe('blue')
      expect(sentData()).not.toHaveProperty('email')
      expect(sentExtraFields()).toBe('loyaltyId,favoriteColor')
      // the filtered keys are also what is requested back from the profile
      expect(getProfileInfo).toHaveBeenCalledWith(
        currentProfile,
        context,
        'loyaltyId,favoriteColor,profilePicture,id'
      )
    })

    it('does not log when there is nothing to block', async () => {
      const { context, warn } = setup()

      await updateProfile(context, { email: 'a@b.com' } as any, [
        { key: 'loyaltyId', value: '123' },
      ])

      expect(warn).not.toHaveBeenCalled()
    })

    it('still works when no customFields are sent', async () => {
      const { context, sentData, sentExtraFields } = setup()

      await updateProfile(
        context,
        { email: 'a@b.com', firstName: 'Jane' } as any,
        undefined
      )

      expect(sentData().firstName).toBe('Jane')
      expect(sentExtraFields()).toBeUndefined()
    })
  })
})
