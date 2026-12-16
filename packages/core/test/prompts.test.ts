import { describe, expect, it } from 'vitest';
import { buildOptimizationMessages, hasMultipleRequirements } from '../src';

describe('optimization prompts', () => {
  it('keeps the user text as the user message', () => {
    const messages = buildOptimizationMessages('帮我做个网站', 'smart');
    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe('system');
    expect(messages[1]).toEqual({ role: 'user', content: '帮我做个网站' });
    expect(messages[0]?.content).toContain('只输出同语言');
    expect(messages[0]?.content).toContain('Mode: smart');
    expect(messages[0]?.content).toContain('谁做什么');
    expect(messages[0]?.content).not.toContain('按分句');
    expect(buildOptimizationMessages('整理好，我来上传', 'smart')[0]?.content).toContain('按分句');
  });

  it('distinguishes conditional language from explicit scope limits', () => {
    expect(buildOptimizationMessages('登录页只要校验失败就提示', 'smart')[0]?.content).toContain('表单校验');
    expect(buildOptimizationMessages('仅润色融资 PPT 的标题', 'smart')[0]?.content).not.toContain('投资人');
    expect(buildOptimizationMessages('做个登录页', 'concise')[0]?.content).not.toContain('表单校验');
  });

  it('adds mode instructions', () => {
    expect(buildOptimizationMessages('x', 'precision')[0]?.content).toContain('Mode: precision');
    expect(buildOptimizationMessages('x', 'concise')[0]?.content).toContain('Mode: concise');
  });

  it('separates single-goal prompts from multi-requirement prompts', () => {
    expect(hasMultipleRequirements('帮我做个登录页面')).toBe(false);
    expect(hasMultipleRequirements('登录页要校验输入；显示错误反馈；并防止重复提交')).toBe(true);
    expect(buildOptimizationMessages('帮我做个登录页面', 'smart')[0]?.content).toContain('单一目标保持精简');
    expect(buildOptimizationMessages('登录页要校验输入；显示错误反馈；并防止重复提交', 'smart')[0]?.content).toContain('编号列表');
  });

  it('adds optional context only when provided', () => {
    const messages = buildOptimizationMessages('x', 'smart', {
      conversation: 'We chose Vue 3.',
      project: 'A dashboard.',
    });
    expect(messages[0]?.content).not.toContain('We chose Vue 3.');
    expect(JSON.parse(messages[1]!.content)).toEqual({
      conversation: 'We chose Vue 3.', project: 'A dashboard.', draft: 'x',
    });
  });
});
