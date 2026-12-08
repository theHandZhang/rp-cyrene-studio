> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 昔涟 · 秋日向光（三张实机参考）

> 后续范围更新：小昔涟与迷迷已可选择同名 `frontlit`，采用[独立伙伴适配](COMPANION-SCREENSHOT.md#秋日向光适配)。伙伴接入时未修改成年配方；本次成年 v3 与伙伴保留的 v2 共享基础函数分离。下列旧记录中的“伙伴不支持”仅指当时，不作为当前 API 限制。

> 六种通用风格的独立增强见[全部风格质量](<ALL-STYLE-QUALITY.md>)；此前日光／落日记录见[SURFACE-POLISH.md](<../archive/web-demo/SURFACE-POLISH.md>)。v3材质修订只针对成年秋日；后续默认策略已将三位默认统一为秋日向光。下方旧阶段中的“暖桃默认保持”描述保留当时范围。

<a id="v3-material-depth"></a>

## 当前：v3 实机对照后的局部材质修订

**[游戏实机 × 当前实时画面](http://127.0.0.1:4175/compare.html?framing=face)** · **[同镜头 v2／v3 对照](../../web-demo/test-results/frontlit-v3-final-dpr2-v02/comparison.html)**。

按镜头 → 脸部 → 头发 → 饰物 → 环境色的顺序调整。对比页正面保持，斜侧／侧面增加小俯角与水平偏移，侧面从−1.45改为−1.20 rad。只改对比页取景；不借镜头修改模型比例，实机的姿态／表情仍不相同。

### 脸部：使用现有数据，不伪称恢复原 Shader

- 原 `FaceMap.A` 的属性声明是 distance field；本机检查还在 `B` 中看到鼻部细线。**B的局部形状是观测，使用它的方程是Web策略**，不能当成已恢复的原程序语义。
- 保留脸颊／额头的恒定奶油填充，只在核验过的脸皮岛及小鼻部UV窗口内读取A/B；A的低值区映射为浅桃鼻部层次，B映射为低强度细线。头部骨骼空间的光向控制左右与可见强度，不从脸部网格法线制造硬鼻影。
- 两个独立嘴线岛调整为浅桃墨色，保留高亮变化；不修改口腔、牙齿、舌头、虹膜、眉睫几何或原表情。原眉睫暖墨仍沿用v2。
- 原 `FaceMap` 已在37文件运行图内；现在增加其运行时线性采样，不新增／重写PNG。UV沿用GLTF的`flipY=false`和原ST转换；没有重绘贴图、全屏滤镜或新的脸部渲染pass。

### 几何所有权与失败保护

新增 [cyrene-frontlit-details.js](../../web-demo/src/rendering/cyrene-frontlit-details.js)，按原始索引连通分量、骨骼所有权和UV范围筛选，并验证实际模型SHA、材质、维度、POSITION／UV／索引指纹和**完整结果属性指纹**。只附加运行时`avatarFrontlitDetail`标记，不改原属性、索引、skin或morph。

| 区域 | 核验结果 | 限定范围 |
|---|---|---|
| 脸皮 | 1110顶点／1818三角形 | Face主皮肤岛；片元只处理鼻部窗口 |
| 嘴线 | 92顶点／88三角形 | 两个原唇线岛，排除口腔／牙齿 |
| 头／颈花朵 | 1466顶点／1662三角形 | Body_S中的指定花朵，不把共享atlas中的宝石、鞋／肘／腰花一起改色 |
| 网纹白色头饰 | 142顶点／160三角形 | Effect_D中的7个Head_M组件，不扩到彩色羽饰、肩片或背后飘带 |

任一校验不符时该局部修订关闭并报告原因，其他基础配色不伪装成已核验局部。诊断：`viewer.getDebugState().frontlitReference.details`，含`kind/status/vertices/triangles/maskSha256`。此数组报告资源资格；实际着色仍受`frontlitReference/referenceLighting/screenshotReference`三重门控。

### 头发、饰物与环境色

- 成人使用独立`cyreneFrontlitRefinementGLSL`：在原浅粉配方上恢复玫粉暗面，并让**贴图已有亮带**获得有限的光向／视向强度响应。不画屏幕空间横条，不宣称实现原各向异性高光。
- 白色头饰调整为暖珍珠色并保留网纹；头／颈花朵只减轻接近黑色的纹理接缝，保留蓝紫边缘。首轮白区过亮的候选截图保留，最终已回调而非裁剪到纯白。
- 头发、身体肤色及中性衣料在现有表面内部得到低强度暖色边缘补光。这是固定配方的环境填充近似，不是读取秋景的IBL，也不是全屏加黄／雾或新的发光材质。脸／虹膜和饱和彩色装饰不参与该补光。
- 月桂发光、原表面扩散pass及其接收规则、描边宽度、stencil、透明覆盖保持。没有新增pass；原`emission`仍只控制光学层，不控制这些材质内修订。
- 伙伴只引用保留的v2基础函数；`COMPANION_FRONTLIT_LOOK.sourceLook`明确指向`sharedPaletteId`，不因成人v3 ID升级而误报为采用了新局部效果。

### 本轮验证与复跑

v3材质接入当时的验收计数和完整报告见[原状态归档](../archive/web-demo/STATE-BEFORE-WEB-ORGANIZATION.md#材质基线昔涟秋日向光-v3)。真实GPU验证包含三类遮罩实际就绪、鼻部局部开关、受保护脸颊／虹膜／宝石、双DPR其他风格位级基线、八视角、开口／闭眼微笑与祈愿、泛红、画质及主开关往返。光学旧专项继续检查接收范围与前景遮挡；对比页及生产包检查上下文恢复与移动宽度。

新专项在修改前记录基线，修改后对照（从`web-demo`运行，输出必须是新目录）：

```bash
node scripts/specialized/verify-frontlit-refinement.mjs --record --dpr 2 --out test-results/NEW_BEFORE
# 完成材质修改后：
node scripts/specialized/verify-frontlit-refinement.mjs --baseline test-results/NEW_BEFORE --dpr 2 --out test-results/NEW_AFTER
# DPR1独立记录／对照；通用光学兼容性另外检查：
node scripts/specialized/verify-cyrene-frontlit.mjs --dpr 2 --out test-results/NEW_OPTICS
```

新专项允许成人秋日RGB改变，但alpha、月桂pass和其他风格受保护；允许的1/255编译舍入上限与实际值都记录。本轮受保护120帧实测最大差0。旧`verify-cyrene-frontlit --previous`里的“v2不改脸／肩”语义不拿来冒充v3验收，v3使用独立基线专项。

## v2 柔光与材质层次修订（此前）

刷新 **http://127.0.0.1:4175/**，选择 **昔涟 → 角色风格 → 秋日向光**。仍是可选风格，不替换暖桃默认；另外两位角色保持。原六种成人风格在本节v2修订时未动，后续日光／落日的单独试用见上方链接。

**[实机／修改前／修改后对比](<../../web-demo/test-results/frontlit-soft-final-dpr2-v02/comparison.html>)**：包含眼距近似对齐的脸部局部、三张原图、八视角前后对照及柔光层单独开关。图片为实际 WebGL 输出，未修改 PNG；局部仅网页缩放／裁切，不代表相同的实机镜头或表情。

### 本轮修改

- **亮部不再直接压成纯白**：只对头发和中性衣料使用线性空间高光缓冲曲线（`.94`以上平滑趋近1），保留纹理变化；脸、身体肤色、虹膜和泛红配方不动。
- **浅粉发与灰紫衣料层次**：轻调浅粉发的绿／蓝比例；加回白衣侧面／下沿的灰紫阴影与宽过渡，不通过降低整张画面曝光实现。
- **彩色暗线融合**：仅在新风格内轻调已核验成人角色的外轮廓、内部／遮挡线墨色，所有辅助描边共用开关；线宽、挤出、深度和 stencil 不改。
- **暖酒红眉睫**：沿用透发功能核验过的52个眉毛、374个上睫毛／眼角三角形，建立只读用途的运行时顶点标记。只调整这些岛的暗墨色；不把整个脸部贴图或虹膜抬灰。基础脸与透发覆盖使用同一配方，表情／眨眼／祈愿形状不变。
- **独立的低强度亮部扩散**：[frontlit-diffusion.js](<../../web-demo/src/rendering/frontlit-diffusion.js>) 将头发、原中性衣料选择器和核验过的肩臂区域写入专用来源／接收遮罩；皮肤、虹膜、月桂、彩色饰物与环境不参与。线性光低频扩散仅向已有表面的剩余亮度空间提升，最大系数`.045`；不是全屏加白、模糊原画或新增自发光衣服。
- **原月桂仍独立**：原 emission pass、光圈半径和强度保持。现有`emission`总开关在秋日向光下同时控制月桂与新增表面柔光；其他风格仍只有原发光行为。

### 管线与 API

`frontlitReference`仍默认false，并受`referenceLighting`、`screenshotReference`共同门控。`setStylePreset('frontlit')`保持原主光与柔和度；切走／恢复默认后不残留新墨色或柔光。没有新UI开关、RP字段或依赖。

```js
const viewer = window.__CYRENE_DEMO__.viewer;
viewer.setStylePreset('frontlit');
viewer.getDebugState().frontlitReference.id; // cyrene-autumn-frontlit-v2-soft-light
viewer.getDebugState().surfaceDiffusion;     // actor实际资格与冻结配方
viewer.getDebugState().surfaceDiffusionPipeline; // enabled/allocated/遮罩与模糊目标尺寸
viewer.setRenderFeatures({ emission: false }); // 同时关月桂和新增柔光，不取消材质／暗线修订
viewer.setRenderFeatures({ emission: true });
viewer.setStylePreset('warm');              // 恢复旧默认
```

管线首次实际使用时才分配三个额外目标：全分辨率MSAA来源／接收遮罩、两个半分辨率低频目标；额外一遍场景绘制及两遍分离模糊。未进入新风格时不分配，不为旧风格额外绘制；首次使用后缓存复用，销毁时释放。旧合成Shader保留为独立程序，不让旧风格采样残留目标。CSS像素半径、节能切换、上下文恢复和异常状态还原均有验证。环境及伙伴在该pass保持黑色深度遮挡，包括伙伴自身发光开启的情况。

### 本轮验证与边界

- **490/490 单测、生产构建通过**；保留已有500KB包体提示。
- [DPR2 GPU 148项](<../../web-demo/test-results/frontlit-soft-final-dpr2-v02/frontlit-verification.json>)、[DPR1 GPU 40项](<../../web-demo/test-results/frontlit-soft-final-dpr1-v02/frontlit-verification.json>)通过。DPR2对本次改前基线的三角色×原六风格×三角度 **54帧逐字节相同**；与更早首次加入frontlit之前的基线比较仍保留≤1/255口径。DPR1没有此次54帧完整改前基线，不混称双DPR全面位级回归。
- 八视角的新旧修订覆盖率不变；原月桂发光pass逐字节相同。默认与开关往返、骨骼／morph／UV／暂停时间保持。脸、肩及双虹膜小块取样与v1相同；DPR2浅粉发`[251,216,226]`、白衣亮面`[251,252,252]`，仅为对应小块而非整材质的统一色。
- 新柔光独立A/B：DPR1／2接收遮罩之外最大RGB差≤1/255（合成程序舍入），alpha完全相同；不取景深模糊原画。亮前景真实深度遮挡、亮背景排除、泛红不改变柔光来源／接收遮罩及往返检查通过。
- [DPR2界面](<../../web-demo/test-results/frontlit-soft-ui-dpr2-v02/character-style-verification.json>)／[DPR1界面](<../../web-demo/test-results/frontlit-soft-ui-dpr1-v02/character-style-verification.json>)各8组、42项像素检查，覆盖真实点击、活动角色柔光分发、独立记忆、恢复默认、单帧应用、上下文丢失恢复和320／390px面板。原生截图／无图像后期。
- [秋日向光渲染专项](<../../web-demo/test-results/frontlit-soft-rendering-v01/render-verification.json>)5组通过：闭眼、祈愿、侧背面透发抑制、开关、标准／节能与移动布局。旧风格的“仅月桂辉光”断言没有放宽；只对新风格明确验证总开关也控制衣料表面柔光。
- [真实场景专项](<../../web-demo/test-results/frontlit-soft-scene-v01/scene-verification.json>)加载原16绘制网格，覆盖透视全身、画质切换与活动动作；两轮场景开关后角色RGBA、GPU资源计数精确恢复。未重建参考图中的秋树、水面、空气透视或天气。
- [资产哈希](<../../web-demo/test-results/frontlit-soft-assets-v01.json>)确认原GLB与21PNG保持。模型、贴图、原动作未改；运行时辅助标记不写回资产。

这是截图指导的Web柔光近似，不是恢复原游戏Shader、高光／边缘光方程、脸部SDF或场景雾。没有跨设备性能保证，也没有把本机浏览器模拟当实体手机认证。本轮源码、测试与文档已按用户要求本地提交，未push；原`outputs/`未动，截图与参考图只留本机忽略目录。

从`web-demo`复跑（4175运行中，输出目录必须全新）：

```bash
npm test
npm run build
npm run test:cyrene-frontlit -- --dpr 2 --baseline test-results/frontlit-before-dpr2-v01 --previous test-results/frontlit-soft-before-dpr2-v01 --reference-dir test-results/frontlit-final-dpr2-v01 --out test-results/NEW_SOFT_DPR2
npm run test:cyrene-frontlit -- --dpr 1 --previous test-results/frontlit-final-dpr1-v01 --reference-dir test-results/frontlit-final-dpr2-v01 --out test-results/NEW_SOFT_DPR1
npm run test:character-style -- --dpr 2 --out test-results/NEW_SOFT_UI
npm run test:rendering -- --url "http://127.0.0.1:4175/?sceneManifestUrl=" --style frontlit --out test-results/NEW_SOFT_RENDER
```

## v1 初次实现与验收（历史记录）

以下保留首次新增预设时的参数、输出与提交记录；其中“不改描边／眉睫颜色”的范围已由上方v2修订取代，原月桂Bloom仍保持。

刷新 **http://127.0.0.1:4175/**，选择 **昔涟 → 角色风格 → 秋日向光**。

这是新增的可选预设 `frontlit`，**没有替换暖桃柔光默认值**。选择其他风格或“恢复默认”会退出新配方；刷新仍回到暖桃。小昔涟、迷迷继续只有原六种风格，不显示或接受昔涟专用的新预设。

- [三张原图与八视角新旧对照](<../../web-demo/test-results/frontlit-final-dpr2-v01/comparison.html>)
- [实际界面](<../../web-demo/test-results/frontlit-ui-dpr2-v02/desktop.png>) · [预设面板](<../../web-demo/test-results/frontlit-ui-dpr2-v02/panel.png>)
- [正面](<../../web-demo/test-results/frontlit-final-dpr2-v01/frontlit-front.png>) · [斜侧](<../../web-demo/test-results/frontlit-final-dpr2-v01/frontlit-left.png>) · [侧面](<../../web-demo/test-results/frontlit-final-dpr2-v01/frontlit-profile.png>)

## 参考与目标

用户提供 `StarRail_Image_1793631819.png`、`StarRail_Image_1793631836.png`、`StarRail_Image_1793631860.png`：同类秋景环境下，面向光源的正面、斜侧面和侧面角色实机画面。

这里复现的是**该受光条件下的角色材质风格**，不是把整屏染黄，也不是重建截图的秋树、水面和场景。参考与当前待机的姿态、表情、镜头和背景不同，不能用整张截图差异宣称游戏还原百分比。

| 部位 | 实现 |
| --- | --- |
| 头发 | 浅粉亮面、玫粉侧后暗面；保留原贴图的发束、亮带和白／蓝细节。使用世界空间光向和宽过渡，不重用旧 LightMap 阈值与 Ramp 的深暗发块 |
| 脸部 | 明亮奶油暖色，恒定柔光；不从脸部网格法线制造鼻梁／脸颊硬阴影。分类读取泛红前的源像素，原眼睛、眉睫、唇线和手动泛红通道继续保留 |
| 身体皮肤 | 暖奶油亮面、低反差暖桃暗部，与脸部亮度／色温对齐 |
| 白衣与袖片 | 近白亮面、淡灰紫阴影，减少旧 Ramp 的双重压暗。袖片复用已核验的肩臂几何遮罩，不把整个 Effect 贴图染白 |
| 彩色装饰 | 未命中肤色／中性衣料选择器的像素沿用既有参考路径，接受预设光照；没有用全屏去饱和抹掉金饰与宝石颜色 |
| 描边、透眉睫、发光 | 不修改其颜色、线宽、几何、深度／模板规则或 Bloom 参数 |

新预设的主光为世界空间 **方位 −12°、仰角 25°**，白色、强度 1、相对暗部倍率 1、柔和度 1.8。暖色来自分材质校准，而非加黄全局光。旋转相机不会把灯绑到镜头；底层 `setLighting` 仍可改变光向／颜色／强度，之后界面诚实显示“自定义”。

本机 DPR2 正面小块取样（最终 8-bit sRGB 中位数，坐标见报告）为：脸 `[255,241,231]`、肩 `[254,240,230]`、浅粉发 `[253,210,223]`、白衣亮面 `[253,253,255]`。这些是画面校准检查，不是原 Shader 参数、整个材质的统一色或逐像素匹配承诺。

## 实现与 API

- [cyrene-frontlit-look.js](<../../web-demo/src/rendering/cyrene-frontlit-look.js>)：独立冻结的线性 RGB 配方与 GLSL，未改旧暖桃／伙伴配方。
- [avatar-materials.js](<../../web-demo/src/rendering/avatar-materials.js>)：新增默认 `false` 的 `frontlitReference` 特性与 `uFrontlitReference`。仅精确成人材质角色、以及已验证的肩臂衣料启用；不改采样、覆盖率、发光通道和辅助描边材质。
- [character-style.js](<../../web-demo/src/rendering/character-style.js>)：成人专用预设、实际状态匹配、旧预设自动清除新标志、失败时还原配方与光照。
- [character-style-panel.js](<../../web-demo/src/ui/character-style-panel.js>)：成人七张／伙伴六张卡片，隐藏卡片不进入方向键导航。不会周期性重建已聚焦按钮。

```js
const demo = window.__CYRENE_DEMO__;
demo.setStylePreset('frontlit'); // 带 UI 更新；先选择昔涟并等资源就绪
const viewer = demo.viewer;
viewer.setStylePreset('warm');   // 恢复此前默认配方与精确原光向
viewer.setStylePreset('frontlit');
console.log(viewer.getDebugState().frontlitReference);
// { id:'cyrene-autumn-frontlit-v1', enabled:true, referenceImages:[...], ... }

// 只切换新材质配方、保留当前光照，供受控 A/B：
viewer.setRenderFeatures({ frontlitReference: false });
```

新标志还受 `referenceLighting` 和 `screenshotReference` 两个既有主开关约束；任一关闭，新配方完全不参与。启用新配方时 `screenshotReference.enabled` 为 false，避免把旧暖桃配方误报成实际输出；其请求开关仍保持 true。伙伴拒绝 `setStylePreset('frontlit')` 和新特性 patch，不会控制后台昔涟。

设置仅保留在本页角色会话；表情、动作、泛红、暂停、镜头、环境和其他渲染特性不随风格改变。没有新增 RP JSON 字段、依赖或资源包。

## 验证

- **482/482 单测、生产构建通过**；保留既有 500KB 包体警告。
- [DPR2 GPU 专项](<../../web-demo/test-results/frontlit-final-dpr2-v01/frontlit-verification.json>) **77项**，包括三角色原六预设正／左／右共54帧真实改前基线比较；成年18帧最大RGB差 **1/255**，两位伙伴36帧逐字节相同，alpha全部相同。不能把成年结果称为位级不变。
- 新预设检查正面、双侧、近侧面、背面、俯视、全身、透视共八视角；同姿态切换的骨骼／morph／UV绑定／时间／覆盖率不变。新旧风格发光 pass 逐字节相同，恢复暖桃与新配方往返逐字节相同。光向反转可改变头发受光，但脸部填充取样不变。
- [DPR1 GPU](<../../web-demo/test-results/frontlit-final-dpr1-v01/frontlit-verification.json>) **23项**；同样覆盖新预设八视角与恢复，但该DPR没有本轮改前基线。
- [DPR2界面](<../../web-demo/test-results/frontlit-ui-dpr2-v02/character-style-verification.json>)／[DPR1界面](<../../web-demo/test-results/frontlit-ui-dpr1-v02/character-style-verification.json>)各 **8组交互、42项像素检查**：实际点击、每次预设仅一帧完整应用、独立记忆、默认恢复、键盘、320／390px布局、无效输入及真实上下文恢复；额外验证秋日向光处于活动状态时的 context-loss／恢复。
- 原[光照78项](<../../web-demo/test-results/frontlit-lighting-v01/lighting-verification.json>)、[袖片29项](<../../web-demo/test-results/frontlit-sleeves-v01/sleeve-verification.json>)、[暖桃泛红362项](<../../web-demo/test-results/frontlit-blush-v01/blush-strength-verification.json>)通过。袖片／泛红脚本仍针对各自既有暖桃语义，不冒称新配方专属验收。
- [新预设渲染5组](<../../web-demo/test-results/frontlit-rendering-portrait-v02/render-verification.json>)通过，包含透眉睫／描边／选择性发光开关、闭眼与祈愿、背面透发抑制、标准／节能切换和移动布局。
- [资产哈希](<../../web-demo/test-results/frontlit-assets-v01.json>)确认原 GLB 与21 PNG保持；没有修改模型、贴图或动画文件。

保留的早期失败：`frontlit-study-dpr2-v01`、`frontlit-study-baseline-v03` 的旧画面零差断言发现至多1/255的GPU舍入差，首帧只有8个G通道样本；最终报告明确使用1/255上限并记录实测值。`frontlit-rendering-v01` 直接使用默认特写，触发旧脚本“画面下40%必是衣服”的错误分区假设；改用该旧专项标定的半身入口 `?sceneManifestUrl=`，未放宽原断言，且在新预设启用时全部通过。当前默认特写由新专项及真实界面测试覆盖。

从 `web-demo` 复跑（沿用已运行的4175服务，目录须全新）：

```bash
npm test
npm run build
npm run test:cyrene-frontlit -- --dpr 2 --baseline test-results/frontlit-before-dpr2-v01 --out test-results/NEW_FRONTLIT_DPR2
npm run test:cyrene-frontlit -- --dpr 1 --out test-results/NEW_FRONTLIT_DPR1
npm run test:character-style -- --dpr 2 --out test-results/NEW_FRONTLIT_UI
npm run test:rendering -- --url "http://127.0.0.1:4175/?sceneManifestUrl=" --style frontlit --out test-results/NEW_FRONTLIT_RENDER
```

可附加 `--reference-dir C:/Users/thehand/Pictures` 将三张原图复制进新的本机验收页；不向项目资源包写入参考图。截图、RGBA与报告留在被忽略的 `test-results/`，原先的 `outputs/` 未动。

这是基于三图的**实时材质近似**，不是原游戏完整 Shader、脸部 SDF、投射阴影或环境后处理的恢复，也不保证任意场景／设备逐像素一致。未改3080、未重启或替换4175。本轮源码、测试与文档已按用户要求本地提交，未推送；模型、参考图、验收产物及原有 `outputs/` 不包含在提交中。
