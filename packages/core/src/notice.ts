import type {
  ModelSource,
  Notice,
  OptimizationMode,
  OptimizeResult,
  OutputImpact,
} from './types';

export const MODE_LABELS: Record<OptimizationMode, string> = {
  smart: '智能优化',
  precision: '精准优化',
  concise: '省流优化',
};

export const SOURCE_LABELS: Record<ModelSource, string> = {
  agent: 'Agent 自身模型',
  agentbuff: 'AgentBuff 官方额度',
  'cross-agent': '跨 Agent（DSH）',
};

export function outputImpactForMode(_mode: OptimizationMode, before = '', after = ''): OutputImpact {
  const concise = /(?:仅|只)(?:需|要)?(?:输出|列出|返回|提供|给出)|简要(?:说明|回答)|简洁回答|\b(?:answer briefly|return only|only output)\b/i;
  if (concise.test(after) && !concise.test(before)) {
    return { expected: 'reduce-output', label: '已限定回答范围，预计减少无效输出', confidence: 'low' };
  }
  return { expected: 'unknown', label: '请确认优化稿', confidence: 'low' };
}

export function buildNotice(
  result: Pick<OptimizeResult, 'status' | 'mode' | 'surface' | 'estimate' | 'model'>,
): Notice | null {
  if (result.status !== 'optimized' || !result.estimate) return null;

  const { mode, estimate } = result;
  const title = result.surface === 'skill' ? 'AgentBuff Skill 已优化提示词' : 'AgentBuff 已优化提示词';
  const modeLabel = MODE_LABELS[mode];
  const inputTokens = {
    before: estimate.inputTokensBefore,
    after: estimate.inputTokensAfter,
    delta: estimate.inputTokenDelta,
    percent: estimate.inputTokenChangePercent,
  };

  const source = result.model
    ? {
        id: result.model.source,
        label: SOURCE_LABELS[result.model.source],
      }
    : undefined;

  return {
    title,
    modeLabel,
    inputTokens,
    impact: estimate.outputImpact,
    actions: ['compare', 'use-original', 'close'],
    oneLine: `⚡ ${title} · ${modeLabel} · ${estimate.outputImpact.label}${source ? ` · ${source.label}` : ''}`,
    ...(source ? { source } : {}),
  };
}
