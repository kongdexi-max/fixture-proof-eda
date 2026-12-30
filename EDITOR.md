# 桌面 PCB 定位与自检板回读

有三条入口。先选好要做的事情。

| 目的 | 从哪里开始 | 客户端会发生什么 |
| --- | --- | --- |
| 从正在画的 PCB 选点，点三维探针回查 | 双击 `start-local.cmd` | 只读一份本地工程。点定位后会平移视野、替换选区、取回画布 |
| 只带走已选器件清单 | `node cli.mjs selection` | 读取当前选区，不移动视野 |
| 用嘉立创检查刚生成的每块自检板 | `node cli.mjs desktop` | 在新目录逐轮打开副本，读取图元并运行 DRC，正常关闭自己打开的副本 |

## 从第三根针回到焊盘

1. Windows 上安装嘉立创 EDA 专业版，使用 Node.js 22.14 或更高版本。在仓库根目录运行 `npm.cmd ci` 和 `npm.cmd run build`。更新源码后重新构建一次。这条路径无需安装扩展。
2. 想用自带样板练习就先运行 `node cli.mjs sample four --out out/four`，再用专业版打开 `out/four/source/Contact4.eprj3`。也可以打开你自己的本地文件夹工程。多板工程的本机联动会按活动 PCB 的 UUID 和名称匹配清单。如需指定板，使用下方的 `--pcb`。脱离客户端运行文件命令时请明确指定。
3. 保存本地工程，切到 PCB，选中完整器件或有编号和网名的独立焊盘。样板选 TP1 到 TP4。操作期间留在这张 PCB，不要改图。双击 `start-local.cmd`，或运行 `node link.mjs --current` 并在自己的浏览器里打开终端给出的临时链接。
4. 点 **读取嘉立创选区**。器件选中顺序没有针序含义。核对接触面、通道和针序，按需要重排。只有已独立核准的线才能勾为固定针。四针例子以 1、2 号已核准为前提。
5. 点 **设计自检板**，点模型上的 3 号针，再点 **在嘉立创定位**。工具会移动视野、替换选区，核对原板 `TP3.1` 的位号、针脚、位置与选中状态，显示编辑器回图。嘉立创会选中整颗器件或独立焊盘。多脚器件的黄色定位圈由网页按原板坐标叠加，点 **查看原图** 可隐藏。请使用默认方向，旋转、翻转视图或另设显示原点后须核对脚号和数据原点。重读前要重新框选。工具不保存原工程。
6. 用完在终端按 Ctrl+C。服务只监听本机回环地址，空闲 30 分钟后关闭。临时链接有访问权限，勿转发或截图。刷新页面后请从原临时链接重新进入。工程文本、选区和画布会进入本机浏览器。公网演示页、普通 `npm start` 和离线 HTML 都没有这个权限。

仅有一份可见本地工程时可以自动选择。多个会话时先用 `node cli.mjs doctor` 看会话号和路径，指定文件。将下面的路径、PCB 名和示例会话号换成实际值。

```powershell
node link.mjs "out/four/source/Contact4.eprj3" --pcb Contact4.epcb2 --session 123
node cli.mjs selection "out/four/source/Contact4.eprj3" --session 123 --out selection.json
```

第二条命令单独使用，输出路径需未被占用。可在工作台打开对应原工程，再点「读入 EDA 选区」导入。器件必须整件选中。独立点可以单选，带走的候选清单可以超过 64 个。需要设计自检板时再从同一面挑出 2–64 个触点。若工程文件变动、切换到另一张 PCB、选区或文档核对失败，请查看当前工程并重新读取。发生超时先核对画布和会话，再重启联动，避免重复操作。

### 怎样核对回图

复核版调用专业版的 [适应已选图元](https://prodocs.lceda.cn/cn/api/reference/pro-api.dmt_editorcontrol.zoomtoselectedprimitives.html) 并读取[视野边界](https://prodocs.lceda.cn/cn/api/reference/pro-api.idmt_viewportbounds.html)。该接口处于预览阶段。客户端不支持时只显示当前画布，图像宽高比与边界不合时不叠圈。背面焊盘仍用原板坐标。

在 4.1.140 的一次复现中，第二、三张截图完全相同，随后临时高亮才消失。能适应选区时跳过前三帧，在六帧内找到连续两张相同画面，再复核一次边界和画面。选区变动、目标越界、画面不稳定时请重新定位。这个检查不能证明每个像素都正确。原图、叠圈和原板坐标可以在[定位复核](ra-pin.png)中对照。

## 在工程副本中逐轮检查

以下命令假定已生成上面的四针样板，输出目录都是新目录。运行前请先开启专业版，确保终端与编辑器在同一 Windows 用户和权限环境中。

```powershell
node cli.mjs desktop out/four/source/Contact4.eprj3 --dir out/four/cards --out out/accepted-four --image
node cli.mjs sample forty --out out/forty --goal resilient
node cli.mjs desktop out/forty/source/Header40.eprj3 --dir out/forty/cards --out out/accepted-forty --image
```

先核对方案、针表、预期通断和生成文件，再逐一创建验收副本。每轮检查文件格式、读取图元及网络、对照计划、运行客户端 DRC。查看 `desktop.json` 的总结果和每轮同名 JSON，`--image` 同时导出 PNG。超时或打开结果不明时请检查客户端，不能把缺少回执当作通过。**DRC 为零也可能漏检**，可用[同版改线对照](NATIVE.md)验证。

## 先看连接

Windows 下使用 Node.js 22.14 或更新版本，客户端路径为 `C:/Program Files/lceda-pro/lceda-pro.exe`。在仓库根目录执行

```powershell
node --input-type=module -e "import {inspectEditor} from './editor.mjs'; console.log(await inspectEditor())"
```

从 `sessions` 中核对目标的 `sessionId`、`status` 和 `path`。只有状态为 `alive` 且路径与用户指定的 .eprj3 文件绝对路径一致时才继续。仅支持本地盘符，忽略路径大小写及斜杠方向。会话列表可能包含本地路径与窗口标题，共享日志前请脱敏。

若 `connected` 为假，请检查编辑器是否已运行，CLI 与编辑器是否处于同一用户和权限环境。若 `sessions` 为空或路径不可核对，先确认当前打开的是本地文件夹工程。联动命令不会自行提权或新开编辑器窗口。超时只代表 CLI 停止等待，先查看画布，避免重复发起选择。

## 在 Node 调用

传入已由 `readBoard(pcbText, {projectText, pcbName})` 绑定的板对象。该接口来自[前期工程读取器](https://github.com/kongdexi-max/fixture-proof/blob/edfde3578fa7f5a876da23d0a194e956d3a1a6a9/lib/eda.mjs)。调用方需要确保读取的正是所指定的工程文件。下面的函数用完整焊盘键查找用户选定的一项。

```js
import {locatePad, verifyEditorCard} from './editor.mjs'

export function inspectPoint(board, key, session, projectPath, select = false) {
  const pad = board.pads.find(p => p.key === key)
  return locatePad({session, projectPath, board, pad, select})
}

export function inspectRound(board, pairs, session, projectPath) {
  return verifyEditorCard({session, projectPath, board, pairs})
}
```

调用方用 `await` 取得结果并捕获异常。桌面调用只把固定代码传入 `--code`，工程数据通过 `--args` 传入。CLI 外层的 `ok` 仅代表脚本运行完成。工具还会核对活动文档类型、标签页、PCB 名称与 UUID、所属工程标识及具体回读内容。

**单点核对。** 比较所属器件 ID、封装焊盘 ID、位号、脚号、网络、板面与两个绝对坐标。数据坐标按 1 mil 等于 0.0254 mm 换算，不修改画布原点。比较原文件时每轴误差不超过 0.0001 mm。回读画布时还会遇到下述取整。返回的 `pad.x` 和 `pad.y` 单位为 mm。器件焊盘按脚位导航，选中所属器件。独立焊盘直接选中自身。选中后要求选区中仅有预期的图元，再重新读取焊盘。选区失败时，视野或原选区可能已变化。不会按同名网络或邻近坐标猜测缺失的物理 ID。

**整轮核对。** 先对导出文件运行 [verifyCard](card.mjs)，再对同一张自检板调用 `verifyEditorCard`。传入本轮预定的针号对，例如 `[[1,3]]`。一次调用读取器件、脚位、独立焊盘和直线。核对 TP1 起连续编号的顶层单脚触点、每对网络、一条宽 12 mil 的顶层直线及其正向或反向端点、空针网络和规划间距。结果含 `pads`、`lines`、`padCount`、`lineCount` 与 `pairs`，直线坐标及线宽均为 mil。这里只检查本工具生成的触点与直线，未检查画布上的覆铜、圆弧、过孔及所有焊盘形状变化。完整文件检查、制造检查与实物通断仍需分别验证。

### 为什么位置看起来差了一点

在 Windows 专业版 4.1.140.8cc86230 上，脚位读数落在 0.1 mil 的网格，器件锚点与直线端点仍有更高精度。保留 PCB 原文的坐标设计自检板，回读值只用来交叉核对。先核对器件锚点、放置层和旋转角。焊盘超出原有数值误差时，两个轴都必须恰好落在原值最近的网格点。半格边界可能受浮点转换影响，允许两侧等距点。这个规则不放宽文件之间的核对或铜线端点误差。

例如自绘的边界样板上，100.05 mil 读成 100.0，300.25 mil 读成 300.3。16 点均已用 CLI 重新读回。**同一格内的焊盘细微位移可能无法由位置读数分辨。** 独立焊盘没有器件锚点可复核。请先保存再提取，修改后重新启动联动。这个观察不承诺其他版本的取整行为。见[边界测试](selection.test.mjs)。

## 复核同一块板

专业版 4.1.140 可直接查询文件格式。先运行下列命令，区分器件编号、局部焊盘编号和完整编号。

```powershell
lceda-pro doc format --class-name TLocalElementId
lceda-pro doc format --class-name TCompositeElementId
lceda-pro doc format --class-name TPcbAttr
```

`PAD_NET` 存局部焊盘 ID。完整 ID 在前面加同一父器件的 ID，不加分隔符。生成的属性记录采用父 ID 加局部 ID，保留对旧版独立属性编号的读取。API 返回的原始焊盘编号保留在回执中。只在父器件、脚号、网名、位置与板面全部一致时接受这两种精确写法。编号冲突、多个命中或只有后缀相同均停止。独立焊盘只接受自身编号。

## 验证记录

2026 年 12 月 28 日从空目录执行 [CLI 样例](README.md)。以下数据来自程序生成的四块自检板。用专业版 4.1.140.8cc86230 检查每块 PCB 文件，再用 EasyEDA Viewer 0.7.17 断网打开各自的完整文件夹工程，按针表和应测线对独立点选。随机工程编号会随导出改变。

| 板 | 元件 | 焊盘 | 顶层线 | 空位对照 | 官方格式错误 / 警告 / 信息 |
| --- | ---: | ---: | ---: | ---: | --- |
| 四针 A | 4 | 4 | 1 | 1 | 0 / 0 / 1 |
| 四十针 A | 40 | 40 | 19 | 1 | 0 / 0 / 1 |
| 四十针 B | 40 | 40 | 19 | 0 | 0 / 0 / 1 |
| 四十针 C | 40 | 40 | 2 | 0 | 0 / 0 / 1 |

逐项查看位号和元件绝对坐标、焊盘数量和网络、走线两端坐标与 12 mil 线宽。两处空位分别是四针 A 的 2–4、四十针 A 的 5–6，检查各端独立网络和中点未选中走线。共 291 次界面核对符合预期。每个文件第 17 行的 `REF_UNVERIFIABLE` 提示单文件检查无法确认跨文件板分组引用，另由索引与 PCB 联合核对。查看器对 BOARD 支持有限，本次不确认圆角、制造边界、DRC 或实物通断。

**桌面操作的验证范围**

- 首次连接时，普通终端访问管理员权限窗口的会话被拒绝。正常退出空窗口并以相同普通权限重开后，客户端和 CLI 恢复连接。本次版本为 Windows 专业版 4.1.140.8cc86230。这个现象不能解释所有超时。连接成功但没有工程时，仍不能读取选区。
- 2026 年 12 月 28 日，用上述四份自绘工程副本逐轮运行 `desktop`。共读回 124 个焊盘、41 条顶层线，四轮 DRC 各为 0 条违规、0 项执行失败。原始工程与验收前的导出文件内容一致。每份单文件格式检查仍有上表中的 1 条信息。未验证生产、实物通断或任意第三方工程。
- 另用两份自绘原板在专业版独立会话中选中完整器件，通过指定会话的本机工作台读入、生成方案、点针和定位。最初两轮，定位后独立再取一张画布，PNG 字节相同。随后加测先适配全图、框选四个点再定位一个点，出现一次选区正确但画布仍有旧高亮。回传图内的白色高亮来自专业版。此处使用脚本选中和点击，未安装扩展包或手工验收全部菜单。
- 修订取图后在两种板上重复全图、选区、点针和回读，画布均只高亮目标。重新查询均只有一个器件被选中。两组回传图与稍后单独取回的图各有 1,216 像素不同，差异只在编辑器短暂显示的十字线上。这里只对比这两组截图，程序不按像素猜测选区。
- [四针选区](selection-four.json)的第 3 针是 `TP3.1`，原板坐标 (7.62, −15.875) mm，[定位画面](linked-four.png)对应第 46 行。[四十针选区](selection-forty.json)的第 5 针是 `TP5.1`，(10.16, 0) mm，[定位画面](linked-forty.png)对应第 92 行。这是器件和焊盘的关联记录 `PAD_NET`。封装里的共用焊盘定义 `PAD` 在第 15 行。定位用前者。
- 无客户端也可用 `node --test selection.test.mjs` 把这两份记录与重新生成的原工程核对。此项只复查已有记录。
- `node --test editor.test.mjs` 在模拟 API 下运行实际传给 CLI 的脚本，覆盖未连接、错误工程、同网错脚、焦点变化、选区不符、断线、多线、空针与铜线相交等情况。另用实际生成的三点文件和前期读取器核对过模拟输入。
- 接口依据见[命令行客户端](https://prodocs.lceda.cn/cn/api/guide/cli.html)、[器件焊盘查询](https://prodocs.easyeda.com/cn/api/reference/pro-api.pcb_primitivecomponent.getallpinsbyprimitiveid.html)和[焊盘所属器件标识](https://prodocs.lceda.cn/cn/api/reference/pro-api.ipcb_primitivecomponentpad.getstate_parentcomponentprimitiveid.html)。部分查询和选择接口处于 Beta 阶段，客户端升级后请复测。
