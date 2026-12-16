import { describe, expect, it } from 'vitest';
import {
  ModelRouter,
  ModelRoutingError,
  type CompletionRequest,
} from '../src';
import { MockProvider } from './helpers';

const request: CompletionRequest = {
  messages: [{ role: 'user', content: 'hello' }],
};

describe('ModelRouter', () => {
  it('uses the three-source priority and falls back on failure', async () => {
    const agent = new MockProvider('agent-1', 'agent', () => {
      throw new Error('agent unavailable');
    });
    const official = new MockProvider('buff-1', 'agentbuff', () => ({ text: 'optimized' }));

    const router = new ModelRouter([agent, official]);
    const result = await router.complete(request, { allowOfficialFallback: true });

    expect(result).toMatchObject({
      text: 'optimized',
      source: 'agentbuff',
      providerId: 'buff-1',
    });
    expect(agent.calls).toHaveLength(1);
    expect(official.calls).toHaveLength(1);
  });

  it('requires an explicit opt-in for cross-agent providers', async () => {
    const cross = Object.assign(new MockProvider('dsh-1', 'cross-agent', () => ({ text: 'from dsh' })), { bridgeTarget: 'dsh' as const });
    const router = new ModelRouter([cross]);

    await expect(router.complete(request)).rejects.toBeInstanceOf(ModelRoutingError);
    expect(cross.calls).toHaveLength(0);

    const allowed = await router.complete(request, { allowCrossAgent: true });
    expect(allowed.source).toBe('cross-agent');
    expect(allowed.text).toBe('from dsh');
    expect(cross.calls).toHaveLength(1);
  });

  it('honors the requested source preference before the default priority', async () => {
    const agent = new MockProvider('agent-1', 'agent', () => ({ text: 'agent' }));
    const official = new MockProvider('buff-1', 'agentbuff', () => ({ text: 'official' }));
    const router = new ModelRouter([agent, official]);

    const result = await router.complete(request, { preference: 'agentbuff' });
    expect(result.source).toBe('agentbuff');
    expect(official.calls).toHaveLength(1);
    expect(agent.calls).toHaveLength(0);
  });

  it('skips providers that report unavailable and retries empty results', async () => {
    const unavailable = new MockProvider('agent-1', 'agent', () => ({ text: 'never' }), false);
    const empty = new MockProvider('buff-empty', 'agentbuff', () => ({ text: '   ' }));
    const emptySecond = new MockProvider('buff-2', 'agentbuff', () => ({ text: 'second' }));

    const router = new ModelRouter([unavailable, empty, emptySecond]);
    const result = await router.complete(request, { allowOfficialFallback: true });

    expect(unavailable.calls).toHaveLength(0);
    expect(empty.calls).toHaveLength(1);
    expect(result.text).toBe('second');
    expect(result.providerId).toBe('buff-2');
  });

  it('does not try another provider after the signal is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const provider = new MockProvider('agent-1', 'agent', () => ({ text: 'never' }));
    const router = new ModelRouter([provider]);

    await expect(router.complete({ ...request, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(provider.calls).toHaveLength(0);
  });

  it('reports attempts when every provider fails', async () => {
    const broken = new MockProvider('broken', 'agent', () => {
      throw new Error('network down');
    });
    const router = new ModelRouter([broken]);

    try {
      await router.complete(request);
      expect.unreachable('complete should reject');
    } catch (error) {
      expect(error).toBeInstanceOf(ModelRoutingError);
      expect((error as ModelRoutingError).attempts).toEqual([
        { providerId: 'broken', source: 'agent', error: 'provider-failed' },
      ]);
    }
  });
});
