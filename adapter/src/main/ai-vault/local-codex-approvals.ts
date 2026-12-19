import { codexApprovalItem } from '../codex/structured/prompts/codex-structured-prompt-items'
import { isCodexMcpToolApproval } from '../codex/structured/prompts/codex-mcp-tool-approval'
import { codexMcpFormPresentation } from '../codex/structured/prompts/codex-mcp-form-elicitation'
import { chatApprovalFromJournal } from '../../shared/native-chat/input/native-chat-interactive-prompt'
import { questionCardSchema } from '../../shared/ai-vault/contracts/local-codex-questions'

export function desktopApproval(method: string, params: Record<string, unknown>, raw: unknown) {
  const mcp = method === 'mcpServer/elicitation/request'
  if (
    !mcp &&
    method !== 'item/commandExecution/requestApproval' &&
    method !== 'item/fileChange/requestApproval'
  ) {
    return null
  }
  const expected = JSON.stringify([method, raw])
  if (mcp && !isCodexMcpToolApproval(params)) {
    if (/"format":"password"|"isSecret":true/.test(expected)) {
      return null
    }
    const form = codexMcpFormPresentation(params)
    if (form?.body.kind !== 'question' || !form.body.questions?.length) {
      return null
    }
    const questions = form.body.questions
    if (questions.some((q) => new Set(q.options.map((o) => o.label)).size !== q.options.length)) {
      return null
    }
    return {
      expected,
      rows: questions.map((q) => ({
        id: q.id,
        question: q.question,
        options: q.options.map((o) => ({ label: o.label })),
        required: true as const,
        multiSelect: !!q.multiSelect,
        allowOther: !!q.freeTextQuestionId || !q.options.length
      })),
      respond: (answers: { selected: string[]; other: string | null }[]) =>
        form.reply({
          kind: 'answers',
          answers: questions.map((q, i) => ({
            questionId: q.id,
            optionIds: answers[i]!.selected.map(
              (label) => q.options.find((o) => o.label === label)!.id
            ),
            ...(answers[i]!.other ? { other: answers[i]!.other! } : {})
          }))
        })
    }
  }
  const body = codexApprovalItem({ method, params, detail: null })
  const options = body.options.filter(
    (o) =>
      (o.id === 'accept' || o.id === (mcp ? 'cancel' : 'decline')) &&
      (!Array.isArray(params.availableDecisions) || params.availableDecisions.includes(o.id))
  )
  if (!options.length) {
    return null
  }
  const approval = questionCardSchema.shape.approval
    .unwrap()
    .parse(chatApprovalFromJournal({ ...body, options }))
  if (typeof params.cwd === 'string') {
    approval.description = params.cwd
  }
  if (typeof params.reason === 'string') {
    approval.decisionReason = params.reason
  }
  return {
    expected,
    approval,
    rows: [
      {
        id: 'decision',
        question: body.title,
        options: options.map((o) => ({ label: o.label })),
        required: true as const,
        multiSelect: false,
        allowOther: false
      }
    ],
    respond: (answers: { selected: string[] }[]) => {
      const decision = options.find((o) => o.label === answers[0]?.selected[0])?.id
      if (!decision) {
        throw new Error('Unknown decision')
      }
      if (!mcp) {
        return decision
      }
      return decision === 'accept'
        ? { action: 'accept', content: null, _meta: null }
        : { action: 'cancel', content: null, _meta: { codex_approval_cancellation_reason: 'user' } }
    }
  }
}
