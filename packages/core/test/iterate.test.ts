import { describe, expect, it } from 'vitest';
import { ModelRouter, PromptOptimizer, optimizeIteratively } from '../src';
import { MockProvider } from './helpers';

describe('optimizeIteratively', () => {
  it('bounds rounds and stops when the model returns the same draft', async () => {
    const provider = new MockProvider('host', 'agent', () => ({
      text: '分析项目并列出问题及依据。验收：每个问题对应具体模块。', usage: { inputTokens: 20, outputTokens: 10 },
    }));
    const optimizer = new PromptOptimizer({ router: new ModelRouter([provider]) });
    const result = await optimizeIteratively(optimizer, { text: '看看项目有什么问题' }, { maxRounds: 4 });
    expect(result.rounds).toBe(2);
    expect(result.stoppedBecause).toBe('unchanged');
    expect(result.result).toMatchObject({ status: 'optimized', original: '看看项目有什么问题', optimized: '分析项目并列出问题及依据。验收：每个问题对应具体模块。' });
    expect(result.steps.map(step => step.status)).toEqual(['optimized', 'unchanged']);
    expect(result.usage).toEqual({ inputTokens: 40, outputTokens: 20, totalTokens: 60 });
    expect(result.history).toEqual(['看看项目有什么问题', '分析项目并列出问题及依据。验收：每个问题对应具体模块。']);
  });

  it('stops when a second round cannot reduce the prompt estimate', async () => {
    const provider = new MockProvider('host', 'agent', () => ({
      text: '一个更长的分析请求，请列出所有问题和详细建议。',
    }));
    const optimizer = new PromptOptimizer({ router: new ModelRouter([provider]) });
    const result = await optimizeIteratively(optimizer, { text: '分析项目' }, { maxRounds: 3, minImprovementTokens: 1 });
    expect(result.rounds).toBe(1);
    expect(result.stoppedBecause).toBe('no-token-improvement');
    expect(result.history).toEqual(['分析项目', result.result.optimized]);
  });

  it.each([undefined, 0, -1, 1.5, NaN, Infinity])('runs one round for %s', async maxRounds => {
    const host = new MockProvider('host', 'agent', () => ({ text: '请检查当前项目，列出具体问题及依据。验收：每项问题对应相关模块。' }));
    const optimizer = new PromptOptimizer({ router: new ModelRouter([host]), defaultMode: 'precision' });
    const run = await optimizeIteratively(optimizer, { text: '帮我检查项目' }, maxRounds === undefined ? {} : { maxRounds });
    expect(run.rounds).toBe(1);
    expect(host.calls).toHaveLength(1);
    expect(run.result.mode).toBe('precision');
    expect(run.usage).toEqual({});
  });

  it('reports zero rounds and no failure for a skip', async () => {
    const optimizer = new PromptOptimizer({ router: new ModelRouter([]) });
    const run = await optimizeIteratively(optimizer, { text: '你好' });
    expect(run).toMatchObject({ rounds: 0, stoppedBecause: 'skipped', usage: { totalTokens: 0 } });
  });

  it('does not offer an earlier draft for application after cancellation', async () => {
    const controller = new AbortController();
    let calls = 0;
    const host = new MockProvider('host', 'agent', () => {
      if (++calls === 2) controller.abort();
      return { text: '分析当前项目' };
    });
    const optimizer = new PromptOptimizer({ router: new ModelRouter([host]) });
    const text = '帮我分析项目';
    const run = await optimizeIteratively(optimizer, { text, signal: controller.signal }, { maxRounds: 3 });
    expect(run.result).toMatchObject({ status: 'failed', original: text, optimized: text, error: { code: 'aborted' } });
    expect(run.result.notice).toBeUndefined();
    expect(host.calls).toHaveLength(2);
  });

  it('keeps a good candidate on later failure and does not invent missing usage', async () => {
    let calls = 0;
    const host = new MockProvider('host', 'agent', () => {
      if (++calls > 1) throw Error('offline');
      return { text: '分析当前项目并列出问题及依据。验收：每项问题对应具体模块。', usage: { outputTokens: 10 } };
    });
    const optimizer = new PromptOptimizer({ router: new ModelRouter([host]) });
    const run = await optimizeIteratively(optimizer, { text: '帮我分析项目' }, { maxRounds: 2 });
    expect(run).toMatchObject({ rounds: 2, stoppedBecause: 'failed', result: { status: 'optimized', optimized: '分析当前项目并列出问题及依据。验收：每项问题对应具体模块。' } });
    expect(run.usage.outputTokens).toBeUndefined();
    expect(run.steps[0]?.model?.usage?.outputTokens).toBe(10);
  });
});
