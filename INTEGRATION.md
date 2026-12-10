# 独立角色查看器：集成契约

> 本文介绍 `createCharacterViewer` 公共 API、静态预览与单张截图 CLI / Node API。页面操作与默认值见 [README](README.md)。

稳定入口重导出：`src/character-viewer.js`、`src/demo-startup.js`、`src/runtime-assets.js`（内部实现位于 `viewer/`、`app/`、`resources/`）。

## 创建与生命周期

[character-viewer.js](src/viewer/character-viewer.js) 同步创建管理器，`selectCharacter(id)` 异步加载。每个实例只有一个 renderer、scene 和相机控制器，一次只挂载并推进一位角色。

```js
import { createCharacterViewer } from './src/character-viewer.js';
import { resolveDemoStartup } from './src/demo-startup.js';
import { RUNTIME_ASSETS } from './src/runtime-assets.js';

const startup = resolveDemoStartup(location.search);
const viewer = createCharacterViewer({
  canvas: document.querySelector('canvas'),
  manifestUrl: RUNTIME_ASSETS.adult,
  hairOutlineUrl: RUNTIME_ASSETS.hair,
  staticPreview: false,
  previewCamera: true,
  initialProjection: startup.projection,
  initialView: startup.view,
  initialZoom: startup.zoom,
  onProgress: progress => { /* 加载进度含 characterId */ },
  onStatus: state => { /* 轻量快照更新 UI */ },
});
const ready = await viewer.selectCharacter('cyrene');
if (!ready) console.error(viewer.getViewState().error);
// 卸载时调用 viewer.dispose()。
```

- 角色 ID 为 `cyrene / mini-cyrene / mem`，各角色独立加载；切出缓存状态与镜头但冻结时钟，加载失败不锁死其他页签，迟到加载不抢回焦点。
- `resetCharacter()` 返回 Promise，只重载当前角色；`dispose()` 释放全部资源并发出最终状态快照。
- 未就绪、已销毁、上下文丢失或不支持的请求通常返回 `false`。每个角色初始使用标准表情强度。暂停、隐藏、切出或上下文丢失期间不推进也不补跑动画。
- 必需模型／动画加载失败视为错误；可选描边与伙伴渲染侧包有 5 秒超时并随 actor 取消，失败仅降级对应增强。
- 单独调用工厂时，`staticPreview` 与 `previewCamera` 默认关闭，默认透视、缩放 0.85。复用主页面时默认关闭 `staticPreview`、开启 `previewCamera` 并传入 `resolveDemoStartup()` 的镜头参数（`previewCamera` 省略时默认跟随 `Boolean(staticPreview)`）。可通过 `viewer.setStaticPreview(boolean)` 在「实时播放（连续动画与眨眼）」与「截图定格（按与 `render.js` 相同的 60 Hz 确定性流程收敛到导出帧，并关闭自动眨眼）」之间切换；当前模式与定格状态见 `getViewState().staticPreview` 和 `previewSettled`。

## 页面入口参数

由 [character-catalog.js](src/characters/character-catalog.js) 与 [demo-startup.js](src/app/demo-startup.js) 解析：

| 参数 | 语义 |
|---|---|
| `character` | 选择单个角色；非法值回退 `cyrene` |
| `companions` | 兼容旧单角色链接（`mini-cyrene / mem`）；`character` 优先，不启用同框 |
| `sceneManifestUrl` | 旧链接仅保留取景兼容：显式空值使用半身，非空值与省略均使用特写，缩放均为 100% |
| `projection=perspective` | 显式选择透视；省略或其他值均为正交 |

M10.3 主页面是与 `render-cyrene` Skill 参数 1:1 对齐的 3:4 静态效果预览台。[命令预览](src/ui/command-preview.js)从角色选择、表情层、姿态、特效、风格和镜头生成实时 CLI 命令，沿用截图契约校验。它使用目标值，省略默认项、锁头姿态下的头姿和占眼表情抑制的视线。点「复制命令」时重新读取当前镜头，在项目根目录粘贴并运行即可出图。未就绪、形态加载中或组合不合法时禁用复制。

主页面默认状态见 [Studio 使用说明](README.md#启动与默认状态)；运行资源地址统一维护在 [runtime-assets.js](src/resources/runtime-assets.js)。

## 读取状态与诊断

| 入口 | 用途 |
|---|---|
| `getViewState()` / `onStatus(state)` | 轻量 UI 快照（只采样当前 actor；非活动角色只保留元信息，`state` 为 `null`） |
| `getDiagnostics()` / `getDebugState()` | 完整诊断入口，含缓存状态与骨骼／资源／材质证据（按需调用，不作高频轮询） |
| `getAttentionBoneSample()` / `getFaceBoneSample()` / `getBodyBoneSample()` | 实际骨骼局部 TRS 只读副本；能力依角色而定，不可用或销毁后返回 `null` |

UI 应从 `capabilities`、`expressionOptions / actionOptions` 与 `supportedExpressions / supportedPostures` 读取已加载能力。成年角色以 `effectiveExpression / poseWeights / activePosture / bodyStage / bodyTransitioning` 与 `baseExpression / expressionLayers` 反映实际显示；伙伴在形变过渡中 `effectiveExpression` 为 `null`、`transitioning` 为 `true`。

<a id="表情身体与一次动作"></a>
## 表情、身体姿态与定格

三角色的 `sleepy` 显示为「无语」，归入「小情绪」。平直的半眯眼适合一言难尽、敷衍应声等反应。迷迷的「小哈欠」使用独立的 `yawn`。

| 方法 | 范围与语义 |
|---|---|
| `setExpression(ids)` | 三角色整组替换。英文逗号组合基础脸、成对眉、单眼、嘴形，昔涟与迷迷可再选耳姿。每层至多一项，省略基础脸时使用 `neutral` |
| `setExpressionIntensity(mode)` | `normal` 为标准，`subtle` 为柔和。非法值或与当前脸冲突时返回 `false` |
| `setPosture(id)` | 选择持续姿态。重复请求不重启过渡，所有姿态（含 `pray`）均不自动改脸 |
| `await setCyreneForm(id)` | 成年昔涟支持 `normal`（默认）与 `technique`。返回是否切换成功。通过 `capabilities.cyreneForm` 检查支持情况，通过 `cyreneForm`、`cyreneFormLoading`、`cyreneFormError` 读取实显形态、加载进度状态和错误信息 |
| `setPostureSample(id)` | 保持已加载角色的截图代表帧。在 `actionOptions` 中查有 `sampleTime` 的动作，包括成年昔涟的 `talk` 和伙伴的已标定动作 |
| `setStaticPreview(boolean)` | 切换静态截图定格与实时播放（`manualAdvance` 截图页不可用）；开启时按与 Skill 截图一致的确定性时钟收敛并定格 |
| `setPaused(boolean)` | 暂停或继续，仍可调整镜头 |

完整绑定时，三位角色分别有 26 / 23 / 20 张基础脸与 19 / 9 / 10 个可截姿态。完整表见[角色速查表](skills/render-cyrene/references/character-catalog.md)，运行时以 `list --character ID` 为准。

- **成年昔涟**。`stunned`（怔住）、`tender`（温柔半眯眼）和 `bite_lip`（轻咬下唇）均支持视线、单眼和柔和强度。`hold_tears` 自动含泪，可配 `cup_ear` 拢耳倾听。`wave / shy_hands / reach_out` 与 `heart_chest`（双手轻按心口）、`hug_self`（轻扶对侧上臂）、`skirt_lift`（轻提裙摆）均可叠加头姿，截图等待手势进入 `hold`。`cheek_rest / shush` 接触脸部，从进入到收手均锁头。
- **伙伴**。`smug` 保留视线与单眼。小昔涟的 `disdain` 半眯眼、闭唇下撇，可柔化，支持视线、眨眼和单眼叠加。小昔涟 `squeeze_eyes / cozy` 和迷迷 `laugh` 占用双眼，须用 `--intensity normal --gaze off` 并省略单眼叠加。伙伴的 `wink` 是基础脸，`wink_left / wink_right` 是单眼叠加。
- **定格**。`actionOptions` 中带 `sampleTime` 的动作使用 `setPostureSample(id)`。例如成年昔涟 `talk` 定格在 2.05 秒，小昔涟 `back_hands` 定格在 3.45 秒。读取 `actionSample / actionSampleTime / bodyStage` 检查是否就位。网页的「动作定格」卡和 CLI `--posture` 使用同一帧。
- **伙伴可选动作库**。清单的 `posturesV2MotionLibrary` 指向独立的 `postures-v2.json`。模型与动作库 SHA-256 校验通过后，小昔涟增加 `akimbo / think / worry / chest / hold_arm`，迷迷增加 `sad / consult / take_notes`。这八个姿态均锁头，[构图见下表](#recommended-framing)。旧清单仍可使用。运行时遇到缺文件、超时或校验失败时隐藏对应整组新增姿态，诊断信息见 `posturesV2Error`。已登记的侧包必须通过构建时校验。

### 嘴形与成对眉形

| 槽位 | 三角色共用的语义 ID |
|---|---|
| `mouth` | `mouth_smile` 浅笑、`mouth_open` 轻开口、`mouth_o` 小圆口、`mouth_tight` 抿唇、`mouth_pout` 轻撅嘴、`mouth_frown` 轻撇嘴、`mouth_grin` 开怀笑口、`mouth_smirk` 单侧坏笑 |
| `brow` | `brow_soft` 柔和、`brow_worried` 忧心、`brow_furrowed` 轻皱、`brow_raised` 轻扬、`brow_cocked` 单挑眉 |

昔涟 `cyrene` 和小昔涟 `mini-cyrene` 另有眉部 `brow_knitted`（微蹙眉）和嘴部 `mouth_clenched`（咬牙）。两者可单独使用，也可用 `disdain,brow_knitted,mouth_clenched` 同时叠加。只选 `disdain` 时保留基础脸的眉形和嘴形。

`happy,brow_worried` 保留笑眼与笑嘴，`serious,mouth_smile` 保留认真的眉眼。各角色可用 ID 和层名见加载后的 `expressionOptions`，当前组合见 `expressionLayers.{base,brow,eye,mouth,ears}`。Web 组合栏支持同层替换和单独取消。Viewer 与 CLI 接受整组 ID，重复指定同层时，Viewer 返回 `false`，CLI 报 `INCOMPATIBLE_OPTIONS`。

成年昔涟的嘴形联动唇、齿、颌与舌，叠加在 `sulky` 时原偏嘴唇线随嘴形淡出，叠加开口嘴形时 `pout` 的双颊放松。小昔涟的 `puff_cheek` 随嘴形覆写放松。迷迷的 `brow_cocked` 使用角色右侧的原生抬眉位移。局部配方经模型、动画库与对应骨骼或形变几何校验后才进入目录。

### 耳姿与表情强度

| 角色 | `ears` 槽位 |
|---|---|
| 昔涟 | `ear_up`、`ear_down`、`ear_asymmetric`（角色左耳扬、右耳垂），以及 `ear_twitch` 抖耳代表帧。同一耳槽只能选一项 |
| 迷迷 | `ear_up`、`ear_down`、`ear_asymmetric`。在身体姿态上叠加耳姿，两条七节耳骨链的前四节用 0.28 秒过渡到目标 |
| 小昔涟 | 无独立耳姿。网页隐藏耳槽，CLI 对耳姿 ID 返回 `UNSUPPORTED_EXPRESSION` |

三角色的 `subtle` 将基础脸、嘴形与眉形从中性到目标的幅度设为 55%。局部覆写仍各自占满对应区域。单眼叠加、耳姿和手动泛红保持各自的控制。单独设置 `neutral` 可以保留柔和强度，随后切换表情仍沿用该档。

柔和档下，昔涟 `hold_tears` 的自动泪光随基础脸权重降至 0.55。两位伙伴的 `teary` 自动泪眼、迷迷的 `starry` 自动星眼和 `shy` 额角汗滴使用 PMX 弹出式几何，稳定时保留 1.0 的目标权重。持续闭眼或单眼闭合时保留原生泪眼。星眼随对应眼睑闭合而暂隐。

`closed_smile`、`calm_closed`、`closed` 及伙伴的基础脸 `wink`、`flustered`、`squeeze_eyes`、`cozy`、`laugh` 须使用 `normal`。成年昔涟的 `wink` 是眼部叠加，可配合柔和基础脸。Web 在两个选择方向上都显示冲突，CLI 报 `INCOMPATIBLE_OPTIONS`。先恢复标准强度再选占眼基础脸。当前档位见 `getViewState().expressionIntensity`，可调能力见 `capabilities.intensity`。

<a id="视线与头部微动作"></a>
<a id="视线静态头部姿态与头部微动作"></a>
## 视线与静态头部姿态

```js
viewer.setHeadAttitude('chin_down,tilt_left');
viewer.setGaze('up');       // off | camera | left | right | up | down
viewer.resetAttention();    // 清除头姿与视线，保留身体、脸和镜头
```

`setGaze('off')` 和 `setHeadAttitude('off')` 分别恢复原生视线与头部正位。三轴头姿可用英文逗号组合，每轴至多一项，`off` 必须单用。左右均按画面视角。锁头时 Viewer 拒绝新的非 `off` 头姿，CLI 报 `INCOMPATIBLE_OPTIONS`，改用 `--head off` 即可。锁头本身不抑制视线。

| 角色 | 可叠加 `--head` 的姿态 |
|---|---|
| 昔涟 | `idle / akimbo / talk / hold_arm / spread / chest / wave / shy_hands / reach_out / heart_chest / hug_self / skirt_lift` |
| 小昔涟 | `idle / back_hands / talk_low` |
| 迷迷 | `idle / akimbo / lean_in / happy_lean / recoil` |

伙伴需等待身体混合结束。`attention.effectiveHeadAttitude / headAttitudeSuppressed` 区分实显和受限的头姿，`attention.eyeWeights.left / right` 分别报告两眼权重。单眼闭合时可保留睁开侧视线。详细绑定见 [ATTENTION](docs/topics/ATTENTION.md)。

## 手动泛红与动作配脸

三位均支持脸颊泛红；耳红仅成年昔涟可用。泛红独立于表情与身体姿态。

```js
viewer.setBlush({ face: { mode: 'manual', value: 0.6 } });
viewer.setBlush({ ears: { mode: 'manual', value: 0 } });
viewer.setExpression('shy,wink_left,ear_up');
```

- `setBlush` 接受非空 patch，每区严格为 `{ mode: 'manual', value: 有限 0..1 }`；越界、未知字段、访问器或伙伴传入 `ears`（含 0）整笔返回 `false` 且不做部分修改。
- 基础脸、单眼、耳姿每层至多一项。实现详见 [APPEARANCE](docs/topics/APPEARANCE.md)。

<a id="独立眼部特效"></a>
## 眼部叠加与脸颊泪痕

`viewer.setEyeEffects(patch)` 接受已绑定特效的非空对象。`tears`、`darkEyes` 和成年昔涟的 `brightEyes` 用 `1` 开启、`0` 关闭、`'auto'` 恢复默认。兼容已有调用：这三项在验证有限数值范围 `[0, 1]` 后，将正数请求统一为 `1`。星眼、爱心眼与汗滴接受 `'auto'` 或有限数值 `0..1`。切换脸或姿态会保留请求，恢复角色默认时回到 `'auto'`。非法请求整笔返回 `false`。

- 昔涟的 `tears` 自动随 `hold_tears`。手动关闭可覆盖自动含泪，在「当前组合」点泪水槽的 `×` 可恢复跟随。持续闭眼时左右下睑水线分别过渡为睫缝泪水。持续单眼闭合时，睁开侧保留水线。持续闭合的左眼还会在外眼角下方挂一颗泪珠。泪水和脸颊水膜只进入 beauty pass。
- 两位伙伴的 `tears` 使用原生 `'涙'` 形变，`teary` 会自动启用。`cozy`、`laugh` 以及持续闭眼和单眼闭合保留原生泪眼。小昔涟的 `flustered` 与 `squeeze_eyes` 暂隐泪眼，避免图案穿插。星眼与爱心眼共用一个位置并随眼睑按侧隐现。迷迷 `starry` 自动启用星眼，手动选爱心眼可调用 `setEyeEffects({ stars: 0, hearts: 1 })`。
- 成年昔涟的 `brightEyes` 默认关闭，仅在 beauty 阶段增强虹膜下弧与高光，闭眼侧归零。与 `darkEyes` 同时为正会使 Viewer 返回 `false`，CLI 报 `INCOMPATIBLE_OPTIONS`。从暗眸切换时一次提交 `viewer.setEyeEffects({ darkEyes: 0, brightEyes: 1 })`。网页在「眼部叠加 → 瞳孔 / 眼神」切换暗眸、自然和亮眸微光。
- 三位的 `darkEyes` 在已核验的虹膜与高光范围内压暗，`'auto'` 时关闭。左右眼按各自开合度着色，持续闭眼的一侧权重为 0。读取 `eyeEffects.darkEyes.requested / weight / left / right` 可区分开关请求、通道权重与逐侧生效权重。模型、拓扑或材质绑定校验失败时，可用特效列表会移除该项。
- 两位伙伴的 `sweat` 驱动额角原生 `'汗颜'`。`'auto'` 仅在迷迷的基础脸为 `shy` 时开启。手动传 0 关闭，传大于 0 的合法值开启。实际 `eyeEffects.sweat.weight` 为 0 或 1，独立于柔和强度、闭眼、眉、嘴与耳姿。`viewer.setEyeEffects({ sweat: 0 })` 可单独关闭迷迷害羞时的汗滴。
- `getViewState().capabilities.eyeEffects` 列出可用特效。实际状态在 `eyeEffects.tears`，含 `requested`、混合后的 `weight`、睁眼贡献 `left / right` 和持续闭眼贡献 `closedLeft / closedRight`，左右以角色自身为准。伙伴逐侧相加这两项贡献得到原生泪眼权重。昔涟的 `closedBead` 回报左眼持续闭合时的泪珠权重，随所选泪痕定格变化。

成年昔涟使用 `viewer.setTearTrail('drop')` 定格左侧单滴（1.15 秒），`'stream'` 定格双颊泪流（3.85 秒），`'off'` 清除定格。眼眶泪水与脸颊泪痕可独立组合。快照中的 `capabilities.tearTrail` 列出可用定格（不可用时为 `false`），`tearTrail` 回报选择。伙伴只接受 `setTearTrail('off')`。

## 风格与低层渲染

优先使用 `setStylePreset(id)`：三角色均支持 `warm / daylight / sunset / moonlight / stage / frontlit / classic`，**统一默认 `frontlit`**（失败自动回滚）。仅改当前角色风格，不影响表情、泛红或镜头。

| 方法 | 契约 |
|---|---|
| `setSurfacePolish(id)` | 仅昔涟；`off / warm / daylight / sunset / moonlight / stage / classic`（不接受 `frontlit`） |
| `setLighting(patch)` / `resetLighting()` | `azimuth -180..180`、`elevation -90..90`、`intensity / shadowBrightness 0..2`、`softness 0..3`、`color #RRGGBB`；非法整笔拒绝 |
| `setRenderFeatures(patch)` | 非空已知布尔字段，按角色校验；实际生效状态以诊断为准 |
| `setHairDetailTuning(patch)` | 仅昔涟且发束源可用；`widthCssPixels 0..3`、`depthBiasWorld 0..0.005` |

- 昔涟渲染开关：`hairBlend / outlines / emission / hairDetails / occlusionOutlines / sidewallRepair / faceBlush / earBlush / blushEnhancement / referenceLighting / screenshotReference / frontlitReference`（`frontlitReference` 为 v3 局部修订）。
- 伙伴渲染开关：`toon / rim / outlines / innerContours / hairBlend / emission / referenceLighting / screenshotReference / frontlitReference`（开启不支持项拒绝；原色回退时风格与光照控制不可用）。

## 镜头与画质

| 方法 | 契约 |
|---|---|
| `setView(mode)` / `resetView()` | `closeup / portrait / full`；恢复正面、中心与 100% 缩放 |
| `setProjection(mode)` | `orthographic / perspective`；往返保持当前构图 |
| `setZoom(number)` | 有限值夹到 `0.5..4` |
| `rotateView(azimuth, elevation=0)` / `panView(x, y)` | 弧度增量旋转；`panView` 的单次增量限制为 `[-1, 1]`，按可见宽高平移。静态预览的总偏移限制为每轴 ±0.35，仰俯角限制为 ±35° |
| `setOrbitView(azimuth, elevation=0)` | 确定性检查视角（弧度 `±π / ±0.65`），先重置取景和缩放 |
| `setQuality(mode)` | 公共画质 `high / economy` |

页面调试桥位于 `window.__CYRENE_DEMO__`（`viewer`、`getViewState()`、旧 `getState()` 等，见 [main.js](src/app/main.js)）。

---

<a id="character-screenshot"></a>
## 单张截图 CLI 与 Node API

`render.html`（[render.js](src/app/render.js)）是无控件 Canvas 宿主页，外部优先通过 CLI 或 Node API 调用。主页面默认使用 `staticPreview: false` 与 `previewCamera: true`（预览相机），按角色保留交互设置。截图页固定使用 `manualAdvance: true`、`staticPreview: false`、`limitPanToActor: false`，由截图契约限制平移范围。

每张图先同步视口、解除暂停并选择角色，再用 `resetForCapture()` 清除时钟、姿态、表情、眼效、泛红、视线和旧镜头。校验请求后依次应用形态、风格、镜头和姿态，秘技全身镜头会根据目标姿态重新取景。页面按 1/60 秒推进逻辑，收敛后至少实际绘制 3 帧，伙伴还要连续 3 次满足相邻帧形变差小于 `1e-5`。虚拟时间达到 10 秒仍未收敛时返回 `RENDER_FAILED`。`applied.frameCount` 只计本张图收敛及冻结时的实际绘制帧数，`applied.settledAfterSeconds` 记录动画时间，实际耗时需在调用方计时。

### CLI

```powershell
node scripts/render-character.mjs list
node scripts/render-character.mjs list --character cyrene
node scripts/render-character.mjs render --character cyrene --expression closed_smile --tears 1 --tear-trail stream --width 3072 --height 4096
node scripts/render-character.mjs render --character mini-cyrene --expression "doubt,wink_left" --dark-eyes 1 --sweat 1 --width 3072 --height 4096
```

不带 `--character` 的 `list` 为纯离线目录。`list --character ID` 加载真实资源后列出能力，其中 `postures` 包含可截的持续姿态与已标定动作，`sampleTime` 给出代表帧秒数，`headAllowed` 标明头部姿态兼容性。其余动作列在 `excludedPostures`。`capabilities.tearTrail` 在绑定成功的成年昔涟上为 `["off","drop","stream"]`，在伙伴上为空数组。

伙伴的 `wink_left / wink_right` 归为 `category: "eye"`，按槽位组合参数时读取 `layer`。调用方可以用以下字段选镜头。

| 读取位置 | 如何据此选择参数 |
|---|---|
| `expressions[].layer / category / description` | 按中文视觉说明选表情，每个槽位至多一个 ID。以 `capabilities.layers` 确定该角色实际加载的槽位。 |
| `occupiesEyes / suppressesGaze` | 前者表示占用单眼叠加槽位，后者表示双侧视线均受抑制，见双眼闭合基础脸与小昔涟的 `flustered`。单眼闭合仍可利用睁开侧视线。Viewer 接受视线请求并按权重显示；CLI 定格发现请求的视线权重为零会返回 `INCOMPATIBLE_OPTIONS`，截图时用 `--gaze off`。 |
| `autoEffects / allowsSubtle` | 查看该项在 `auto` 下联动的已绑定特效，以及该表情项自身能否柔化。眼、耳叠加保持原幅度，仍可配合支持 `subtle` 的基础脸。 |
| `postures[].description / headAllowed` | 按动作与剧情选择姿态，再看能否加 `--head`。锁头时仍可给允许视线的表情加 `--gaze`。 |
| `shotGuides[].option / description` | 按当前角色已加载的能力查询待机镜头，例如秘技告别、低头抬眼、亮眸或伙伴歪头。 |
| `capabilities.intensities / pan` | 前者与 `capture.expressionIntensities` 一致，后者给出两轴通用的最小和最大平移值。 |

完整绑定时，成年昔涟的 `capabilities.eyeEffects` 为 `["tears","darkEyes","brightEyes"]`，两位伙伴为 `["tears","stars","hearts","darkEyes","sweat"]`。`capabilities.darkEyes`、`capabilities.brightEyes` 与 `capabilities.sweat` 可供按能力开关控件。

<a id="recommended-framing"></a>
### 推荐构图

`shotGuides` 和部分 `expressions`、`postures` 条目附有 `recommendedView`、`recommendedZoom` 和 `recommendedPan: { x, y }`。待机表情按 4:5 画幅测量，特写推荐 3200×4000，手势优先使用姿态构图。推荐值需显式传入，省略平移参数时两轴均为零。

成年昔涟的秘技告别用 `--form technique --view portrait --zoom 0.79 --pan-x 0.08 --pan-y -0.07 --width 4032 --height 3136`，给神环与右侧头纱留白。小昔涟背手歪头用 `--posture back_hands --head tilt_left --view portrait --zoom 0.78 --pan-x 0.18 --pan-y -0.1 --width 3072 --height 4096`，保留双袖。

例如迷迷的 `doubt,ear_asymmetric` 搭配 `observe` 时，使用 `--view full --zoom 1 --pan-y 0.12`。在 512×640 实拍中，上方留出 32 像素，竖起的耳尖完整入画。`akimbo` 配竖耳可用 `--view full --zoom 0.95 --pan-y 0.02`。

昔涟 `talk` 的正面半身构图可用 `--view portrait --zoom 0.72 --pan-x -0.12 --pan-y -0.07`，给伸向画面左侧的手掌留出空间。`cup_ear` 可用 `--view portrait --zoom 0.8 --pan-x -0.025`。

昔涟半身镜头使用下表的景别、缩放和偏移。`portrait` 指取景范围。按 M6 保存图像的透明轮廓测量，`cheek_rest` 和 `talk` 在默认 768×1024 竖幅的上、左、右三边均留有至少 5 像素，成图推荐 3072×4096。`wave`（方位角 −15°）、`shy_hands`、`reach_out`（透视）和 `shush` 用 `--width 4032 --height 3136` 保留两侧轮廓。六个镜头均已按 9:7 画幅验收。半身镜头允许下身出画。

| 姿态 | 表情与头部搭配举例 | `--view` | `--zoom` | `--pan-x` | `--pan-y` |
|---|---|---|---:|---:|---:|
| `wave` | `--expression happy --head tilt_left` | `portrait` | 0.76 | 0.035 | -0.04 |
| `shy_hands` | `--expression shy --head chin_down` | `portrait` | 0.79 | -0.04 | -0.04 |
| `reach_out` | `--expression gentle --head tilt_left --gaze camera` | `portrait` | 0.74 | 0.14 | -0.045 |
| `cheek_rest` | `--expression gentle --gaze camera` | `portrait` | 0.695 | 0 | -0.092 |
| `shush` | `--expression playful --gaze left` | `portrait` | 0.685 | 0 | -0.095 |

以下为 M10-B1 与 M8 的正面、正交、768×1024 实拍构图。半身镜头检查上、左、右三边，全身镜头检查四边。两位伙伴的八个姿态保持 `--head off`。同名姿态需按角色查表，例如迷迷 `akimbo` 可抬下巴，小昔涟 `akimbo` 必须锁头。

| 角色 | `--posture` | 画面 | `--view` | `--zoom` | `--pan-x` | `--pan-y` |
|---|---|---|---|---:|---:|---:|
| 昔涟 | `heart_chest` | 双手轻按心口 | `portrait` | 0.733 | 0.029 | -0.038 |
| 昔涟 | `hug_self` | 轻扶对侧上臂 | `portrait` | 0.64 | -0.075 | -0.088 |
| 昔涟 | `skirt_lift` | 双手轻提裙摆 | `portrait` | 0.74 | -0.017 | -0.13 |
| 小昔涟 | `akimbo` | 单手叉腰 | `portrait` | 0.762 | 0.009 | -0.111 |
| 小昔涟 | `think` | 一手近嘴思考 | `portrait` | 0.79 | -0.035 | -0.124 |
| 小昔涟 | `worry` | 双手握在胸前 | `portrait` | 0.79 | -0.082 | -0.1 |
| 小昔涟 | `chest` | 轻按胸口表态 | `portrait` | 0.79 | -0.012 | -0.098 |
| 小昔涟 | `hold_arm` | 双臂交叠 | `portrait` | 0.79 | 0.035 | -0.095 |
| 迷迷 | `sad` | 低头垂手，配 `ear_down` | `full` | 0.988 | -0.064 | -0.027 |
| 迷迷 | `consult` | 凑近商量 | `full` | 1.074 | 0.021 | 0.105 |
| 迷迷 | `take_notes` | 向前伸手，无纸笔 | `full` | 0.984 | 0.048 | 0.052 |

### CLI 参数

| 参数 | 默认 | 范围／语义 |
|---|---|---|
| `--character` | `cyrene` | `cyrene / mini-cyrene / mem` |
| `--form` | `normal` | 成年昔涟支持 `normal / technique`，Node 键为 `form`。伙伴须省略该项，显式传入任一值均返回 `UNSUPPORTED_OPTION` 并提示 `omit --form` |
| `--expression` | `neutral` | 实际目录 ID，按层用英文逗号组合。如昔涟 `happy,brow_worried,ear_down`，三角色 `brow_cocked,mouth_smile` |
| `--intensity` | `normal` | `normal / subtle`。实拍档位见 `applied.expressionIntensity`，数值系数见 `applied.intensity` |
| `--posture` | `idle` | `list --character` 中 `postures` 的 ID。带 `sampleTime` 时截取固定代表帧，包括成年昔涟的 `talk` |
| `--face-blush` / `--ear-blush` | `0` | 有限 `0..1`；伙伴必须省略 `--ear-blush`（含 0） |
| `--tears` | `auto` | `1` 开启，`0` 关闭，`auto` 跟随表情。昔涟使用泪光，伙伴使用原生泪眼 |
| `--tear-trail` | `off` | `off / drop / stream`。两种非 `off` 定格仅限昔涟。伙伴传入会返回 `UNSUPPORTED_OPTION`，非法枚举值返回 `INVALID_ARGS` |
| `--stars` / `--hearts` | `auto` | 伙伴原生眼中图案。接受 `auto` 或有限 `0..1`，选其一手动开启 |
| `--bright-eyes` | `auto` | 仅成年昔涟。`1` 开启、`0` 或 `auto` 关闭。与暗眸互斥，伙伴显式传入任意档均报 `UNSUPPORTED_OPTION` |
| `--dark-eyes` | `auto` | `1` 开启，`0` 关闭，`auto` 默认关闭。按各角色的虹膜与高光绑定生效 |
| `--sweat` | `auto` | 两位伙伴的额角汗滴。`auto` 随迷迷 `shy`，0 关闭，`(0,1]` 开启。成年昔涟显式传入任一合法值均报 `UNSUPPORTED_OPTION` |
| `--gaze` | `off` | `off / camera / left / right / up / down`。伙伴单眼闭合时睁开侧可保持视线 |
| `--head` | `off` | `off` 或逗号组合三轴：`tilt_left/tilt_right`（歪头）、`chin_down/chin_up`（俯仰）、`turn_left/turn_right`（偏头），每轴至多一项；目录标记 `headAllowed: false` 时须为 `off` |
| `--style` | `frontlit` | `frontlit / warm / daylight / sunset / moonlight / stage / classic` |
| `--view` / `--projection` | `closeup` / `orthographic` | `closeup / portrait / full`；`orthographic / perspective` |
| `--zoom` | `1` | 有限 `0.5..4` |
| `--pan-x` / `--pan-y` | `0` / `0` | 每轴为有限数，闭区间 `[-0.35, 0.35]`。以旋转和缩放后的可见宽高为单位，正 X / Y 向右 / 向上移镜头。越界或非有限值报 `INVALID_ARGS` |
| `--azimuth` / `--elevation` | `0` | 角度制：`-180..180` / `-35..35` |
| `--width` / `--height` | `768` / `1024` | 宽、高各为整数 `128..4096`（实际 PNG 像素），可独立指定 |
| `--output` | 自动唯一路径 | 新 `.png` 路径（相对调用 cwd，拒绝覆盖已有文件） |
| `--timeout-ms` / `--browser` | `120000` / 自动查找 | `1..600000`；可覆盖本机 Chromium 路径 |

关键语义：
- 默认输出到 `<cwd>/outputs/characters/<角色>-<时间戳>-<UUID>.png`。调用方在查找浏览器和联系服务前检查目标，已有文件报 `OUTPUT_EXISTS`。取得 PNG 后，调用方校验尺寸并用同目录临时文件和硬链接原子发布，保留已有文件。
- Studio 预览台的「PNG 输出尺寸」只影响命令参数。默认档省略宽高，另两档分别传入 `1536×2048` 和 `3072×4096`，均保持预览的 3:4 构图。CLI 和 Node API 也支持其他画幅，如 `3840×2160` 或 `2160×3840`。
- 固定 DPR1 截整页舞台（保留 viewer 内部超采样，`applied.renderWidth/renderHeight` 可大于 PNG 像素）；输出固定使用 Studio 深紫舞台背景，等待表情／姿态／泛红与伙伴形变收敛、渲染非空后暂停出图。
- 成年昔涟的 `capabilities.forms` 按绑定情况列出 `normal` 和可选的 `technique`，伙伴返回空数组。普通态不请求秘技资源，切回时隐藏已缓存的头饰和腰纱并清除采样时间。每次秘技截图都先装备配件再构图，神环、头纱、腰纱与亮片统一定格在 1.45 秒。`applied.form` 回报实显形态，秘技另有 `applied.formSampleTime`。资源不可用或渲染回退时分别以 `UNSUPPORTED_OPTION` 或 `RENDER_FALLBACK` 拒绝出图。
- 身体定格时间见 `applied.postureSampleTime`。画幅偏移就位后，`applied.panX` 与 `applied.panY` 回报实际偏移。双轴均为零时跳过平移调用。截图还会等待脸颊定格就位，以及左右眼各自的睁眼、闭眼权重收敛。`applied.tearTrail` 与 `applied.eyeEffects.tears` 回报冻结时的实际状态。
- 截图还会核对暗眸与亮眸两侧权重，以及伙伴汗滴的通道权重与原生形变权重。`applied.eyeEffects` 只列已绑定的特效。例如传 `--sweat 0.2` 时，伙伴回报 `"sweat":{"requested":0.2,"weight":1}`。
- 昔涟的 `wink` 使用 0.235s 代表帧，`ear_up / ear_twitch` 使用 0.15s 代表帧。`ear_down` 和 `ear_asymmetric` 使用独立静态耳姿。每次调用生成单角色静态图。
- 必要可见部件触发基础色降级时，以 `RENDER_FALLBACK` 拒绝出图并报告部件信息。所有失败都写入 stderr，退出码非零。原有读取方继续取 `error.code` 和 `error.message`。可修正的参数错误另附 `error.details`，其中 `option` 标识出错参数，`suggestion` 给出修正用法，有候选时 `allowedValues` 给出可选值。例如闭眼基础脸配 `subtle` 时，候选为 `["normal"]`，建议为 `--intensity normal`。遇到 `omit --form` 或 `omit --bright-eyes` 时，按 `removeOptions` 移除参数及其值，不能保留参数并改填默认值。伙伴误用 `heart_chest / hug_self / skirt_lift` 则按 `UNSUPPORTED_POSTURE` 的建议换为 `--posture idle`。只有成功响应才包含可展示的图片路径。

成功 stdout 示例：

```json
{
  "path": "/path/to/outputs/100%/反应 #1.png",
  "markdownPath": "/path/to/outputs/100%25/%E5%8F%8D%E5%BA%94%20%231.png",
  "mimeType": "image/png",
  "width": 768,
  "height": 1024,
  "sha256": "<PNG SHA-256>",
  "applied": {
    "character": "cyrene", "form": "normal", "effectiveExpression": "closed_smile", "posture": "idle", "paused": true,
    "tearTrail": "stream",
    "eyeEffects": {
      "tears": { "requested": 1, "weight": 1, "left": 0, "right": 0, "closedLeft": 1, "closedRight": 1, "closedBead": 0 },
      "darkEyes": { "requested": "auto", "weight": 0, "left": 0, "right": 0 },
      "brightEyes": { "requested": "auto", "weight": 0, "left": 0, "right": 0 }
    }
  }
}
```

文件操作用 `path`，DSH 正文展示将 `markdownPath` **原样**放入 `![角色神情](<…>)` 尖括号内（不加 `file://`，不二次编码或解码）。

<a id="render-daemon"></a>
### 本机常驻渲染服务

`render` 和 `list --character ID` 默认按需启动[守护进程](scripts/render-daemon.mjs)，在独立回环端口复用 Vite、无头 Chromium、截图页和已加载角色。截图页阻断外部网络请求。常驻 Vite 资源端口另用独立随机密钥，只允许专用浏览器会话读取资源。服务按到达顺序串行处理任务，队列和在途任务均为空时开始倒计时。默认空闲 10 分钟后关闭浏览器和 Vite，清理临时缓存及发现文件。顶层 `list` 始终离线。

| 启动设置 | 行为 |
|---|---|
| `RP_ASSETS_RENDER_DAEMON=0` | 跳过常驻服务，每次调用单独启动和释放 Vite 与 Chromium |
| `RP_ASSETS_RENDER_DEV_SERVER=1` | 跳过常驻服务，使用已有的 `http://127.0.0.1:4175/`，仍逐次启动和释放 Chromium |
| `RP_ASSETS_RENDER_DAEMON_IDLE_MS` | 新服务的空闲时限，默认 `600000` 毫秒。前台启动的 `--idle-ms` 优先，取值为 `1..2147483647` 的整数 |

启动受平台权限或端口条件限制时，调用方可在剩余预算内改走独立渲染。参数错误、材质降级、取消和超时直接返回错误。`--timeout-ms` / `timeoutMs` 覆盖发现、启动、排队、渲染和本地发布，超时报 `RENDER_TIMEOUT`。Node 调用方可传 `AbortSignal`，默认取消报 `RENDER_CANCELLED`，显式传入的自定义错误会保留。客户端断开或超时后，等待中的任务会移出队列，正在执行的任务会中止并清理浏览器会话，后续任务可重新加载。

实例按项目根目录与浏览器可执行文件的绝对路径隔离。两者用空字符连接，对其取 SHA-256 的前 16 个十六进制字符作为实例 ID。`os.tmpdir()/rp-assets-render-daemon/` 下的 `daemon-<ID>.json` 保存端口、进程、源码指纹及私密令牌，`daemon-<ID>.lock` 防止并发重复启动。请勿将发现文件或令牌分享、写进日志或提交。客户端探测和任务出队时会核对源码指纹，涉及 `render.html`、`package.json`、`src/**` 及渲染服务脚本的文件名、修改时间和大小。源码变更后，CLI / Node 客户端会重启过期实例。仅替换私有资源时请手动停止实例再调用。

在项目根目录运行 `npm.cmd run render:daemon` 可前台启动，默认随机分配端口。调试时可加 `-- --port 48100`，服务会拒绝主页面预留的 4175 端口。用 `node scripts/render-daemon.mjs status` 或 `node scripts/render-daemon.mjs stop` 查看或停止当前实例。若出图时指定了 `--browser`，管理命令也应指定同一路径。

#### 回环 HTTP 契约

服务仅监听 `127.0.0.1`。每次启动生成 32 字节随机令牌，所有路由要求唯一的 `Authorization: Bearer <token>`，等长凭据用 `timingSafeEqual` 比较，缺失或错误返回 401。任何带 `Origin` 头的请求均先返回 403，包括空值。JSON 请求体上限为 64 KiB，超限返回 413。以下接口面向本机受信任的进程。

| 请求 | JSON 请求体 | 成功响应 |
|---|---|---|
| `GET /health` | 无 | `ok`、`pid`、`sourceFingerprint`、`stale`、`loadedCharacters`、`busy`、`queueDepth`、`uptimeMs`、`idleRemainingMs`。忙时剩余空闲时间为 `null` |
| `POST /list` | `{"character":"cyrene"}` | 与 `list --character cyrene` 相同的已加载目录 |
| `POST /render` | `{"options":{"character":"cyrene","brightEyes":1},"requestedEyeEffects":["brightEyes"]}` | `applied`、`pngBase64` 和可选的 `warnings` |
| `POST /shutdown` | `{}` | `{"ok":true}` 确认收到，随后停止接单，等待已接任务结束并清理资源 |

`options` 只传本次显式指定的 camelCase 渲染选项，保持未传字段缺省。服务端重新校验并补默认值，拒绝 `output`、`browser` 及未知字段，绝不按请求提供的路径读写文件。`requestedEyeEffects` 可省略，传入时须与显式指定的眼效键一致，含值为 `"auto"` 的键。`/render`、`/list` 可用 `X-Render-Timeout-Ms` 传剩余毫秒数（整数 `1..600000`）。错误返回 `{"error":{"code":"…","message":"…","details":{}}}`，其中 `details` 可选，参数修复提示与 CLI 一致。

### Node API 与 Skill

Node 入口导出 `renderCharacter(rawOptions, { signal?, cwd? })` 与 `listCharacters(rawOptions, { signal? })`。选项如 `faceBlush / earBlush / darkEyes / timeoutMs` 使用 camelCase。`panX / panY` 分别对应 CLI 的 `--pan-x / --pan-y`，两轴各接受 `[-0.35, 0.35]` 内的有限数。`tears / darkEyes / brightEyes` 使用 `0`、`1` 或 `'auto'`。`stars / hearts / sweat` 接受有限数字 `0..1` 或 `'auto'`。角色限制与 CLI 相同。`tearTrail` 接受与 CLI 相同的三个字符串。[Node 入口](scripts/lib/character-renderer.mjs)

```js
import { renderCharacter } from './scripts/lib/character-renderer.mjs';
const result = await renderCharacter(
  { character: 'cyrene', expression: 'closed_smile', tears: 1, tearTrail: 'stream' },
  { signal: abortController.signal, cwd: sessionWorkingDirectory },
);
const markdown = `![昔涟的神情](<${result.markdownPath}>)`;
```

DSH 可通过 `customSkillDirs` 接入导演手册。主文件包含选镜头、CLI 示例、错误恢复与图片展示规则；完整逐角色目录含基础脸、局部层、姿态定格与推荐构图。[导演手册](skills/render-cyrene/SKILL.md) · [角色速查表](skills/render-cyrene/references/character-catalog.md)
