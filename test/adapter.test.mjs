import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optimize, apply } from '../dsh/index.js';

const agent = {id:'fixture', model:{current:()=>({provider:'test',model:'fixture'})}};
function fixture(output, finish = 'stop') {
  const calls = [];
  const ctx = {llm:{async *stream(options) {
    calls.push(options);
    yield {type:'text-delta',text:output};
    yield {type:'block-end',block:{type:'text',text:output}};
    yield {type:'finish',reason:{kind:finish}};
  }}};
  return {ctx,calls,run:text=>optimize(ctx,agent,text,new AbortController().signal)};
}

const draft = '这次的版本内容整理好，我等下准备上传 GitHub，你有没有平台推荐';
const good = '目标：请你整理好这次的版本内容，并推荐适合引流的其他平台。\n\n要求：\n1. 完善项目介绍、安装步骤和使用示例；\n2. 推荐平台时结合目标受众和维护成本；\n3. 我稍后会自行上传 GitHub，请勿代为发布。\n\n交付与验收：给出整理后的内容和平台建议，并保持上传动作归用户执行。';
test('slash command returns a single draft and retries when the first result is too similar', async () => {
  const {ctx,calls} = fixture(good);
  let command;
  const register = () => {};
  apply({...ctx,commands:{register:c=>{command=c}},tools:{register},skills:{register},systemPrompt:{context:register},on:register});
  const result = await command.handler({agent,rawInput:' '+draft,signal:new AbortController().signal});
  assert.equal(result.kind,'success');
  assert.notEqual(result.text,draft);
  assert.match(result.text,/GitHub/);
  assert.match(result.text,/目标：|要求：/);
  assert.ok(calls.length >= 1 && calls.length <= 2);
  const [{system,messages}] = calls;
  assert.match(system,/Mode: smart/);
  assert.match(system,/补足完成原任务必需的条件/);
  assert.match(system,/不替用户决定/);
  assert.doesNotMatch(system,/不添加用户未提及的新需求|补充关键信息|信息补充|## Profile/);
  assert.equal(messages.length,1);
  assert.equal(messages[0].content[0].text,draft);
});

for (const [before,after] of [
  [draft,'我已整理好版本内容，我准备上传 GitHub，你有没有平台推荐'],
  ['我准备上传 GitHub，你推荐平台','我已经上传 GitHub，你推荐平台'],
  ['请整理版本内容','请整理版本内容并打包发布'],
  ['我先整理文档，你来审核','你先整理文档，我来审核'],
  ['你整理好后我上传','我整理好后你上传'],
  ['怎么上传文件？','请上传文件。'],
  ['文件打包完成了吗？','我已把文件打包完成。'],
  ['文件打包好了？','文件打包好了。'],
  ['你帮我整理文档，我自己上传','你帮我整理文档，我自己上传，你也上传'],
  ['请做一份融资 PPT','请做一份融资 PPT，融资金额为 500 万元。'],
  ['帮我做个登录页面','请开发登录页面并购买短信服务。'],
  ['帮我做个登录页面','请开发登录页面并提交代码。'],
  ['请整理版本说明，我自己上传','请整理版本说明并上传。'],
]) test(`does not leak an unsafe candidate for ${before}`, async () => {
  const r = await fixture(after).run(before);
  assert.notEqual(r.status,'failed');
  assert.notEqual(r.optimized,after);
  assert.doesNotMatch(r.optimized,/打包并上传|你来上传 GitHub/);
});

test('keeps explicit assignments and permits requested packaging', async () => {
  const r = await fixture('请你把项目打包，我稍后上传。').run('帮我打包项目，我等下上传');
  assert.equal(r.status,'optimized');
});

test('does not reject harmless counts or "修改后的" noun phrases', async () => {
  const {run} = fixture('请检查 example/prompt-editor 的产品逻辑是否存在不足，并从 3 个方面给出修改后的提示词建议。');
  const result = await run('请帮我检查 example/prompt-editor 的产品逻辑是否存在不足，帮我优化一下。');
  assert.equal(result.status, 'optimized');
});

test('keeps a user plan when the question is about the files, not the action', async () => {
  const {run} = fixture('我现在要把文件上传到 GitHub，文件准备好了吗？是哪一个？');
  const result = await run('现在我要上传github 的文件准备好了吗，是哪个？');
  assert.equal(result.status, 'optimized');
  assert.match(result.optimized,/文件准备好/);
  assert.match(result.optimized,/GitHub/);
});

test('keeps the subject of the readiness question', async () => {
  const messages = (await import('../dsh/core.js')).buildOptimizationMessages('现在我要上传github 的文件准备好了吗，是哪个？', 'smart');
  assert.match(messages[0].content, /原文问文件是否准备好/);
  assert.match(messages[0].content, /不要改成问人是否准备好/);
});

test('re-optimizing a previously unwrapped prompt works', async () => {
  const {run} = fixture('请分析登录页的报错原因，并给出修复建议。');
  const first = await run('帮我看看登录页为什么报错');
  assert.equal(first.status, 'optimized');
  const second = await run(first.optimized);
  assert.notEqual(second.status, 'failed');
});

test('unwraps a transport echo left in the input before optimizing', async () => {
  const {run} = fixture('请分析登录页的报错原因，并给出修复建议。');
  const result = await run('{"originalPrompt":"帮我看看登录页为什么报错"}');
  assert.equal(result.status, 'optimized');
  assert.equal(result.optimized, '请分析登录页的报错原因，并给出修复建议。');
});

test('reports skipped input clearly for manual /buff but keeps toolbar skip silent', async () => {
  const {ctx} = fixture('继续');
  let command;
  const register = () => {};
  apply({...ctx,commands:{register:c=>{command=c}},tools:{register},skills:{register},systemPrompt:{context:register},on:register});
  const ui = await command.handler({agent,rawInput:'--ui 继续',signal:new AbortController().signal});
  assert.deepEqual(ui,{kind:'success'});
  const manual = await command.handler({agent,rawInput:' 继续',signal:new AbortController().signal});
  assert.equal(manual.kind,'success');
  assert.match(manual.text,/直接发送|原样使用/);
});

test('corrects 闭园 to 闭源 when the technical context is clear', async () => {
  const original = '请你审核修改后的插件性能表现如何，以及是否可以闭园。';
  const corrected = '请你审核修改后的插件性能表现如何，以及是否可以闭源。';
  const result = await fixture(corrected).run(original);
  assert.equal(result.status, 'optimized');
  assert.match(result.optimized,/闭源/);
});

test('keeps 闭园 when the meaning is preserved', async () => {
  const original = '请你审核修改后的插件性能表现如何，以及是否可以闭园。';
  const rewrite = '请审核修改后的插件，说明其性能表现，并确认是否可以闭园。';
  const result = await fixture(rewrite).run(original);
  assert.equal(result.status, 'optimized');
});

test('allows rewrite requests that say 不改变原意', async () => {
  const original = '把影响的部分在不改变原意的基础上都用自己的语言改写，然后我要闭园';
  const rewrite = '请在不改变原意的基础上，用自己的语言改写受影响的部分，然后我要闭园。';
  const result = await fixture(rewrite).run(original);
  assert.notEqual(result.status, 'failed');
  assert.match(result.optimized,/不改变原意/);
});

test('corrects 闭园 to 闭源 in an editing context without park references', async () => {
  const original = '把影响的部分在不改变原意的基础上都用自己的语言改写，然后我要闭园';
  const rewrite = '请在不改变原意的前提下，用自己的语言改写受影响的部分；之后我要闭源。';
  const result = await fixture(rewrite).run(original);
  assert.equal(result.status, 'optimized');
  assert.notEqual(result.status, 'failed');
  assert.match(result.optimized,/不改变原意/);
});

test('accepts a punctuation-only change instead of failing validation', async () => {
  const original = '算了，还是先开源吧，后面慢慢再说，现在需要上传的文件是否搞好了，还需要我提交什么？';
  const rewrite = '算了，还是先开源吧，后面慢慢再说。现在需要上传的文件是否搞好了？还需要我提交什么？';
  const result = await fixture(rewrite).run(original);
  assert.notEqual(result.status, 'failed');
  assert.equal(result.optimized, original);
});

test('returns the candidate as normal output instead of a self-doubting warning', async () => {
  const {ctx} = fixture('请修复登录页报错');
  let command;
  const register = () => {};
  apply({...ctx,commands:{register:c=>{command=c}},tools:{register},skills:{register},systemPrompt:{context:register},on:register});
  const result = await command.handler({agent,rawInput:'--ui 帮我看看登录页为什么报错',signal:new AbortController().signal});
  assert.equal(result.kind,'success');
  assert.match(result.text,/目标：|问题/);
});

test('tells the user when no meaningful rewrite was found', async () => {
  const {ctx} = fixture('帮我做个登录页面。');
  let command;
  const register = () => {};
  apply({...ctx,commands:{register:c=>{command=c}},tools:{register},skills:{register},systemPrompt:{context:register},on:register});
  const result = await command.handler({agent,rawInput:' 帮我做个登录页面',signal:new AbortController().signal});
  assert.equal(result.kind,'success');
  assert.match(result.text,/没有生成值得替换原文/);
  assert.match(result.text,/原文已保留/);
});

for (const [input, hint, output] of [
  ['帮我做个登录页面', '表单校验', '请实现登录页面，考虑表单校验、错误反馈和避免重复提交。'],
  ['修复按钮点击失效的问题', '原场景验证', '定位并修复按钮点击失效的根因，验证点击行为。'],
  ['帮我分析 Excel', '统计口径', '分析 Excel，先检查数据质量与统计口径，基于数据给出结论。'],
  ['制作融资 PPT', '投资人', '请制作融资 PPT，围绕商业逻辑和融资用途组织材料，缺失数据待确认。'],
  ['你整理版本内容，我准备上传 GitHub 引流', '目标受众', '请你整理版本内容，关注安装指南和上手门槛。我准备上传 GitHub 引流。'],
]) test(`allows relevant improvements in one request: ${input}`,async()=>{
  const {run,calls}=fixture(output);
  const result=await run(input);
  assert.equal(result.status,'optimized');
  assert.equal(result.optimized,output);
  assert.ok(calls.length >= 1 && calls.length <= 2);
  assert.ok(calls[0].system.includes(hint));
});

test('explicit output limits override domain hints', async()=>{
  const {run,calls}=fixture('请检查登录页面，只列出错别字。');
  await run('检查登录页面，只列出错别字');
  assert.match(calls[0].system,/仅整理表达/);
  assert.doesNotMatch(calls[0].system,/表单校验|专业检查/);
});
test('no generation on acknowledgement; truncated draft never replaces input',async()=>{
  const {run,calls}=fixture(good,'max-tokens');
  assert.equal((await run('继续')).status,'skipped');
  assert.equal(calls.length,0);
  assert.notEqual((await run(draft)).status,'failed');
});
