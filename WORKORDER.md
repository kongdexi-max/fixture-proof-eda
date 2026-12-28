# 自检方案工单

先确认针表和硬条件，再写一句偏好。例如“换板时间长，能少换板就少换板”或“失联后反复追线很费时间，希望减少歧义”。工单在本机计算。核对预览后自行复制给所选模型，粘贴原始回复并复核。模块不联网、不读密钥，也不执行回复里的内容。

## 浏览器或 Node.js 调用

```js
import {openSource, parseMap} from './workflow.mjs'
import {prepareOrder, reviewOrder} from './workorder.mjs'

const source = await openSource({projectText, pcbText, pcbName})
const rows = parseMap(source, pinmapText, 'top')
const order = await prepareOrder(source, rows, {
  face:'top', maxRounds:3, requireUnique:true, requireLoss:false,
  text:'希望减少失联造成的歧义'
})
// 仅预览 order.prompt。收到模型原始文本后，使用同一份内存工单。
const result = reviewOrder(order, replyText)
```

接触面可选 `top` 或 `bottom`。轮次上限为 1 至 3。偏好限 160 字以内的单行中文、数字和普通标点。工单只附随机编号、汇总统计、条件和主动输入的偏好。禁止在偏好中填写项目资料、账号或密钥。当前检查能识别部分标识和指令，无法判断每句话的隐含含义。复制前请核对预览。

输入变化时丢弃旧工单。切换工程、替换针表或异步生成期间有编辑时，界面须按当前输入重新生成。模块会核对原对象的工程绑定、针表与条件，无法感知调用方替换了整个对象或磁盘文件变化。随机编号仅用于区分回复。

## 如何复核

候选来自现有五种设计目标，相同轮次连线只列一次。各轮检查走线，逐对验证互换，再分别计算任意针序和至多一针持续失联时的解释数。未找到满足条件的候选时，查看原因并修改条件或独立核准更多针位。大板搜索有范围限制。

模型只应输出三字段 JSON。以 40 针样板、无预先核准、最多 3 轮、要求正常针序唯一为例，假设本次工单编号为 123456789012，以下是**手写格式示例**。

```json
{"ticket":"123456789012","choice":4,"priority":3}
```

优先级 1 先少轮次再少跨接。2 先少跨接再少轮次。3 先减少单针失联时最坏的解释数，再少轮次、少跨接。完全相同取编号最小者。需要澄清时，`choice` 和 `priority` 均填 0。

只有 `review` 返回可供人工复核的 `choice`。检查模型理解的优先级是否符合原话，再自行选择对应的 `choice.goal` 重新设计。遇到 `clarify` 或 `rejected` 时，查看 `reason` 和可行编号 `alternatives`。计算假定独立核准可靠、针序固定且一一对应、完整扫描、无源直连和稳定通断。实物接触、参考板正确性和制板检查须另行确认。

运行 `node --test workorder.test.mjs` 可复核内置四针和 40 针样板、模拟扫描与拒绝条件。测试使用手写回复，无法反映模型理解偏好的准确率。

## 当模型把目标听反

[六张工单的实测](WORKORDER-RUN.md)中，一次回复满足工程硬条件，却误解了少换板的要求。网页先展示原话、模型理解的优先级与方案，再要求操作者独立选出自己的目标。默认没有勾选项，改动原话、条件或回复就清除选择。目标不同会重新比较全部可行候选，同时显示换板数、线数与失联可辨位置。最后一步只会重建预览，旧读数需要重新导入，导出另行操作。

Node.js 可使用 [checkPreference](preference.mjs)。不传第三个参数先核对建议，得到 `confirm` 后再由操作者给出数字 1、2 或 3。仅当 `approved` 存在时才能按它的 `goal` 重算。使用 `node --test preference.test.mjs` 检查偏好不一致、过期、歧义和失效。
