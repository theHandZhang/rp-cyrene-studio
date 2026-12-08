> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 昔涟 · 截图参考「闹别扭」

## 使用

刷新 **http://127.0.0.1:4175/**，选择 **昔涟 → 表情 → 小情绪 → 闹别扭**。截图 Skill 使用 `--character cyrene --expression sulky`。

持续表情 **`sulky`**：半眯眼、眉心轻收、偏嘴抿唇，嘴角保留横向 T 字折痕（⊣）。两侧脸颊保持默认形态，不再鼓腮；独立的「嘟嘴」表情不变。

[同镜头修改前后（正面嘴角与斜侧下颌）](../../web-demo/test-results/sulky-lipline-review-v01/review-final-old-final-off-final-new/before-after.png) · [正面特写](../../web-demo/test-results/sulky-lip-ink-final-v01/sulky-face.png) · [此前仅移除鼓腮时的特写](../../web-demo/test-results/sulky-neutral-cheeks-v01/sulky-face.png)

以下是此前对照 `Screenshot_2026-11-01-02-26-12-872_tv.danmaku.bil.jpg` 调整眉眼和嘴角时的截图，当时仍有轻微鼓腮：

- [参考原图／本轮优化前后对照（含眼距近似对齐）](<../../web-demo/test-results/sulky-reference-dpr2-v03/comparison.html>)
- [正面细节](<../../web-demo/test-results/sulky-reference-dpr2-v03/sulky-face.png>) · [嘴角局部](<../../web-demo/test-results/sulky-reference-dpr2-v03/sulky-mouth.png>) · [默认特写取景](<../../web-demo/test-results/sulky-reference-dpr2-v03/sulky-default.png>)
- [左侧](<../../web-demo/test-results/sulky-reference-dpr2-v03/sulky-left.png>) · [右侧](<../../web-demo/test-results/sulky-reference-dpr2-v03/sulky-right.png>) · [390px页面](<../../web-demo/test-results/sulky-reference-dpr2-v03/mobile.png>)

```js
// 当前角色须为昔涟；小昔涟与迷迷不提供此骨骼配方。
window.__CYRENE_DEMO__.viewer.setExpression('sulky');
```

事件沙盒也可发送 `{"expression":"sulky"}`。不新增JSON字段、身体动作或一次性手势。

## 此前对照原图：眼眉与嘴角细调

按眼距近似对齐后，上一版嘴线略短、T字折痕偏细直，眉心偏高、上睑内侧斜度偏大。本轮保留横向T结构，略加宽嘴线并增加轻弧度，恢复嘴角折痕的原生横向宽度、把纵向缩放调整为14；眉心收低，6个上睑骨做毫米级Y位移，使上眼睑更平。鼓腮、鼻、舌、牙、共享根节点、身体动作和原配色保持。

不旋转放大后的嘴角，也不继续增大其纵向缩放：候选中的更大缩放／旋转会通过微小蒙皮权重牵扯下颌，已拒绝。最终版保护区明确包含下巴，眼眉／嘴部范围外RGB差不超过1/255、alpha完全相同；这与“整张脸零像素变化”不同。

## 此前嘴角修正：横向 T 字型

用户补充明确是横向T（⊣），不是上翘尖角。上一轮通过`lipConner_L`的X×0.65／Y×12局部缩放得到短折痕，相较首版只改5个唇骨，其余67骨保持。[当时对照](<../../web-demo/test-results/sulky-t-mouth-dpr2-v01/comparison.html>)保留；当前改用上方更贴近样例的眼眉／嘴线与原生宽度配方，不张开嘴、不画额外嘴线。

## 行为与边界

这是**按截图设计的Web运行时骨骼配方**，不是提取到的同名完整游戏表情，也不重建截图的光照、发色、背景或头部姿态。只从「嘟嘴」借用部分嘴形，不借用它的脸颊形变，也不修改该表情。手动脸红／耳红仍独立；半眯眼形取自「无语」，眨眼仍按「闹别扭」的节奏播放。

身体姿态（含祈愿）、Wink 等叠加和截图参数沿用[当前接口契约](../../web-demo/INTEGRATION.md#表情身体与一次动作)。

## 实现

[配方](<../../web-demo/src/animation/sulky-expression.js>)只在加载时创建一次独立目标，不修改导出clip或其他表情Map：

| 区域 | 精确骨数 | 配方 |
|---|---:|---|
| 眼部 | 28 | 原`disdain`到`sleepy`混合15%；6个上睑骨Y偏移：内侧+1.2mm／中部+0.6mm／外侧−0.7mm |
| 眉部 | 13 | neutral到`angry`差分，L／R／中线分别140%／135%／140%；明确Web外推，不是原游戏权重 |
| 嘴部 | 22 | `angry`到`pout`混合35%；12个唇骨叠加成对小位移，形成偏向一侧的闭合嘴线；嘴角骨不做额外缩放 |

横向 T 的短竖笔由[唇线局部形变](../../web-demo/src/rendering/sulky-lip-ink.js)保留。渲染时只对已核验唇线内受角色左嘴角影响的 **14 个顶点**计算原折痕；脸皮、口腔、牙齿和另一侧唇线都不接收这个拉伸。重用原模型的蒙皮、材质和深度遮挡，不添加贴图或额外绘制。为避免竖笔埋在恢复后的脸皮里，墨线按原嘴角权重沿脸的正前方最多移出 2 mm；不是朝镜头拉近。拉伸和前移都随实际表情权重淡入／淡出，退出后为零，与风格、泛红独立。

唇位移以当前骨架父空间米为单位，上下边缘同向移动；两颗牙齿骨后收3mm，避免嘴位移后在旧嘴位露出白点。没有删除牙齿、修改材质、贴屏幕嘴线或替换模型。其余9个骨骼（左右脸颊、面部根、鼻、舌）保留默认脸 `neutral` 的位置、旋转和缩放；身体不进入面部遮罩。

[prepareAnimation](<../../web-demo/src/viewer/avatar-engine.js>)保留导出参考和运行时目标的区分；[当前角色加载器](<../../web-demo/src/characters/character-actors.js>)及兼容旧查看器都从实际准备好的目标读取`supportedExpressions`，而不是只看manifest的clip名。缺少任一源表情或所需精确骨骼时，不提供`sulky`，不伪造`face_sulky`或加载半张脸。

诊断新增`facePoseTuning.sulky`与`faceTargetErrors.sulky`；**没有**`faceReferenceErrors.sulky`或虚构的源clip。v12仍是原模型17段＋附加库38段＝55段，资源清单和SHA256不变。

## 验证

此前仅取消鼓腮时，使用同一份 v12 模型与动画逐一比较了修改前后的 72 个面骨：当时仅 `chhek_L`、`chhek_R` 改变，两者均与默认脸相同。本次修正另去除了 `lipConner_L` 的额外纵向缩放，不恢复鼓腮。[单元测试](../../web-demo/tests/rendering/sulky-lip-ink.test.mjs)核对唇线顶点、过渡和下颌尖角处的顶点排除；[网页专项](../../web-demo/scripts/verify/verify-sulky.mjs)在同一姿势分别验证正面 T 字和斜侧轮廓，也检查从「嘟嘴」切回后的双颊。

### 此前眉眼与嘴角细调的验证

- **455/455单测**及生产构建通过；保留既有大chunk提示。
- [DPR1专项](<../../web-demo/test-results/sulky-reference-dpr1-v01/sulky-verification.json>)、[DPR2专项](<../../web-demo/test-results/sulky-reference-dpr2-v03/sulky-verification.json>)各7组检查通过：真实卡片／筛选／幅度；独立读取并校验GLB后重建72骨目标；眨眼／Wink／暂停；配脸回退／祈愿／泛红；角色切换／上下文恢复／小屏；缺依赖安全禁用；相较保存的上一版只允许眼、眉和指定唇骨改变，其余骨及身体／镜头保持。下颌等保护区RGB差≤1/255，alpha相同。
- 两种DPR下，原23种持续脸（含neutral与既有疑惑校准）在同身体t=0、同镜头下，新增目标创建开／关的**GPU输出逐字节相同**。视觉对照的冻结只在测试路由内，功能验证使用未注入的真实页面。
- 本轮首次数验发现Three的小角度线性近似在眉骨外推时超过独立误差阈值；现只对眉骨复用[精确球面插值](<../../web-demo/src/animation/face-pose-tuning.js>)并补小角度回归，未放宽1e-6目标误差阈值。原疑惑算法和其他区域插值不变；失败的`test-results/sulky-reference-dpr2-v01`保留，不作为通过证据。
- [本轮疑惑回归](<../../web-demo/test-results/sulky-reference-doubt-v01/doubt-verification.json>)亦通过，覆盖共享精确插值、全部其他导出脸、Wink与祈愿恢复。
- 首次实现的[原表情／祈愿浏览器回归](<../../web-demo/test-results/sulky-browser-v01/browser-verification.json>)、[疑惑专项](<../../web-demo/test-results/sulky-doubt-v01/doubt-verification.json>)、[角色8场景17组回归](<../../web-demo/test-results/sulky-characters-v01/characters-verification.json>)、[四种日常反应10组回归](<../../web-demo/test-results/sulky-reactions-v01/reactions-verification.json>)通过；正常运行路径无console／page／request／shader错误。
- 日常反应回归同时核验原模型、21PNG及旧动画库通道保持。未启动替代服务、未改3080；源码、测试和文档已按用户要求随抖耳朵功能一并本地提交，未push；截图、参考图和验收文件只留本机。

复跑（已确认4175服务运行；每次输出目录须全新）：

```powershell
cd D:\workspace\rp-assets\web-demo
npm.cmd test
npm.cmd run build
npm.cmd run test:sulky -- --out test-results/NEW_SULKY_QA --dpr 2
# 可选：--reference "C:\Users\thehand\Pictures\Screenshot_2026-11-01-02-26-12-872_tv.danmaku.bil.jpg"
# 本轮前后数验另加：--previous-pose test-results/sulky-reference-study/before.js --refinement expression
```
