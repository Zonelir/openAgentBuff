import type {
  CompletionRequest,
  CompletionResponse,
  ModelProvider,
  ModelSource,
} from './types';

export interface RouterOptions {
  priority?: ModelSource[];
}

export interface CompleteOptions {
  preference?: ModelSource;
  allowOfficialFallback?: boolean;
  allowCrossAgent?: boolean;
}

export interface RoutingAttempt {
  providerId: string;
  source: ModelSource;
  error: string;
}

export class ModelRoutingError extends Error {
  readonly attempts: RoutingAttempt[];

  constructor(attempts: RoutingAttempt[]) {
    super(
      attempts.length
        ? 'No authorized model source succeeded.'
        : 'No available model source. Configure an agent, AgentBuff, or authorized cross-agent provider.',
    );
    this.name = 'ModelRoutingError';
    this.attempts = attempts;
  }
}

// Stop waiting even if an adapter does not cooperate with cancellation.
async function abortable<T>(signal: AbortSignal | undefined, run: () => T | Promise<T>): Promise<T> {
  if (!signal) return run();
  signal.throwIfAborted();
  let cancel: () => void;
  const aborted = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
  });
  try {
    return await Promise.race([aborted, run()]);
  } finally {
    signal.removeEventListener('abort', cancel!);
  }
}

export class ModelRouter {
  private readonly providers: ModelProvider[];
  private readonly priority: ModelSource[];

  constructor(providers: ModelProvider[], options: RouterOptions = {}) {
    this.providers = [...new Set(providers)];
    this.priority = [...new Set<ModelSource>(options.priority ?? ['agent', 'agentbuff', 'cross-agent'])];
  }

  async complete(
    request: CompletionRequest,
    options: CompleteOptions = {},
  ): Promise<CompletionResponse & { source: ModelSource; providerId: string }> {
    request.signal?.throwIfAborted();
    const preferred = options.preference ?? 'agent';
    const allowedSources = new Set<ModelSource>();
    if (preferred === 'agent') allowedSources.add('agent');
    if (preferred === 'agentbuff' || options.allowOfficialFallback === true) allowedSources.add('agentbuff');
    if (options.allowCrossAgent === true) allowedSources.add('cross-agent');
    const orderedSources = [...this.priority];
    if (options.preference && orderedSources.includes(preferred)) {
      orderedSources.splice(orderedSources.indexOf(preferred), 1);
      orderedSources.unshift(preferred);
    }

    const attempts: RoutingAttempt[] = [];

    for (const source of orderedSources) {
      if (!allowedSources.has(source)) continue;

      for (const provider of this.providers) {
        if (provider.source !== source) continue;
        if (source === 'cross-agent' && provider.bridgeTarget !== 'dsh') continue;

        try {
          if (provider.isAvailable && !(await abortable(request.signal, () => provider.isAvailable!(request.signal)))) continue;
          const response = await abortable(request.signal, () => provider.complete(request));
          request.signal?.throwIfAborted();
          if (!response.text || !response.text.trim()) {
            throw new Error('Model returned an empty response.');
          }

          return {
            ...response,
            source,
            providerId: provider.id,
          };
        } catch (error) {
          request.signal?.throwIfAborted();
          if (error instanceof Error && error.name === 'AbortError') throw error;
          attempts.push({
            providerId: provider.id,
            source,
            error: 'provider-failed',
          });
        }
      }
    }

    throw new ModelRoutingError(attempts);
  }
}
