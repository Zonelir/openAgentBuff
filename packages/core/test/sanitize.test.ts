import { describe, expect, it } from 'vitest';
import { sanitizeOptimizedText } from '../src';
import { isTrivialRewrite, preservesDraft } from '../src/sanitize';

describe('sanitizeOptimizedText', () => {
  it('trims the answer', () => {
    expect(sanitizeOptimizedText('  hello  ')).toBe('hello');
  });

  it('strips a labeled code fence wrapper', () => {
    expect(sanitizeOptimizedText('优化后的提示词：\n```text\n请修复登录页。\n```')).toBe('请修复登录页。');
  });

  it('strips a bare fence', () => {
    expect(sanitizeOptimizedText('```\n请修复登录页。\n```')).toBe('请修复登录页。');
  });

  it('does not change an ordinary prompt', () => {
    expect(sanitizeOptimizedText('请修复登录页，并运行测试。')).toBe('请修复登录页，并运行测试。');
  });

  it('allows relevant implicit quality requirements for a login page', () => {
    expect(preservesDraft(
      '帮我做一个登录页面，要好看一点',
      '请为当前项目实现一个简洁、现代的登录页面，考虑表单校验、错误反馈和避免重复提交。',
    )).toBe(true);
  });

  it('classifies punctuation-only changes as trivial unless correcting a known typo', () => {
    expect(isTrivialRewrite('帮我做个登录页面', '帮我做个登录页面。')).toBe(true);
    expect(isTrivialRewrite('请审核插件能否闭园', '请审核插件能否闭源')).toBe(false);
  });
});
