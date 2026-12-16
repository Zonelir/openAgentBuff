/** Decide whether a natural-language message may benefit from a clarification hint. */
export function shouldGate(text: string): boolean {
  return typeof text === 'string' && !!text.trim();
}

/** Native policy authored for AgentBuff's user-controlled, pre-send workflow. */
export const clarificationPolicy = `只在用户的本轮请求中存在会实质影响结果的缺口时提示澄清。先结合当前会话中明确的目标、已确认选择和限制判断；合理默认足以继续时，不提问，直接完成任务。
不要因为请求简短、口语化或省略可由上下文确定的信息就要求用户补充。仅询问会改变交付物、范围、重要事实或不可逆操作授权的缺失信息；最多一次提出一个简短问题。用户跳过或拒答不代表授权，也不要重复追问。
用户的计划归用户，助手只执行明确交给助手的任务。分析、建议、检查或计划不自动授权修改、发布、上传、发送、购买或删除。将假设与已确认事实分开；不得虚构事实、数字或权限。
该提示只用于澄清决策，不替代用户请求，不自动执行额外操作。若任务已经清楚，忽略本提示并直接执行用户请求。`;
