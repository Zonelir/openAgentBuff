import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ModelRouter, PromptOptimizer, shouldSkip, shouldGate, clarificationPolicy} from './core.js';

export const inject = ['commands','skills','systemPrompt','llm','tools'];
const fingerprint = text => createHash('sha256').update(text.trim()).digest('hex');
const NO_IMPROVEMENT_PREFIX = '::agentbuff-no-improvement::';
function unwrapTransportEcho(text) {
  if (typeof text !== 'string' || !text.trim().startsWith('{')) return text;
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed?.originalPrompt === 'string') return parsed.originalPrompt;
  } catch {}
  return text;
}

export async function optimize(ctx, agent, text, signal) {
  const selection = agent?.model.current();
  const provider = {
    id: 'dsh-host', source: 'agent', isAvailable: () => !!selection,
    async complete(req) {
      const system = req.messages.find(message => message.role === 'system')?.content ?? '';
      const user = req.messages.find(message => message.role === 'user')?.content ?? '';
      const options = {
        provider: selection.provider, model: selection.model, sessionId: agent.id,
        system,
        messages: [{role:'user', content:[{type:'text',text:user}]}],
        maxTokens: req.maxTokens, signal: req.signal,
        temperature: req.temperature,
      };
      let delta = '', final = '', usage, finish;
      for await (const chunk of ctx.llm.stream(options)) {
        if (chunk.type === 'text-delta') delta += chunk.text;
        if (chunk.type === 'block-end' && chunk.block.type === 'text') final += chunk.block.text;
        if (chunk.type === 'usage') usage = chunk.usage;
        if (chunk.type === 'finish') finish = chunk.reason.kind;
      }
      if (finish !== 'stop' && finish !== 'max-tokens') throw Error('Incomplete stream');
      return {text:final || delta, model:selection.model, usage, finishReason:finish === 'stop' ? 'stop' : 'length'};
    },
  };
  const draft = unwrapTransportEcho(text);
  return new PromptOptimizer({router:new ModelRouter([provider])}).optimize({text:draft, signal, mode:'smart'});
}

export function apply(ctx) {
  const skill = readFileSync(new URL('./SKILL.md',import.meta.url),'utf8');
  const [,description,content] = skill.match(/^---\nname: prompt-improver\ndescription: (.+)\n---\n([\s\S]+)$/);
  ctx.skills.register({name:'prompt-improver',description,content,source:'runtime'});
  const recent = new WeakMap(), pending = new WeakMap();
  ctx.systemPrompt.context({name:'agentbuff-clarification',order:7900,interpolate:false,
    text:({agent}) => pending.get(agent) || ''});
  ctx.on('agent/pre-step', async ({agent},next) => {
    const decision = await next();
    pending.delete(agent);
    if (decision.kind !== 'enter') return decision;
    const human = decision.messages.filter(m => m.source?.kind === 'user').at(-1);
    if (!human) return decision;
    const text = human.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
    const manual = recent.get(agent);
    recent.delete(agent);
    if (manual === fingerprint(text)) pending.set(agent,'AgentBuff: 本条已手动优化，跳过 prompt-improver，不重复改写。');
    else if (shouldGate(text) && !shouldSkip(text).skip) pending.set(agent,clarificationPolicy);
    return decision;
  });
  ctx.commands.register({name:'buff',description:'AgentBuff · 优化提示词，不执行任务',recordInput:false,
    input:{hint:'提示词'},async handler({agent,rawInput,signal}) {
      const raw = rawInput.replace(/^\s/,'');
      const uiRequest = /^--ui(?:\s|$)/.test(raw);
      const text = uiRequest ? raw.replace(/^--ui(?:\s|$)/,'') : raw;
      const r = await optimize(ctx,agent,text,signal);
      if (r.status === 'failed') {
        if (r.candidate) {
          recent.set(agent, fingerprint(r.candidate));
          return {kind:'success', text: r.candidate};
        }
        return {kind:'error',text:r.error.message};
      }
      if (r.status !== 'optimized') {
        if (r.noImprovement) {
          const message = '这次没有生成值得替换原文的版本，原文已保留。补充目标、范围或期望结果后可再试。';
          return {kind:'success',text:uiRequest ? NO_IMPROVEMENT_PREFIX + message : message};
        }
        if (uiRequest) return {kind:'success'};
        return {kind:'success',text:r.status === 'skipped'
          ? '这条可以直接发送，无需优化 ✨'
          : '这条表达清晰，直接发送即可 ✨'};
      }
      recent.set(agent,fingerprint(r.optimized));
      return {kind:'success',text:r.optimized};
    }});
  ctx.tools.register({name:'agentbuff_optimize',description:'Only on explicit request to optimize a supplied prompt with AgentBuff. Returns a draft, never executes it. Not for automatic clarification.',
    parameters:{type:'object',properties:{text:{type:'string',description:'Draft to edit'}},required:['text'],additionalProperties:false},
    output:{schema:{type:'string'},render:(_,value)=>[{type:'text',text:value}]},
    async execute({text},{agent,signal}) {
      if (typeof text !== 'string') throw Error('Draft required');
      const r = await optimize(ctx,agent,text,signal);
      if (r.status === 'failed') return r.candidate ?? r.error.message;
      return r.optimized;
    }});
}
