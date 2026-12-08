> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 独立泛红与动作配脸（v11，运行时扩展）

v11 最初实现[原始表现扩展讨论](../archive/web-demo/CHANGELOG.md#收敛前路线讨论)中的泛红与配脸两项，使用 [v10 资源](../../web-demo/public/assets/cyrene-companion-v10/manifest.json)；后续 [v12 资源](../../web-demo/public/assets/cyrene-reactions-v12/manifest.json)沿用同一基础模型。本页保留手动泛红实现、源区域核验与阶段证据，当前调用契约见 [INTEGRATION](../../web-demo/INTEGRATION.md#手动泛红与动作配脸)。移除自动模式时未重导原 GLB、21 PNG、骨骼、UV 或动作；旧验收不改写为新验收。

## 1. 面部／耳朵泛红

界面的“脸颊 / 耳朵泛红”面板保留两区独立的0–100%手动滑条、预设按钮、实际输出与过渡状态；不再提供“自动”快捷按钮或两区模式选择器。

- **仅手动控制**：两区初始及刷新后均为`{mode:'manual',value:0}`，与所有表情（包括Shy）、表情幅度和Wink解耦；0明确关闭该区。
- 修改一侧不会重置另一侧；切换表情、动作或Wink不会自动修改已保存的泛红值。
- 手动值变化保留0.25s smoothstep平滑过渡；途中改值从当前未施加祈愿抑制的手动值继续追随最新请求，不跳回旧目标。
- 暂停、隐藏页面或图形上下文丢失时不推进渐变。暂停时允许暂存新请求，不跳变当前输出。
- **祈愿抑制保持不变**：满祈愿权重时脸、耳实际输出都为0；进入／释放随原0.20s祈愿覆盖衰减／恢复。期间可继续改值，退出后恢复最新请求，不清空手动记忆。
- 百分比是该通道的控制权重，不是整张纹理的红色覆盖率。脸颊采用下述**C较宽柔和底晕**，原装饰细节与耳区保持。**脸颊将固定满档效果按0–100%权重淡入**，不再叠加“滑条权重 × 动态增益 × 动态色调”的后段加速；0%仍完全关闭，中低档可区分。0.25s时间过渡、暂停和祈愿规则不改。
- [可见度配方](<../../web-demo/src/rendering/blush-style.js>)的脸部目标固定为5倍基础系数和线性RGB `[1,0.12,0.22]`；先计算 `clamp(finalCheekMask * 0.27 * 5 * (1 - earMask), 0, 0.88)`，**再乘脸红权重**。先限幅后淡入，避免高遮罩区域提前饱和；不修改模型alpha。C会改变底晕覆盖范围，不声称与旧窄范围100%整幅相同；满档颜色和强度曲线保持。颜色仍在原皮肤光照前混合，最终屏幕感知不承诺严格线性。
- 耳部配方保持：0–20%沿用源Cheek色和原淡效果，20–100%用smoothstep渐进混向上述玫红色，增益升至1.4倍，基础系数0.65、局部混色上限0.88。这些均为Web风格校准，不称游戏源值。`blushStyle.onset`现在仅描述耳部增强起点。

脸红响应专项见[开发复现入口](../../DEVELOPMENT.md#脸红滑条响应对照)，C接入当时的截图与验收见[原状态归档](../archive/web-demo/STATE-BEFORE-WEB-ORGANIZATION.md#最新增量脸红范围c)。`blushEnhancement:false`继续提供未增强的源参数近似基线并关闭C底晕，**不是本次修改前的已部署曲线或范围**；修改前后必须分别录制真实浏览器基线，不能用这个开关冒充。

### C较宽柔和底晕

[范围配方](../../web-demo/src/rendering/face-blush-area.js)应用用户从A/B/C中选择的C，不替换为较窄B，不偷偷重做已选择的下缘形状。

- 原R仍按原UV读取。底晕另以左右中心 `[.334891,.489628]`／`[.664132,.489628]`，横向1.24、纵向1.16缩放采样坐标；这是UV采样尺度，不是皮肤或像素面积百分比。
- 软场使用5×5的 `[1,4,6,4,1]`可分离核，步长4/1024，每个R样本先限幅至0.55，再加权／256。`finalCheekMask=max(originalR, softField * protection)`，因此原高值斜线与小装饰的位置／采样不变，不另画PNG、不降低原红色。
- 仅进入经过模型／位置／UV／索引指纹核验的1110顶点脸皮岛；继续排除耳区与透发眉睫覆盖。鼻中线用 `smoothstep(.070,.110,abs(u-.5))` 保护，上／下边缘分别以 `.452–.477` 和 `.570–.600` 过渡，嘴线、眼睛等独立岛不启用。
- 额外核对源纹理名称、PathID、声明SHA、1024尺寸、线性色彩空间、原ST／Repeat和flipY；不匹配只回退原R，不影响已有手动泛红能力。这里是绑定元数据与已解码图片属性检查，**不是运行时重新哈希下载的PNG**；源字节一致性由本地资产QA另验。
- 0权重、关闭增强或不可用绑定不进入软场；保护系数为0或原R≥0.55也提前返回，避免不必要采样。这些退出与已选择C等价；仍最多25次额外采样，不宣称跨设备无性能成本。

### 真实耳区与来源边界

[耳部绑定器](<../../web-demo/src/rendering/ear-blush-mask.js>)在运行时验证原模型SHA、真实GLTF关联、Face/material/skin及数值维度，再按原始索引连通组件选择耳皮肤：

- `Face`的primitive 1，material 5：`WEB__Cyrene_00_Mat_Face`。
- 全primitive3172顶点／4248三角；双耳只占**169顶点／210三角／6组件**。
- primitive内0-based三角：左耳2531–2635；右耳3686–3727及3930–3992。
- 每个耳组件只有`Head_M`与对应`EarL_00_JNT`／`EarR_00_JNT`正权重。整组件包含仅受Head影响的耳根，不能只按逐顶点Ear权重过滤。
- **不按位置焊接**，否则UV／法线缝会把耳朵与脸连接成更大的组件。
- 精确核对组件三角集合、UV界限、左右局部X范围、骨名顺序；错误则关闭独立泛红能力，不猜区域、不假报生效。

[原拓扑审计](<../../cyrene/export/game-extract/web-render-v04-analysis/face-hair-components.md>)对应同一模型SHA：

```text
87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c
```

没有找到可证明的独立原生耳红遮罩。源`_FaceExpression.R`为Cheek，不能称作耳红mask。本实现仅新增内存`avatarEarBlush`两分量属性：完整耳区标记、按原bind-local `abs(POSITION.x)`制作的根到尖smoothstep。后者是**Web制作效果**，不是原Shader恢复。

[材质](<../../web-demo/src/rendering/avatar-materials.js>)将原面颊R排除耳区，耳区独立混色；脸部按固定满档玫红目标淡入，耳部仍在高档渐进增加玫红色调和增益。两路都在原不透明皮肤pass中工作，不新建PNG、不增加透明overlay、不改变alpha、深度或发光；头发仍可真实遮挡耳朵。耳前22三角Hair轮廓修补是另一项旧效果，不能混同为耳皮肤。

## 2. 动作—表情策略

每个已加载动作有三个字段：

| 字段 | 含义 |
|---|---|
| `defaultExpression` | 不兼容时的有效回退脸，也是“使用默认配脸”按钮的目标 |
| `recommendedExpressions` | 仅提示，可为空；必须是允许集合的子集 |
| `allowedExpressions` | 可选择的日常持续表情，非空且包含默认脸 |

**非祈愿动作初始均允许全部已加载日常脸**，保留旧自由搭配契约；推荐不是硬限制。展开“编辑…的配脸策略”可修改默认脸和两个复选集合，整份保存或重置当前动作。配置仅本页会话有效，刷新恢复代码中的默认策略；编辑草稿不会被周期状态刷新覆盖。

下表记录 **v11 最初的建议配方**，不随后续表情加入追写；运行时实际策略通过 `getActionExpressionPolicy()` 读取。

| 动作 | 默认 | v11 初始推荐 |
|---|---|---|
| 待机 | 默认 | 默认、温柔笑、平静闭眼、闭眼微笑、无语 |
| 思考 | 疑惑 | 疑惑、认真、困扰、平静闭眼 |
| 插腰 | 嘟嘴 | 嘟嘴、生气、得意笑、俏皮笑、害羞 |
| 交谈 | 温柔笑 | 温柔笑、默认、开心笑、认真、开口笑 |
| 抱臂 | 认真 | 认真、生气、疑惑、委屈、平静闭眼 |
| 张手 | 尴尬 | 尴尬、疑惑、惊讶、困扰、开心笑 |
| 胸前表态 | 温柔笑 | 温柔笑、认真、得意笑、开心笑 |
| 背手 | 俏皮笑 | 俏皮笑、温柔笑、害羞、开心笑 |
| 担心 | 委屈 | 委屈、困扰、难过、尴尬 |
| 掩嘴 | 开口笑 | 开口笑、俏皮笑、害羞、惊讶、尴尬、闭眼微笑 |
| 祈愿 | 专用自然闭眼 | 只读固定`pray_closed`；不是日常闭眼微笑 |

上述是Web默认建议，不是原游戏官方配方；旧资源只保留实际已加载的推荐，缺失时回退可用推荐或neutral。

### 约束与过渡

- 只选动作时，兼容的最新请求脸保持不变，**不会强制替换为默认脸**。
- 收窄集合或切到不兼容动作时，实际显示0.20s平滑回退默认，但底层请求／强度继续保留。退出到允许该请求的动作后恢复最新请求，不恢复过时快照。
- 新表情选择按请求目标`posture`校验；过渡中的实际显示按`activePosture`／阶段约束。UI分别展示目标配置、实际归属、请求脸和有效脸。
- 允许集合限制持续表情的**选择目标**，不禁止强度混合的neutral基底、过渡中的旧权重或独立Wink。普通闭眼脸抑制Blink，但仍允许完整Wink。
- 回退到「无语」时，慢眨眼速度跟随动作层实际显示的 `sleepy` 权重，包含恢复首帧。
- 祈愿仍由[原锁脸层](<../../web-demo/src/animation/posture-face-controller.js>)最高优先级覆盖：请求即锁、实际祈愿退出后再释放0.20s。幅度0不能睁眼；Wink拒绝且不计次数；策略不可编辑或重置。日常脸仍可暂存，恢复时遵守后继动作允许集合。

## 3. 公共接口与实现诊断

`setBlush`、动作策略读写／重置、原子表现事件、返回值及拒绝条件统一见 [INTEGRATION](../../web-demo/INTEGRATION.md#手动泛红与动作配脸)与[事件契约](../../web-demo/INTEGRATION.md#rp-json原子预检入口)，本页不再维护另一份接口枚举。

以下字段用于核对泛红与配脸实现，不把请求标签当成画面已达到目标：

诊断保留`blushWeight`作为脸部有效权重别名，新增`blush.face/ears`的固定manual模式／记忆值／实际输出／目标／过渡状态、`faceBlushWeight/earBlushWeight`、`independentBlushAvailable`、两个`material*BlushEffective`及`earBlush`绑定证据。动作层新增`requestedActionPolicy/activeActionPolicy/actionFacePolicyOwner/actionFaceConstrained/actionFaceTransitioning/actionFaceOverrideActive/actionFaceBaseWeights`。`poseWeights`和实际面骨采样用于核对显示，不把请求标签当成动画已到达。

`setRenderFeatures({faceBlush,earBlush})`是默认均true的调试分区开关，用于同一暂停姿态GPU A/B；不改请求值，不是RP JSON字段。

`blushStyle.faceResponse='linear-opacity'`表示脸部对固定目标进行淡入；脸部诊断中的`gain=5/tone=1`描述满档目标，不表示当前实际强度为100%。实际权重仍看`faceBlushWeight/materialBlushEffective`，材质诊断`faceLinearFade`标识先限幅后乘权重的路径；关闭增强仍走旧源参数近似。

`blushArea`公开`id:'wide-c'`、`scale:[1.24,1.16]`、`available/enabled`；只有已匹配绑定且相关渲染开关开启、未回退时才报告enabled。它不表示实际权重非零，不新增RP JSON字段或用户范围滑条。

### 仅手动模式切换时的验收（2026-10-25，历史）

此次调整的**238/238单测与生产构建通过**；[表现专项](<../../web-demo/test-results/manual-blush-appearance-20261025-v01/appearance-verification.json>)9组、[边界检查](<../../web-demo/test-results/manual-blush-guards-20261025-v01/appearance-guards.json>)4组、[原功能与祈愿回归](<../../web-demo/test-results/manual-blush-browser-20261025-v01/browser-verification.json>)10组、[手动泛红强度专项](<../../web-demo/test-results/manual-blush-strength-20261025-v01/blush-strength-verification.json>)16组均通过，浏览器错误为0。已检查桌面及390px泛红面板，自动按钮和模式选择器均已移除。测试连接原4175服务，未启动替代服务。下方旧版报告、计数及自动泛红截图保留为历史证据，不冒充本次验收。

## 4. 旧版泛红可见度增强（历史配方与验收）

以下报告、数值、截图及当时的复跑说明记录移除自动模式之前的实现；其中自动Shy、0.65倍自动耳红、模式切换和旧面板仅是历史行为，不代表当前支持或当前验收。保留原始结果，不改写为手动测试通过；当前控制及API契约见第1、3节。

用户反馈初版“脸红和耳朵红不够明显”，因此增强了中高档混色强度与红色色调，而不是单纯扩大区域或把控制值强制设满。0–20%保持初版效果，50%仍较柔和，75–100%呈现明显泛红；脸／耳仍可分别控制。

- **193/193单测和生产构建通过**；[新旧强度专项](<../../web-demo/test-results/blush-strength-v01/blush-strength-verification.json>)16组通过，错误为0。包含0／10／20／25／50／75／100%、左右侧面、自动Shy、祈愿抑制／退出恢复及手动0清除。
- 每一档的新旧画面分别在同一暂停姿态下读取GPU像素，并核对72面骨、252身骨和时钟完全不动；不同档之间不冒称同一身体时刻。0／10／20%的新旧RGBA逐字节相同，所有档alpha／透明背景不变，耳色变化未越过真实耳区投影边界。
- 前视100%相对关闭状态的RGB绝对差总量：脸17153→323959，耳76579→301968；自动Shy耳权重0.65时也有明确增强。这是该取景的像素差统计，**不是人眼观感“亮了多少倍”的承诺**。
- 已实际看过前视新旧、脸单开／耳单开、50／75／100%、自动Shy及侧面：高档双颊与耳尖均明显更红，低档仍柔和。对比入口：[完整新旧并排](<../../web-demo/test-results/blush-strength-v01/comparison.html>)、[初版100%](<../../web-demo/test-results/blush-strength-v01/manual-100-front-old.png>)、[增强100%](<../../web-demo/test-results/blush-strength-v01/manual-100-front-new.png>)、[增强75%](<../../web-demo/test-results/blush-strength-v01/manual-075-front-new.png>)。
- 增强后的[完整表现专项](<../../web-demo/test-results/blush-strength-appearance-v01/appearance-verification.json>)、[渲染回归](<../../web-demo/test-results/blush-strength-render-v01/render-verification.json>)、[四组失败边界](<../../web-demo/test-results/blush-strength-guards-v01/appearance-guards.json>)和[原功能／祈愿回归](<../../web-demo/test-results/blush-strength-browser-v01/browser-verification.json>)全部通过，正常路径零错误。[当时统一验收](<../../web-demo/test-results/blush-strength-acceptance-v01.json>)绑定五份报告和58份实现文件；[193项单测原始结果](<../../web-demo/test-results/blush-strength-units-v01.tap>)无失败或跳过。build仅有约763.5kB的既有体积警告。原模型／21PNG／动作包hash未变，不启动替代服务、不commit/push，所有本轮后台任务已结束并收集。

当时复跑强度专项的命令：`npm.cmd run test:blush-strength -- --out test-results/YOUR_NEW_STRENGTH_QA`。当时脚本默认使用至少2倍的100%分区像素差阈值和1.5倍自动耳红阈值，实际那次没有降低门槛。并排页只引用真实截图，不重绘或修色。诊断`blushStyle`公开配方及两区实际增益／色调；`setRenderFeatures({blushEnhancement:false})`只用于同姿态初版对照，不修改手动请求值。

## 5. 初版v11验收与复跑（历史；上节增强回归亦为历史记录）

**最终验收完成：188/188单测、生产构建、10份浏览器专项／边界／旧功能报告全部通过。** [统一验收](<../../web-demo/test-results/appearance-v11-acceptance-v01.json>)绑定报告与55份源码／测试／脚本／样式哈希；[单测原始记录](<../../web-demo/test-results/appearance-v11-unit-final-v02.tap>)无失败或跳过。构建只有约761.6kB的既有大包警告。

- [新功能最终专项](<../../web-demo/test-results/appearance-v11-qa-final-v02/appearance-verification.json>)：9组通过，原模型和21PNG校验通过，console/page/request/shader错误为0。正面同姿态脸红／耳红分别影响2621／2134像素，五角度耳部变化均不超出真实耳区投影、alpha不变；计数仅描述该取景，不是视觉还原率。
- [四组边界检查](<../../web-demo/test-results/appearance-v11-guards-v01/appearance-guards.json>)：真实WebGL上下文丢失／恢复、耳mask校验失败、显式原色材质回退、旧v3资源能力，拒绝路径没有部分请求或配置变更。故障注入仅作用于隔离浏览器响应，不改源文件／资产。
- 旧回归均通过：[表情与祈愿](<../../web-demo/test-results/appearance-v11-browser-regression-v01/browser-verification.json>)、[渲染](<../../web-demo/test-results/appearance-v11-render-regression-v01/render-verification.json>)、[v10陪伴](<../../web-demo/test-results/appearance-v11-companion-regression-v01/companion-verification.json>)、[v09对话](<../../web-demo/test-results/appearance-v11-dialogue-regression-v01/dialogue-verification.json>)、[v08动作](<../../web-demo/test-results/appearance-v11-conversation-regression-v01/conversation-verification.json>)、[镜头及触屏模拟](<../../web-demo/test-results/appearance-v11-camera-regression-v01/camera-verification.json>)、[发束描边](<../../web-demo/test-results/appearance-v11-hair-regression-v01/hair-outline-verification.json>)、[21组遮挡轮廓](<../../web-demo/test-results/appearance-v11-occlusion-regression-v01/occlusion-outline-verification.json>)。
- 已实际查看正面脸／耳独立效果、左右与后三分之四视角、祈愿和UI。可直接查看[双区控制](<../../web-demo/test-results/appearance-v11-qa-final-v02/controls-independent-blush.png>)、[动作策略](<../../web-demo/test-results/appearance-v11-qa-final-v02/controls-action-policy.png>)、[390px泛红面板](<../../web-demo/test-results/appearance-v11-qa-final-v02/mobile-blush-controls.png>)、[390px策略面板](<../../web-demo/test-results/appearance-v11-qa-final-v02/mobile-policy-controls.png>)。

初次专项v01数值检查同样通过，保留作中间记录；最终v02仅改善侧面QA取景、等待UI百分比同步并拍摄成功保存的配置，不改产品行为。所有本轮后台测试已结束并收集；原4175／3080监听进程未改变。

```powershell
# web-demo目录，确认原4175服务存在；每次输出使用全新目录。
npm.cmd test
npm.cmd run build
npm.cmd run test:appearance -- --out test-results/YOUR_NEW_APPEARANCE_QA
node scripts/verify/verify-appearance-guards.mjs --out test-results/YOUR_NEW_GUARDS_QA
npm.cmd run test:browser -- --out test-results/YOUR_NEW_LEGACY_QA
npm.cmd run test:rendering -- --out test-results/YOUR_NEW_RENDER_QA
npm.cmd run test:companion -- --out test-results/YOUR_NEW_COMPANION_QA
npm.cmd run test:dialogue -- --out test-results/YOUR_NEW_DIALOGUE_QA
npm.cmd run test:conversation -- --out test-results/YOUR_NEW_CONVERSATION_QA
npm.cmd run test:camera -- --out test-results/YOUR_NEW_CAMERA_QA
```

[专项脚本](<../../web-demo/scripts/verify/verify-appearance.mjs>)包含实际面骨独立GLB oracle、五角度GPU同姿态A/B、模式／手动0／暂停、原子事件、允许集合回退与最新恢复、闭眼／无语／Wink、祈愿0幅度及双区抑制、真实控件／草稿保存与390px布局。[边界脚本](<../../web-demo/scripts/verify/verify-appearance-guards.mjs>)额外使用真实WebGL context loss，以及仅隔离浏览器响应中的耳绑定失败、显式原色材质回退、旧v3清单，不改源文件或资产。

耳红是明确的Web新增效果。浏览器窄屏模拟不是手机实机保证，画布暂停FPS不是运行性能结论；自动化像素隔离也不等于所有设备、角度和光照下完全自然或恢复原游戏Shader。
