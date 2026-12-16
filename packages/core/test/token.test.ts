import { describe, expect, it } from 'vitest';
import { HeuristicTokenCounter, tokenChangePercent } from '../src';

describe('token estimation', () => {
  const counter = new HeuristicTokenCounter();

  it('counts empty and whitespace-only text as zero', () => {
    expect(counter.count('')).toBe(0);
  });

  it('counts CJK characters roughly one token each', () => {
    expect(counter.count('帮我做个网站')).toBe(6);
  });

  it('counts Latin text roughly four characters per token', () => {
    expect(counter.count('hello world')).toBe(3);
  });

  it('reports token change percent and handles zero baseline', () => {
    expect(tokenChangePercent(100, 50)).toBe(-50);
    expect(tokenChangePercent(100, 150)).toBe(50);
    expect(tokenChangePercent(0, 10)).toBeNull();
  });
});
