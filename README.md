# RP Cyrene Studio

> **私有仓库，禁止公开或二次配布。** 本仓含受限 3D 资产，仅限个人私有部署。

查看 [集成契约](INTEGRATION.md) 了解查看器 API、预览参数与截图接口。

[Web Demo](http://127.0.0.1:4175/) 是 `render-cyrene` Skill 的单角色静态效果预览台。画面采用 3:4 竖幅，角色、表情、姿态、特效、风格和镜头与 Skill 参数 1:1 对齐。调整画面时可实时查看并复制 CLI 命令，在本地生成 PNG。

## 启动与默认状态

准备 Node.js 24 或更高版本，并在本机安装 Chrome、Edge 或 Chromium。私有运行资产随仓库提供。首次使用时，在项目根目录执行以下命令。

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run check
npm.cmd run format:check
npm.cmd run dev
```

仅运行预览台与截图 CLI 时，可用 `npm.cmd ci --omit=dev --ignore-scripts` 安装运行依赖。静态检查、格式检查和单元测试需要完整安装。若未自动找到浏览器，可参照 [.local-config.example.json](.local-config.example.json) 在根目录创建 `.local-config.json`，将 `browser` 设为浏览器可执行文件的绝对路径。

在 DSH 的 `customSkillDirs` 中添加本仓 `skills/` 目录的绝对路径，例如 `D:\workspace\rp-assets\rp-cyrene-studio\skills`。请保留技能目录和脚本的相对位置。

Windows 也可直接双击 [Start-Demo.cmd](Start-Demo.cmd)（启动前自动校验默认角色资源）。已有 4175 服务时直接刷新即可，不要重复启动。

- **直达单角色**：[昔涟](http://127.0.0.1:4175/?character=cyrene) · [小昔涟](http://127.0.0.1:4175/?character=mini-cyrene) · [迷迷](http://127.0.0.1:4175/?character=mem)
- **普通入口默认**：单角色、正交投影、特写、100% 缩放（`--zoom 1`）、三位均默认「秋日向光」。所有设置仅在当前会话保留，刷新恢复默认（URL 参数规则见 [INTEGRATION](INTEGRATION.md#页面入口参数)）。

---

## 独立互动演示构建

在 Studio 根目录安装依赖后运行以下命令。构建和验收都在本机完成，不会发布站点。

```powershell
npm.cmd run build:demo
npm.cmd run test:demo
npm.cmd run preview:demo
```

打开 [演示预览](http://127.0.0.1:4176/)，按 `Ctrl+C` 停止。浏览器验收使用本机 Chromium，离线拦截请求，检查三位角色、姿态、表情、秘技、手机布局、资源完整性和对外请求。

| 用途 | 构建命令 | 产物 | 本机预览 |
|---|---|---|---|
| 互动演示 | `npm.cmd run build:demo` | `dist-demo/`，仅查看器和运行资源 | `npm.cmd run preview:demo`，4176 |
| 私有工作台 | `npm.cmd run build` | `dist/`，含命令面板、截图页和资源清单 | `npm.cmd run preview`，4175 |

演示版保留镜头、配色、动作和表情交互，移除 Skill 命令、调试接口及性能统计。构建先校验原始资源，再从副本移除本机路径，为 5 份伙伴动作文件重新计算 SHA-256 并更新演示版清单和浏览器校验值。秘技、伙伴附加姿态、描边及渲染增强的可选资源超时延长到 30 秒。原始 `public/`、私有构建和 Skill 使用的资源与 5 秒默认值保持不变。

**使用边界**　演示包仍含可直接下载的模型、动画和贴图。原包禁止二次配布和商用，构建不会授予分发权。公开展示前需确认对应资产授权。署名、`robots.txt` 和 `noindex` 无法阻止访问或保存文件。

获准展示时，只将 `dist-demo/` 内的文件放到独立 HTTPS 站点根目录，保持 `/assets/` 路径和文件字节不变。关闭目录索引，缺失文件返回 404。无需运行 Node、Vite 开发服务、渲染守护进程或开放 4175/4176。请在托管端配置 HTTPS 跳转、流量上限和下线时间。建议对 JS、CSS 和 JSON 启用传输压缩，避免对固定路径的资源使用永久缓存。演示结束后移除站点并清理 CDN 缓存。

## 页面操作

### 从预览到出图

1. 切换角色页签，选基础脸与身体姿态。每位角色单独保留设置和镜头。「动作定格」卡使用与 CLI 相同的代表帧，例如成年昔涟 `talk` 取交谈第 2.05 秒。切换姿态会保留表情与泛红。
2. 调整构图，检查状态显示「已定格 · 对齐 Skill 截图」后的手指、耳尖和头饰。默认开启画布上方的「截图定格」，会按与 Skill 截图一致的 60 Hz 确定性时钟定格到导出帧，仍可旋转、平移和缩放；点击可关闭定格以实时播放动作与眨眼，再点重新对齐并定格。姿态的[推荐构图](INTEGRATION.md#recommended-framing)需手动设置。
3. 打开「Skill CLI 命令预览」，在「PNG 输出尺寸」选择默认的 768×1024、高清 1536×2048 或推荐成图 3072×4096。三档均保留 3:4 构图，只改变导出命令，网页预览尺寸不变。
4. 点「复制命令」，在项目根目录运行。命令会省略默认值、被姿态锁定的头部设置和被表情抑制的视线。浏览器拒绝剪贴板权限时，手动复制已选中的命令即可。

### 角色、表情与姿态

完整资源下，三位角色均有 5 档眉形、8 档嘴形（含 `mouth_grin` 开怀笑口与 `mouth_smirk` 单侧坏笑）、左右单眼、脸红、泪眼和暗眸。表中计数包含中性脸与待机。逐项 ID、定格秒数和镜头参数见[角色速查表](skills/render-cyrene/references/character-catalog.md)。

| 角色 | 基础脸 / 姿态 | 新表情与特效 | 新姿态 |
|---|---:|---|---|
| 昔涟 | 26 / 18 | `stunned` 怔住、`tender` 温柔半眯眼、`bite_lip` 轻咬下唇、`--bright-eyes 1` 亮眸微光 | `heart_chest` 双手轻按心口、`hug_self` 轻扶对侧上臂 |
| 小昔涟 | 22 / 9 | `squeeze_eyes` 紧闭挤眼、`cozy` 惬意眯眼、`smug` 小坏笑 | `akimbo` 叉腰、`think` 思考、`worry` 担心、`chest` 胸前表态、`hold_arm` 抱臂 |
| 迷迷 | 20 / 10 | `laugh` 开怀大笑、`smug` 狡黠笑 | `sad` 低落、`consult` 凑近商量、`take_notes` 向前伸手（无纸笔道具） |

- **形态与配色**。成年昔涟默认普通形态。选择「秘技形态」后，神环、发光头纱、亮片和腰后长飘带同步定格在 1.45 秒。选择「全身」可看完整拖尾。首页和 CLI 的 `--form technique` 均使用[方案 B 原飘带](docs/topics/CYRENE-VEIL-SEQUINS.md#秘技腰后长纱)。三位均可切换 7 种配色与光照预设。「恢复当前角色默认」只重置当前角色。
- **分层表情**。在「当前组合」选择标准或柔和强度。各层至多一项，再点选中的局部卡片可取消。昔涟与迷迷可选上扬、低垂或一扬一垂的耳姿。`squeeze_eyes / cozy / laugh` 必须用标准强度、原生视线，不能叠单眼。`smug` 保留视线与单眼。
- **视线与头部姿态**。`--gaze` 支持 `off / camera / left / right / up / down`。`--head` 可按画面方向组合歪头、俯仰与偏头，每轴至多一项。例如 `--head chin_down --gaze up` 表现低头抬眼。成年昔涟两种新手势均可配头姿。小昔涟仅 `idle / back_hands / talk_low`，迷迷仅 `idle / akimbo / lean_in / happy_lean / recoil` 可配头姿。两位伙伴的八种新姿态均锁头。
- **特效与泛红**。脸红可手动调至 0–100%，耳红仅限成年昔涟。暗眸与亮眸互斥。眼眶泪水默认随表情，可独立开关。昔涟 `hold_tears` 自动含泪，另可选单滴或双颊泪流定格。伙伴支持星星眼、爱心眼（二选一）与汗滴，迷迷 `shy` 默认带汗滴。

### 镜头与快捷键
- **键鼠 / 触屏**：左拖旋转、滚轮缩放、右拖平移；触屏单指旋转、双指缩放／平移。特写／半身／全身或「回正」恢复当前取景正面与 100% 缩放。
- **投影与定格**：点击画面上方的透视按钮可在正交与透视之间切换；点击「截图定格」可切换自动对齐 Skill 导出帧或实时播放与眨眼。暂停可停住当前画面或过渡。
- **画布快捷键**：方向键旋转、`Shift + 方向键` 平移、`+ / −` 缩放、`Home` 回正、`Space` 暂停／继续、`0` 默认表情、`1–7` 表情；昔涟另有 `P` 祈愿／待机。

---

## 单张角色截图 CLI

无需先启动 4175。首次出图或查询单个角色时，CLI 会按需启动本机渲染服务。后续调用复用无头 Chromium 和已加载的模型、贴图与着色器，每张图重新设置角色状态与镜头。顶层 `list` 无需浏览器。

```powershell
# 在 rp-cyrene-studio 项目根目录执行（或用脚本绝对路径调用）
node scripts/render-character.mjs list
node scripts/render-character.mjs list --character cyrene
node scripts/render-character.mjs render --character cyrene --expression gentle --width 3072 --height 4096
node scripts/render-character.mjs render --character cyrene --form technique --expression gentle --gaze camera --view portrait --zoom 0.79 --pan-x 0.08 --pan-y -0.07 --width 4032 --height 3136
node scripts/render-character.mjs render --character cyrene --posture heart_chest --expression tender --bright-eyes 1 --gaze camera --view portrait --zoom 0.733 --pan-x 0.029 --pan-y -0.038 --width 3072 --height 4096
node scripts/render-character.mjs render --character cyrene --posture hug_self --expression aggrieved --gaze down --view portrait --zoom 0.64 --pan-x -0.075 --pan-y -0.088 --width 3072 --height 4096
node scripts/render-character.mjs render --character mini-cyrene --posture akimbo --expression "squeeze_eyes,mouth_grin" --view portrait --zoom 0.762 --pan-x 0.009 --pan-y -0.111 --width 3072 --height 4096
node scripts/render-character.mjs render --character mem --posture consult --expression laugh --view full --zoom 1.074 --pan-x 0.021 --pan-y 0.105 --width 3200 --height 4000
node scripts/render-character.mjs --help
```

- `--tear-trail` 默认 `off`。`drop` 与 `stream` 是成年昔涟的脸颊代表帧。小昔涟或迷迷传这两项会返回 `UNSUPPORTED_OPTION`。
- `--tears`、`--dark-eyes` 和成年昔涟的 `--bright-eyes` 用 `1` 开启、`0` 关闭，省略时为 `auto`。泪水默认随表情，暗眸与亮眸默认关闭。`--sweat` 默认随表情，传入合法正数即开启，仅两位伙伴支持，成年昔涟显式传 `--sweat` 会返回 `UNSUPPORTED_OPTION`。
- `--pan-x` 和 `--pan-y` 按当前画幅宽、高平移镜头，各接受 `-0.35..0.35`，默认均为 `0`。正值向右、向上移动镜头，角色相应向左、向下。用 `list --character ID` 查看姿态的 `recommendedView`、`recommendedZoom` 与 `recommendedPan`，需要该构图时显式传参。
- 默认输出 `768×1024` PNG（固定使用 Web Demo 深紫舞台背景）到 `<当前工作目录>/outputs/characters/`（自动唯一文件名，绝不覆盖已有文件）。
- 宽高各支持 128–4096 的整数像素。保持预览构图的高清成图推荐 `--width 3072 --height 4096`。需要横屏 4K UHD 时用 `--width 3840 --height 2160`，竖屏则交换宽高。改变宽高比后需重新检查取景。大图需要更多显存，可先用小图试拍。
- 成功时 stdout 仅输出单个 JSON 对象（含文件操作用的 `path`、DSH 展示用的 `markdownPath`、尺寸、SHA-256 与 `applied`）；错误 JSON 走 stderr 并以非零退出码结束（必要部件材质降级会以 `RENDER_FALLBACK` 拒绝出图）。
- DSH Web 展示图片时，将 `markdownPath` 原样放入 `![角色神情](<…>)` 尖括号内即可，不要二次编码或解码。
- 用 `list --character ID` 查看每张脸能否柔化、是否占眼或抑制视线，以及表情会自动触发哪些特效。参数冲突时，读取 stderr 中的 `error.details.suggestion` 和可用的 `allowedValues`，替换冲突参数后重试。完整参数与 Node API 见[截图集成契约](INTEGRATION.md#character-screenshot)。

### 查看或停止渲染服务

服务只监听 `127.0.0.1`，默认空闲 10 分钟后自动退出。需要立即释放显存、替换本地资产或排查问题时，在项目根目录运行以下命令。指定过 `--browser` 的调用需用同一路径管理对应实例。

```powershell
node scripts/render-daemon.mjs status  # 查看进程、已缓存角色、队列和空闲倒计时
node scripts/render-daemon.mjs stop    # 等待已接任务完成并释放资源
npm.cmd run render:daemon              # 可选，前台启动调试，Ctrl+C 退出
```

可在启动前设置 `RP_ASSETS_RENDER_DAEMON_IDLE_MS` 调整空闲毫秒数。临时设置 `$env:RP_ASSETS_RENDER_DAEMON = '0'` 可让后续截图逐次冷启，运行 `Remove-Item Env:RP_ASSETS_RENDER_DAEMON` 恢复默认行为。详见[本机常驻渲染服务](INTEGRATION.md#render-daemon)。

### 按剧情选择镜头

导演手册给出按剧情选表情、景别和手势的完整命令，角色速查表可查每个 ID 和姿态推荐构图。日常的短暂迟疑可以只用待机特写与柔和表情，招手或伸手相邀才需要把手纳入画面。[导演手册](skills/render-cyrene/SKILL.md) · [角色速查表](skills/render-cyrene/references/character-catalog.md)

---

## 已知边界

- 当前渲染是 Web 美术近似，非游戏原生 Shader、脸部 SDF、场景 IBL、投射阴影或实时布料／头发物理恢复。
- 带 `sampleTime` 的姿态只提供目录中已标定的代表帧。截图接口每次生成一张独立的单角色 PNG，不支持任意时刻采样、视频或多人同框。
- 角色资源尚未就绪或当前组合无法用 Skill 复现时，复制按钮会禁用。先检查状态提示和已加载的角色目录。
- 所有模型、贴图、构建包、截图与参考图仅限本地私有使用，不授予公开部署或再分发许可。

> **私有仓库，禁止公开或二次配布。** 本仓含受限 3D 资产，仅限个人私有部署。
