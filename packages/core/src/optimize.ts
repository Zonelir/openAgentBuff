import { buildNotice, outputImpactForMode } from './notice';
import { RETRY_INSTRUCTION, buildOptimizationMessages, buildQualityFallback, hasMultipleRequirements, isLimitedRewrite, needsQualityPass, qualityRetryInstruction } from './prompts';
import { ModelRouter, ModelRoutingError } from './router';
import { cosmeticChange, isTrivialRewrite, normalizeObviousTypos, preservesDraft, sanitizeOptimizedText } from './sanitize';
import { DEFAULT_MAX_INPUT_CHARS, shouldSkip } from './skip';
import { HeuristicTokenCounter, tokenChangePercent } from './token';
import type {
  OptimizationEstimate,
  OptimizationMode,
  OptimizeRequest,
  OptimizeResult,
  Surface,
  TokenCounter,
  TokenUsage,
} from './types';

function mergeUsage(current: TokenUsage | undefined, next: TokenUsage | undefined): TokenUsage | undefined {
  if (!current) return next;
  if (!next) return current;
  const merged: TokenUsage = {};
  for (const key of ['inputTokens', 'outputTokens', 'totalTokens'] as const) {
    const a = current[key];
    const b = next[key];
    if (a !== undefined && b !== undefined) merged[key] = a + b;
    else if (a !== undefined) merged[key] = a;
    else if (b !== undefined) merged[key] = b;
  }
  return merged;
}

function hasStructure(text: string): boolean {
  return /(?:^|\n)\s*(?:\d+[.)、]|[-*•])\s+/.test(text)
    || /(?:要求|约束|验收|交付|目标|步骤)\s*[：:]/.test(text);
}

export interface PromptOptimizerOptions {
  router: ModelRouter;
  tokenCounter?: TokenCounter;
  maxInputChars?: number;
  defaultMode?: OptimizationMode;
  defaultSurface?: Surface;
  maxOutputTokens?: number;
  temperature?: number;
}

export class PromptOptimizer {
  private readonly router: ModelRouter;
  private readonly tokenCounter: TokenCounter;
  private readonly maxInputChars: number;
  private readonly defaultMode: OptimizationMode;
  private readonly defaultSurface: Surface;
  private readonly maxOutputTokens: number;
  private readonly temperature: number;

  constructor(options: PromptOptimizerOptions) {
    this.router = options.router;
    this.tokenCounter = options.tokenCounter ?? new HeuristicTokenCounter();
    this.maxInputChars = options.maxInputChars ?? DEFAULT_MAX_INPUT_CHARS;
    this.defaultMode = options.defaultMode ?? 'smart';
    this.defaultSurface = options.defaultSurface ?? 'native';
    this.maxOutputTokens = options.maxOutputTokens ?? 2048;
    this.temperature = options.temperature ?? 0.2;
  }

  async optimize(request: OptimizeRequest): Promise<OptimizeResult> {
    const startedAt = Date.now();
    const original = request.text ?? '';
    const mode = request.mode ?? this.defaultMode;
    const surface = request.surface ?? this.defaultSurface;

    const contextLength = (request.context?.conversation?.length ?? 0) + (request.context?.project?.length ?? 0);
    const skip = shouldSkip(original, { maxInputChars: this.maxInputChars, contextChars: contextLength });

    if (skip.skip) {
      return {
        status: 'skipped',
        original,
        optimized: original,
        mode,
        surface,
        skip,
        durationMs: Date.now() - startedAt,
      };
    }

    let model: NonNullable<OptimizeResult['model']> | undefined;
    try {
      const inputTokensBefore = this.tokenCounter.count(original);
      const messages = buildOptimizationMessages(normalizeObviousTypos(original), mode, request.context);
      const retryMessages = messages.map((message, index) => (
        index === 0 ? { ...message, content: `${message.content}\n\n${RETRY_INSTRUCTION}` } : message
      ));
      const qualityRetryMessages = messages.map((message, index) => (
        index === 0 ? { ...message, content: `${message.content}\n\n${qualityRetryInstruction(original)}` } : message
      ));
      let cleaned = '';
      let bestCandidate: string | undefined;
      let qualityRetryPending = false;
      const multiRequirement = hasMultipleRequirements(original);
      const noImprovementResult = (): OptimizeResult => ({
        status: 'unchanged', original, optimized: original, mode, surface,
        ...(model ? { model } : {}), noImprovement: true,
        durationMs: Date.now() - startedAt,
      });
      let selectedMessages = messages;
      const completeModel = async (attempt: number, messagesToSend: typeof messages) => {
        const completionRequest = {
          messages: messagesToSend,
          maxTokens: request.maxOutputTokens ?? this.maxOutputTokens,
          temperature: this.temperature,
          ...(request.signal ? { signal: request.signal } : {}),
          meta: {
            purpose: 'agentbuff.prompt-optimize',
            mode,
            surface,
            attempt: attempt + 1,
          },
        };
        const routingOptions = {
          ...(request.modelSourcePreference ? { preference: request.modelSourcePreference } : {}),
          allowOfficialFallback: request.allowOfficialFallback === true,
          ...(request.allowCrossAgent !== undefined ? { allowCrossAgent: request.allowCrossAgent } : {}),
        };
        try {
          return await this.router.complete(completionRequest, routingOptions);
        } catch (error) {
          const aborted = request.signal?.aborted || (error instanceof Error && error.name === 'AbortError');
          const noModel = error instanceof ModelRoutingError && error.attempts.length === 0;
          if (aborted || noModel) throw error;
          // One immediate retry for a transient provider failure. Validation
          // retries remain a separate, stricter pass.
          return await this.router.complete(completionRequest, routingOptions);
        }
      };

      for (let attempt = 0; attempt < 2; attempt += 1) {
        let response;
        try {
          response = await completeModel(attempt, selectedMessages);
        } catch (error) {
          // A quality retry is optional. If it fails, keep the valid first
          // candidate instead of turning an optional improvement into failure.
          const aborted = request.signal?.aborted || (error instanceof Error && error.name === 'AbortError');
          if (aborted) throw error;
          if (attempt === 1 && qualityRetryPending) {
            if (bestCandidate) {
              cleaned = bestCandidate;
              break;
            }
            const fallback = buildQualityFallback(original);
            if (fallback) {
              cleaned = fallback;
              break;
            }
            return noImprovementResult();
          }
          throw error;
        }

        request.signal?.throwIfAborted();
        const nextModel: NonNullable<OptimizeResult['model']> = {
          providerId: response.providerId,
          source: response.source,
          ...(response.model !== undefined ? { model: response.model } : {}),
        };
        const mergedUsage = mergeUsage(model?.usage, response.usage);
        if (mergedUsage) nextModel.usage = mergedUsage;
        model = nextModel;
        cleaned = response.text.trim() === original.trim() ? original : sanitizeOptimizedText(response.text);
        if (response.text.trim() === original.trim()) {
          cleaned = original;
          break;
        }
        const cosmetic = cosmeticChange(original, cleaned)
          && (!/[？?]/.test(original) || /[？?]/.test(cleaned));
        const valid = (!response.finishReason || response.finishReason === 'stop')
          && !!cleaned
          && (cosmetic || preservesDraft(original, cleaned));
        if (cosmetic && !normalizeObviousTypos(original).includes(cleaned.trim())) {
          if (attempt === 0) {
            selectedMessages = qualityRetryMessages;
            qualityRetryPending = true;
            continue;
          }
          return noImprovementResult();
        }
        const shouldImprove = needsQualityPass(original);
        const sufficient = multiRequirement
          ? hasStructure(cleaned) && !isTrivialRewrite(original, cleaned)
          : !isTrivialRewrite(original, cleaned);
        if (attempt === 0) {
          const needsQualityRetry = valid && shouldImprove && !sufficient && !isLimitedRewrite(original);
          if (valid && !needsQualityRetry) break;
          if (valid && sufficient) bestCandidate = cleaned;
          qualityRetryPending = needsQualityRetry;
          selectedMessages = needsQualityRetry ? qualityRetryMessages : retryMessages;
          continue;
        }
        if (valid) {
          if (shouldImprove && !sufficient) {
            if (bestCandidate) {
              cleaned = bestCandidate;
              break;
            }
            const fallback = buildQualityFallback(original);
            if (fallback) {
              cleaned = fallback;
              break;
            }
            return noImprovementResult();
          }
          break;
        }
        if (attempt === 1) {
          if (shouldImprove && !isLimitedRewrite(original)) {
            const fallback = buildQualityFallback(original);
            if (fallback) {
              cleaned = fallback;
              break;
            }
          }
          return noImprovementResult();
        }
      }

      const optimized = cleaned;
      const inputTokensAfter = this.tokenCounter.count(optimized);
      const estimate: OptimizationEstimate = {
        inputTokensBefore,
        inputTokensAfter,
        inputTokenDelta: inputTokensAfter - inputTokensBefore,
        inputTokenChangePercent: tokenChangePercent(inputTokensBefore, inputTokensAfter),
        outputImpact: outputImpactForMode(mode, original, optimized),
      };

      const result: OptimizeResult = {
        status: optimized === original ? 'unchanged' : 'optimized',
        original,
        optimized,
        mode,
        surface,
        estimate,
        ...(model ? { model } : {}),
        durationMs: Date.now() - startedAt,
      };

      if (result.status === 'optimized') {
        result.notice = buildNotice(result);
      }

      return result;
    } catch (error) {
      const aborted = request.signal?.aborted || (error instanceof Error && error.name === 'AbortError');
      const code = aborted ? 'aborted' :
        error instanceof ModelRoutingError
          ? error.attempts.length === 0
            ? 'no-model'
            : 'model-failed'
          : 'optimization-failed';
      const message = aborted ? '优化已取消。' :
        code === 'no-model' ? '当前会话没有可用模型，请先在模型选择器中选择模型。' :
        code === 'model-failed' ? '模型调用失败，已自动重试仍失败。请稍后重试或检查模型来源。' :
        '优化过程发生异常，请稍后重试。';
      return {
        status: 'failed',
        ...(model ? { model } : {}),
        original,
        optimized: original,
        mode,
        surface,
        error: { code, message },
        durationMs: Date.now() - startedAt,
      };
    }
  }
}
