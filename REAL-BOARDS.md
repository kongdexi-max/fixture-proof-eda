# 用两份公开工程复现夹具自检

两份工程都只取焊盘位置。**取下原板，断电，按独立通道模拟自检板。** 原板上的同网焊盘可能本来就相通，尤其是下面的 KB84 地线。请勿在原板上照此跨接。本文仅提供来源和复现方法。

## 取样与版本

从以下固定版本取原始文件，保留索引与 `pcb/PCB1.epcb2` 的相对路径。用 `inspect` 核对 `binding` 中的板号、`projectHash` 和 `pcbHash`。下列指纹按原始字节计算，换行转换也会改变 SHA-256。

- [EasyEDA Viewer 的 RA6E2 样本](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/RA6E2-eprj3) 选 `PCB1.epcb2`，板号 `dd88ba56c6a8406e84b9fe4562b25cde`。工程有多块板，须指定 `--pcb`。
- [xiaotian-R 的 KB84 V1.5](https://github.com/xiaotian-R/kb84-ai-eda/tree/2d35f4830bfb0e014e4e06284a4b9f8dc55b7d7b/hardware/N32H473_KB84_PCB_V1_5) 选 `PCB1.epcb2`，板号 `8bf9f6eb056cf9d0`。另可核对[作者的文件清单](https://github.com/xiaotian-R/kb84-ai-eda/blob/2d35f4830bfb0e014e4e06284a4b9f8dc55b7d7b/verification/public-project.json#L3-L8)。

| 文件 | SHA-256 |
| --- | --- |
| RA6E2.eprj3 | `a4b1f839d15161699fb45189b556bd2dc7ce4ab0a65726cb2833e0cefaf7222a` |
| RA6E2 的 PCB1.epcb2 | `6b115e6b10ff2d6b0508b108bd6fa189b7a0143444cbf2a65760c7d41002a84f` |
| N32H473_KB84_PCB_V1_5.eprj3 | `7ec541f7169e8933a92d863030456e2297209f0f2899e25d5632ad8a141fd6b0` |
| KB84 的 PCB1.epcb2 | `8805912fc023358a7435ecc25ac76e2e53324968b2dc8419fc07405f2180e842` |

初测使用本工具 `c3f3c9e`，当时 `resilient` 调用 `fitResilient`。升级为 [resilientPlan](fallback.mjs) 后，用同一份针表只复跑了 KB84 的 5 点。两次均用 Node.js 24.22.2 和嘉立创专业版 CLI 4.1.140。

## 从位号取行号

在工具目录用 PowerShell 7 执行。先将两个变量改为本地索引路径，输出目录须在原工程外且尚未存在。保留默认通道，所有 `verified` 都为 0。

```powershell
$ra = 'RA6E2.eprj3'
$kb = 'N32H473_KB84_PCB_V1_5.eprj3'
$r = node cli.mjs inspect $ra --pcb PCB1.epcb2 | ConvertFrom-Json
$k = node cli.mjs inspect $kb --pcb PCB1.epcb2 | ConvertFrom-Json
$r.binding
$k.binding

$rp = $r.pads | Where-Object { $_.ref -in 'H2','H3' -and $_.side -eq 'both' } |
  Sort-Object ref, @{Expression = {[int]$_.pin}}
$kp = $k.pads | Where-Object {
  $_.ref -in 'C101','C103','C108','C109','C112' -and $_.pin -eq '2' -and $_.side -eq 'bottom'
} | Sort-Object ref
if ($rp.Count -ne 40 -or $kp.Count -ne 5) { throw '请核对工程版本和板号' }

node cli.mjs template $ra --pcb PCB1.epcb2 --lines ($rp.line -join ',') --out out/ra.csv
node cli.mjs template $kb --pcb PCB1.epcb2 --lines ($kp.line -join ',') --face bottom --out out/kb.csv

foreach ($goal in 'reference','economy','resilient') {
  node cli.mjs plan $ra --pcb PCB1.epcb2 --map out/ra.csv --goal $goal --out "out/ra-$goal"
  node cli.mjs verify $ra --pcb PCB1.epcb2 --dir "out/ra-$goal" --native
}
node cli.mjs plan $kb --map out/kb.csv --face bottom --goal resilient --out out/kb
node cli.mjs verify $kb --dir out/kb --native
(Get-Content out/kb/plan.json -Raw | ConvertFrom-Json).loss.cases
```

`line` 是原文件行号。RA6E2 先 H2 后 H3，每排按脚号数值升序。40 个通孔逐一核对了原始焊盘、封装位置和查看器点选结果。H2 从左到右，H3 从右到左，上下相对的针号相加为 41。KB84 只取上述五个电容的第 2 脚，背面接触按选中点横向范围左右翻转。

## 哪些接法仍会漏检

每轮全扫，针序保持不变，允许至多一针持续失联。下表的解数同时计入接线顺序和失联位置。每个位置都用理想通断读数计算。

| 样本与版本 | 每轮线数 | 接触正常时解数 | 单针失联时唯一的位置数 | 最坏解数 |
| --- | --- | ---: | ---: | ---: |
| RA6E2，初测 `reference` | 20、19 | 2 | 0 / 40 | 8 |
| RA6E2，初测 `economy` | 19、19 | 1 | 0 / 40 | 4 |
| RA6E2，初测 `resilient` | 19、19、2 | 1 | 40 / 40 | 1 |
| KB84，初测 `resilient` | 2、2 | 1 | 0 / 5 | 4 |
| KB84，升级后 `resilient` | 2、2、2 | 1 | 4 / 5 | 2 |

**RA6E2**　原两轮能定位全部 780 种单对互换，但整排对调会留下相同读数。第一轮去掉 5–6 后可以分清整排互换。第三轮补接 5–6 和 1–40 后，即使整排对调且物理 2 号失联，仍能恢复全部针序和失联位置。两针同时失联超出这里的模型。详见[两轮与三轮的差别](TRADEOFF.md)。

**KB84**　升级后只有 3 号失联仍有两种解释。此时同时互换 1 与 2、4 与 5，读数不变。枚举 120 种针序乘以 6 种接触状态，720 种假设只产生 660 份不同读数。另按当前顶层直线和间距要求枚举了 18 种可布线单板，816 种三板组合均无法消除所有单针失联歧义。请检查 `uniqueWithOneDropout` 和 `plan.json` 的 `loss.cases`。

**间距限制**　KB84 的 C101 两脚间距 1.4 mm，J1 的 A1 与 B12 间距约 0.3 mm。两组均小于当前自检板 50 mil 焊盘加 10 mil 间隙所需的 1.524 mm，规划会拒绝。

## 重现 KB84 的两种解释

升级后复制 `out/kb/scan.csv` 为 `out/kb-open.csv`。每行来源改成 `软件模拟`。按 `expected.csv` 填入应通线对，凡涉及 3 号针的线对改为断开。每行 AB 和 BA 都填写，通为 1，断为 0。

```powershell
node cli.mjs scan $kb --dir out/kb --read out/kb-open.csv
```

应得到 `scan.status = complete`、`any.status = ambiguous`、`any.count = "2"`，退出码为 2。缺轮时先看扫描状态，已完成的前几轮可能单独给出唯一解。

原工程严格格式检查分别报 63 和 73 条 `SCHEMA_REQUIRED`。两次生成的自检板均为 0 错误、0 警告，每张有 1 条 `REF_UNVERIFIABLE` 信息。原工程文件前后摘要一致。这里做了文件回读、格式检查和软件模拟，未做桌面编辑器回读、DRC 或实物测量。

