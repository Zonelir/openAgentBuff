import type { OptimizationMode, OptimizeRequest, OptimizeResult, TokenUsage } from './types';
import { PromptOptimizer } from './optimize';
import { buildNotice, outputImpactForMode } from './notice';
import { tokenChangePercent } from './token';
import { cosmeticChange, preservesDraft } from './sanitize';

export interface IterativeOptimizeOptions {
  maxRounds?: number;
  mode?: OptimizationMode;
  minImprovementTokens?: number;
}

export interface IterativeOptimizeResult {
  result: OptimizeResult;
  rounds: number;
  history: string[];
  stoppedBecause: 'unchanged' | 'failed' | 'skipped' | 'limit' | 'no-token-improvement';
  steps: OptimizeResult[];
  usage: TokenUsage;
}

function totalUsage(steps: OptimizeResult[]): TokenUsage {
  const usage: TokenUsage = {};
  const calls = steps.filter(step => step.status !== 'skipped');
  for (const key of ['inputTokens', 'outputTokens', 'totalTokens'] as const) {
    let sum = 0;
    for (const step of calls) {
      const tokens = step.model?.usage;
      const count = tokens?.[key] ?? (key === 'totalTokens' && tokens?.inputTokens !== undefined && tokens.outputTokens !== undefined
        ? tokens.inputTokens + tokens.outputTokens : undefined);
      if (count === undefined || !Number.isSafeInteger(count) || count < 0) {
        sum = NaN;
        break;
      }
      sum += count;
    }
    if (Number.isSafeInteger(sum)) usage[key] = sum;
  }
  return usage;
}

/** Bounded multi-round optimization. */
export async function optimizeIteratively(
  optimizer: PromptOptimizer,
  request: OptimizeRequest,
  options: IterativeOptimizeOptions = {},
): Promise<IterativeOptimizeResult> {
  const requested = options.maxRounds ?? 1;
  const maxRounds = Number.isFinite(requested) ? Math.max(1, Math.min(Math.floor(requested), 5)) : 1;
  const minImprovementTokens = Math.max(0, options.minImprovementTokens ?? 0);
  const history = [request.text];
  const steps: OptimizeResult[] = [];
  let current = request.text;
  let candidate: OptimizeResult | undefined;
  let stoppedBecause: IterativeOptimizeResult['stoppedBecause'] = 'limit';

  for (let round = 1; round <= maxRounds; round += 1) {
    const step = await optimizer.optimize({ ...request, ...(options.mode ? { mode: options.mode } : {}), text: current });
    steps.push(step);
    if (step.status !== 'optimized') {
      stoppedBecause = step.status;
      break;
    }
    if (!preservesDraft(request.text, step.optimized)) {
      stoppedBecause = 'failed';
      break;
    }
    if (history.some(draft => cosmeticChange(draft, step.optimized))) {
      stoppedBecause = 'unchanged';
      break;
    }
    candidate = step;
    current = step.optimized;
    history.push(current);
    if (round < maxRounds && minImprovementTokens > 0 && step.estimate && -step.estimate.inputTokenDelta < minImprovementTokens) {
      stoppedBecause = 'no-token-improvement';
      break;
    }
  }

  const last = steps[steps.length - 1]!;
  const cancelled = last.error?.code === 'aborted';
  const result = { ...(cancelled ? last : candidate ?? last), original: request.text,
    optimized: cancelled ? request.text : current, durationMs: steps.reduce((ms, step) => ms + step.durationMs, 0) };
  const before = steps[0]?.estimate?.inputTokensBefore;
  if (result.estimate && before !== undefined) {
    const after = result.estimate.inputTokensAfter;
    result.estimate = { ...result.estimate, inputTokensBefore: before, inputTokenDelta: after - before,
      inputTokenChangePercent: tokenChangePercent(before, after), outputImpact: outputImpactForMode(result.mode, request.text, current) };
    if (candidate) result.notice = buildNotice(result);
  }
  const rounds = steps.filter(step => step.status !== 'skipped').length;
  return { result, rounds, history, steps, usage: totalUsage(steps), stoppedBecause };
}
