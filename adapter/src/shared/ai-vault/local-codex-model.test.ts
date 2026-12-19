import { expect, it } from 'vitest'
import { modelChange, resolveModelChange } from './contracts/local-codex-model'
import { localCodexOptions, localModelChange, withModelSelection } from './local-codex-presentation'
import { unhandledCodexCommand } from './local-codex-commands'
import type { LocalCodexModels } from './contracts/local-codex-model'

const id = '00000000-0000-4000-8000-000000000001'
const models = [
  { model: 'one', label: 'First', efforts: ['low', 'high', 'max'], defaultEffort: 'low' },
  { model: 'two', label: 'Second', efforts: ['medium', 'high'], defaultEffort: 'medium' }
]
const facts = { model: 'one', effort: 'max', models }
it('limits next-turn changes to reported tiers and modes of the active model', () => {
  const list: LocalCodexModels = [
    { ...models[0]!, tiers: [{ label: 'Fast', value: 'priority' }], modes: ['default', 'plan'] }
  ]
  const page = {
    ...facts,
    models: list,
    settings: { interactionMode: 'default' as const, serviceTier: 'default' }
  }
  const change = localModelChange(id, page, 'serviceTier', 'priority')!
  expect(resolveModelChange(list, change)?.settings).toEqual({ serviceTier: 'priority' })
  expect(resolveModelChange(list, { ...change, value: 'surprise' })).toBeNull()
  expect(
    resolveModelChange(list, { ...change, option: 'personality', value: 'friendly' })
  ).toBeNull()
  expect(
    resolveModelChange(list, localModelChange(id, page, 'interactionMode', 'plan')!)?.settings
  ).toEqual({ interactionMode: 'plan' })
  expect(unhandledCodexCommand('/btw question')).toBe('/btw')
  expect(unhandledCodexCommand('   /mcp')).toBe('/mcp')
  expect(unhandledCodexCommand('/folder/readme.md')).toBeUndefined()
})
it('uses the target model default only when the old effort is unsupported', () => {
  const change = localModelChange(id, facts, 'model', 'two')!
  expect(change).toEqual({
    id,
    option: 'model',
    value: 'two',
    previousModel: 'one',
    previousEffort: 'max'
  })
  expect(resolveModelChange(models, change)).toEqual({ model: 'two', effort: 'medium' })
  expect(resolveModelChange(models, { ...change, previousEffort: 'high' })).toEqual({
    model: 'two',
    effort: 'high'
  })
  const next = withModelSelection(facts, { model: 'two', effort: 'medium' })
  expect(localModelChange(id, next, 'effort', 'max')).toBeNull()
  expect(localModelChange(id, next, 'effort', 'high')).toMatchObject({
    previousModel: 'two',
    previousEffort: 'medium'
  })
})
it('rejects unknown choices and out-of-scope settings even for forged requests', () => {
  const change = localModelChange(id, facts, 'effort', 'low')!
  expect(resolveModelChange(models, { ...change, value: 'medium' })).toBeNull()
  expect(resolveModelChange([], change)).toBeNull()
  expect(modelChange.safeParse({ ...change, option: 'permissions' }).success).toBe(false)
  expect(modelChange.safeParse({ ...change, persistAsDefault: true }).success).toBe(false)
  expect(localCodexOptions({ ...facts, models: undefined }).every((x) => !x.settable)).toBe(true)
})
