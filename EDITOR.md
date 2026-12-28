# 桌面 PCB 定位与自检板回读

先手动打开本地工程和对应的 PCB 编辑页，点击画布使它获得焦点。执行期间保持该页不动。工具不会启动工程、打开或切换标签页、保存设计、修改图元或关闭会话。只有明确传入 `select: true` 才会移动视野、清除原选区并建立新选区。

## 先看连接

Windows 下使用 Node.js 22.14 或更新版本，客户端路径为 `C:/Program Files/lceda-pro/lceda-pro.exe`。在仓库根目录执行

```powershell
node --input-type=module -e "import {inspectEditor} from './editor.mjs'; console.log(await inspectEditor())"
```

从 `sessions` 中核对目标的 `sessionId`、`status` 和 `path`。只有状态为 `alive` 且路径与用户指定的 .eprj3 文件绝对路径一致时才继续。仅支持本地盘符，忽略路径大小写及斜杠方向。会话列表可能包含本地路径与窗口标题，共享日志前请脱敏。

若 `connected` 为假，请检查编辑器是否已运行，CLI 与编辑器是否处于同一用户和权限环境。若 `sessions` 为空或路径不可核对，先确认当前打开的是本地文件夹工程。工具不会自行提权或新开窗口。超时只代表 CLI 停止等待，先查看画布，避免重复发起选择。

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

**单点核对。** 比较所属器件 ID、封装焊盘 ID、位号、脚号、网络、板面与两个绝对坐标。数据坐标按 1 mil 等于 0.0254 mm 换算，每轴允许 0.0001 mm 的数值误差，不修改画布原点。返回的 `pad.x` 和 `pad.y` 单位为 mm。器件焊盘按脚位导航，选中所属器件。独立焊盘直接选中自身。选中后要求选区中仅有预期的图元，再重新读取焊盘。选区失败时，视野或原选区可能已变化。不会按同名网络或邻近坐标猜测缺失的物理 ID。

**整轮核对。** 先对导出文件运行 [verifyCard](card.mjs)，再对同一张自检板调用 `verifyEditorCard`。传入本轮预定的针号对，例如 `[[1,3]]`。一次调用读取器件、脚位、独立焊盘和直线。核对 TP1 起连续编号的顶层单脚触点、每对网络、一条宽 12 mil 的顶层直线及其正向或反向端点、空针网络和规划间距。结果含 `pads`、`lines`、`padCount`、`lineCount` 与 `pairs`，直线坐标及线宽均为 mil。这里只检查本工具生成的触点与直线，未检查画布上的覆铜、圆弧、过孔及所有焊盘形状变化。完整文件检查、制造检查与实物通断仍需分别验证。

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

- 2026 年 12 月 28 日，使用专业版 4.1.140.8cc86230 的 `doctor`、`session list` 和 `doc api`。当次读到 `connected: false` 和空会话。未在实际工程执行 `invoke`，封装内焊盘 ID 与文件 ID 的对应、选区和整轮回读尚待实机验证。遇到 ID 差异会停止并报告，不会放宽判据。
- `node --test editor.test.mjs` 在模拟 API 下运行实际传给 CLI 的脚本，覆盖未连接、错误工程、同网错脚、焦点变化、选区不符、断线、多线、空针与铜线相交等情况。另用实际生成的三点文件和前期读取器核对过模拟输入。
- 接口依据见[命令行客户端](https://prodocs.lceda.cn/cn/api/guide/cli.html)、[器件焊盘查询](https://prodocs.easyeda.com/cn/api/reference/pro-api.pcb_primitivecomponent.getallpinsbyprimitiveid.html)和[焊盘所属器件标识](https://prodocs.lceda.cn/cn/api/reference/pro-api.ipcb_primitivecomponentpad.getstate_parentcomponentprimitiveid.html)。部分查询和选择接口处于 Beta 阶段，客户端升级后请复测。
