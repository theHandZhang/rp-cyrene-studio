> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 昔涟 · 全部角色风格的分级增强

> 本页是成年分级增强及其阶段验收。后续伙伴新增[秋日向光适配](COMPANION-SCREENSHOT.md#秋日向光适配)，但不复用本页的成人 surface-polish／扩散层；下文伙伴六风格与保护帧数描述当时范围。

刷新 **http://127.0.0.1:4175/**，在 **昔涟 → 角色风格** 查看。

本轮补齐 **暖桃柔光、月色微蓝、舞台侧光、经典明暗**。已完成的清透日光、落日暖光和秋日向光保持原效果；小昔涟、迷迷暂不套用成人材质规则。现在昔涟七种风格各有对应增强路径，不把它们统一变白或加上同一种雾。

**[四种风格修改前／后对比 HTML](<../../web-demo/test-results/all-styles-final-dpr2-v02/comparison.html>)** · [暖桃](<../../web-demo/test-results/all-styles-final-dpr2-v02/cyrene-warm-front.png>) · [月色](<../../web-demo/test-results/all-styles-final-dpr2-v02/cyrene-moonlight-front.png>) · [舞台](<../../web-demo/test-results/all-styles-final-dpr2-v02/cyrene-stage-front.png>) · [经典](<../../web-demo/test-results/all-styles-final-dpr2-v02/cyrene-classic-front.png>)

## 各风格处理

| 风格 | 当前处理 | 保留的特点 |
| --- | --- | --- |
| 暖桃柔光（默认） | 保色高光缓冲＋温和局部柔光 | 原粉紫头发、暖桃肤色和淡紫衣料配方；不是改成秋日的奶油白衣 |
| 清透日光 | 上一轮高光与略冷柔光，参数／输出不变 | 清透日光的既有色调与方向 |
| 落日暖光 | 上一轮高光与暖色柔光，参数／输出不变 | 金橘／粉色，不统一向白色提升 |
| 月色微蓝 | 适配较低亮度的曲线与来源阈值，柔光上限更低 | 冷色、低亮度与暗部氛围，不抬成白雾 |
| 舞台侧光 | 对身体／袖片按现有受光带限制来源与接收范围 | 方向感与暗面，深阴影不参与增强；头发仍遵守原平涂规则，不新增方向暗块 |
| 秋日向光 | 已接受的独立v2配方与白色柔光，保持不变 | 独立的浅粉／奶油／白衣配色、暖酒红眉睫与彩色墨线 |
| 经典明暗 | **只优化亮部，不增加表面柔光** | 原town配方、动态卡通明暗及分界位置，不抹平暗部 |

**暖桃仍为默认，但默认画面现在包含本轮增强。** 首次加载与恢复当前角色默认，在第一帧绘制前都通过同一个`applyCharacterStyle('warm')`事务初始化；不会出现“默认未增强、点一次卡片才增强”的状态。

新效果继续限定成人头发、中性衣料和核验过的肩臂区域。保留原色选择器与几何遮罩，不声称是精确语义分割。脸部、虹膜、泛红配方、眉睫墨色、描边宽度及原月桂发光不在这次重配范围内；表情、动作、镜头、场景与资产字节不改。

## 参数与实现

全部是Web呈现设置，不是恢复原游戏Shader参数。

| Profile | 高光拐点 | 扩散增益 | 最大提升系数 | 来源亮度区间 | 核采样步长 CSS px | 特殊规则 |
| --- | ---: | ---: | ---: | --- | ---: | --- |
| warm | .80 | .085 | .030 | .26–.68 | 3.0 | 参考配方 |
| daylight | .78 | .10 | .035 | .28–.72 | 2.8 | 保留上一轮 |
| sunset | .76 | .085 | .030 | .24–.64 | 3.2 | 保留上一轮 |
| moonlight | .66 | .055 | .012 | .18–.50 | 2.8 | 更低的柔光上限 |
| stage | .78 | .080 | .025 | .30–.76 | 2.4 | 受光带门控 |
| classic | .68 | **0** | **0** | 不参与实际合成 | 不使用 | 原生配方；无新增扩散pass |

- [surface-polish.js](<../../web-demo/src/rendering/surface-polish.js>)仍使用**受光之后、所有RGB通道共用同一比例**的高光缓冲。日光／落日原参数和计算保持。
- 舞台的增强遮罩乘以`smoothstep(.25,.85,lightingBand)`：受光带≤.25时为0，中间连续过渡，≥.85时全量；不是改变原明暗带或光照柔和度。对高光处理、扩散来源及接收遮罩同时生效。其他profile直接返回原遮罩，不新添角度依赖。
- Classic仅在`referenceLighting:false`时启用自己的高光profile。此时`frontlitReference`／`screenshotReference`是无效的旧请求标志，不影响原生配方。其他五个通用profile仍要求两个参考主开关开启且没有实际秋日请求。
- 经典的肩臂选择使用已核验的独立可用标记，不借用参考配方开关，因此不会为了处理亮部错误打开暖桃材质。共享Effect图集的其他部位不因此参与。
- Classic无论`emission`开／关都不启用新增柔光；原月桂仍独立。它只使用原合成程序，不多绘制来源／模糊pass，也不读取此前风格遗留的柔光纹理。首次加载默认暖桃可能已分配的目标会保留缓存，不能把`allocated:true`误认作经典正在扩散。
- 有柔光的风格共用已有的三个惰性目标，不为每种风格再开一套；均保留CSS像素半径、遮挡、覆盖率、异常还原与释放。默认暖桃新增的开销与已接入的日光／落日同类，节能模式仍降低分辨率及MSAA预算，不承诺跨设备帧率。

这是原材质上的局部呈现增强，**没有新增完整镜面高光、真实投影、场景雾、景深或全屏模糊**。

## API与切换

```js
const viewer = window.__CYRENE_DEMO__.viewer;
viewer.setStylePreset('moonlight');
viewer.getDebugState().surfacePolish; // profile:'moonlight', available:true, enabled:true, ...
viewer.getDebugState().surfaceDiffusionPipeline; // enabled:true, mode:'light-tinted', ...

viewer.setStylePreset('classic');
viewer.getDebugState().surfacePolish.enabled; // true：仅亮部处理
viewer.getDebugState().surfaceDiffusionPipeline.enabled; // false

viewer.setSurfacePolish('off'); // 同光照／姿态回看该通用风格增强前，UI显示自定义
viewer.setStylePreset('warm');  // 恢复新版默认暖桃，而不是关闭全部增强
```

`setSurfacePolish`现接受`off/warm/daylight/sunset/moonlight/stage/classic`，仍仅限昔涟，仍不接受`frontlit`（秋日有自己的既有配方入口）。低层方法只选择增强profile，不自动切换原生／参考配方；正常使用应点击卡片或调用`setStylePreset`。

所有非秋日成人卡片都要求profile匹配，包含`classic`：关闭增强后不误报仍选中升级卡片。进入秋日会将通用profile置为off；离开秋日则选择相应profile。风格事务的配方、增强与完整光照失败时一起回滚。原全布尔`setRenderFeatures`与RP JSON未扩展。

原始`installAvatarMaterials`及旧低层适配器继续默认opt-out；当前独立角色加载器只在成人增强可用时通过正式风格事务应用新版默认。自定义成人actor适配器需要`setSurfacePolish`才能应用六张通用升级卡片，缺失时拒绝，不静默漏掉效果；伙伴仍使用原六风格。

## 本轮验证

- **507/507单测、生产构建通过**，保留已有500KB包体提示。新增经典的配方门控／禁用扩散、舞台受光遮罩、全部profile选择与回滚检查。
- 修改生产代码前保存了[DPR1基线](<../../web-demo/test-results/all-styles-before-dpr1-v01/surface-polish-verification.json>)与[DPR2基线](<../../web-demo/test-results/all-styles-before-dpr2-v01/surface-polish-verification.json>)，成人七风格均为八视角，伙伴原六风格各三视角。
- [DPR1专项](<../../web-demo/test-results/all-styles-final-dpr1-v03/surface-polish-verification.json>)／[DPR2专项](<../../web-demo/test-results/all-styles-final-dpr2-v02/surface-polish-verification.json>)各**154项画面对照＋6组实际生产GLSL曲线／受光遮罩检查**通过。每个DPR的日光／落日／秋日24帧及伙伴36帧，共**60帧逐字节相同**；四种新增增强关闭后各自同姿态回到改前画面。所有检查alpha相同。
- 新增四风格各检查八视角。经典背面本来没有足够亮的区域，作为保护视角检查（RGB最大差1/255），不为了让每张图“看起来变了”而提亮暗部。其余新增视角验证有效变化；变化面积按CSS像素归一化，避免DPR1比DPR2要求四倍的显示面积。
- GPU渐变条验证六份高光曲线单调、保色与低亮度恒等，以及舞台深暗区遮罩为0、其他profile没有新增受光门控。独立柔光开关的最大RGB变化：暖桃23、月色7、舞台12、经典0（8-bit）；这是柔光单项，不是整套曲线修改的最大值。遮罩外RGB差≤1/255、alpha不变。
- 初始暖桃的profile、光照、姿态与卡片完全一致。冷启动首次重绘在头饰／月桂附近有少量绿色通道1/255差异：DPR2为8个像素，DPR1为3个（含1个亮花饰不透明像素）。**没有任何API修改的重绘也复现该差异**；稳定重绘再选择暖桃卡片的RGBA逐字节相同。没有把首帧宣称为位级一致。
- [DPR1 UI](<../../web-demo/test-results/all-styles-ui-dpr1-v01/character-style-verification.json>)／[DPR2 UI](<../../web-demo/test-results/all-styles-ui-dpr2-v01/character-style-verification.json>)各**14组／60项像素检查**，包含所有通用profile的独立记忆、自定义状态、非法请求、默认重置与真实上下文恢复，秋日原恢复也保留；320／390px布局通过。
- [暖桃](<../../web-demo/test-results/all-styles-render-warm-v01/render-verification.json>)、[月色](<../../web-demo/test-results/all-styles-render-moonlight-v01/render-verification.json>)、[舞台](<../../web-demo/test-results/all-styles-render-stage-v01/render-verification.json>)、[经典](<../../web-demo/test-results/all-styles-render-classic-v01/render-verification.json>)各5组渲染专项通过，含闭眼、祈愿、透发、侧背面与两种画质；经典仍通过“发光只影响月桂”的旧断言。
- 四风格各通过真实16网格场景检查：[暖桃](<../../web-demo/test-results/all-styles-scene-v01/warm-scene-verification.json>)／[月色](<../../web-demo/test-results/all-styles-scene-v01/moonlight-scene-verification.json>)／[舞台](<../../web-demo/test-results/all-styles-scene-v01/stage-scene-verification.json>)／[经典](<../../web-demo/test-results/all-styles-scene-v01/classic-scene-verification.json>)。两轮场景开关后RGBA及GPU资源计数精确恢复，活动动作及画质切换正常。
- [秋日专项回归](<../../web-demo/test-results/all-styles-frontlit-regression-v01/frontlit-verification.json>)、[原明暗过渡专项](<../../web-demo/test-results/all-styles-transitions-v01/style-transition-verification.json>)通过。早期历史基线中成人六风格已属预期升级；本轮保护的是当前已接受三风格及伙伴，以上60帧独立比较没有放宽。
- [资产哈希](<../../web-demo/test-results/all-styles-assets-v01.json>)确认原GLB与21PNG保持；模型、贴图、原动作未改。

保留早期失败产物：首次默认精确零差断言、把经典暗背面误当必须变化、以及未按DPR归一化面积的断言。最终使用上述明确的契约，未通过改亮夜色／暗部来迎合旧阈值。验收仅为本机Chrome／WebGL，不代表实体手机或所有GPU。

本轮源码、测试与文档已按用户要求本地提交，未push；截图、参考图、RGBA及报告只留本机忽略目录，原`outputs/`未动。

## 复跑

从`web-demo`运行，4175服务已启动，输出目录必须全新：

```bash
npm test
npm run build
npm run test:surface-polish -- --dpr 2 --baseline test-results/all-styles-before-dpr2-v01 --out test-results/NEW_ALL_STYLES_DPR2
npm run test:surface-polish -- --dpr 1 --baseline test-results/all-styles-before-dpr1-v01 --out test-results/NEW_ALL_STYLES_DPR1
npm run test:character-style -- --dpr 2 --out test-results/NEW_ALL_STYLES_UI
npm run test:rendering -- --url "http://127.0.0.1:4175/?sceneManifestUrl=" --style classic --out test-results/NEW_CLASSIC_RENDER
```

`test:surface-polish`默认本轮目标为`warm,moonlight,stage,classic`；可用`--targets`明确指定，必须与基线记录范围一致。`--record`只用于下一轮改动**之前**保存真实基线。旧日光／落日首次验收说明保留在[SURFACE-POLISH.md](<../archive/web-demo/SURFACE-POLISH.md>)。
