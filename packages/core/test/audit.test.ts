import { expect, it } from 'vitest';
import { ModelRouter, PromptOptimizer } from '../src';
import { MockProvider } from './helpers';

function run(text: string, rewrite: string) {
  const host = new MockProvider('host', 'agent', () => ({ text: rewrite }));
  return new PromptOptimizer({ router: new ModelRouter([host]) }).optimize({ text, mode: 'concise' });
}

it.each([
  ['检查配置，不要修改文件', '检查配置，不要修改文件名，可以修改文件内容'],
  ['检查配置，不要修改文件', '检查配置，不要修改文件名'],
  ['检查配置，不要修改文件', '检查配置，不要修改文件，但可以修改内容'],
  ['分析为什么登录失败', '先分析原因，再修改登录逻辑'],
  ['Explain the failure. Do not edit files.', 'Explain the failure. Do not edit files here.'],
  ['整理 12 月和 11 月报告', '1. 整理 10 月报告，标注数据来源和与原计划的差异；\n2. 整理 11 月报告，核对数据与原始记录；\n验收：月份、来源和数字对应正确。'],
  ['整理会议内容，保留金额 200', '1. 整理会议内容\n2. 保留金额 300'],
])('does not leak a candidate that violates scope or facts: %s', async (text, rewrite) => {
  const result = await run(text, rewrite);
  expect(result.status).not.toBe('failed');
  expect(result.optimized).not.toBe(rewrite);
  expect(result.optimized).not.toContain('修改文件内容');
  expect(result.optimized).not.toContain('300');
  expect(result.optimized).not.toContain('修改登录逻辑');
});

it.each([
  ['帮我整理会议内容', '1. 按议题整理会议内容；\n2. 提取决定、负责人和待办事项；\n验收：每项待办都有负责人或标记待确认。'],
  ['整理 12 月和 11 月报告', '1、整理 12 月报告并核对来源；\n2、整理 11 月报告并标注关键差异；\n验收：月份、来源和数据准确对应。'],
  ['分析配置，不要修改文件', '检查配置并列出具体问题和依据，不要修改文件。验收：每项问题都能对应配置项。'],
])('allows structural edits without promising output savings: %s', async (text, rewrite) => {
  const result = await run(text, rewrite);
  expect(result.status).toBe('optimized');
  expect(result.notice?.impact.expected).toBe('unknown');
});

it('preserves the original and reports no improvement for punctuation-only changes', async () => {
  const text = '请分析这个文件并给出建议';
  const result = await run(text, text + '。');
  expect(result).toMatchObject({ status: 'unchanged', optimized: text, noImprovement: true });
  expect(result.notice).toBeUndefined();
});
