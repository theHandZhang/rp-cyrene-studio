> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# v07：角色内部遮挡轮廓

## 问题与根因

用户指出两类漏线：耳朵前短窄发束的一侧，以及祈愿时手/前臂压在角色身体上的边缘。
这不是单纯线宽太小，而是把**材质类别当成同一表面**排除了：

- 基面写入的模板标签为 Body/其他可见部件=1、Hair=3、Face=5。
- v05 背面壳以 `NotEqual 自己的 role` 排除内部。因此前层手与后层胸口即使距离不同，也都因 Body=1 被排除。
- v06 已验证方向的 Hair 壳只接受 `Equal3`。Hair→Hair 有了线，但 Hair→耳朵/皮肤仍只能依赖旧的 normal 壳。
- **耳前短束还有独立根因**：实际 raycast 命中前片 triangle6905/6915；与之闭合相接的侧壁 triangle4124–4143 全部 B=0。源 T 朝向正确，但当前 Web 挤出宽度为0；这解释了左沿在耳朵和背景上都缺线。它不是开放边，不能用错误的属性缝边界/全局 wireframe 补救。

### 耳前侧壁的局部校准

[严格绑定的几何构造器](<../../web-demo/src/rendering/hair-sidewall-repair.js>)只建立 **4123–4144 共22个三角形**的辅助壳（含已核对的根部/尖端过渡），24个被引用顶点。只有其中 **3077–3098 共22个 B=0 顶点**在辅助颜色副本中借用唯一同 POSITION、JOINTS、WEIGHTS、T.xyz 的缝孪生点 B=128/255；原根/尖端宽度、其他 B=0 点、原 COLOR_1、模型和方向不变。

这是**明确的 Web 局部宽度覆盖策略**，不冒称原源文件的 B 不是0，也不冒称恢复原游戏的完整挤出公式。模型/源方向身份、6项几何 fingerprint、原始索引、方向及 skin 绑定全部精确核验；运行时 skinWeight fingerprint 对应 GLTFLoader 正常归一化后的实际值，而非未经 loader 处理的原文件数值。任何失配只关闭此局部修补，不破坏原 toon 和其他轮廓。

原有 [v06 说明](<HAIR-OUTLINE.md>) 和 [v05 记录](<RENDERING.md#7-v05-描边可见度修正>)保留为历史，不把原来的有限采样验收当成全角色、全角度完整性的证明。

## 修改范围

实现：[补充轮廓材质](<../../web-demo/src/rendering/occlusion-outline-material.js>)、[共享挤出与墨色 Shader](<../../web-demo/src/rendering/hair-detail-material.js>)、[材质/网格生命周期](<../../web-demo/src/rendering/avatar-materials.js>)。

| 通道 | 接受的基面样本 | 方向 | 宽度基准 |
|---|---|---|---|
| v05 外壳，保留 | 非自身 role | 原 GLB normal | Hair 1.8 / Body 1.65 / Face 1.2 CSS px |
| v06 Hair 内部壳，保留 | Hair=3 | 已校验源 T.xyz | 1.3 CSS px |
| v07 Hair 跨部位补线 | Body=1 / Face=5，不接受 Hair 或背景 | 同一已校验源 T.xyz | 1.3 CSS px |
| v07 Body 内部补线 | Body/其他部件=1，不接受背景 | 共享骨架变形后的 GLB normal，明确为近似 | 1.35 CSS px |
| v07 审核侧壁修补 | 仅22三角形，允许背景/耳朵/其他表面，仍严格测试深度 | 同一已校验源 T.xyz，独立局部宽度副本 | 1.3 CSS px |

### 遮挡、安全与画质

- 新 Hair 模板使用 `Equal, ref=1, readMask=3`，所以 1/5 通过、0/3 不通过。Body 使用 `Equal, ref=1, readMask=255`。
- 新壳全部 `BackSide + LEqual + depthWrite=true`，**没有关闭深度测试**。前后关系由深度决定，而非“角色后面还是角色就不画”。
- 所有新壳 `writeMask=0`、所有 stencil op 为 Keep。透明眉睫仍读原基面 Hair 标签，未被轮廓改写。
- 基面 order0、旧外壳 order10、新壳与旧 Hair 内壳 order12、透发眉睫 order30。相交的新壳以深度决定可见线，不靠任意排序强行盖住前景。
- 挤出保留三维方向的 XY 投影幅度；沿 view depth 后推 `0.0012` 场景单位，只改 clip Z、不改变投影 XY。参数是 Web 校准，不是原游戏公式。
- 继续使用源 `COLOR_1.B` 宽度遮罩（审核侧壁仅私有副本作上述局部覆盖）、源轮廓色与 white-neutral 乘色；按源 `_OutlineWidth` 相对比例缩放。材质 `_OutlineWidth=0` 时整张补充壳隐藏，避免未挤出的背面填色。
- 线宽为 CSS 像素，DPR 只乘一次；标准和节能保留相同 CSS 基准。普通内部补线不画背景、保持 alpha 不变。**只有审核的侧壁壳**关闭 stencil 测试（不是关闭 depth），允许原本漏线的背景边缘增加极少覆盖；精确投影框由实际24个顶点应用当前 skin 后计算，专项将 alpha 例外限制于此局部。
- **不新增 Face→Face 壳**：Face 的大部分原 B 为0，不能把既有下颌外轮廓的无 B 近似无条件推广到眉睫、眼窝、口腔内部。
- emission pass、原色 fallback 与主 outlines 关闭时，新壳也关闭。开关只改变可见性，不单独销毁 helper。辅助几何借用源 BufferAttributes；Three 会在 geometry.dispose 时释放这些属性关联的 GPU buffer，因此当前仅在**整角色统一 teardown、之后不再渲染**时一起释放。单测确认源 CPU 属性未改、未触发源 geometry.dispose，**不等于**证明可独立销毁 helper 后继续渲染源模型。

### 调试与降级

[viewer API](<../../web-demo/src/viewer/avatar-engine.js>)提供独立开关，切换后同步绘制，可用于同一暂停姿态 GPU 对照：

```js
const v = window.__CYRENE_DEMO__.viewer;
v.setRenderFeatures({ occlusionOutlines: false }); // 回到 v05 + v06 既有轮廓
v.setRenderFeatures({ occlusionOutlines: true, sidewallRepair: false }); // 仅一般内部补线
v.setRenderFeatures({ sidewallRepair: true }); // 再启用审核侧壁校准
window.__CYRENE_DEMO__.getState().occlusionOutline;
```

`occlusionOutline` 返回 enabled、meshCount、styles 中的 role/方向说明/CSS宽度/实际像素宽度/深度偏置。未知开关键或非boolean依然整体验证后拒绝。
源 Hair sidecar 必须经过 v06 的身份、指纹、拓扑和 SHA-256 校验；缺失或损坏时**不新增 Hair 跨部位壳**，Body 近似仍可工作。无 stencil 时安全禁用。

## 检查与可复现验证

[10项轮廓单元测试](<../../web-demo/tests/rendering/occlusion-outline.test.mjs>)覆盖模板真值表、深度/源墨色状态、源宽度比例和零值、两种骨骼方向路径、DPR往返、开关/emission/fallback、sidecar/stencil降级、共享资源释放及局部 depth-only 材质。[8项侧壁测试](<../../web-demo/tests/rendering/hair-sidewall-repair.test.mjs>)覆盖精确孪生点、不近邻猜配、冲突拒绝、实际资产绑定与不变性；原资产缺失的纯源码副本明确 skip 四项实资产检查，不将 skip 报成通过。

首轮曾裁到下巴/领口长发束，随后纠正为真正耳位。[修补前准确回归](<../../cyrene/export/game-extract/web-occlusion-outline-v07/ear-regression-before-fix/occlusion-outline-verification.json>)保留 **18通过/3失败**：标准、节能、放大正视的真正短束 ROI 都是0像素变化。没有放宽目标断言把它变成通过，也不以旧长束截图冒充修复证据。

[专项浏览器脚本](<../../web-demo/scripts/specialized/verify-occlusion-outline.mjs>)连接已有的4175服务，不启动替代服务。冻结身体、表情和镜头，在同一 JS 任务中切换开关并读取真实 WebGL2 像素；序列为 off→internal-only→on→off-repeat→internal-repeat→on-repeat。

- 真正耳位短束和脸侧长束应独立检查，**领口/下巴的长束 ROI 不能证明耳位短束已修好**。
- 祈愿手指与两侧手腕/前臂压胸区域分别断言实际不透明暗线，不能只靠全图 changedPixels。
- 对照分解为 A=旧轮廓、B=普通内部补线、C=B+审核侧壁修补。A→B 的 alpha/背景必须全局不变；B→C 只允许精确侧壁投影附近增加覆盖，不允许 alpha 减少或其他区域变化。combinedAlpha 必须逐像素归因于局部修补。重复帧逐字节一致、相机/姿态冻结及 shader/console/page/request 错误仍严格检查。
- 保留正面、左右侧面、背面、俯仰、半身/全身、祈愿与标准/节能的真实截图。不对图片后期描线或生成替代效果。

```powershell
# 在 web-demo 目录；先确认原4175服务在运行，输出目录必须全新。
npm.cmd test
npm.cmd run build
npm.cmd run test:occlusion-outline -- --out ../cyrene/export/game-extract/web-occlusion-outline-v07/NEW_OCCLUSION_QA
npm.cmd run test:rendering -- --out ../cyrene/export/game-extract/web-occlusion-outline-v07/NEW_RENDER_QA
npm.cmd run test:hair-outline -- --out ../cyrene/export/game-extract/web-occlusion-outline-v07/NEW_HAIR_QA
npm.cmd run test:browser -- --out ../cyrene/export/game-extract/web-occlusion-outline-v07/NEW_BROWSER_QA
```

## 最终验证记录（2026-10-23）

- **92/92 单测通过，0 skip；生产构建通过**（约718KB主包的体积提示仍保留）。其中18项新增测试覆盖一般内部轮廓与严格绑定的局部侧壁修补。
- [21组轮廓专项](<../../cyrene/export/game-extract/web-occlusion-outline-v07/occlusion-qa-normalized/occlusion-outline-verification.json>)全部通过，包含标准/节能、正侧背面、俯仰、全身、真正耳位前视/±15°、祈愿近景/全身。没有 shader、console、page 或 request 错误。
- 普通内部补线在21组对照中 alpha/背景均不变；侧壁例外只增加局部覆盖，**alpha减少、投影框外变化、独立正面耳区外变化、脱离原覆盖、alpha归因不一致均为0**。标准正视增加140个绘图像素的alpha，放大耳位增加319个；这些是局部覆盖变化计数，不是还原率或新增透明面积。
- 三种状态关闭/仅内部/全部开启分别逐字节可重复。真正耳前短束和左右腕臂压胸分别通过不透明暗线检测；检测证明目标ROI有补线，**不单独证明每段边界连续**，因此还人工查看了原生近景及多视角全角色截图。
- [原渲染专项](<../../cyrene/export/game-extract/web-occlusion-outline-v07/render-qa-complete/render-verification.json>)、[原Hair专项](<../../cyrene/export/game-extract/web-occlusion-outline-v07/hair-qa-complete/hair-outline-verification.json>)、[完整功能回归](<../../cyrene/export/game-extract/web-occlusion-outline-v07/browser-qa-complete/browser-verification.json>)、[镜头与触控回归](<../../cyrene/export/game-extract/web-occlusion-outline-v07/camera-qa-complete/camera-verification.json>)均 passed，shader/console/page/request 错误均0。表情、Wink、祈愿固定自然闭眼及恢复、暂停、镜头、移动布局保持原行为；触控验证是浏览器模拟，不冒称实体手机全覆盖。
- [原资产核验](<../../cyrene/export/game-extract/web-occlusion-outline-v07/asset-verification-final-20261023.json>)再次通过：原 GLB 和21张PNG的SHA-256保持不变。

真实浏览器局部对照，没有后期描线：

| 目标 | 关闭新增补线 | 开启新增补线 |
|---|---|---|
| 耳前短束 | [之前](<../../cyrene/export/game-extract/web-occlusion-outline-v07/occlusion-qa-normalized/15-standard-ear-close-front-off-earFrontShortRight.png>) | [现在](<../../cyrene/export/game-extract/web-occlusion-outline-v07/occlusion-qa-normalized/15-standard-ear-close-front-on-earFrontShortRight.png>) |
| 祈愿手和前臂压胸 | [之前](<../../cyrene/export/game-extract/web-occlusion-outline-v07/occlusion-qa-normalized/18-standard-prayer-close-off-detail.png>) | [现在](<../../cyrene/export/game-extract/web-occlusion-outline-v07/occlusion-qa-normalized/18-standard-prayer-close-on-detail.png>) |

## 边界

Body 源 TANGENT 数据确实存在，但当前 GLB 没有 TANGENT；本次没有把多子网格 Body 重新映射或重导。新 Body 壳仍是 normal 的 **Web 近似**，不能声称恢复游戏原描边方向、整个 Shader 或所有衣片的逐像素行为。Hair 则继续使用已验证源方向。

本次不改原模型、PNG、动作、表情和祈愿锁脸逻辑。真实浏览器多视角采样不等于所有动画时刻、任意视角或所有 GPU 都已经穷尽验证。新增4个辅助壳（两个Body、一个Hair跨部位、一个22三角形侧壁）有额外 draw-call 成本；暂停帧率不作为动画性能结论。`hairDetails`及其tuning只控制原Hair→Hair壳；新修补由`occlusionOutlines`统控，`sidewallRepair`可单独关闭局部宽度覆盖；`outlines`关闭全部轮廓。
