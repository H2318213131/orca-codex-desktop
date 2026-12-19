import { expect, it } from 'vitest'
import { readModels } from './local-codex-model'
import { localCodexOptions } from '../../shared/ai-vault/local-codex-presentation'

it('keeps valid choices if Desktop returns a malformed model alongside them', async () => {
  const models = ['one', 'two'].map((model) => ({
    model,
    label: model,
    efforts: ['high'],
    defaultEffort: 'high'
  }))
  const result = await readModels(
    async () => ({ models: [models[0], { model: null }, models[1]] }),
    'thread',
    {}
  )
  expect(result.models).toEqual(models)
  expect(localCodexOptions({ ...result, model: 'one' })[0]?.settable).toBe(true)
})
it('distinguishes restricted history from an empty or unreadable catalog without enabling writes', async () => {
  const restricted = await readModels(async () => ({ models: [], restricted: true }), 'thread', {})
  expect(restricted.modelStatus).toBe('restricted')
  expect(localCodexOptions({ ...restricted, model: 'one' })[0]?.settable).toBe(false)
  expect((await readModels(async () => ({ models: [] }), 'thread', {})).modelStatus).toBe('empty')
  await expect(readModels(async () => ({ models: [{}] }), 'thread', {})).rejects.toThrow()
})
