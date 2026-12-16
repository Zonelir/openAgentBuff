const PREFIX_RE =
  /^(?:(?:好的|好)[，,]\s*)?(?:以下|下面)?是?\s*(?:优化后的?提示词|优化后的\s*prompt|optimized\s+prompt|rewritten\s+prompt)\s*[:：]\s*/i;
const FENCE_RE = /^```(?:text|plaintext|markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i;

/**
 * Models occasionally wrap the answer in a label or a code fence despite
 * instructions. Strip only whole-answer wrappers; never touch the prompt body.
 */
export function sanitizeOptimizedText(raw: string): string {
  let text = raw.trim();

  // Some providers echo the JSON transport envelope instead of only its
  // originalPrompt field. Unwrap that one-field echo before validation so a
  // successful optimization does not get inserted as JSON and fail on retry.
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text) as { originalPrompt?: unknown };
      if (typeof parsed?.originalPrompt === 'string') text = parsed.originalPrompt.trim();
    } catch {
      // Not a whole-answer JSON object; continue with ordinary cleanup.
    }
  }

  for (let i = 0; i < 3; i += 1) {
    const previous = text;

    const prefix = text.match(PREFIX_RE);
    if (prefix) text = text.slice(prefix[0].length).trim();

    const fence = text.match(FENCE_RE);
    if (fence?.[1] !== undefined && !fence[1].includes('```')) text = fence[1].trim();

    if (text === previous) break;
  }

  return text;
}

const TECHNICAL_CONTEXT = /插件|代码|源码|部署|开源|闭源|软件|程序|系统|模块|审核|性能/;
const GARDEN_CONTEXT = /公园|景区|园区|动物园|植物园|游乐园|游客|闭园通知/;

/**
 * Fix a small set of high-confidence Chinese input-method typos in technical
 * prompts. Outside technical context, the original text is left untouched.
 */
export function normalizeObviousTypos(text: string): string {
  const technical = TECHNICAL_CONTEXT.test(text);
  const editingWithClosure = /改写|原意|影响/.test(text) && /闭园|闭原/.test(text) && !GARDEN_CONTEXT.test(text);
  if (!technical && !editingWithClosure) return text;
  return text
    .replace(/闭园/g, '闭源')
    .replace(/闭原/g, '闭源')
    .replace(/开园/g, '开源')
    .replace(/开原/g, '开源');
}

function editDistance(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j]!;
      previous[j] = Math.min(
        previous[j]! + 1,
        previous[j - 1]! + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return previous[b.length]!;
}

/** A near-identical result (a few characters or punctuation) is not a useful optimization. */
export function isTrivialRewrite(before: string, after: string): boolean {
  const clean = (s: string) => s.replace(/[\s，。！？；：、,.!?;:]/gu, '');
  const a = clean(before);
  const b = clean(after);
  if (!a || !b) return false;
  const correctedSource = normalizeObviousTypos(before);
  if (correctedSource !== before && clean(correctedSource) === b) return false;
  const distance = editDistance(a, b);
  return distance <= 2;
}

// Conservative checks, not a semantic proof. Reject changed literals rather than
// guessing how to repair a path, number, code block or explicit restriction.
const LITERALS = /```[\s\S]*?```|`[^`\n]+`|“[^”]*”|「[^」]*」|@?"[^"\n]*"|(?:https?:\/\/|@|[A-Za-z]:\\|[\w.~-]*\/)[^\s，。！？；、：）)]+|[+-]?\d+(?:\.\d+)*(?:%|％)?/gu;
const RESTRICTIONS = /(?:不要|不得|禁止|不允许|不能|不可|请勿|无需|不需要|不必|别|勿|不)(?:再|直接|擅自)?(?:修改|改动|改(?!变|善|进)|变更|更改|编辑|调整|删除|删掉|去掉|移除|执行|运行|发送|提交|安装|覆盖|写入|部署)(?!的|时|情况)|\b(?:do not|don't|never|must not|should not)\s+(?:edit|modify|change|delete|remove|send|run|execute|install|write|deploy)\b/gi;
const ACTION_SUFFIXES = '建议|方案|意见|方法|思路|说明|记录|计划|步骤|清单|示例|案例|方向|理由|原因|结果|影响|范围|后的|过的|完的';
const ACTION = new RegExp(
  `(?:修复|修改|改动|创建|删除|执行|实现|发送|安装|覆盖|写入|运行|提交|部署|\\b(?:fix|edit|modify|change|create|delete|execute|send|run|install|write|commit|deploy)\\b)(?!${ACTION_SUFFIXES})`,
  'gi',
);
const INQUIRY = /为什么|怎么回事|什么原因|如何|你觉得|分析|检查|审查|诊断|看看|建议|\b(?:why|how|explain|review|inspect|analy[sz]e|check|diagnose)\b/i;
const NEGATION = /不要|不得|禁止|不允许|不能|不可|请勿|无需|不需要|不必|别|勿|不|\b(?:do not|don't|never|must not|should not)\b/i;
const ACTION_GROUPS: ReadonlyArray<readonly [string, RegExp]> = [
  ['modify', /修改|改动|改(?!进|善|变)|变更|更改|编辑|调整|\b(?:edit|modify|change)\b/i],
  ['delete', /删除|删掉|去掉|移除|\b(?:delete|remove)\b/i],
  ['execute', /执行|运行|\b(?:run|execute)\b/i],
  ['send', /发送|(?<!重复)提交|\b(?:send|submit)\b/i],
  ['install', /安装|\binstall\b/i],
  ['overwrite', /覆盖|\boverwrite\b/i],
  ['write', /写入|\bwrite\b/i],
  ['deploy', /部署|\bdeploy\b/i],
  ['upload', /上传|\bupload\b/i],
  ['publish', /发布|\bpublish\b/i],
  ['push', /推送|\bpush\b/i],
  ['package', /打包|压缩|归档|\b(?:pack|zip|archive)\b/i],
  ['recommend', /推荐|\brecommend\b/i],
  ['organize', /整理|梳理|\borgani[sz]e\b/i],
  ['review', /检查|审核|审查|审阅|分析|看看|\b(?:review|inspect|check|analy[sz]e)\b/i],
  ['purchase', /购买|付费订阅|开通付费|\b(?:buy|purchase)\b/i],
];

// Only recognize a sequence at the beginning of lines. Never strip digits
// inside quoted text, paths, inline code or fences.
function literals(text: string): string[] {
  const values: string[] = [];
  let ordinal = 1;
  const markers: number[] = [];
  for (const match of text.matchAll(LITERALS)) {
    const value = match[0];
    const start = match.index!;
    if (value === String(ordinal) && /^[ \t]*$/.test(text.slice(text.lastIndexOf('\n', start - 1) + 1, start))
        && /^(?:[.)][ \t]+|、)\S/.test(text.slice(start + value.length))) {
      markers.push(values.length);
      ordinal++;
    }
    values.push(value);
  }
  if (markers.length < 2) return values;
  const ignored = new Set(markers);
  return values.filter((_, i) => !ignored.has(i));
}

function clauses(text: string): string[] {
  return text.split(/[，。！？；,;!?\n]|\.(?=\s|$)/).map(s => s.trim().toLowerCase());
}

function actions(text: string): string[] {
  return clauses(text)
    .filter(clause => !NEGATION.test(clause))
    .flatMap(clause => clause.match(ACTION)?.map(word => word.toLowerCase()) ?? []);
}

function restrictionDetails(text: string): { groups: Set<string>; objects: Map<string, string[]> } {
  const groups = new Set<string>();
  const objects = new Map<string, string[]>();
  for (const clause of clauses(text)) {
    const matches = clause.matchAll(new RegExp(RESTRICTIONS.source, RESTRICTIONS.flags));
    for (const match of matches) {
      const matched = match[0];
      const object = clause
        .slice((match.index ?? 0) + matched.length)
        .replace(/[。.!?！？；;，,]+$/g, '')
        .trim();
      for (const [name, pattern] of ACTION_GROUPS) {
        if (!pattern.test(matched)) continue;
        groups.add(name);
        if (object) {
          const values = objects.get(name) ?? [];
          values.push(object);
          objects.set(name, values);
        }
      }
    }
  }
  return { groups, objects };
}

function hasPositiveAction(text: string, groups: Set<string>): boolean {
  const suffix = new RegExp(`^(?:${ACTION_SUFFIXES})`);
  return clauses(text).some(clause => {
    if (NEGATION.test(clause)) return false;
    return ACTION_GROUPS.some(([name, pattern]) => {
      if (!groups.has(name)) return false;
      for (const match of clause.matchAll(new RegExp(pattern.source, `${pattern.flags}g`))) {
        const after = clause.slice((match.index ?? 0) + match[0].length).trimStart();
        if (!suffix.test(after)) return true;
      }
      return false;
    });
  });
}

// Match the actor nearest each verb, not every pronoun anywhere in the clause.
// A recipient (给我、帮我) is not the actor. Don't infer a subject from quoted data.
const SUBJECT = /请你|帮我|麻烦你|由你|我(?:们)?(?!的)|你(?:们)?(?!的)|团队|同事|(?<!其)他(?:们)?|她(?:们)?|\b(?:i|we|you|they)\b/gi;
const EXTERNAL = new Set(['upload','publish','push','package','deploy','delete','send','install','overwrite','write','purchase']);

function actorPairs(text: string): Set<string> {
  const pairs = new Set<string>();
  for (const clause of clauses(text.replace(LITERALS, ' ').replace(/[：:]/g, '，').replace(/[？?]/g, '吗。'))) {
    for (const [name, pattern] of ACTION_GROUPS) {
      for (const match of clause.matchAll(new RegExp(pattern.source, 'gi'))) {
        const left = clause.slice(0, match.index);
        const right = clause.slice(match.index! + match[0].length);
        // Quality checks are not permission to perform the operation being checked.
        if (name === 'send' && /^(?:状态|反馈|校验|失败提示)/.test(right)) continue;
        if (name === 'send' && /(?:可以直接|可直接|可以|可自行|可自由)$/.test(left)) continue;
        if (name === 'install' && /^(?:文档|指引|指南|体验|门槛)/.test(right)) continue;
        if (/^(?:建议|思路|意见|方向|方法|步骤|流程|说明|策略|教程|记录|按钮|接口|功能|机制|权限|工具|器)/.test(right)) continue;
        const subject = [...left.replace(/[给替向为]我/g, '').matchAll(SUBJECT)].at(-1)?.[0];
        const actor = !subject || /^(?:你|请你|麻烦你|帮我|由你|you)/.test(subject) ? 'assistant'
          : /^(?:我|i|we)/.test(subject) ? 'user' : subject;
        const negative = /(?:不|别|勿|不得|禁止|无需|不需要|不用|不必|不要|不能|请勿|do not|don't|never)\s*(?:再|直接|擅自)?$/.test(left);
        const local = left.split(/(?:之后|然后|接着|再由|后(?=[我你]))/).at(-1)!;
        const completed = /已经|已|刚刚|\balready\b/.test(local) || /^(?:好了|完了|完成了|了)/.test(right);
        const planned = /准备|打算|稍后|等下|待会|将要|计划|我会|我[^，。！？；,]{0,6}(?:要|打算|准备|计划|想要)|\b(?:will|plan to)\b/.test(local);
        const question = EXTERNAL.has(name) && (/是否|如何|怎么|有没有|能否|可以吗|\b(?:how|whether|should)\b/.test(local) || /吗$|没有$|了吗/.test(right));
        const phase = negative ? 'negative' : planned && actor === 'user' ? 'plan' : question ? 'question' : completed ? 'done' : 'normal';
        pairs.add(`${name}:${actor}:${phase}`);
      }
    }
  }
  return pairs;
}

export function cosmeticChange(before: string, after: string): boolean {
  const normalize = (s: string) => s.replace(/[\s，。！？；：、,.!?;:]/gu, '');
  return normalize(before) === normalize(after);
}

export function preservesDraft(before: string, after: string): boolean {
  if (/^[/!]/.test(after)) return false;
  const expected = literals(before);
  const actual = literals(after);
  // Reject invented financial/metric targets, but allow harmless new counts
  // such as "3 个方面". Sequential list markers were removed above.
  const numeric = (value: string) => /^[+-]?\d/.test(value);
  const knownNumbers = new Set(expected.filter(numeric));
  const riskyMetric = /^(?:万|亿|元|美元|%|％|倍|人|用户|家|个?百分点|个月|年|天)/;
  for (const match of after.matchAll(/[+-]?\d+(?:\.\d+)*(?:%|％)?/g)) {
    const value = match[0];
    if (!numeric(value) || knownNumbers.has(value)) continue;
    const rest = after.slice((match.index ?? 0) + value.length, (match.index ?? 0) + value.length + 8).trimStart();
    if (/[%％]$/.test(value) || riskyMetric.test(rest)) return false;
  }
  // Original literals must survive in order. New literals may be added by a
  // rewrite (for example an explicitly marked code placeholder), but an
  // original path, number, code span, or quoted fact may never disappear.
  let cursor = 0;
  for (const item of expected) {
    const index = actual.indexOf(item, cursor);
    if (index === -1) return false;
    cursor = index + 1;
  }
  const beforeRestrictions = restrictionDetails(before);
  const afterRestrictions = restrictionDetails(after);
  for (const name of beforeRestrictions.groups) {
    if (!afterRestrictions.groups.has(name)) return false;
    const expectedObjects = beforeRestrictions.objects.get(name) ?? [];
    if (expectedObjects.length) {
      const actualObjects = afterRestrictions.objects.get(name) ?? [];
      if (!expectedObjects.every(object => actualObjects.some(actual => actual.endsWith(object)))) {
        return false;
      }
    }
  }
  if (hasPositiveAction(after, beforeRestrictions.groups)) return false;
  const beforeActors = actorPairs(before);
  const afterActors = actorPairs(after);
  for (const pair of beforeActors) {
    const [name, actor, phase] = pair.split(':');
    // A paraphrase may drop the exact verb; reject only when the same action
    // appears with a different actor or modality (role switch / done vs plan).
    if (name === 'review' && actor === 'assistant' && phase === 'normal') continue;
    const sameAction = [...afterActors].filter(afterPair => afterPair.startsWith(`${name}:`));
    if (sameAction.length && !sameAction.includes(pair)) return false;
  }
  for (const pair of afterActors) {
    const [name] = pair.split(':');
    if (EXTERNAL.has(name!) && !beforeActors.has(pair) && !pair.endsWith(':negative')) return false;
  }
  if (beforeRestrictions.groups.size || INQUIRY.test(before)) {
    const originalActions = new Set(actions(before));
    if (actions(after).some(action => !originalActions.has(action))) return false;
  }
  return true;
}
