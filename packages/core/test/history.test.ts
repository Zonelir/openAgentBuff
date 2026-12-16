import { describe, expect, it } from 'vitest';
import { PromptHistory } from '../src';

describe('PromptHistory', () => {
  it('supports local undo and redo without a model call', () => {
    const history = new PromptHistory('原文');
    history.apply('优化稿');

    expect(history.value).toBe('优化稿');
    expect(history.canUndo).toBe(true);
    expect(history.undo()).toBe('原文');
    expect(history.canRedo).toBe(true);
    expect(history.redo()).toBe('优化稿');
  });

  it('truncates the redo branch after a new edit', () => {
    const history = new PromptHistory('a');
    history.set('b');
    history.undo();
    history.set('c');

    expect(history.value).toBe('c');
    expect(history.canRedo).toBe(false);
    expect(history.redo()).toBeUndefined();
    expect(history.undo()).toBe('a');
  });

  it('does not duplicate unchanged values', () => {
    const history = new PromptHistory('a');
    history.set('a');
    expect(history.size).toBe(1);
  });

  it('can restore a snapshot', () => {
    const history = new PromptHistory('a');
    history.set('b');
    const snapshot = history.snapshot();
    history.set('c');
    history.restore(snapshot);
    expect(history.value).toBe('b');
    expect(history.canRedo).toBe(false);
  });
});
