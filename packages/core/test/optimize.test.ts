import { describe, expect, it } from 'vitest';
import { ModelRouter, PromptOptimizer, normalizeObviousTypos } from '../src';
import { MockProvider } from './helpers';

function makeOptimizer(responseText = '请结合当前项目风格实现登录页面。要求：\n1. 考虑表单校验、错误反馈和防止重复提交；\n2. 优先复用已有组件并适配常见屏幕。\n验收：用户可完成登录，错误状态清晰可见。') {
  const provider = new MockProvider('agent-1', 'agent', () => ({
    text: responseText,
    model: 'test-model',
    usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
  }));
  return {
    provider,
    optimizer: new PromptOptimizer({ router: new ModelRouter([provider]) }),
  };
}

describe('PromptOptimizer', () => {
  it('normalizes obvious technical typos only in technical context', () => {
    expect(normalizeObviousTypos('请审核插件是否可以闭园')).toBe('请审核插件是否可以闭源');
    expect(normalizeObviousTypos('请审核插件是否可以开园')).toBe('请审核插件是否可以开源');
    expect(normalizeObviousTypos('公园今天闭园')).toBe('公园今天闭园');
    expect(normalizeObviousTypos('把影响的部分在不改变原意的基础上都用自己的语言改写，然后我要闭园'))
      .toBe('把影响的部分在不改变原意的基础上都用自己的语言改写，然后我要闭源');
    expect(normalizeObviousTypos('改写公园闭园通知，不改变原意')).toBe('改写公园闭园通知，不改变原意');
  });

  it('optimizes a substantive prompt and builds an honest default notice', async () => {
    const { optimizer, provider } = makeOptimizer();

    const result = await optimizer.optimize({
      text: '帮我做一个登录页面，要好看一点',
      mode: 'smart',
    });

    expect(result.status).toBe('optimized');
    expect(result.optimized).toBe('请结合当前项目风格实现登录页面。要求：\n1. 考虑表单校验、错误反馈和防止重复提交；\n2. 优先复用已有组件并适配常见屏幕。\n验收：用户可完成登录，错误状态清晰可见。');
    expect(result.model).toMatchObject({
      providerId: 'agent-1',
      source: 'agent',
      model: 'test-model',
    });
    expect(result.estimate?.inputTokensBefore).toBeGreaterThan(0);
    expect(result.notice?.title).toBe('AgentBuff 已优化提示词');
    expect(result.notice?.modeLabel).toBe('智能优化');
    expect(result.notice?.oneLine).toContain('请确认优化稿');
    expect(result.notice?.impact.expected).toBe('unknown');
    expect(result.notice?.oneLine).not.toMatch(/\d+%/);
    expect(provider.calls[0]?.messages[1]).toEqual({
      role: 'user',
      content: '帮我做一个登录页面，要好看一点',
    });
  });

  it('skips without calling the model', async () => {
    const { optimizer, provider } = makeOptimizer();

    const result = await optimizer.optimize({ text: '你好' });

    expect(result.status).toBe('skipped');
    expect(result.skip).toMatchObject({ skip: true, code: 'acknowledgement' });
    expect(result.notice).toBeUndefined();
    expect(provider.calls).toHaveLength(0);
  });

  it('marks an identical rewrite as unchanged and does not show a notice', async () => {
    const original = '请修复登录页的报错，并运行相关测试。';
    const { optimizer } = makeOptimizer(original);

    const result = await optimizer.optimize({ text: original });

    expect(result.status).toBe('unchanged');
    expect(result.optimized).toBe(original);
    expect(result.notice).toBeUndefined();
  });

  it('sanitizes a fenced or labeled model response', async () => {
    const detailed = '请分析登录页报错原因，列出相关依据和建议。验收：每条建议对应具体问题。';
    const { optimizer } = makeOptimizer(`优化后的提示词：\n\`\`\`text\n${detailed}\n\`\`\``);

    const result = await optimizer.optimize({ text: '帮我看看登录页为什么报错' });

    expect(result.status).toBe('optimized');
    expect(result.optimized).toBe(detailed);
  });

  it('unwraps a JSON transport echo before returning the optimized draft', async () => {
    const { optimizer } = makeOptimizer(
      '{"originalPrompt":"请分析登录页报错原因，列出相关依据和建议。验收：每条建议对应具体问题。"}',
    );
    const result = await optimizer.optimize({ text: '帮我看看登录页为什么报错' });
    expect(result.status).toBe('optimized');
    expect(result.optimized).toBe('请分析登录页报错原因，列出相关依据和建议。验收：每条建议对应具体问题。');
  });

  it('automatically retries once with a conservative instruction after a rejected rewrite', async () => {
    let calls = 0;
    const host = new MockProvider('host', 'agent', () => ({
      text: ++calls === 1 ? '请修复登录页报错' : '请分析登录页报错原因，列出依据和建议。验收：每条建议对应一个可观察问题。',
    }));
    const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
      text: '帮我看看登录页为什么报错',
    });
    expect(result.status).toBe('optimized');
    expect(result.optimized).toBe('请分析登录页报错原因，列出依据和建议。验收：每条建议对应一个可观察问题。');
    expect(host.calls).toHaveLength(2);
    expect(host.calls[1]?.messages[0]?.content).toContain('上一版改写未通过安全校验');
  });

  it('retries a transient model provider failure once before giving up', async () => {
    let calls = 0;
    const host = new MockProvider('host', 'agent', () => {
      if (++calls === 1) throw new Error('transient');
      return { text: '请分析登录页报错原因，列出依据和建议。验收：每条建议对应一个可观察问题。' };
    });
    const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
      text: '看看登录页为什么报错',
    });
    expect(result.status).toBe('optimized');
    expect(host.calls).toHaveLength(2);
  });

  it('retries a cosmetic-only result to obtain a structured rewrite', async () => {
    let calls = 0;
    const host = new MockProvider('host', 'agent', () => ({
      text: ++calls === 1
        ? '帮我做个登录页面。'
        : '请实现登录页面。要求：\n1. 提供表单校验和错误反馈；\n2. 避免重复提交；\n3. 完成后验证主要交互。',
    }));
    const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
      text: '帮我做个登录页面',
    });
    expect(result.status).toBe('optimized');
    expect(result.optimized).toContain('要求：');
    expect(host.calls).toHaveLength(2);
    expect(host.calls[1]?.messages[0]?.content).toContain('上一版几乎原样返回');
  });

  it('retries a near-identical result with only a filler-word addition', async () => {
    let calls = 0;
    const host = new MockProvider('host', 'agent', () => ({
      text: ++calls === 1
        ? '无需修改的反馈也需要给用户提供一些情绪价值。'
        : '当无需修改时，请给出积极、清晰的反馈。要求：\n1. 明确说明可以直接发送；\n2. 肯定用户已经写清楚的部分；\n3. 不夸大效果。',
    }));
    const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
      text: '无需修改的反馈需要给用户提供一些情绪价值',
    });
    expect(result.status).toBe('optimized');
    expect(result.optimized).toContain('要求：');
    expect(host.calls).toHaveLength(2);
  });

  it('returns a structured first-party fallback if both model passes stay near-identical', async () => {
    const host = new MockProvider('host', 'agent', () => ({
      text: '无需修改的反馈也需要给用户提供一些情绪价值。',
    }));
    const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
      text: '无需修改的反馈需要给用户提供一些情绪价值',
    });
    expect(result.status).toBe('optimized');
    expect(result.optimized).toContain('目标：');
    expect(result.optimized).toContain('交付与验收：');
    expect(host.calls).toHaveLength(2);
  });

  it('returns a grounded structured fallback for a specific request', async () => {
    const host = new MockProvider('host', 'agent', () => ({ text: '检查' }));
    const original = '请检查 /tmp/data.csv，先分析';
    const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({ text: original });
    expect(result.status).toBe('optimized');
    expect(result.optimized).toContain('目标：');
    expect(result.optimized).toContain('/tmp/data.csv');
  });

  it('returns the original text on failure', async () => {
    const failing = new MockProvider('broken', 'agent', () => {
      throw new Error('network down');
    });
    const optimizer = new PromptOptimizer({ router: new ModelRouter([failing]) });

    const result = await optimizer.optimize({ text: '帮我优化这个页面的设计' });

    expect(result.status).toBe('failed');
    expect(result.optimized).toBe('帮我优化这个页面的设计');
    expect(result.error?.code).toBe('model-failed');
    expect(result.notice).toBeUndefined();
  });

  it('returns no-model when no provider is configured', async () => {
    const optimizer = new PromptOptimizer({ router: new ModelRouter([]) });

    const result = await optimizer.optimize({ text: '帮我优化这个页面的设计' });

    expect(result.status).toBe('failed');
    expect(result.error?.code).toBe('no-model');
  });

  it('passes optional context and mode into the optimizer request', async () => {
    const { optimizer, provider } = makeOptimizer();

    await optimizer.optimize({
      text: '继续完善这个页面。',
      mode: 'concise',
      surface: 'skill',
      context: { conversation: 'The project uses Vue 3.' },
      allowCrossAgent: false,
    });

    const call = provider.calls[0];
    expect(call?.messages[0]?.content).toContain('Mode: concise');
    expect(call?.messages[1]?.content).toContain('The project uses Vue 3.');
    expect(call?.meta).toMatchObject({ mode: 'concise', surface: 'skill' });
  });

  it('uses the skill title when the surface is skill', async () => {
    const { optimizer } = makeOptimizer('分析文件数据，检查统计口径并列出关键发现。验收：每项发现能追溯到数据。');
    const result = await optimizer.optimize({
      text: '帮我分析一下这个文件的数据',
      surface: 'skill',
      mode: 'concise',
    });
    expect(result.notice?.title).toBe('AgentBuff Skill 已优化提示词');
    expect(result.notice?.oneLine).toContain('请确认优化稿');
  });
});
