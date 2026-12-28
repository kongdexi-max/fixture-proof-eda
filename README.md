# 先验夹具 · 嘉立创 EDA 自检板设计与漏检验证工具

[打开四针演示](https://hd.cjh7891.xyz/fixture/WK3lFwbpDk_l2GjgLtw8dF1v/eda.html#four)　·　[工程对照与 AI 复算](https://hd.cjh7891.xyz/fixture/WK3lFwbpDk_l2GjgLtw8dF1v/eda.html#compare)　·　[动手换两排插头](https://hd.cjh7891.xyz/fixture/WK3lFwbpDk_l2GjgLtw8dF1v/eda.html#forty)　·　[核对自己的工程](https://hd.cjh7891.xyz/fixture/WK3lFwbpDk_l2GjgLtw8dF1v/eda.html#project)

[B 站两分钟实操](https://www.bilibili.com/video/BV1yG1fzMEQw/)　·　[30 秒看懂错板为什么能过关](https://hd.cjh7891.xyz/fixture/WK3lFwbpDk_l2GjgLtw8dF1v/eda-39e7187fd162a9bf.mp4)　·　[48 秒看四十针换排](https://hd.cjh7891.xyz/fixture/WK3lFwbpDk_l2GjgLtw8dF1v/eda-e0d1963030fb0f76.mp4)　·　[2 分钟看嘉立创工程复核](https://hd.cjh7891.xyz/fixture/WK3lFwbpDk_l2GjgLtw8dF1v/eda-50a4802263569a68.mp4)

**电路板接错了，测试机却说合格。** 如果测试机的线恰巧也接反了，两处错误会互相抵消。先验夹具从嘉立创 EDA 专业版工程读取焊盘，配合实物针表，设计一套接法已知的自检板，先把测试机的线查清楚。

## 自己试一次漏检

1. 在「40 针挑战」点「把两排对调」。两轮原本能发现 780 种单对互换，40 根同时接反却一对都没少。
2. 点「省掉 5–6」，切换正常线序和两排对调。盯住下方仪表，断开的通道从 5–6 移到 35–36。点模型上的 5 号针，可以追到原板 TP5.1 和文件行号。
3. 点「让 2 号失联」，符合读数的解释变成 4 种。再点「再加一块板」，只剩 1 种。比较[三种方案的条件和代价](TRADEOFF.md)。

这是**理想通断模拟**。取下产品、断电，三维插头只演示测试线的去向。每轮要求完整双向扫描，针序固定，最多一根物理针持续失联。没做实物测量，不能据此判断接触电阻、间歇故障或生产良率。

举个四针的例子。上排 1、2 已经独立核准，怀疑下排 3、4 接反。用导线把 3 和 4 接起来，无论线序对错，仪表都只会报 3 和 4 相通。把导线改接 1 和 3，仪表却报 1 和 4 相通，这才有证据回查接线。

在「工程对照」点「AI 多选了一块板，值吗？」。同一条[模型答复](WORKORDER-RUN.md)，按操作员原话和按模型建议分别设计，再让一根针失联，看少做一块板要付出什么代价。无需密钥，不调用外部模型。

## 在本机做一次

使用 Node.js 22.14 或更新版本。网页需支持 Web Crypto 的现代浏览器，三维视图需 WebGL 2，无法使用时可切到俯视。安装依赖后可断网运行，核心功能不用模型或账号。

```sh
npm ci
npm run build
npm start
```

浏览器打开 [本地工作台](http://127.0.0.1:4173/) 或直接双击 `dist/index.html`。Windows 下若 PowerShell 限制脚本，可用 `npm.cmd`。选择同一工程的 `.eprj3` 和 `pcb` 目录里的 `.epcb2`，核对接触面和可用针位，再按实物针序排列。源文件在浏览器本地处理。托管页点「看演示」才加载视频。离线 HTML 不请求它们。自建网站时，`node build.mjs --quick 入门.mp4 --film 换排.mp4 --proof 复核.mp4` 可选任意一段或多段，视频文件另备。

**从嘉立创点进来**　完成上面的构建，另在专业版中打开一份已保存的本地文件夹工程，进入 PCB 选中完整器件或独立测试焊盘。双击 `start-local.cmd`，点「读取嘉立创选区」，核准针表和接触面。点三维探针，再点「在嘉立创定位」，就能回查原板上的那一脚。定位会移动视野并替换选区。详见[本机联动与副本验收](EDITOR.md)。

**换成自己的板**　在「我的工程」选本地文件。原板上的走线和焊盘可以缩放。点一个焊盘，核对位号、脚号、坐标后再加入针表。同网高亮只按文件网名，不推断通断。两面分别保留针表和结果，刷新或重读工程前记得导出。可从大选区筛出同一面的 2–64 个触点，或粘贴 `C101.2,C103.2,C108.2,C109.2,C112.2` 这样的清单。在[两块公开板](REAL-BOARDS.md)上试过整件取点、独立焊盘、反面针序和间距不足。

[![三维模型的第 3 针定位回嘉立创 TP3.1，右边是客户端回传的画布](linked-four.png)](EDITOR.md)

## 一分钟复算

只跑命令行案例时可跳过 npm 安装。在仓库根目录运行下面两条命令。

```sh
node demo.mjs
node --test planner.test.mjs card.test.mjs
```

| 在同一次演示中复现 | 应看到的结果 |
| --- | --- |
| 4 针，独立核准上排 1、2 | 3–4 留下两种解释。改接 1–3 后，若读到 1–4 提示复核 3、4，若读到 2–4 则报告矛盾 |
| 40 针，两排按蛇形编号 | 前两轮检出 780 种单对互换，仍允许两排整体互换。第三轮接 1–40、2–38，互换后读数变成 1–40、3–39 |
| 截短四针自检板铜线 | 正常文件回读成功。网名未变，回读仍精确指出断线所在的行和端点 |

[双排样例](mirror.mjs)使用自绘 2 × 20 针布局。前两轮依次连接 1–2、3–4……39–40 和 2–3、4–5……38–39。第三轮由[规划器](planner.mjs)决定。[自检板生成和回读](card.mjs)目前只支持顶层圆焊盘和直线。计算结果不代表已过制造检查。

这里保留的是先前发现反例时的接法，前两轮共 39 条线，第三轮接 1–40 和 2–38。网页的改进版从第一轮少接一条线开始，前两轮共 38 条线，需要兼顾单针失联时第三轮接 1–40 和 5–6。用下面的 `--goal resilient` 可复现改进版。

## 对照立项目标

| 操作 | 验收时能看到什么 |
| --- | --- |
| 只读打开专业版工程和针号表 | 每个触点能追到原始 PCB、位号、焊盘、板面、坐标与仪表端 |
| 设计独立自检板 | 按可用点生成每轮的可编辑 PCB 和应测线对，原工程保持不变 |
| 找出漏检 | 逐对换线，对照换线前后的读数。能发现错线与能指出哪两根错线分别统计 |
| 回读设计文件 | 检查焊盘以及实际走线，故意断开一段铜线时不得仅凭同名网络放行 |
| 复测与交接 | 保留原始记录、仍然说得通的接法和下一步的建议，遇到矛盾不猜测 |

首先限定为无源、断电、可独立接触的测试点。需要独立核准方向与自检板。理想通断计算、EDA 文件检查和实物测量分别记录。模型可辅助理解需求，核心验算须能离线完成。

## 真的生成工程

选择一个全新的输出目录。以下命令无需安装依赖或登录。四点和 40 针都是本仓库生成的独立样板。

```sh
node cli.mjs sample four --out out/four
node cli.mjs sample forty --out out/forty --goal resilient
node cli.mjs verify out/forty/source/Header40.eprj3 --dir out/forty/cards
node cli.mjs scan out/forty/source/Header40.eprj3 --dir out/forty/cards --read out/forty/cards/simulated.csv
```

在 `cards` 下找到板号以 A、B、C 结尾的三个文件夹。在专业版内用本地文件夹工程方式打开其中的 .eprj3，旁边的 pcb 子目录须保留。40 针三轮分别有 19、19、2 条线，模拟读数应还原出 1 到 40 全部倒序。另选新目录用 `--goal economy` 比较[省去一块板的后果](TRADEOFF.md)。[原始 40 针反例](mirror.mjs)与改良方案的前两轮接法不同。

**换自己的工程**　`node cli.mjs inspect 索引.eprj3` 列出焊盘。只取同一面、可独立定位的无源触点。在返回值中取所需的 line 行号，按实际针序填写下列命令，示例行号须替换。多板工程加 `--pcb 文件名.epcb2`，背面接触在 template 和 plan 两步都加 `--face bottom`。

```sh
node cli.mjs template 索引.eprj3 --lines 42,46,50,54 --out pinmap.csv
node cli.mjs plan 索引.eprj3 --map pinmap.csv --out check
node cli.mjs verify 索引.eprj3 --dir check --native
node cli.mjs scan 索引.eprj3 --dir check --read 填写完成的表.csv
```

生成针表后，先核对仪表通道 channel。只有独立确认过的针才将 verified 改为 1。其余身份和坐标取自源文件，不要用表格猜测。原板与输出须分开。支持 2–64 针，板面背视保持上边向上、按选中点横向范围作左右镜像。针序到通道应为一一对应。

- `--native` 在装有嘉立创专业版的电脑上使用。可用 `--cli` 指定官方程序，省略 `--native` 时只做离线回读。另见[桌面会话、定位与回读](EDITOR.md)。
- `scan.csv` 是不含答案的双向空表，按 AB、BA 分别填 1 或 0，未测留空。不要将模拟读数改成实测标签。读数表包含方案编号，改针表、换版本或改方案后旧表应失效。来源标记不证明实测真实性。
- `plan.json` 和 `expected.csv` 可供复查，独立于空表保存。报告中 single 只考虑一对互换，healthy 考虑任意针序，any 再允许一个物理针持续失联。在不同条件下结论可能不同。多解、漏测或矛盾时不可直接放行。返回码 2 表示检查未满足或结论不唯一，1 表示参数或文件错误。
- 根据[官方 CLI 说明](https://prodocs.lceda.cn/cn/api/guide/cli.html)，打开的工程会同步写盘。原工程只读，新板须输出到新目录。文件回读只支持本工具生成的子集。编辑器回存若改写了文件，必须重新核对。
- 可选的[模型指令复测](MODEL.md)和核心验算分开运行。使用模型前须核对数据范围和计费。代码无内置密钥。

## 验证记录

| 想核对什么 | 可以重做的检查 |
| --- | --- |
| 换一块板是否还能用 | [两份公开工程的固定版本、针位、命令与结果](REAL-BOARDS.md)，只取焊盘位置，绝不在原板上跨接 |
| 拿着图怎样找到焊盘 | [定位图](DATUM.md)标出原点、方向、焊盘尺寸、可识别的参考孔与相对距离。缺尺寸时保留未知 |
| 生成的铜线是否真的连到焊盘 | [官方 CLI 文件检查与查看器逐点核对](EDITOR.md)。用 `node cli.mjs verify out/forty/source/Header40.eprj3 --dir out/forty/cards --native` 复查格式。文件检查、网页查看器、桌面场景与 DRC 分开记录 |
| 编辑器里怎样选点 | [专业版本机联动与验收记录](EDITOR.md)。已读入 4 针、40 针两组桌面选区，分别定位到 TP3、TP5。合并[两块公开工程的选点测试](REAL-BOARDS.md)后，在 13 份自检板副本读回 274 个焊盘、92 条铜线，13 轮 DRC 均无违规。只统计生成的自检板。[独立扩展包](EXTENSION.md)的安装和菜单尚未实测 |
| 画错接法但 DRC 通过怎么办 | [同一板号的三份对照工程和原始画布](NATIVE.md)。用 `node controls.mjs --out out/cases` 复算纵线、横线和断线 |
| 模型能做什么 | [工单与接入方式](WORKORDER.md)让模型提出候选方案。人确认优先级后由程序重新验算。见[模型选错目标的实例](WORKORDER-RUN.md)与[指令测试记录](RESULTS.md) |
| 如何离线复查 | `node --test` 跑测试，`node model-results.mjs` 复算指令记录，`node workorder-replay.mjs` 核对工单记录。三者均不发起付费调用 |

## 进度与来源

这是工具生态赛道的独立开发仓库。已公开的[前期工具](https://github.com/kongdexi-max/fixture-proof/tree/edfde3578fa7f5a876da23d0a194e956d3a1a6a9)有工程读取、通断记录推理、单次补测和四点演示。这里复用了其中的 MIT 工程读取器和对应测试，文件头标明来源。本次新增自检板自动设计、多轮覆盖检查、生成后回读及全针序还原。前期工作单列，不重复申报。

[赛事页面](https://oshwhub.com/activities/ai-hardware-tool-ecosystem) · [MIT 许可](LICENSE) · #嘉立创EDA AI生态热身赛
