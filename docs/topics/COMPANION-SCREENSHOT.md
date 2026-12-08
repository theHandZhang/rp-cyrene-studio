> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 小昔涟／迷迷 · 参考配色适配

## 秋日向光适配

两位现在可从 **角色风格 → 秋日向光** 选择 `frontlit`；暖桃默认和原六风格保留。使用成年已接受的秋日配色函数，但由伙伴自己的精确材质分类决定作用范围，不把成人几何、皮肤遮罩或光学效果整套复制过去。

| 部位 | 秋日处理 |
|---|---|
| 小昔涟头发 | 浅粉亮部／柔和玫粉暗部；复用已核验的头部体积代理响应光向，保留原法线、描边与贴图细节 |
| 小昔涟脸／皮肤 | 奶油色；脸保持恒定补光，身体皮肤随受光变化；混合衣肤层仍使用保守源颜色筛选 |
| 两位中性衣料 | 珍珠白亮部、灰紫暗面和柔和高光压缩；深紫衣饰、金属／宝石不整体漂白 |
| 迷迷毛发 | 原粉白／蓝紫渐变和斑点保留，轻微暖化与高光缓冲；仍为纹理主导，不套人类皮肤函数或新方向阴影 |
| 保护范围 | 眼睛、五官贴片、原描边宽度、透明覆盖、几何／UV／骨骼／动作、发光与扩散 pass 不变 |

[companion-frontlit-look.js](../../web-demo/src/rendering/companion-frontlit-look.js) 是独立适配层，引用成人秋日函数／常量；材质白名单沿用 [companionScreenshotRole](../../web-demo/src/rendering/companion-screenshot-look.js) 的精确侧包 SHA、材质名与角色检查。没有新资产、纹理或模型重导。

三个主开关共同门控秋日请求，退出风格或重载不会遗留颜色。迷迷白点仍不是发光依据，**不新增伙伴 Bloom／表面扩散 pass**；伙伴渲染只按自己的角色来源分发。完整公共契约统一见 [INTEGRATION](../../web-demo/INTEGRATION.md#风格与低层渲染)，验证命令见 [DEVELOPMENT](../../DEVELOPMENT.md)。

[实际八视角暖桃／秋日对照](../../web-demo/test-results/companion-frontlit-dpr2-v01-1793808096/comparison.html) · [小昔涟生产页面](../../web-demo/test-results/companion-frontlit-production-v01-1793808096/mini-cyrene-production-frontlit.png) · [迷迷生产页面](../../web-demo/test-results/companion-frontlit-production-v01-1793808096/mem-production-frontlit.png)。全部为原生浏览器截图，无后期修色。

复跑专项，从 `web-demo` 连接已有 4175，输出必须新目录：

```bash
# 下一次运行时修改之前：记录成年七风格＋伙伴原六风格的保护基线；record 本身不是新功能验收。
npm run test:companion-frontlit -- --record --dpr 2 --out test-results/NEW_BEFORE
# 修改后：核对上述保护基线，并验证伙伴秋日八视角、配方门控、材质保护及原动作。
npm run test:companion-frontlit -- --dpr 2 --baseline test-results/NEW_BEFORE --out test-results/NEW_AFTER
npm run test:character-style -- --dpr 2 --out test-results/NEW_STYLE_UI
```

## 暖桃 v2：实现与历史验收

以下范围、默认配方与报告记录此前暖桃适配；新的秋日效果见上节。旧报告不追写为本次结果。

> 当前界面已改为[「角色风格」](<CHARACTER-STYLE.md>)，默认「暖桃柔光」保留本页效果；其余预设调整配色／受光，旧配方开关与光照滑块已移除，API保留。下列截图与报告属于此前适配阶段。

按用户要求，将昔涟已保留的暖桃 v2 美术处理适配给另外两位，**不重新调整成年昔涟**。这不是给所有角色套全屏粉色滤镜，也不是宣称找到了迷迷的官方参考 Shader。

刷新 **http://127.0.0.1:4175/** 后切换页签即可，默认开启。

- [同姿态调整前／后对照](<../../web-demo/test-results/companions-look-final-dpr2-1793438159/comparison.html>)
- [小昔涟实际页面特写](<../../web-demo/test-results/companions-look-final-ui-1793438256/mini-cyrene-default-closeup.png>)
- [迷迷实际页面特写](<../../web-demo/test-results/companions-look-final-ui-1793438256/mem-default-closeup.png>)

## 适配范围

| 部位 | 当前处理 |
| --- | --- |
| 小昔涟头发 | 复用昔涟粉发／中性色系数及1.06亮度系数；关闭动态明暗和方向性边缘光，保留贴图画出的发束、高光与渐变 |
| 小昔涟脸／身体皮肤 | 复用暖桃色与1.16高光保留提亮曲线；脸不新增法线阴影；独立皮肤材质与混合皮肤／衣料层分别处理 |
| 小昔涟衣料 | 中性亮衣料使用同一淡紫布料函数；深紫外套、彩色纹饰继续使用小昔涟旧配方，不整体漂白或染浅紫 |
| 迷迷脸／躯体毛发 | 没有独立 Hair 材质，也不是人的皮肤；保留原粉白／蓝紫毛色，仅采用无动态暗部与1.06亮度系数，不套人类暖桃皮肤遮罩 |
| 迷迷衣料 | 中性衣料与昔涟共用淡紫配方；彩色羽片、纹理渐变保留 |
| 眼睛／眉睫／口腔／表情贴片／金属／宝石／独立头饰 | 不进入新配色；迷迷眉睫混合 primitive 不复制为新透发层 |

头发／毛发仍响应主光**强度与颜色**，不再响应方向、暗部亮度、柔和度。关闭新配方可恢复旧明暗；小昔涟旧平滑头部代理仍保留。描边几何、宽度、stencil、alpha、深度、原纹理 UV、动画、默认镜头和 Bloom 不改；不把毛发白点当作发光依据。

成年模型的袖片修复依赖其专用拓扑与骨骼，**不复制那套几何选择到其他模型**；这里通过核验后的各自材质与源颜色筛选统一衣料。

## 实现与保护

- [companion-screenshot-look.js](<../../web-demo/src/rendering/companion-screenshot-look.js>)：单独的角色适配层，引用成年函数和常量，不改成年配方值。只允许匹配已固定 SHA256 的伙伴渲染依据、精确材质名与角色的表面生效。
- 小昔涟 `肌` 使用皮肤函数；`肌衣2/3`、`肌2+/3+` 混合层用原 texel 的皮肤／布料启发式，其余纳入的衣料只改中性色。金属和未知材质不纳入。颜色启发式不是官方分类遮罩。
- 迷迷只纳入 `颜`／`躯体` 毛发与 `衣`／`下摆`／`下摆+`／`兜帽遮`／`兜帽遮2` 衣料；原材质 role 为 body 并不自动意味着要套衣料或皮肤配方。
- [companion-materials.js](<../../web-demo/src/rendering/companion-materials.js>)／[companion-shaders.js](<../../web-demo/src/rendering/companion-shaders.js>)：只修改 beauty 颜色；原色、仅边缘光、未验证来源及 shader fallback 不启用新配色。未知字段／非布尔／getter／不支持的混合 patch 仍原子拒绝。
- 旧 `autumn-reference-v1` 的函数和小昔涟旧参数不变。成年角色保留原 `screenshotReference` 白名单；适配层没有将小角色材质放进成年材质安装器。

## 开关与诊断

三位通过[「角色风格」](<CHARACTER-STYLE.md>)统一选择预设；原「实机参考色调」勾选框已移除。「暖桃柔光」精确保留本页默认效果，「经典明暗」恢复原 town 默认。**画面增强面板及快捷入口仍隐藏**，未新增泛红／祈愿等不支持的功能。以下低层API仍可调用：

选中小昔涟或迷迷后：

```js
const viewer = window.__CYRENE_DEMO__.viewer;
viewer.setRenderFeatures({ referenceLighting: true, screenshotReference: true, frontlitReference: false }); // 明确选择暖桃配方；不改光照
viewer.setRenderFeatures({ screenshotReference: false }); // 小昔涟旧 autumn；迷迷旧 town
viewer.setRenderFeatures({ referenceLighting: false }); // 原 town，不论 screenshotReference 请求值
console.log(viewer.getDebugState().characterRender.screenshotReference);
```

受 `toon` 总体着色与 `referenceLighting` 共同约束。两个字段都只是配色修饰符，不会让原色模式被误判为“已增强”。每位保存自己的选择，恢复当前角色默认重新开启适配，其他角色不变。成年诊断仍在顶层 `screenshotReference`，小角色在 `characterRender.screenshotReference`。

## 验证

- **414/414 单测、生产构建通过**。新增9项适配检查，覆盖来源绑定、排除范围、混合层、uniform、独立开关、坏参数、原色／发光／fallback；保留500KB包体提示。
- [DPR2 专项92项](<../../web-demo/test-results/companions-look-final-dpr2-1793438159/companion-look-verification.json>)、[DPR1 专项74项](<../../web-demo/test-results/companions-look-final-dpr1-1793438159/companion-look-verification.json>)通过：每位8个角度／取景、原有动作、画质往返、发光一致、实际源网格的头发／毛发光照不变量，以及隔离的眼睛／五官／金属／宝石像素保护。
- 改动前保存的 **DPR2基线**为 `test-results/companions-look-before-dpr2-1793437402`。成年当前／town 共6帧、两位旧配方／town 正背面与正交均要求逐字节一致；本次最大RGB差为0，alpha差为0。DPR1未声称有本轮保存的改前基线，覆盖同姿态切换与不变量。往返沿用2/255的既有量化上限。
- [成年配色回归53项](<../../web-demo/test-results/companions-look-adult-1793438243/screenshot-look-verification.json>)通过，原GLB／21PNG哈希保持；[光照GPU](<../../web-demo/test-results/companions-look-lighting-1793438243/lighting-verification.json>)覆盖三位的当前／town配方。
- [实际页面5组](<../../web-demo/test-results/companions-look-final-ui-1793438256/screenshot-ui-verification.json>)、[带场景开关6组](<../../web-demo/test-results/companions-look-reference-ui-1793438243/ui-verification.json>)、[光照UI8组](<../../web-demo/test-results/companions-look-lighting-ui-1793438391/lighting-ui-verification.json>)通过，含角色独立记忆、重置、暂停、移动宽度和上下文丢失／恢复。

**旧历史验收说明：**额外运行 `test:game-reference` 的默认10月28日基线时，小昔涟旧配方有1126个像素不匹配、最大差219、alpha差0。使用 `fe1cd7f` 提交前的三个伙伴渲染模块及原验收脚本回放，得到[完全相同的失败](<../../web-demo/test-results/prechange-game-reference-1793438499/report/game-reference-verification.json>)，与[本轮运行](<../../web-demo/test-results/companions-look-game-reference-1793438344/game-reference-verification.json>)一致。这是已有历史基线落后，不计入本轮通过项；没有放宽阈值或覆盖旧基线。当前验收使用上面修改前新保存的基线。

从 `web-demo` 复跑，4175服务应已运行，输出目录必须全新：

```bash
npm test
npm run build
npm run test:companion-screenshot -- --dpr 2 --baseline test-results/companions-look-before-dpr2-1793437402 --out test-results/NEW_COMPANION_LOOK_DPR2
npm run test:companion-screenshot -- --dpr 1 --out test-results/NEW_COMPANION_LOOK_DPR1
npm run test:cyrene-screenshot-ui -- --out test-results/NEW_COMPANION_LOOK_UI
```

未修改源模型、贴图、动作或3080聊天界面；没有生成替代立绘或后期改色截图。此前适配源码、测试与文档已在 `4f3bc4b` 本地提交，未 push；参考、验收和回放文件只留被忽略的本机 `test-results`，原 `outputs/` 未改动。
