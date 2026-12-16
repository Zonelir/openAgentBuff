export type {
  ChatMessage,
  CompletionRequest,
  CompletionResponse,
  ModelProvider,
  ModelSource,
  Notice,
  NoticeAction,
  OptimizationEstimate,
  OptimizationMode,
  OptimizeContext,
  OptimizeError,
  OptimizeRequest,
  OptimizeResult,
  OutputImpact,
  SkipDecision,
  Surface,
  TokenCounter,
  TokenUsage,
} from './types';

export { HeuristicTokenCounter, tokenChangePercent } from './token';
export { DEFAULT_MAX_INPUT_CHARS, shouldSkip, type SkipOptions } from './skip';
export { BASE_SYSTEM_PROMPT, MODE_INSTRUCTIONS, buildOptimizationMessages, buildQualityFallback, hasMultipleRequirements, isLimitedRewrite, needsQualityPass, qualityRetryInstruction, wantsQualityRewrite } from './prompts';
export { shouldGate, clarificationPolicy } from './clarification';
export { normalizeObviousTypos, sanitizeOptimizedText } from './sanitize';
export {
  ModelRouter,
  ModelRoutingError,
  type CompleteOptions,
  type RouterOptions,
  type RoutingAttempt,
} from './router';
export {
  MODE_LABELS,
  SOURCE_LABELS,
  buildNotice,
  outputImpactForMode,
} from './notice';
export { PromptOptimizer, type PromptOptimizerOptions } from './optimize';
export {
  optimizeIteratively,
  type IterativeOptimizeOptions,
  type IterativeOptimizeResult,
} from './iterate';
export {
  PromptHistory,
  type PromptHistorySnapshot,
} from './history';
