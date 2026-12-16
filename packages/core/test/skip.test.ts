import { describe, expect, it } from 'vitest';
import { shouldSkip } from '../src';

describe('skip policy', () => {
  it('skips empty input', () => {
    expect(shouldSkip('  ')).toMatchObject({ skip: true, code: 'empty' });
  });

  it('skips greetings, acknowledgements, and continuations', () => {
    for (const text of ['你好', '您好！', '好的，继续', '嗯嗯', 'ok', '谢谢']) {
      expect(shouldSkip(text).skip, text).toBe(true);
    }
  });

  it('does not skip a substantive request that starts with a greeting', () => {
    expect(shouldSkip('你好，帮我做一个登录页面').skip).toBe(false);
  });

  it('skips slash commands and shell-style commands', () => {
    expect(shouldSkip('/model')).toMatchObject({ skip: true, code: 'slash-command' });
    expect(shouldSkip('!git status')).toMatchObject({ skip: true, code: 'slash-command' });
  });

  it('skips precise short edits but keeps vague improvements', () => {
    expect(shouldSkip('把按钮改成红色')).toMatchObject({ skip: true, code: 'precise-edit' });
    expect(shouldSkip('只修改登录按钮的颜色，其他地方不要动')).toMatchObject({
      skip: true,
      code: 'precise-edit',
    });
    expect(shouldSkip('把页面改得好看一点').skip).toBe(false);
    expect(shouldSkip('帮我做个网站').skip).toBe(false);
  });

  it('skips code-only messages and bare references', () => {
    expect(shouldSkip('```ts\nconst x = 1\n```')).toMatchObject({ skip: true, code: 'code-only' });
    expect(shouldSkip('看看这个\n```ts\nconst x = 1\n```').skip).toBe(false);
    expect(shouldSkip('https://example.com')).toMatchObject({ skip: true, code: 'reference-only' });
    expect(shouldSkip('/tmp/project')).toMatchObject({ skip: true, code: 'reference-only' });
  });

  it('skips input over the configured safety limit', () => {
    expect(shouldSkip('帮我做一个网站', { maxInputChars: 3 })).toMatchObject({
      skip: true,
      code: 'too-long',
    });
  });
});
