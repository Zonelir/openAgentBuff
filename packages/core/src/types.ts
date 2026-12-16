export type OptimizationMode = 'smart' | 'precision' | 'concise';

/**
 * The only three model sources AgentBuff accepts.
 * - agent: the host agent's configured model / account
 * - agentbuff: AgentBuff's own quota-backed model service
 * - cross-agent: an explicitly authorized bridge to another local agent (DSH only for now)
 */
export type ModelSource = 'agent' | 'agentbuff' | 'cross-agent';

export type Surface = 'native' | 'desktop' | 'skill';

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

export interface CompletionRequest {
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  meta?: Record<string, unknown>;
}

export interface CompletionResponse {
  text: string;
  /** Adapters must mark incomplete generations instead of returning partial drafts. */
  finishReason?: 'stop' | 'length' | 'filtered' | 'error';
  usage?: TokenUsage;
  model?: string;
  source?: ModelSource;
  providerId?: string;
}

export interface ModelProvider {
  readonly id: string;
  readonly source: ModelSource;
  readonly bridgeTarget?: 'dsh';
  complete(request: CompletionRequest): Promise<CompletionResponse>;
  isAvailable?(signal?: AbortSignal): boolean | Promise<boolean>;
}

export interface TokenCounter {
  count(text: string): number;
  label?: string;
}

export interface OptimizeContext {
  conversation?: string;
  project?: string;
}

export interface OptimizeRequest {
  text: string;
  mode?: OptimizationMode;
  surface?: Surface;
  context?: OptimizeContext;
  modelSourcePreference?: ModelSource;
  allowOfficialFallback?: boolean;
  allowCrossAgent?: boolean;
  signal?: AbortSignal;
  maxOutputTokens?: number;
}

export interface OutputImpact {
  expected: 'reduce-output' | 'improve-clarity' | 'unknown';
  label: string;
  confidence: 'low' | 'medium' | 'high';
}

export interface OptimizationEstimate {
  /**
   * Token counts for the user's prompt text only. The optimizer's own
   * system prompt is not included here; adapters can use model.usage for it.
   */
  inputTokensBefore: number;
  inputTokensAfter: number;
  inputTokenDelta: number;
  inputTokenChangePercent: number | null;
  outputImpact: OutputImpact;
}

export interface OptimizeError {
  code: string;
  message: string;
}

export interface SkipDecision {
  skip: boolean;
  code?: string;
  reason?: string;
}

export type NoticeAction = 'compare' | 'use-original' | 'close';

export interface Notice {
  title: string;
  modeLabel: string;
  inputTokens: {
    before: number;
    after: number;
    delta: number;
    percent: number | null;
  };
  impact: OutputImpact;
  actions: NoticeAction[];
  oneLine: string;
  source?: {
    id: ModelSource;
    label: string;
  };
}

export interface OptimizeResult {
  status: 'optimized' | 'unchanged' | 'skipped' | 'failed';
  original: string;
  optimized: string;
  mode: OptimizationMode;
  surface: Surface;
  skip?: SkipDecision;
  error?: OptimizeError;
  estimate?: OptimizationEstimate;
  model?: {
    providerId: string;
    source: ModelSource;
    model?: string;
    usage?: TokenUsage;
  };
  notice?: Notice | null;
  /** Candidate that failed integrity validation; adapters may offer it with a warning. */
  candidate?: string;
  /** True when neither model pass produced a materially better safe prompt. */
  noImprovement?: boolean;
  durationMs: number;
}
