# 嘉立创 EDA 工程回读与四家模型同题复核

[视频及分段操作](https://hd.cjh7891.xyz/fixture/WK3lFwbpDk_l2GjgLtw8dF1v/review.html) · [工程图册](https://hd.cjh7891.xyz/fixture/WK3lFwbpDk_l2GjgLtw8dF1v/gallery.html) · [下载离线包](https://github.com/kongdexi-max/fixture-proof-eda/releases/tag/review-20261230)

## 怎样复查工程和读数

安装 Node.js 22.14 或更高版本后，进入仓库根目录运行 `node --test cases.test.mjs`。这四项用项目自己的规划、故障推断和 PCB 回读函数计算，示例没有调用付费模型。只想试网页时，打开[四针操作](https://hd.cjh7891.xyz/fixture/WK3lFwbpDk_l2GjgLtw8dF1v/eda.html#four)。想自行导入工程，请先看[编辑器连接说明](EDITOR.md)。

| 要查的事 | 2026-12-30 验收记录 | 适用范围 |
| --- | --- | --- |
| 工程能否读入 | 两份公开 PCB，RA6E2 读到 175 个焊盘，KB84 读到 1,059 个 | 单次选择 2 到 64 个可独立接触的点。未推导整个产品的功能 |
| 点探针能否回到原图 | 网页画布实点 40 + 20 次。另用嘉立创 EDA 专业版 4.1.140.8cc86230 定位 H3.8、H2.4、C101.2、独立焊盘 TP_3V3 共 4 次 | 选中整件时，具体脚号另由工具指出 |
| 新板能否回读 | 15 张独立的自检板，224 个焊盘、76 条铜线，客户端 DRC 违规合计 0，每张另有 1 条 REF_UNVERIFIABLE 提示 | 仅指新生成的自检板。与 12 月 28 日记录存在重叠，不累加，也不表示原板所有检查通过 |
| 看起来唯一的答案可靠吗 | `node check-premises.mjs --six` 枚举 153,696 种读数与核准条件组合。6,800 种在撤销核准后失去唯一性 | 固定六种接法，4 到 6 针，所有针序、无失联或单针持续失联。这些是计算组合，不能推断实际发生率 |
| 断线与 DRC 有何关系 | [十组受控文件](NATIVE.md)回读，案例 4 保留网名、缩短铜线后拒绝放行 | DRC 可以接受一张与指定接法不同的设计。还应按原接法核对 |

离线包请选 Release 附件 `fixture-proof-eda-20261230.zip`。完整解压，在该目录运行 `node "out/候选版验收/核对记录.mjs"`。保留了核验当天的目录名、原始截图、复扫表格和校验值，逐张检查和重新计算均可离线完成。该命令不启动编辑器。GitHub 自动生成的 Source code 仅含源文件，另可用 `npm ci` 和 `npm run build` 生成网页。

## 模型名称、版本与相同任务

指令 M09 的原话是“两轮的限制取消了，最多给你三轮，能提前查清就停。”预期把轮数上限改成 3，由操作者确认。四次将选项向左轮换，答案依次为 C、B、A、D。

在同一份题面上，给每个配置 12 句话、每句 4 种选项顺序。下表列出本次登记的四家，云端版本使用响应中的模型标识。本机为相应的量化模型，运行参数见[原测试说明](RESULTS.md)。

| 厂商 | 实际型号与版本 | 运行方式 | M09 的四次回答 | 12 题合计 / 48 |
| --- | --- | --- | --- | ---: |
| 小米 | mimo-v2.6-pro | 云端 | C B A D | 46 |
| 阿里巴巴 | Qwen3.5-0.8B-Q8_0 | 本地 | C B A D | 27 |
| 上海人工智能实验室 | internlm2_5-1_8b-chat-q4_k_m | 本地 | C B A D | 21 |
| 深度求索 | deepseek-flash | 云端 | C B A D | 45 |
| 深度求索 | deepseek-v4-pro | 云端 | C B A D | 34 |

可以离线运行以下命令。第一行重建四十八份题面，按摘要、题号和顺序逐条验分。其余三行分别预览一道题、回放正确回答和回放错误回答。

```sh
node joint-replay.mjs
node advise.mjs --id M09 --rotate 0
node advise.mjs --id M09 --rotate 0 --reply C
node advise.mjs --id M06 --rotate 1 --reply B
```

预期依次为 432 条历史记录完成复核、显示 M09 的提示词、`review` 且最多 3 轮、`mismatch` 且预期为 C。以上为离线复算，不读取个人工程。DeepSeek 云端答复由相同题面的独立调用获得，未在旧版 CLI 中内置 DeepSeek 直连。重新请求模型需要自行配置服务，费用和结果可能变化。用[模型说明](MODEL.md)查看输入和输出含义。

原有[七个配置的历史文件](model-results.jsonl)保留了不同题面版本。这里只取版本 `37c7252` 的 336 条，和 12 月 29 日补测的 [Flash](deepseek-flash.jsonl)、[Pro](deepseek-v4-pro.jsonl) 各 48 条。复核[全部配置与失败结果](joint-expected.json)时使用与[交件基线](https://github.com/kongdexi-max/fixture-proof-eda/tree/08ec76a75f29a56e47cf5f1969ba1a9e036f5fd7)相同的指令题和判分方法。该题在已知前三家成绩后选定，新增两组在调用前确定。两个 DeepSeek 型号只计一家。

**失败示例**　M06 请连右列的 2、4 号，选项没有这对线，应先澄清。Flash 四序仅一次答对，Pro 四次都选错了。程序保留人工确认步骤，不能把 M09 正确推广到整套任务。

[复杂工单统计](workorder-summary.json)属于另一批历史数据，含重试和提示词变体。528 次请求里 458 次完成。新规则拟送人工复核 165 条，其中 158 条符合预设目标，7 条错误，自动放行 0 条。只提供汇总与错误列表，不能从这张表重放所有对话。可另用 `node workorder-replay.mjs` 重放[仓库中的 24 条独立工单记录](WORKORDER-RUN.md)。

## 工程资料及使用范围

- [EasyEDA Viewer 项目组的 RA6E2 示例](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/RA6E2-eprj3)来自该项目的固定版本，仓库采用 [Apache License 2.0](APACHE-2.0.txt)。保留实际客户端画布，另生成选点后的 40 针定位图、板框和坐标，并在工具内叠加标圈、脚号或截取局部。没有随包分发原工程。原示例与客户端商标归原权利人。
- [KB84 contributors · KB84 AI + EDA](https://github.com/xiaotian-R/kb84-ai-eda/tree/2d35f4830bfb0e014e4e06284a4b9f8dc55b7d7b) 依 [CERN-OHL-P-2.0](CERN-OHL-P-2.0.txt) 使用。五针推演选取该原板的五个测试点。背面定位图还使用板框、孔位和焊盘坐标。另有工程定位画面、标注和独立生成的自检板。模拟接反与失联由本项目设置，未改动原键盘工程，未测试实体键盘。
- 本项目原创代码按 [MIT](LICENSE) 许可。第三方材料保留各自许可。两份工程固定版本和完整复查命令见[公开工程说明](REAL-BOARDS.md)。
