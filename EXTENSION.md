# 夹具核对 · 焊盘清单

独立开发的 MIT 实验扩展。面向嘉立创 EDA 专业版 4.1.140，使用官方扩展接口。已通过专业版 CLI 实际运行同一份选区读取逻辑，回读四针和四十针自绘工程，以及两份公开工程的器件、独立点。**扩展包的安装、菜单和另存对话框还未在客户端验证。** 想直接使用请先看[不装扩展的本机联动](EDITOR.md)。

## 使用

1. 在编辑器的扩展管理器中导入 `fixture-proof-selection_v0.2.0.eext` 并启用。[官方安装说明](https://prodocs.lceda.cn/cn/api/user-guide/using-extension.html) 描述了 V3 的“高级 → 扩展管理器 → 导入”，4.1.140 的具体位置以界面为准。未显示在顶栏时可在“高级”中查找。
2. 在工程中打开目标 PCB，选中完整器件或有编号和网名的独立焊盘。核对自检板时只选全部 TP 器件，可先把选择过滤器设为只选器件。混入封装里的单个脚、文字、走线或其他图元会中止本次导出。
3. 点“夹具核对 → 导出所选焊盘…”，读取期间不要编辑或切换文档。用宿主保存界面将 `pcb-selection.json` 另存到本地。清单含 PCB UUID、器件和焊盘 ID、位置和网络，外发前留意工程信息。扩展无网络调用，无后台监听，无改板操作，不依赖 CLI 或调试网关。
4. 本地应用先用同一工程的索引和 PCB 文件建立绑定，再通过 `checkSelection(board, jsonText)` 回读。它按导出顺序返回原板的焊盘对象。核对整张自检板还要检查返回数量与原板焊盘总数相同。所选位置一致不能证明工程版本相同、实物接通或夹具落针正确。

## 核对条件

清单格式为 `pcb-selection/v1`。根字段有 `schema, pcbUuid, unit, pads`，单位为 mil。每条记录含 `ref, pad, x, y, net, layer, componentId, padId`。器件脚未分配网络时用空字符串或 null 表示。新导出的器件还保留 `placement`（锚点、角度和放置层）。独立焊盘的 `ref` 为 `@PAD`、`componentId` 为 null，不带 `placement`。PCB 文档 UUID 来自 [getCurrentPcbInfo](https://prodocs.lceda.cn/cn/api/reference/pro-api.dmt_pcb.getcurrentpcbinfo.html)，板分组名称不参与判断。

先比较 PCB UUID 与图元键，再核对位号、脚号、网络、层号和坐标。按官方类型定义将 1、2、12 对照顶层、底层、多层，坐标按 [mil](https://prodocs.lceda.cn/cn/api/reference/pro-api.ipcb_primitivepad.getstate_hole.html) 乘 0.0254 转毫米，当前版本按[客户端取整与锚点](EDITOR.md)核对。同一格内的细微位移无法仅凭坐标排除。兼容没有锚点的历史器件清单时，仍要求二维偏差在 0.001 mm 以内。独立焊盘不走旧格式。ID 不同、位置未知、同一图元重复、所选器件焊盘缺失或任一字段不符均拒绝本批。不猜测镜像或原点偏移。按照专业版 4.1.140 文件契约，在同一器件下只接受文件中的局部焊盘 ID，或父 ID 与局部 ID 直接拼接的完整 ID。两种写法若指向不同焊盘，整批停止。编号和桌面回执的验证范围见[实测记录](EDITOR.md)。

[选中图元](https://prodocs.lceda.cn/cn/api/reference/pro-api.pcb_selectcontrol.getallselectedprimitives.html) 和 [器件焊盘](https://prodocs.lceda.cn/cn/api/reference/pro-api.ipcb_primitivecomponent.getallpins.html) 仍为 Beta。官方文档没有保证 API 图元 ID 与文件内部编号逐字对应。建议先在四点样板核对原始输出，尤其注意负坐标、不同器件复用同一封装焊盘编号的情形。若编号或坐标系不同，应保留原始数据调查。底层、旋转、通孔等情况也需要独立桌面验证。扩展通过 [saveFile](https://prodocs.lceda.cn/cn/api/reference/pro-api.sys_filesystem.savefile.html) 发起保存，取消对话框后应以磁盘文件为准。

## 离线构建与测试

在源文件目录用 Python 3.9 以上版本运行 `python -B build-extension.py`。扩展输出到 dist 目录。脚本只将清单、入口、原创图标和 MIT 许可证打包，并检查归档。用 Node.js 22 以上版本运行 `node --test selection.test.mjs`。菜单和异常处理用模拟接口测试，另外用两份桌面选区记录复核文件匹配。

官方 SDK 的标准步骤见[构建说明](https://prodocs.lceda.cn/cn/api/guide/how-to-start.html)。本包按[扩展配置](https://prodocs.lceda.cn/cn/api/guide/extension-json.html)、[浏览器入口约定](https://github.com/easyeda/easyeda-api-sdk/blob/master/config/esbuild.common.ts)和 [ZIP 打包约定](https://github.com/easyeda/easyeda-api-sdk/blob/master/build/utils.ts)自行实现，无需导入 SDK 源码。开发时仅以 [@jlceda/pro-api-types 0.4.34](https://www.npmjs.com/package/@jlceda/pro-api-types/v/0.4.34) 做静态类型检查。该声明包与官方 SDK 使用 Apache-2.0，均未打进本扩展。产品商标归对应权利人所有。
