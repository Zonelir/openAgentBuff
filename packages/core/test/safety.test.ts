import { expect, it } from 'vitest';
import { ModelRouter, PromptHistory, PromptOptimizer, shouldSkip, sanitizeOptimizedText } from '../src';
import { MockProvider } from './helpers';

const text = '请分析这个项目';
const request = { messages: [] };

it('does not use official quota on host failure without permission', async () => {
  const host = new MockProvider('host', 'agent', () => { throw Error('sensitive draft'); });
  const cloud = new MockProvider('cloud', 'agentbuff', () => ({ text: '分析当前项目' }));
  const optimizer = new PromptOptimizer({ router: new ModelRouter([host, cloud]) });
  const result = await optimizer.optimize({ text });
  expect(result.status).toBe('failed');
  expect(result.error?.message).not.toContain('sensitive');
  expect(cloud.calls).toHaveLength(0);
  expect((await optimizer.optimize({ text, allowOfficialFallback: true })).model?.source).toBe('agentbuff');
});

it('rejects an unmarked bridge even with a plausible id', async () => {
  const other = new MockProvider('dsh', 'cross-agent', () => ({ text }));
  await expect(new ModelRouter([other]).complete(request, { allowCrossAgent: true })).rejects.toThrow();
  expect(other.calls).toHaveLength(0);
});

it('cannot bypass a restricted source list via preference', async () => {
  const cloud = new MockProvider('cloud', 'agentbuff', () => ({ text }));
  const router = new ModelRouter([cloud], { priority: ['agent'] });
  await expect(router.complete(request, { preference: 'agentbuff' })).rejects.toThrow();
  expect(cloud.calls).toHaveLength(0);
});

it('cancels during availability checks before dispatch', async () => {
  const controller = new AbortController();
  const host = new MockProvider('host', 'agent', () => ({ text }), () => { controller.abort(); return true; });
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({ text, signal: controller.signal });
  expect(result.error?.code).toBe('aborted');
  expect(host.calls).toHaveLength(0);
});

it('stops waiting for an uncooperative model without falling back', async () => {
  const controller = new AbortController();
  const host = new MockProvider('host', 'agent', () => {
    controller.abort();
    return new Promise<never>(() => {});
  });
  const cloud = new MockProvider('cloud', 'agentbuff', () => ({ text }));
  const optimizer = new PromptOptimizer({ router: new ModelRouter([host, cloud]) });
  const result = await optimizer.optimize({ text, signal: controller.signal, allowOfficialFallback: true });
  expect(result).toMatchObject({ optimized: text, error: { code: 'aborted' } });
  expect(cloud.calls).toHaveLength(0);
});

it.each([
  ['帮我看看登录页为什么报错', '请修复登录页报错'],
  ['检查代码，不要修改', '检查并修改代码'],
  ['检查配置，不要修改文件', '检查配置，不要修改文件名，可以修改文件内容'],
  ['请分析 `a()` 的返回值', '请分析 `b()` 的返回值'],
  ['请检查 /tmp/data.csv，先分析', '分析 /tmp/other.csv'],
  ['检查 src/data.csv，先分析', '分析 tests/data.csv'],
  ['生成 10 页幻灯片', '生成 20 页幻灯片'],
  ['检查当前项目', '/clear'],
])('rejects risky rewrite of %s', async (original, rewrite) => {
  const host = new MockProvider('host', 'agent', () => ({ text: rewrite, usage: { outputTokens: 8 } }));
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({ text: original });
  expect(result.status).not.toBe('failed');
  expect(result.optimized).not.toBe(rewrite);
  expect(result.model?.usage?.outputTokens).toBe(16);
  expect(result.optimized).not.toContain('/clear');
  expect(result.optimized).not.toContain('20 页');
});

it('does not use partial generation text and returns a grounded fallback', async () => {
  const host = new MockProvider('host', 'agent', () => ({ text: '部分', finishReason: 'length' }));
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({ text });
  expect(result.status).toBe('optimized');
  expect(result.optimized).not.toContain('部分');
  expect(result.optimized).toContain('目标：');
});

it('accepts a reworded prohibition without weakening it', async () => {
  const host = new MockProvider('host', 'agent', () => ({
    text: '请仅分析这段代码的具体问题，不修改代码。要求：指出原因、影响并引用对应代码。验收：每个问题都有依据，且不产生代码改动。',
  }));
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
    text: '帮我看看这段代码有没有问题，先不要修改。',
  });
  expect(result.status).toBe('optimized');
});

it('keeps "修改建议" as a suggestion, not a new permission to edit', async () => {
  const host = new MockProvider('host', 'agent', () => ({
    text: '请检查以下代码是否存在具体问题，先不要修改代码。请逐项给出修改建议、原因及影响。验收：每条建议都能对应具体代码位置，但不直接修改代码。',
  }));
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
    text: '帮我看看这段代码有没有问题，先不要修改。',
  });
  expect(result.status).toBe('optimized');
});

it('ignores modification words inside a negative output constraint', async () => {
  const host = new MockProvider('host', 'agent', () => ({
    text: '请检查我接下来提供的代码是否存在具体问题：先不要修改代码，只说明问题点和依据，不要输出修改后的完整代码。验收：每个问题都能对应代码位置。',
  }));
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
    text: '帮我看看这段代码有没有问题，先不要修改。',
  });
  expect(result.status).toBe('optimized');
});

it('allows a marked code placeholder without losing original facts', async () => {
  const host = new MockProvider('host', 'agent', () => ({
    text: '请检查下面这段代码是否存在具体问题，先不要修改代码。指出原因和依据。\n\n代码：\n```\n<在此粘贴代码>\n```\n验收：每个问题都有对应代码位置。',
  }));
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
    text: '帮我看看这段代码有没有问题，先不要修改。',
  });
  expect(result.status).toBe('optimized');
});

it('does not treat "改进" as permission to modify', async () => {
  const host = new MockProvider('host', 'agent', () => ({
    text: '请检查以下代码是否存在具体问题，先不要修改代码。请重点说明需要改进之处、影响和依据，并引用具体代码行。验收：每条改进建议都对应代码位置。',
  }));
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
    text: '帮我看看这段代码有没有问题，先不要修改。',
  });
  expect(result.status).toBe('optimized');
});

it('does not treat "不改变原意" as a prohibition on rewriting', async () => {
  const host = new MockProvider('host', 'agent', () => ({
    text: '目标：独立改写可能影响闭源的表达，同时保持原意。\n要求：\n1. 保留用户原本的目标和动作主体；\n2. 对无法确认的事实不作猜测。\n验收：改写后的表达含义一致，不新增事实。之后我要闭源。',
  }));
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
    text: '把影响的部分在不改变原意的基础上都用自己的语言改写，然后我要闭园',
  });
  expect(result).toMatchObject({ status: 'optimized' });
});

it.each([
  [
    '这次的版本内容整理好，我等下准备直接上传 GitHub 引流，或者你有没有什么别的平台推荐',
    '请把版本内容打包并上传 GitHub，然后推荐平台。',
  ],
  [
    '这次的版本内容整理好，我等下准备直接上传 GitHub 引流，或者你有没有什么别的平台推荐',
    '我来推荐平台，你来上传 GitHub。',
  ],
  [
    '你帮我上传 GitHub，我来推荐平台。',
    '我上传 GitHub，你来推荐平台。',
  ],
])('rejects actor swaps or added execution actions: %s', async (original, rewrite) => {
  const host = new MockProvider('host', 'agent', () => ({ text: rewrite }));
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({ text: original });
  expect(result.status).not.toBe('failed');
  expect(result.optimized).not.toBe(rewrite);
  expect(result.optimized).not.toContain('打包');
  if (original.includes('你帮我上传 GitHub，我来推荐平台')) {
    expect(result.optimized).toContain('你帮我上传 GitHub，我来推荐平台');
  }
});

it('accepts a rewrite that preserves the user plan and the assistant question', async () => {
  const host = new MockProvider('host', 'agent', () => ({
    text: '这次的版本内容请你整理好；我稍后准备直接上传 GitHub 引流。另外，请推荐其他适合引流的平台。要求：\n1. 结合目标受众和维护成本；\n2. 简要说明推荐理由。',
  }));
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({
    text: '这次的版本内容整理好，我等下准备直接上传 GitHub 引流，或者你有没有什么别的平台推荐',
  });
  expect(result.status).toBe('optimized');
});

it('preserves whitespace on unchanged responses', async () => {
  const host = new MockProvider('host', 'agent', () => ({ text }));
  const original = `  ${text}\n`;
  const result = await new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({ text: original });
  expect(result).toMatchObject({ status: 'unchanged', optimized: original });
});

it('keeps multiple fenced blocks and the request between them', () => {
  const draft = '```\na\n```\n比较\n```\nb\n```';
  expect(sanitizeOptimizedText(draft)).toBe(draft);
});

it('skips exact copies and bounds context and whitespace before calling', async () => {
  expect(shouldSkip('原样输出：a')).toMatchObject({ code: 'verbatim' });
  expect(shouldSkip(' '.repeat(13000) + text)).toMatchObject({ code: 'too-long' });
  const result = await new PromptOptimizer({ router: new ModelRouter([]) }).optimize({ text, context: { project: 'x'.repeat(12000) } });
  expect(result.skip?.code).toBe('too-long');
});

it('rejects stale results even after undo back to identical text', () => {
  const history = new PromptHistory(text);
  const revision = history.revision;
  history.set('新草稿');
  history.undo();
  expect(history.applyIfCurrent(revision, '迟到的结果')).toBe(false);
  expect(history.applyIfCurrent(history.revision, '新结果')).toBe(true);
  expect(history.undo()).toBe(text);
});
