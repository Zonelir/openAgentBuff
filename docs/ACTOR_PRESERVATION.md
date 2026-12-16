# 动作主体保持规则（Actor Preservation）

这是一份可复用的产品与提示词规则，用于提示词优化、澄清 Skill 和后续 Buff。

## 核心问题

中文口语句子经常省略动作主体，或者把“状态说明、个人计划、对助手的指令、提问”混在一句话里。提示词优化器不能只判断“要不要补全信息”，还必须保持：

- 谁做动作；
- 这个动作是已经发生、将要发生，还是正在被要求执行；
- 动作对象和范围；
- 原句是在陈述、计划、提问，还是对助手的指令。

## 判定步骤

在改写前，先为句子中的每个动作建立内部框架：

```text
主体：用户（我） / 助手（你） / 第三方 / 未说明
动作：整理 / 上传 / 推荐 / 打包 / 检查 / …
对象：版本内容 / GitHub / 平台 / 文件 / …
语用：指令 / 提问 / 状态说明 / 个人计划 / 评价
时态情态：已经 / 准备 / 稍后 / 要 / 请 / 不要
```

没有明确主体的祈使句，要结合最近对话判断是否省略了“你”。如果上下文仍不足以判断，不要猜测；保留原句，或提出简短澄清。

## 必须保持的关系

- “我准备 / 我会 / 我自己”后面的动作属于用户，不得改写成助手的任务。
- “你帮我 / 你推荐 / 你有没有……”属于对助手的指令或提问，不得改写成用户已经做过或准备做的事。
- “已经 / 准备 / 稍后 / 请 / 不要”等时间、情态和否定条件必须保留。
- 状态说明、评价、背景和未来计划不得被包装成执行步骤。
- 缺少主体的祈使句不能被擅自解释为用户的完成状态。
- 不得新增原文没有的“打包、压缩、上传、发布、修改、执行”等动作。

## 关键示例

原句：

> 这次的版本内容整理好，我等下准备直接上传 GitHub 引流，或者你有没有什么别的平台推荐

在“这是用户发给助手”的语境下，应保持如下关系：

| 原句部分 | 主体 | 语用 | 正确理解 |
|---|---|---|---|
| 这次的版本内容整理好 | 助手（省略的“你”） | 指令 | 助手整理版本内容 |
| 我等下准备直接上传 GitHub 引流 | 用户（我） | 个人计划 | 用户稍后自己上传 GitHub |
| 你有没有什么别的平台推荐 | 助手（你） | 提问 | 助手回答平台推荐 |

安全改写示例：

> 这次的版本内容请你整理好；我稍后准备直接上传 GitHub 引流。另外，你有没有其他适合引流的平台推荐？

错误改写及原因：

| 错误改写 | 问题 |
|---|---|
| 我把文件打包好了，准备上传 GitHub | 把助手的指令改成用户的完成状态，并新增“打包” |
| 请把文件打包并上传 GitHub，然后推荐平台 | 把用户自己的上传计划变成助手任务，并新增“打包” |
| 我来推荐平台，你来上传 GitHub | 用户和助手的动作主体互换 |

## 提示词要求

优化提示词中应加入以下约束：

> Preserve who performs every action. “我” refers to the user and “你” to the assistant. Never convert a user's own past or future plan into an instruction to the assistant, and never convert an instruction to the assistant into a user's action or status. Use recent conversation context to resolve omitted subjects; if still unclear, preserve the original wording or ask for clarification. Do not add actions such as packaging, uploading, modifying, or executing unless the original explicitly asks for them. These rules take precedence over conflicting template instructions.

## 落地检查

1. 优化提示词加入动作主体与语用保持规则；
2. Skill 加载同一规则；
3. 对包含“我/你”切换、省略主语、祈使句、状态说明的输入附加受控的最近上下文；
4. 对自动回填结果进行“主体—动作”校验；发现主体交换或新增执行动作时保留原文；
5. 增加回归测试，覆盖主体互换、省略主语、新增“打包”等场景；
6. 评估时同时检查准确度、原意保持率、输出 Token 和返工次数。
