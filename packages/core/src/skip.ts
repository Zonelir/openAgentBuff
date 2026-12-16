import type { SkipDecision } from './types';

export interface SkipOptions {
  maxInputChars?: number;
  contextChars?: number;
}

export const DEFAULT_MAX_INPUT_CHARS = 12_000;

const ACK_PHRASES = new Set([
  '你好',
  '您好',
  '嗨',
  '哈喽',
  'hi',
  'hello',
  'hey',
  '早上好',
  '下午好',
  '晚上好',
  '好的',
  '好',
  '好吧',
  '可以',
  '行',
  '嗯',
  '嗯嗯',
  '哦',
  '哦哦',
  '继续',
  '继续吧',
  '接着来',
  '下一步',
  '开始',
  '开始吧',
  '可以开始',
  '谢谢',
  '感谢',
  '多谢',
  '收到',
  '明白',
  '知道了',
  '了解',
  'ok',
  'okay',
  'kk',
  'yes',
  'yeah',
  'yep',
  'sure',
  'thanks',
  'thankyou',
  'continue',
  'go on',
  'goon',
  'next',
  '不用了',
  '算了',
  '停',
  '停止',
  '暂停',
  '先这样',
  '就这样',
  '没问题',
  '对',
  '是的',
  '不是',
  '错了',
  '不对',
  '好继续',
  '嗯继续',
  '好的继续',
]);

// These words make a short edit request too ambiguous to skip safely.
const VAGUE_EDIT_WORDS = [
  '好看',
  '高级',
  '漂亮',
  '专业',
  '简洁',
  '现代',
  '大气',
  '风格',
  '设计',
  '优化',
  '改进',
  '改善',
  '提升',
  '感觉',
  '效果',
  '体验',
  '更好',
  '合理',
  '清晰',
  '美观',
  '舒服',
  '问题',
  '分析',
  '建议',
  '方案',
  '帮我',
  '做一个',
  '写一个',
  '生成',
  '网站',
  '页面',
  '应用',
  '项目',
];

const PRECISE_EDIT_PATTERNS = [
  /^只(?:修改|改|调整|换|删|删除|替换|移动|重命名)/,
  /^(?:请)?(?:把|将).{1,40}(?:改成|改为|换成|替换为|调整到|移到|删掉|删除|去掉|加上|添加)/,
  /^(?:请)?(?:删除|删掉|去掉|重命名|移动).{1,30}/,
];

function normalizeAck(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\s。.!！?？,，、~～…"'“”‘’]+/g, '');
}

function isAcknowledgement(text: string): boolean {
  const normalized = normalizeAck(text);
  if (!normalized) return true;
  if (ACK_PHRASES.has(normalized)) return true;
  return /^(嗯|哦|好|ok|okay|yes|yeah|sure|谢谢|感谢|收到|明白|知道|了解|继续|开始)+$/.test(normalized);
}

function isOnlyFencedCode(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.includes('```')) return false;
  const withoutFences = trimmed.replace(/```[\s\S]*?```/g, '').trim();
  return withoutFences.length === 0;
}

function isReferenceOnly(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.split(/\s+/).every(part => /^https?:\/\/\S+$/i.test(part))) return true;
  if (/^(?:@(?:"[^"]+"|\S+)|(?:\.\.?|~)\/\S+)$/u.test(trimmed)) return true;
  if (/^(?:~\/|\/)[^\s/]+(?:\/[^\s]+)+$/.test(trimmed)) return true;
  if (/^[A-Za-z]:\\[^\s]+$/.test(trimmed)) return true;
  return false;
}

function isPreciseEdit(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length > 80) return false;
  if (VAGUE_EDIT_WORDS.some((word) => trimmed.includes(word))) return false;
  return PRECISE_EDIT_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function shouldSkip(text: string, options: SkipOptions = {}): SkipDecision {
  const maxInputChars = options.maxInputChars ?? DEFAULT_MAX_INPUT_CHARS;
  if (text.length + (options.contextChars ?? 0) > maxInputChars) {
    return { skip: true, code: 'too-long', reason: `Input exceeds ${maxInputChars} characters.` };
  }
  const trimmed = text.trim();

  if (!trimmed) {
    return { skip: true, code: 'empty', reason: 'Prompt is empty.' };
  }

  if (/一字不改|原样(?:输出|返回|复述|复制)|不要(?:优化|改写)|\b(?:verbatim|do not (?:rewrite|rephrase))\b/i.test(trimmed)) {
    return { skip: true, code: 'verbatim', reason: 'Original wording requested.' };
  }

  if (isReferenceOnly(trimmed)) {
    return { skip: true, code: 'reference-only', reason: 'A URL or path alone has no instruction to optimize.' };
  }

  if (/^\s*[/!]/.test(text)) {
    return { skip: true, code: 'slash-command', reason: 'Slash or shell commands are sent as-is.' };
  }

  if (isAcknowledgement(trimmed)) {
    return { skip: true, code: 'acknowledgement', reason: 'Greetings, acknowledgements, and continuations are sent as-is.' };
  }

  if (isOnlyFencedCode(trimmed)) {
    return { skip: true, code: 'code-only', reason: 'A code-only message has no request to clarify.' };
  }

  if (isPreciseEdit(trimmed)) {
    return { skip: true, code: 'precise-edit', reason: 'A short, explicit edit instruction should be executed verbatim.' };
  }

  return { skip: false };
}
