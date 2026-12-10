---
name: render-cyrene
description: 用本地 3D 角色运行时为昔涟、小昔涟或迷迷导演一张 RP 反应图，用于剧情配图、表情姿态展示及 DSH Web 正文插图。
---

# RP 单镜头导演手册

先找台词里值得定格的一拍。日常微情绪优先用 `idle + closeup + subtle`，让眉嘴变化承戏。人物伸手、靠近、移开视线或落泪时，再加动作与特效。

## 选角色与调用

三角色都能叠加眉、单眼和嘴型，可调脸红、眼泪、暗眸与视线。开怀笑用 `mouth_grin`，故意卖关子用 `mouth_smirk`。

昔涟和小昔涟均可用 `disdain` 表达嫌弃，微蹙眉 `brow_knitted` 和咬牙 `mouth_clenched` 可分别或同时叠加。小昔涟偏头斜睨时保留 `disdain` 原脸。羞恼时用 `disdain,mouth_clenched` 配 `--head chin_down --gaze camera`，双唇中段压紧、两侧微露齿。抬颏打量时用 `disdain,brow_knitted` 配 `--head tilt_right,chin_up --gaze camera`。

| 能力 | 昔涟 `cyrene` | 小昔涟／往昔的涟漪 `mini-cyrene` | 迷迷 `mem` |
|---|---|---|---|
| 形态 `--form` | `normal`、`technique` | — | — |
| 耳姿（表情层） | 支持 | — | 支持 |
| 耳红、脸颊泪痕、亮眸 | 支持 | — | — |
| 星眼、爱心眼、汗滴 | — | 支持 | 支持 |
| 常用神情 | 怔住 `stunned`、温柔半眯眼 `tender`、轻咬下唇 `bite_lip` | 紧闭挤眼 `squeeze_eyes`、惬意眯眼 `cozy`、小坏笑 `smug` | 开怀大笑 `laugh`、得意 `proud`、狡黠笑 `smug` |
| 可调头部的姿态 | `idle`、`akimbo`、`talk`、`hold_arm`、`spread`、`chest`、`wave`、`shy_hands`、`reach_out`、`heart_chest`、`hug_self`、`skirt_lift` | `idle`、`back_hands`、`talk_low` | `idle`、`akimbo`、`lean_in`、`happy_lean`、`recoil` |

其余姿态保持 `--head off`。同名姿态也要按角色查 `headAllowed`，例如迷迷叉腰能抬下巴，小昔涟叉腰要靠眼神表达态度。

`--expression` 的单眼、耳姿按角色自身左右，正面镜头里角色左眼在画面右侧。`--gaze` 与 `--head` 按画面左右。

示例在项目根目录执行。CLI 位于技能目录的 `../../scripts/render-character.mjs`，在其他目录调用时传脚本绝对路径。完整 ID、限制与推荐构图见[三角色完整目录](references/character-catalog.md)，也可查询已加载角色。

```powershell
node scripts/render-character.mjs list --character cyrene
```

## 出图分辨率

用户指定了尺寸或画幅时，优先按要求出图。未指定时，正式成图优先选用下表的高清尺寸，并在命令中显式传入宽高。预览或批量试镜可先用小图，选定镜头后按原比例重新渲染，保留景别、缩放和偏移。

| 画幅与用途 | 高清成图参数 |
|---|---|
| 3:4 常规竖图（首选） | `--width 3072 --height 4096` |
| 9:7 横向手势、秘技告别 | `--width 4032 --height 3136` |
| 4:5 表情特写 | `--width 3200 --height 4000` |

需要标准 4K 横屏时用 `--width 3840 --height 2160`，竖屏用 `--width 2160 --height 3840`。改变画幅后复查耳尖、手势和头饰是否出画。

## 参数契约

角色不支持的选项直接省略。运行时参数（`--timeout-ms`、`--browser`）见 `--help`。

| 参数 | 取值与说明 |
|---|---|
| `--character`、`--posture` | 默认 `cyrene`、`idle`，姿态 ID 见目录。 |
| `--form` | 仅成年昔涟，`normal`（默认）或 `technique`（秘技形态，带神环与头纱亮片）。伙伴须省略此参数。 |
| `--expression` | 逗号分隔，基础脸／眉／单眼／嘴／耳每槽最多一项。只传局部时以 `neutral` 打底。占眼基础脸不可叠单眼。 |
| `--intensity` | `normal`（默认）或 `subtle`（柔化基础脸和眉嘴，限非占眼基础脸）。选 `squeeze_eyes`、`cozy`、`laugh` 时用 `normal`、`--gaze off`，省略眨眼。 |
| `--face-blush`、`--ear-blush` | `0..1`（默认 0），`--ear-blush` 仅成年昔涟。 |
| `--bright-eyes` | 仅成年昔涟，`1` 开启亮眸微光，`auto`（默认）或 `0` 关闭。与暗眸互斥，切换时设 `--dark-eyes 0`。 |
| `--tears`、`--dark-eyes` | `1` 开启，`0` 关闭。默认 `auto` 时，昔涟的 `hold_tears` 和伙伴的 `teary` 自动含泪，暗眸关闭。 |
| `--tear-trail` | 成年昔涟脸颊泪痕可选 `off`（默认）／`drop`／`stream`。 |
| `--stars`、`--hearts`、`--sweat` | 仅伙伴，`auto`（默认）或 `0..1`。星眼与爱心眼互斥。汗滴非零即开。 |
| `--gaze` | `off`（默认）／`camera`／`left`／`right`／`up`／`down`。目录中“抑制视线”为是时只用 `off`。 |
| `--head` | `off`（默认）或逗号组合 `tilt_left` / `tilt_right`、`chin_down` / `chin_up`、`turn_left` / `turn_right`，每轴最多一项。 |
| `--style` | `frontlit`（默认）、`warm`、`daylight`、`sunset`、`moonlight`、`stage`、`classic`（风格说明见目录）。 |
| `--view`、`--projection` | 景别 `closeup`（默认）／`portrait`／`full`。投影 `orthographic`（默认）或 `perspective`（强调伸手纵深）。 |
| `--zoom`、`--azimuth`、`--elevation` | 缩放 `0.5..4`（默认 1）。水平角 `-180..180°`、仰俯角 `-35..35°`（默认 0）。 |
| `--pan-x`、`--pan-y` | `-0.35..0.35`（默认 0），按画幅比例偏移镜头瞄点，正值向右／上。 |
| `--width`、`--height` | 宽、高各为 `128..4096` 的整数。CLI 省略宽高时仍输出 `768×1024`；画面固定使用 Studio 深紫舞台背景。 |
| `--output` | `.png` 路径（相对当前目录），默认 `outputs/characters/<唯一文件名>.png`。 |

## 常用动作片段

小昔涟的 `akimbo`、`think`、`worry`、`chest`、`hold_arm` 适合半身。迷迷的 `sad`、`consult`、`take_notes` 适合全身，后者没有纸笔，定格时像向前伸手。这八个姿态均保持 `--head off`。

把片段接在 `node scripts/render-character.mjs render --character 角色ID` 后。推荐构图需显式传入景别、缩放和两轴偏移。以下片段和剧情示例均含高清成图尺寸。

| 场景 | 角色 | 参数片段 |
|---|---|---|
| 抬手打招呼 | `cyrene` | `--expression happy --posture wave --view portrait --zoom 0.76 --pan-x 0.035 --pan-y -0.04 --azimuth -15 --width 4032 --height 3136` |
| 拘谨收拢双手 | `cyrene` | `--expression shy --posture shy_hands --head chin_down --view portrait --zoom 0.79 --pan-x -0.04 --pan-y -0.04 --width 4032 --height 3136` |
| 俏皮噤声 | `cyrene` | `--expression playful,wink_left --posture shush --gaze left --view portrait --zoom 0.685 --pan-x 0 --pan-y -0.095 --width 4032 --height 3136` |
| 托腮听故事 | `cyrene` | `--expression gentle --posture cheek_rest --gaze camera --view portrait --zoom 0.695 --pan-x 0 --pan-y -0.092 --width 3072 --height 4096` |
| 听到承诺，按住心口 | `cyrene` | `--expression tender --posture heart_chest --bright-eyes 1 --gaze camera --view portrait --zoom 0.733 --pan-x 0.029 --pan-y -0.038 --width 3072 --height 4096` |
| 受了委屈，垂眼轻扶上臂 | `cyrene` | `--expression aggrieved --posture hug_self --gaze down --view portrait --zoom 0.64 --pan-x -0.075 --pan-y -0.088 --width 3072 --height 4096` |
| 轻提裙摆，嫌弃地看向镜头 | `cyrene` | `--expression "disdain,brow_knitted" --posture skirt_lift --head "tilt_right,chin_up" --gaze camera --view portrait --zoom 0.74 --pan-x -0.017 --pan-y -0.13 --width 3072 --height 4096` |
| 小昔涟叉腰挤眼笑 | `mini-cyrene` | `--expression "squeeze_eyes,mouth_grin" --posture akimbo --view portrait --zoom 0.762 --pan-x 0.009 --pan-y -0.111 --width 3072 --height 4096` |
| 迷迷循声竖耳 | `mem` | `--expression doubt,ear_asymmetric --posture observe --view full --zoom 1 --pan-x 0 --pan-y 0.12 --width 3072 --height 4096` |
| 迷迷凑过来笑出声 | `mem` | `--expression laugh --posture consult --view full --zoom 1.074 --pan-x 0.021 --pan-y 0.105 --width 3200 --height 4000` |

## 剧情镜头示例

**1 · 苦笑**（笑意里带着担心）
```powershell
node scripts/render-character.mjs render --character cyrene --expression "happy,brow_worried" --intensity subtle --view closeup --style warm --width 3072 --height 4096
```

**2 · 秘技形态告别**（给神环留出空间，让她看着你说“再见”）
```powershell
node scripts/render-character.mjs render --character cyrene --form technique --expression gentle --gaze camera --view portrait --zoom 0.79 --pan-x 0.08 --pan-y -0.07 --width 4032 --height 3136
```

**3 · 嘴硬**（转头逞强、眼神追回、耳尖发红）
```powershell
node scripts/render-character.mjs render --character cyrene --expression sulky --head turn_right --gaze left --ear-blush 0.75 --view closeup --width 3072 --height 4096
```

**4 · 欲言又止**（咬住下唇，头还低着，眼睛先抬起来）
```powershell
node scripts/render-character.mjs render --character cyrene --expression bite_lip --head chin_down --gaze up --view closeup --width 3200 --height 4000
```

**5 · 邀请**（透视伸手，显式传入推荐构图与横幅画幅）
```powershell
node scripts/render-character.mjs render --character cyrene --expression gentle --posture reach_out --gaze camera --projection perspective --view portrait --zoom 0.74 --pan-x 0.14 --pan-y -0.045 --width 4032 --height 3136
```

**6 · 小昔涟露馅**（心虚眨眼＋汗滴）
```powershell
node scripts/render-character.mjs render --character mini-cyrene --expression "doubt,wink_left" --intensity subtle --sweat 1 --gaze camera --view closeup --width 3072 --height 4096
```

**7 · 迷迷装老练**（叉腰＋星星眼＋一扬一垂的耳朵）
```powershell
node scripts/render-character.mjs render --character mem --expression "proud,ear_asymmetric" --posture akimbo --stars 1 --view full --zoom 0.95 --pan-x 0 --pan-y 0.02 --width 3072 --height 4096
```

## 结果处理与发布

- **成功时**解析 stdout 的 JSON（含 `path`、`markdownPath`、`applied`）。本地文件操作用 `path`。DSH Web 正文将 `markdownPath` 原样放入 `![角色与神情](<markdownPath>)` 的尖括号内，不加 `file://`，也不再编码或解码。命令中的脚本路径或输出路径含空格时用引号包住。
- **参数报错时**读取 stderr JSON 的 `error.details.allowedValues` 与 `error.details.suggestion`，按建议修正并重试。`omit --flag` 表示连同参数值一起删除。能力不支持或仍失败时说明限制。
- **遇到 `RENDER_FALLBACK` 时**停止出图并将 `error.message` 告知用户，RP 可改用文字接续。
