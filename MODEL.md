# 口头指令辅助

在项目目录用 Node.js 22.14 或更高版本运行。模型只选 A、B、C、D，程序根据选项含义计算预测读数和自检覆盖情况。**操作前须由人核对原话、针位、线序与测量条件。** 这里使用四针示例，全部读数均为推演。

## 离线复算

```sh
node --test advise.test.mjs
node advise.mjs --id M01
node advise.mjs --id M01 --reply A
node advise.mjs --id M03 --reply C
node advise.mjs --id M08 --rotate 1 --reply A
```

第一条命令运行模拟测试。只给题号时预览完整提示词，给出 `--reply` 时按同一题离线判分。两种方式都无需密钥。

| 任务 | 示例条件 | 原顺序 A、B、C、D |
| --- | --- | --- |
| `bridge` 补测 | 顶面上排 1、2 已独立核准，下排 3、4 可能互换。取下待测板，只接 3、4 的完整扫描读到 3、4 | 接 1–3、接 1–4、接 3–4、先澄清 |
| `rounds` 自检 | 四针均未核准，最多一对互换。每轮用一块独立自检板 | 最多 1 轮、最多 2 轮、最多 3 轮、先澄清 |

两种任务均假设断电、无源、接触可靠、独立定位、针号一一对应。四点间距 5 mm。每轮必须完整扫描。多对互换、失联或接触不良需要另行检查。

## 读结果

`pass` 只衡量公开题的选项是否正确。自定义指令没有标准答案，值为 `null`。看 `status` 判断下一步。

| 状态 | 含义 |
| --- | --- |
| `review` | 计算可区分当前候选接法，仍须人工复核 |
| `blind` | 两种接法预测读数相同，接这根线无法排除互换 |
| `insufficient` | 轮数不足，`ambiguous` 列出仍分不开的接法 |
| `clarify` / `confirm` | 补充条件 / 核对自由指令中的针号或轮数 |
| `mismatch` | 与公开题答案或人工核对结果冲突，停止 |
| `bad_format` / `rejected` / `invalid` | 格式错误、生成未正常结束或方案校验失败，停止 |
| `http_error` / `request_error` | 请求失败，停止 |

M01 的 `outcomes` 中，`swap:[]` 表示线序正常，预计读到 1–3，可排除 3、4 互换。互换时预计读到 1–4，可排除正常接线。M03 正确理解了跨接 3、4 的要求，程序仍拦下盲线。M08 两轮能查出六种互换，但 1、4 互换与 2、3 互换仍无法区分。

## 自定义指令

只处理简短操作原话。先核对模型给出的选项，再独立输入物理针号或轮数上限。原话有缺失或冲突时先问清楚。

```sh
node advise.mjs --task bridge --text "只接左边一列" --reply A
node advise.mjs --task bridge --text "只接左边一列" --reply A --confirm 1-3
node advise.mjs --task rounds --text "最多三轮" --reply C --confirm 3
```

第一条只显示选项并要求确认。后两条在确认内容匹配时复算。自定义原话仅限离线或本机服务。请勿输入工程内容、密钥或隐私信息。

## 可选模型请求

只有 `--send` 才发出单次请求。自行提供服务端模型名，将示例中的 `YOUR_MODEL` 换成可用名称。云端只接受内置公开题号，可能产生费用。本机端口须与已启动的服务一致。

```sh
node advise.mjs --id M01 --provider local --model YOUR_MODEL --port 18080 --grammar --seed 27 --send
node advise.mjs --id M01 --provider mimo --model YOUR_MODEL --send
```

| `--provider` | 环境变量 | 请求设置 |
| --- | --- | --- |
| `local` | 无 | 仅 127.0.0.1，默认端口 8080，温度 0，可选语法 `root ::= [ABCD]` 和种子。见 [llama-server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) |
| `mimo` | `MIMO_API_KEY` | 请求关闭思考。见 [MiMo](https://mimo.mi.com/docs/en-US/quick-start/usage-guide/other/deep-thinking) |
| `kimi` | `MOONSHOT_API_KEY` | 请求关闭思考。见 [Kimi](https://platform.kimi.com/docs/api/chat) |
| `qwen` | `DASHSCOPE_API_KEY` | `enable_thinking=false`。见 [百炼](https://help.aliyun.com/en/model-studio/model-deployment-quick-start) |
| `doubao` | `ARK_API_KEY` | 请求关闭思考。见 [火山方舟](https://docs.volcengine.com/docs/ark/chat-api?lang=en) |

云端固定官方地址，密钥只用于对应服务的鉴权头。每次发送一条用户消息，非流式，`max_tokens=32`，35 秒超时，禁止重定向，无自动重试。模型须支持指定参数，接口配置本身不能证明具体模型可用。

## 公开复测

当前提示词为 `v2`。相对初版 `b4576b7`，题目、选项与答案保持原样。新版分行列出针位，说明如何处理更正与轮数增减。正常结束的回复允许空调用列表，非空调用仍拒绝。两版提示词摘要不同，应分别统计。

题目、原选项和标准答案均在 [advise.mjs](./advise.mjs) 中。M01 至 M12 原顺序答案为 `ABCDADABCDCD`。换序参数 `--rotate 0` 至 `3` 表示选项循环左移的位数。四种排列各 12 题，每个模型共 48 次独立请求。

```powershell
node benchmark.mjs
node benchmark.mjs --provider local --model YOUR_MODEL --port 18080 --grammar --seed 27 --take 48 --send > run.jsonl
Get-Content -Encoding utf8 run.jsonl | node benchmark.mjs --replay
```

第一条离线列出题号、换序值、标准答案和提示词 SHA-256。第二条按换序值、题号顺序逐条请求，`--take` 指定本次最多请求几题。用量缺失或超出预设范围时 `uncertain=true`，批测停止。第三条离线校验摘要、选项、判分和重复记录。每个模型单独保存并回放。

回放的 `valid` 和 `correct` 按请求计数。四次均有效且选项含义一致时，`consistent` 加一。四次均答对时，`allCorrect` 加一。两项都按题计数。单题接口为 `evaluate({id,rotate,reply})` 和 `await advise({provider,model,id,rotate,send:true})`。
