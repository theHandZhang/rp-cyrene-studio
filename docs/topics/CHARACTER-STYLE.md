> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 角色风格 · 配色与光照预设

## 当前：三角色默认秋日向光

昔涟、小昔涟、迷迷的默认ID均为`frontlit`。首次打开、刷新页面、「配色与光照 → 恢复默认」和「恢复当前角色默认」都应用秋日向光；切换已缓存角色保留其手动选择。默认在actor首次激活前统一初始化，不靠UI卡片标签冒充实际材质。此次默认切换不修改任何预设的配色／光照参数。

## 昔涟全部风格分别增强

已补齐**暖桃、月色、舞台、经典**，昔涟七种风格各有对应增强。暖桃温和柔光、月色低强度、舞台按受光侧门控，经典只处理亮部而不扩散；各自原配色与光照参数保留。小昔涟与迷迷现也有独立「秋日向光」适配，其余六风格保持，不套成人分级增强或光学规则。

[本轮前后对比](<../../web-demo/test-results/all-styles-final-dpr2-v02/comparison.html>) · [完整实现、API与验收](<ALL-STYLE-QUALITY.md>) · [前次日光／落日记录](<../archive/web-demo/SURFACE-POLISH.md>)。**暖桃增强配方继续保留为可选风格；当前三位默认均为秋日向光**，首次打开、选中秋日卡片和恢复默认一致。`viewer.setSurfacePolish('off')`可在同光照下查看六种通用风格的旧效果，UI显示自定义；重新选卡片恢复对应增强。现有`emission`开关只控制光效，不关闭材质高光缓冲。仅本页、当前角色保留。

## 三角色「秋日向光」

`frontlit` 已对三位开放并设为共同默认，**均为七张卡片**。成年使用三张面向光源实机图的浅粉发／奶油皮肤／近白衣料配方及v3局部修订；两位伙伴使用[各自材质适配](COMPANION-SCREENSHOT.md#秋日向光适配)，迷迷保留毛色，不套成人皮肤函数。选择其他预设清除秋日请求，恢复默认则重新启用；仅本页会话保留。

以下柔光、彩色墨线与月桂说明仅适用于成年；伙伴不新增发光或表面扩散 pass。

[完整实现／限制与本轮验证](<CYRENE-FRONTLIT.md>) · [实机与修改前后八视角对照](<../../web-demo/test-results/frontlit-soft-final-dpr2-v02/comparison.html>) · [改名前的面板](<../../web-demo/test-results/all-styles-ui-dpr2-v01/panel.png>)。v2补充平滑高光过渡、灰紫衣料层次、彩色暗线／核验眉睫墨色和低强度表面亮部扩散；后续v3又加入鼻部、嘴线、饰物和表面内补光修订，详见[当前实现](CYRENE-FRONTLIT.md#v3-material-depth)。虹膜、线宽与原月桂辉光保持，仍不是全屏雾或原游戏Shader复刻。头发响应光向，脸颊维持恒定柔光；其他风格使用各自的通用增强，不套用秋日专属配方。

新增柔光跟随现有`emission`总开关，只在昔涟的`frontlitReference`与两个参考主开关同时启用时生效。风格切换不修改用户的`emission`／描边开关值；关闭发光时仍可使用这版材质和暗线修订。

此前将原「实机参考色调」勾选框和「角色光照」滑块归并为右侧的「角色风格」面板。现面板标题和快捷入口均为 **「配色与光照」**，七种预设内容不变。预设同时调整配色、亮暗与受光氛围，不是整张画面的滤镜。

刷新 **http://127.0.0.1:4175/** 即可使用；三位角色共用面板，各自保留选择。

- [改名前的桌面界面](<../../web-demo/test-results/all-styles-ui-dpr1-v01/desktop.png>)／[面板近景](<../../web-demo/test-results/all-styles-ui-dpr1-v01/panel.png>)
- [历史明暗过渡前后对照](<../../web-demo/test-results/style-transition-final-dpr2/comparison.html>)／[三位角色风格对照](<../../web-demo/test-results/all-styles-ui-dpr2-v01/comparison.html>)
- [改名前的 320px 宽度界面](<../../web-demo/test-results/all-styles-ui-dpr1-v01/mobile-320.png>)

## 原六种预设（继续保留）

| ID | 名称 | 作用 |
| --- | --- | --- |
| `warm` | 暖桃柔光 | 保留原暖桃v2／袖片配色与默认光照；昔涟补充温和增强，两位伙伴维持原效果 |
| `daylight` | 清透日光 | 略提亮、浅冷日光、提高暗部补光与柔和度 |
| `sunset` | 落日暖光 | 金橘暖色光，较低侧向入射，营造傍晚氛围 |
| `moonlight` | 月色微蓝 | 保留较低主光、冷蓝紫色温，使用更低上限的局部柔光 |
| `stage` | 舞台侧光 | 保留紫调侧光与衣料反差，新增效果按身体受光侧门控 |
| `classic` | 经典明暗 | 保留原town配方、原光向与动态明暗；只改善亮部，不新增表面柔光 |

前五种仍使用现有参考配方，后四种叠加原预设光照；昔涟六种通用风格各自选择增强profile，经典仍关闭参考配方。**恢复默认返回秋日向光**，不是关闭所有增强或选择暖桃。色带是氛围提示，不是模型缩略图或游戏取样。

头发／毛发在前五种中继续遵守无动态暗部的既有规则，只响应强度与颜色；衣料体现方向与明暗变化。「舞台侧光」不会凭空生成头发投影或 shadow map。场景、独立发光源及 Bloom 参数不改，光色可正常影响原本受光的角色部位。

## 成年昔涟：脸颈接缝的局部过渡

下颌皮肤和颈顶原贴图在接缝处的底色一致，但脸用恒定补光，身体按光向计算明暗。从侧下方看，原本衔接的两块皮肤会出现一条斜的色界。现在七种风格都在成年昔涟 `Body_S` 的裸颈上处理这条缝：接缝处使用当前风格的脸部补光，沿颈面在约 0.018 个模型单位（约身高的 1%）内平滑过渡回原有的身体光照。下巴外缘的细描边保留。

[颈部权重](../../web-demo/src/rendering/cyrene-neck-blend.js)绑定已核验的模型和网格，在原始蒙皮上随动作移动；不改贴图、法线或骨骼，不调整肩胸、衣领、头发及伙伴材质。身份校验失败时保留原身体光照，不按肤色猜测部位。

复查：在 `web-demo` 连接已运行的 4175，执行 `node scripts/specialized/verify-neck-blend.mjs --out test-results/NEW_NECK_CHECK`。专项固定机位比较七种风格的接缝色差，以及换视角、动作和灯光后的覆盖范围；如有修改前诊断录制，可加 `--baseline 改前目录` 对照原始帧。[七种风格同机位对照](<../../web-demo/test-results/neck-blend-20261122/comparison.html>) · [逐帧采样结果](<../../web-demo/test-results/neck-blend-20261122/gpu-stable/verification.json>)。

## 小昔涟：脸颈接缝的局部过渡

小昔涟使用自己的 `颜`（脸）和 `肌`（身体皮肤）材质。两边不仅受光不同，还从两张贴图取色，接缝底色并不完全相同。修复只作用于 `肌` 上与下颌相接的一小圈：接缝处沿用对应脸侧的贴图颜色和当前风格的脸部补光，沿颈面平滑回到小昔涟原有的皮肤颜色、身体阴影和边缘光。不把成年昔涟的权重或肤色套给她。

仅在已核验的小昔涟模型开启柔和明暗时生效；不改原色／仅边缘光模式、下巴遮挡脖子时的细描边、脸红、衣领、肩膀或迷迷。[同机位七风格前后对照](<../../web-demo/test-results/mini-neck-blend-20261122/comparison.html>) · [逐帧采样与保护区检查](<../../web-demo/test-results/mini-neck-blend-20261122/final/verification.json>)。专项在 `web-demo` 运行 `node scripts/specialized/verify-mini-neck-blend.mjs --out test-results/NEW_MINI_NECK --baseline 改前目录`；改前用相同脚本的 `--record` 录制。包含七风格同机位、相反侧、正面、动作、自定义灯光、独立原色／描边开关及其他角色的保护对照。

## 明暗过渡修正

> 本节保留共享受光过渡修正及其当时验收；后续成人风格质量升级见上方当前说明。

针对 `屏幕截图 2026-10-31 230036.png` 中小昔涟脖子／肩膀的亮粉硬块，修正三位共用的运行时光照，而不是修改贴图或给画面加模糊：

- 原来在「独立白色暗部增益」与「有色主光×强度」之间插值。月色的主光很暗、暗部却放大到1.18，造成背光皮肤比亮部更亮、更暖，与均匀受光的脸断开。
- 现在明暗两侧共用光色／强度，`shadowBrightness` 是在此基础上的相对暗部倍率。四份方向光预设都不超过1，避免反向提亮；主光颜色、强度与方向不改，保留各自氛围。底层 API 仍接受0～2，但大于1属于主动提亮暗部，不用于这些预设。
- 原参考带只有 `.57–.65`，单纯乘柔和度仍很窄。共享 `controlledLightBand` 在柔和度大于1时增加连续角度展宽；等于1精确保留原带，0仍保留抗锯齿的硬边选项。不是屏幕空间模糊，不抹掉贴图／描边细节。

| 预设 | 相对暗部倍率 | 柔和度 |
| --- | --- | --- |
| 清透日光 | 1.00 | 1.8 |
| 落日暖光 | 0.96 | 2.0 |
| 月色微蓝 | 1.00 | 2.2 |
| 舞台侧光 | 0.82 | 1.8 |

暖桃柔光及经典明暗的默认配方／光向／画面保持；经典仍是原有卡通明暗，未把它改成平涂。修改位于 [lighting-controls.js](<../../web-demo/src/rendering/lighting-controls.js>) 与 [character-style.js](<../../web-demo/src/rendering/character-style.js>)，同时作用于成年及伙伴 shader 的既有共享调用。脸部与平涂头发／毛发仍无新增方向阴影；模型、纹理、动画、alpha、描边和发光通道不改。

### 本轮验证

- **428/428 单测、生产构建通过**，保留既有500KB包体提示。
- [DPR2专项](<../../web-demo/test-results/style-transition-final-dpr2/style-transition-verification.json>)：三位×六预设×正面／左右侧共54帧，对照真实改前基线；90项画面对照、4个皮肤区域指标及8组生产GLSL响应检查通过。暖桃／经典共18帧RGB及alpha差均为0；发光通道逐字节相同，骨骼／morph／UV／暂停时间不变。另有 [DPR1专项](<../../web-demo/test-results/style-transition-final-dpr1/style-transition-verification.json>)，覆盖当前画面与恢复验证，未提供该DPR的改前基线。
- 小昔涟正面脖子区域 `[236,355,45,17]`（CSS像素）内横向相距一CSS像素的最大RGB跳变：月色 **19→2**、舞台 **33→4**、落日 **9→3**、日光 **2→1**（DPR2）；月色脖子RGB范围由 `[77,53,33]` 降至 `[7,15,11]`，仍保留渐变而非纯色。脸颊采样保持原样，并人工查看三分之四侧面近景。
- 生产GLSL渐变条检查光色／强度在明暗两端一致、单调且不反转，默认增益精确为1、0柔和度仍可用，以及四份预设的过渡范围明显拓宽。此检查补充真实模型实拍，不替代它。
- [光照96项回归](<../../web-demo/test-results/style-transition-lighting-dpr2/lighting-verification.json>)通过，三角色reference／town的18帧默认输出与本轮改前基线逐字节相同。
- [DPR1界面](<../../web-demo/test-results/style-transition-ui-dpr1/character-style-verification.json>)／[DPR2界面](<../../web-demo/test-results/style-transition-ui-dpr2/character-style-verification.json>)各7组交互、39项像素对照通过，含独立记忆、默认恢复、原色拒绝、上下文恢复及移动宽度布局。仅本机Chrome验收，不宣称实体手机／跨浏览器覆盖。

复跑新增专项（4175已运行，目录须全新）：

```bash
npm run test:style-transitions -- --dpr 2 --baseline test-results/style-transition-presets-before-dpr2 --out test-results/NEW_TRANSITIONS_DPR2
npm run test:style-transitions -- --out test-results/NEW_TRANSITIONS_DPR1
```

`--record-baseline` 用于在后续修改前保存新的基线；截图、RGBA和报告只留本机，不入库。

## 交互与状态

- 点击卡片立即作用于**当前角色**，不会触碰表情、动作、泛红、暂停、自动眨眼、镜头、场景、画质、描边／边缘光等其他选项。
- 「恢复默认」只恢复当前角色的 `frontlit` 配色、光照与对应效果，不等于重新加载角色。页面原「恢复当前角色默认」仍重置该角色的完整状态，重载后同样为秋日向光。
- 切换角色保留各自的选择；**仅本页会话保存，刷新回到默认**，没有新增 localStorage 或资源文件写入。
- 当前卡片带描边、勾选和 `aria-pressed`，不是只靠颜色区分。方向键／Home／End移动焦点，Enter／Space原生激活，不误触播放暂停；周期刷新不重建按钮。
- 通过底层API改变配方／光照／增强后，选中态从真实参数推导；不匹配任一预设时显示「自定义」，不会假称仍在使用旧卡片。
- 加载、原色模式、不支持的材质、shader fallback、上下文丢失与销毁时禁用；恢复后保留原选择。小角色「画面增强」面板及快捷入口仍隐藏。

## API与实现

```js
const viewer = window.__CYRENE_DEMO__.viewer;
viewer.setStylePreset('frontlit');  // 三角色共同默认；成年配方与伙伴材质适配分别实现
viewer.setStylePreset('moonlight'); // true：已应用；false：未就绪／不支持／非法ID
viewer.setStylePreset('warm');      // 手动选择保留的暖桃配方及其增强
console.log(viewer.getDebugState().characterStyle);
// { available, id, name, description, reason, defaultId }

// 原底层能力保留，但不再有对应勾选框／滑块UI：
viewer.setLighting({ intensity: .9 });
viewer.resetLighting();
viewer.setRenderFeatures({ referenceLighting: true, screenshotReference: false });
```

`window.__CYRENE_DEMO__.setStylePreset(id)` 是带即时UI刷新的桥接；与既有桥接API一致，未就绪时抛错。`viewer.setStylePreset` 本身返回false。该新方法属于当前独立角色查看器；旧成年查看器的原光照／材质API没有删除。

- [character-style.js](<../../web-demo/src/rendering/character-style.js>)：冻结的七份配置（按角色筛选）、实际状态匹配、能力检查、组合应用与失败恢复。暖桃／经典调用现有 `resetLighting()` 恢复原向量，不用舍入角度反推；秋日等方向预设在重置后应用各自完整光照参数。
- [character-viewer.js](<../../web-demo/src/viewer/character-viewer.js>)：对当前 actor 完成配方＋光照设置后才一次渲染／通知，没有中途闪现“新配方＋旧光照”的帧；缓存角色继续持有各自材质和光照状态。
- [character-style-panel.js](<../../web-demo/src/ui/character-style-panel.js>)、[index.html](<../../web-demo/index.html>)、[style.css](<../../web-demo/src/ui/style.css>)：一次构建的预设卡片、当前选择、恢复默认、右侧快捷入口和只读画面风格标签。旧两个UI入口已从DOM移除，不只是视觉隐藏。
- 最初UI重组未修改 shader 或角色配方；后续明暗修正只改上述共享运行时光照与四份预设，不改基础配方系数和资产。原低层参数范围保留；未知ID不做隐式转换。后续步骤拒绝／异常时恢复原配方及光照；若连恢复也失败则明确抛错，不静默声称已恢复。

## 验证（首次预设面板，历史）

- **427/427单测、生产构建通过**，新增13项预设／面板测试；保留既有500KB包体提示。
- [DPR2真实界面与像素验收](<../../web-demo/test-results/character-style-final-dpr2-1793453736/character-style-verification.json>)／[DPR1](<../../web-demo/test-results/character-style-final-dpr1-1793453817/character-style-verification.json>)各 **7组界面、39项像素对照**：三位六种预设均实际点击且产生相应输出，alpha不变；默认和所有返回默认的RGB差均为0。每次API应用只渲染1帧；暂停姿态、镜头、泛红配置、场景状态保持。
- 覆盖API自定义状态、无效ID／参数、键盘、原色模式拒绝、角色独立记忆／重置、WebGL上下文丢失恢复、销毁以及390px／320px布局。截图为原生浏览器画面，无后期改色；移动宽度是Chrome模拟，不宣称实体设备测试。
- [光照GPU回归96项](<../../web-demo/test-results/character-style-lighting-1793453736/lighting-verification.json>)通过；改前保存基线 `test-results/character-style-before-dpr2-1793452935` 中三位当前／town的正面、背面和正交 **18帧逐字节一致，最大RGB／alpha差0**。
- [带场景UI6组](<../../web-demo/test-results/character-style-scene-1793453736/ui-verification.json>)、[原配色API／UI5组](<../../web-demo/test-results/character-style-palette-ui-1793453764/screenshot-ui-verification.json>)及[角色8场景／17项](<../../web-demo/test-results/character-style-characters-1793453736/characters-verification.json>)通过。

从 `web-demo` 复跑，4175应已运行，输出目录必须全新：

```bash
npm test
npm run build
npm run test:character-style -- --dpr 2 --out test-results/NEW_STYLE_DPR2
npm run test:character-style -- --out test-results/NEW_STYLE_DPR1
npm run test:lighting-controls -- --dpr 2 --baseline test-results/character-style-before-dpr2-1793452935 --out test-results/NEW_STYLE_LIGHTING
npm run test:reference-ui -- --out test-results/NEW_STYLE_SCENE
npm run test:cyrene-screenshot-ui -- --out test-results/NEW_STYLE_PALETTE_UI
```

`test:lighting-ui` 兼容入口现在转发到新的角色风格验收，同时保留旧报告文件名。原材质／光照GPU脚本继续验证底层能力。历史资料中的旧勾选框／滑块截图不代表当前界面。

未改3080聊天GUI，未接LLM/TTS。最初预设面板的源码、测试与文档已按用户要求本地提交；本次明暗修正已按用户要求纳入本地提交，未 push。原始资源、基线和验收产物只留本机，不入库；预先存在的 `outputs/` 未动。
