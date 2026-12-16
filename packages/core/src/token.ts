import type { TokenCounter } from './types';

const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

/**
 * A dependency-free approximation. It is only for UI estimates and tests.
 * Replace it with a provider-specific tokenizer when exact counts matter.
 */
export class HeuristicTokenCounter implements TokenCounter {
  readonly label = 'heuristic';

  count(text: string): number {
    if (!text) return 0;

    const cjkCount = (text.match(CJK_RE) ?? []).length;
    const totalCodePoints = Array.from(text).length;
    const nonCjkCount = Math.max(0, totalCodePoints - cjkCount);

    return Math.ceil(cjkCount + nonCjkCount / 4);
  }
}

export function tokenChangePercent(before: number, after: number): number | null {
  if (before <= 0) return null;
  return ((after - before) / before) * 100;
}
