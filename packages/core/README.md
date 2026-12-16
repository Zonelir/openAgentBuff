# @agentbuff/core

Framework-agnostic prompt optimization core for AgentBuff.

It provides:

- skip policy for greetings, acknowledgements, slash commands, precise edits, code-only messages, and bare references;
- three optimization modes: `smart`, `precision`, and `concise`;
- a token-efficient system prompt and response sanitizer;
- prompt-only token estimation (replaceable tokenizer);
- routing across the three model sources (`agent`, `agentbuff`, `cross-agent`);
- honest notice data for native UI, desktop, and skill surfaces;
- local undo/redo history.
- a bounded iterative optimization helper.

It does **not** call any model by itself. A platform adapter supplies a `ModelProvider`.

## Usage

```ts
import {
  ModelRouter,
  PromptHistory,
  PromptOptimizer,
  type ModelProvider,
} from '@agentbuff/core';

const dshHostProvider: ModelProvider = {
  id: 'dsh-host',
  source: 'agent',
  async complete(request) {
    // DSH adapter: call ctx.llm.stream with request.messages,
    // honoring request.maxTokens, request.temperature, and request.signal.
    return callHostModel(request); // adapter implementation, not bundled
  },
};

const optimizer = new PromptOptimizer({
  router: new ModelRouter([dshHostProvider]),
});

const history = new PromptHistory('帮我看看这个项目有没有什么问题，先不要改。');
// Keep history in sync with user edits via history.set(currentText).
const revision = history.revision;
const result = await optimizer.optimize({
  text: history.value,
  mode: 'concise',
  surface: 'native',
});

if (result.status === 'optimized' && history.applyIfCurrent(revision, result.optimized)) {
  console.log(result.notice?.oneLine); // ⚡ AgentBuff 已优化提示词 · 省流优化 ...

  // Undo/redo never calls a model.
  history.undo(); // result.original
  history.redo(); // result.optimized
}
```

## Modes

| Mode | Intent |
|---|---|
| `smart` | Infer necessary conditions and selectively suggest relevant quality checks |
| `precision` | Clarify scope and verifiable outcomes without inventing numerical targets |
| `concise` | Keep essential conditions while reducing unnecessary downstream output |

Output limits are added only when consistent with the user's intent. For example, a request for a full explanation must not be rewritten to "only give a one-line answer".

## Iterative optimization

`optimizeIteratively()` defaults to one round. Only request extra rounds with user consent. Finite limits are rounded down and clamped to 1–5; non-finite limits use one. No separate evaluator runs. `minImprovementTokens` is an optional input-length stopping heuristic, disabled by default, not a measure of downstream savings.

```ts
const run = await optimizeIteratively(optimizer, { text: draft }, { maxRounds: 2 });
// run.history: original and distinct valid candidates
// run.stoppedBecause: unchanged | failed | skipped | limit | no-token-improvement
```

`run.result` compares the original with the latest valid candidate even if a later round did not improve it or failed. Cancellation returns the original. Inspect `run.steps` for individual statuses, provider information and usage; `rounds` excludes skips and is not a provider request count. `run.result.model.usage` describes the candidate round only. `run.usage` aggregates reported usage over rounds, omitting fields missing from any non-skipped step. It cannot measure unreported provider retries or the downstream answer.

## Skip policy

`shouldSkip(text)` returns a reason before any model call:

- `empty`
- `slash-command` (`/command`, `!command`)
- `acknowledgement` (greetings, "好的", "继续", "谢谢", ...)
- `precise-edit` (short explicit edits such as "把按钮改成红色")
- `code-only`
- `reference-only` (URL or path only)
- `verbatim` (explicit requests for unchanged wording)
- `too-long` (default: 12,000 UTF-16 units including whitespace and optional context)

The limit is configurable through `PromptOptimizer({ maxInputChars })`.

## Model routing

Priority among authorized sources only:

```text
agent → agentbuff → cross-agent
```

- `agent`: the host agent's configured model/account.
- `agentbuff`: AgentBuff's quota-backed model service.
- `cross-agent`: explicitly authorized DSH bridge only.

Only `agent` is enabled by default. Select official usage with `modelSourcePreference: 'agentbuff'`, or authorize fallback with `allowOfficialFallback: true`. The router's `priority` limits and orders sources; it does not grant permission. A selection does not fall back to the host account.

Cross-agent requires both `allowCrossAgent: true` per request and a trusted provider declaring `bridgeTarget: 'dsh'`. This declaration is not authentication: the adapter must verify the local bridge and obtain informed consent before sending any text, including optional context. There is no global opt-in.

Pass an AbortSignal to cancel. `failed` with `error.code: 'aborted'` preserves the original and stops fallback; the adapter must also cancel its model request to limit billing. Report truncated or filtered results via `finishReason`. `invalid-rewrite` keeps the original and reported usage. Literal and intent checks are conservative heuristics, not a semantic guarantee. Review before sending.

Adapters should show the source before using a paid source and should never silently route an unconsented cross-agent request.

## Token estimates

`inputTokensBefore` / `inputTokensAfter` count **the user's prompt text only**. The optimizer's own system prompt is not included.

The default `HeuristicTokenCounter` is an approximation:

- CJK characters count as roughly one token each;
- other characters count as roughly four per token.

Pass a `tokenCounter` for exact model-specific counts. Actual optimizer usage is returned by adapters in `model.usage`.

`outputImpact` is deliberately qualitative. The core does not claim an exact percentage improvement before the model has run. Only show measured percentages after a benchmark or after comparing real usage data.

## Notice format

`result.notice` is returned only for substantive changes. An estimate of reduced output requires a newly detected output constraint, not just a mode selection. Otherwise the notice asks for review. Changes limited to common punctuation and whitespace keep the original without a notice.

```text
⚡ AgentBuff Skill 已优化提示词 · 省流优化 · 已限定回答范围，预计减少无效输出 · Agent 自身模型
```

For UI surfaces, prefer rendering the structured fields instead of printing `oneLine` as model output. A UI notice does not consume model output tokens.

## Platform adapter responsibilities

An adapter must:

1. Implement `ModelProvider` for the host model, AgentBuff service, or authorized bridge.
2. Decide when optimization is available (button, hook, skill invocation).
3. Keep the original prompt and expose compare / use-original actions.
4. Never send the optimized prompt automatically unless the user chose that mode.
5. Show the model source and quota owner when it matters.
6. Preserve attachments, selected text, and draft changes made while a request is in flight.

## Verification

```bash
pnpm typecheck
pnpm test
pnpm build
```

Current tests cover skip decisions, token estimation, prompt construction, response sanitization, routing/fallback, optimizer statuses, notice generation, and undo/redo history.
