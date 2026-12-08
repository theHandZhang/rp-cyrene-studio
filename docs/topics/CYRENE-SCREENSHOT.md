> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 昔涟 · 当前暖桃配色（已还原 v2）

> 当前界面已合并为[「角色风格」](<CHARACTER-STYLE.md>)：默认「暖桃柔光」精确保留本页配方与默认光照，旧勾选框／光照滑块不再显示，底层API仍保留。

> **成年当前在 v2 基础上另修复了[袖片与胸前衣料色差](<CYRENE-SLEEVE-CLOTH.md>)**。之后用户要求将效果[适配到小昔涟与迷迷](<COMPANION-SCREENSHOT.md>)，成年自身不再调整；下方“全帧还原一致”和“其他角色保持”的报告记录的是各自当时阶段。

> 用户认为新室内参考调整前更好，现已恢复 `cyrene-purple-reference-v2-flat-hair`：头发无动态暗部、头发亮度 1.06、肤色提亮 1.16，以及原衣料颜色／明暗。只撤回 [v3 室内试验](<../archive/web-demo/CYRENE-INDOOR-REFERENCE.md>)，不撤回此前镜头默认、隐藏面板或其他角色设置。

## 历史：还原验证（袖片修复前）

`src/cyrene-screenshot-look.js` 与 `test-results/indoor-ref-before-1793386908/cyrene-screenshot-look.js` 的改前源码副本**逐字节一致**；不是重新目测调一组相似色值。

**396/396 单测、构建、[DPR2 GPU 62 项](<../../web-demo/test-results/restore-warm-gpu-1793391075/screenshot-look-verification.json>)及[真实 UI 5 组](<../../web-demo/test-results/restore-warm-ui-1793391096/screenshot-ui-verification.json>)通过**。9 个视角与 `skin-brighter-v2-gpu-1793386272` 的保存输出全帧 RGB／alpha 差均为 **0**；小昔涟、迷迷和旧配方也保持。脚本还原模式上限沿用既有 2/255 GPU 量化容差，但本次实测没有用到容差。

[已保存的改前版本／当前还原版本对照](<../../web-demo/test-results/restore-warm-gpu-1793391075/comparison.html>) · [当前默认特写](<../../web-demo/test-results/restore-warm-ui-1793391096/03-default-closeup.png>)。以下保留 v1／v2 的实现与分阶段验收记录。

参考：用户提供的 `StarRail_Image_1775577975.png`（1158×1440）。当前默认启用昔涟专用 `cyrene-purple-reference-v2-flat-hair`：粉发不再偏白，并按后续反馈移除头发动态暗部；脸／肩／手臂采用暖桃色，白衣采用淡紫亮暗色。**这是截图指导的 Web 材质配色，不是原游戏 Shader、场景或逐像素画面的完整复刻。**

刷新 **http://127.0.0.1:4175/** 即可查看。默认特写／正交／85%缩放、场景关闭与隐藏的画面增强面板不变；小角色现在使用上述独立适配。不改模型、贴图、动作、背景、描边几何、发光遮罩或 Bloom 参数。

- [原图／修改前／修改后对照（DPR2）](<../../web-demo/test-results/cyrene-screenshot-final-dpr2-1793379804/comparison.html>)
- [实际页面默认特写](<../../web-demo/test-results/cyrene-screenshot-ui-final-1793380088/03-default-closeup.png>)

对照页中 Web 两张图是同镜头、同姿态的原生浏览器截图，未后期改色；实机原图的镜头、姿态与背景并不完全相同。

## 后续微调：皮肤小幅提亮

按连续两次「再提亮一点肤色」反馈，昔涟新配方的 `skinBrightness` 从上一轮 `1.08` 调至 **`1.16`**，继续使用高光保留曲线：`c * gain / (1 + (gain - 1) * c)`。这不是整个人物曝光或固定 16% 输出增益；主要轻提中间亮度，保持暖桃色与接近白色区域的细节。脸仍用原始 texel 判断皮肤，肩膀／手臂等身体皮肤使用既有筛选；眼睛、唇线、头发、衣料和其他角色不参与此次微调。头发的 1.06 倍提亮和无动态暗部保持。

**395/395 单测、构建、[DPR2 GPU 53 项](<../../web-demo/test-results/skin-brighter-v2-gpu-1793386272/screenshot-look-verification.json>)、[真实 UI 5 组](<../../web-demo/test-results/skin-brighter-v2-ui-1793386295/screenshot-ui-verification.json>)与[泛红强度 16 组／362 项](<../../web-demo/test-results/skin-brighter-v2-blush-1793386272/blush-strength-verification.json>)通过**。[当前特写截图](<../../web-demo/test-results/skin-brighter-v2-ui-1793386295/03-default-closeup.png>)。本次代表肤色采样中，脸从 253,202,197 到 253,204,200；肩膀从 250,202,197 到 251,204,200，头发／衣料采样保持。

## 当前试用：仅移除头发动态暗部

后续按「再稍微亮一点」反馈，仅给头发增加 **1.06 倍 linear RGB 亮度系数**，三个通道同倍率、不改粉色比例；不通过主光或全局曝光连带提亮皮肤、衣服。头发仍无动态暗部，原贴图细节、描边、辉光与其他角色不变。此次微调已通过 394 项单测、构建、[DPR2 GPU 53 项](<../../web-demo/test-results/hair-brighter-gpu-1793383049/screenshot-look-verification.json>)及[真实 UI 5 组](<../../web-demo/test-results/hair-brighter-ui-1793383070/screenshot-ui-verification.json>)；[当前特写截图](<../../web-demo/test-results/hair-brighter-ui-1793383070/03-default-closeup.png>)。

针对侧后发仍有紫灰暗块的反馈，新配方的 Hair 路径直接使用原主贴图 × 已校准亮部色，不再参与法线／LightMap 明暗分区，也不再混合旧 Ramp。最后的光照增益固定按亮部处理，避免「暗部亮度」重新引入暗块。**不是把贴图涂成纯色**：原发束、高光纹理、白色发片、蓝色渐变和描边全部保留。脸、身体皮肤、衣服、其他角色、旧 autumn／town 配方不变。

头发仍响应主光**强度与颜色**；新配方下，光向、暗部亮度和柔和度不再影响头发，仍影响其他原本受方向光控制的材质。

- [同姿态侧面／背面／正面对照：移除前 → 移除后](<../../web-demo/test-results/flat-hair-gpu-1793382528/hair-comparison.html>)。
- **394/394 单测、构建、[DPR2 GPU 53 项](<../../web-demo/test-results/flat-hair-gpu-1793382528/screenshot-look-verification.json>)及[真实 UI 5 组](<../../web-demo/test-results/flat-hair-ui-1793382550/screenshot-ui-verification.json>)通过**。新增测试隔离真实 Hair 网格：改变光向／暗部亮度／柔和度，像素逐字节相同；强度／颜色仍改变画面并可准确恢复。旧配方及另外两位角色仍与改前基线逐字节一致。

## 实现范围

新增 [cyrene-screenshot-look.js](<../../web-demo/src/rendering/cyrene-screenshot-look.js>)，由成年 [avatar-materials.js](<../../web-demo/src/rendering/avatar-materials.js>) 使用，后续小角色通过独立适配层复用函数与系数，不扩大成年材质白名单，也不修改共享的 `autumn-reference-v1`。所有系数是明确的 **linear RGB 乘色系数**，不是将截图 sRGB 数值直接当作着色器参数。

仅允许以下精确源材质名且要求 role 匹配：

- `Cyrene_00_Mat_Hair`：粉色与中性发色分开，使用亮部色；保留源纹理细节，不再叠加动态明暗或 Ramp。
- `Cyrene_00_Mat_Face`：用**原始主贴图 texel** 判断皮肤，不用已经泛红的结果重新分区；脸部保持柔和补光，不增加假鼻影。手动脸红／耳红的遮罩、值与渐变不改。
- `Cyrene_00_Mat_Body_D`、`Cyrene_00_Mat_Body_S`：皮肤单独暖色；明亮低色差衣料采用淡紫色，饱和彩饰／暗色边饰回到此前 reference 路径。

Body 皮肤与衣料筛选仍是**源颜色启发式**，不是提取出的官方皮肤／衣料遮罩。`Deco`、未知材质及大部分 `Effect` 几何不参与本次校色；后续仅给核验过的肩臂中性衣料增加了[局部 Effect 修正](<CYRENE-SLEEVE-CLOTH.md>)。眉睫透发辅助层不参与新配色；主光自定义参数仍在配色后正常生效。发光 pass 在配色前返回，月桂辉光及其遮挡保持不变。

## 开关与 API

当前使用[「角色风格」面板](<CHARACTER-STYLE.md>)，没有旧「实机参考色调」勾选框，也没有新增“画面增强”面板。「暖桃柔光」保留当前默认；「经典明暗」回到原 town 默认配方。下方为仍支持的底层API。

布尔字段 `screenshotReference` 默认 `true`，受 `referenceLighting` 总开关约束；目前三位都支持，各自来源核验与配方边界见[伙伴适配](<COMPANION-SCREENSHOT.md>)。仅本页会话保留，切换角色保留选择；恢复当前角色默认会恢复新配色，非法混合 patch 仍整体拒绝。

```js
const viewer = window.__CYRENE_DEMO__.viewer; // 先选择昔涟
// 最新实机截图配色（默认）
viewer.setRenderFeatures({ referenceLighting: true, screenshotReference: true });
// 修改前的明亮 autumn-reference-v1（精确保留，便于同姿态对照）
viewer.setRenderFeatures({ referenceLighting: true, screenshotReference: false });
// 更早的 town 配方：与原页面取消勾选行为一致
viewer.setRenderFeatures({ referenceLighting: false });

console.log(viewer.getDebugState().screenshotReference);
```

`renderFeatures.screenshotReference` 是请求值；`screenshotReference.enabled` 表示结合总开关与 shader fallback 后实际生效的状态。`referenceLighting` 诊断仍保留共享基础配方信息，新截图校色另在 `screenshotReference` 中说明。

## 初版 v1 验证与边界（历史记录）

以下报告及代表色表对应移除头发动态暗部之前的 v1；当前无暗部试用的验证见上节。

- **393/393 单测**、生产构建通过；构建仍有原有的大于 500KB 主包提示。
- [DPR1 GPU 报告](<../../web-demo/test-results/cyrene-screenshot-final-dpr1-1793379793/screenshot-look-verification.json>)／[DPR2 GPU 报告](<../../web-demo/test-results/cyrene-screenshot-final-dpr2-1793379804/screenshot-look-verification.json>)各 **46 项像素检查**：正面、背面、正交、左右侧、俯视、全身、特写、参考构图；所有配色 A/B 的 alpha、骨骼、morph、几何身份、时间和暂停状态保持。
- 小昔涟、迷迷，以及昔涟旧 autumn／town 受保护基线输出均**逐字节相同**；独立发光 pass 也逐字节相同。原 GLB 对照动画库的基础模型 SHA256，21 张 PNG 对照已有 manifest SHA256，全部通过。
- 原色调往返切换允许既有 GPU 验收标准的 RGB 最大 2/255 量化差，alpha 仍要求完全一致。首次将往返也限定 0 时捕获过 1 级差异，保留[初次记录](<../../web-demo/test-results/cyrene-screenshot-gpu-dpr1-1793379301/screenshot-look-verification.json>)；只对往返采用既有量化界限，受保护基线与发光检查仍要求 0。
- [实际 UI 专项](<../../web-demo/test-results/cyrene-screenshot-ui-final-1793380088/screenshot-ui-verification.json>) **5 组**：默认启用、原开关、旧配色 API、原子拒绝、暂停姿态／光照不变、角色独立保存和重置、390px 布局及面板继续隐藏；旧成年查看器也支持新字段及完整 feature snapshot 往返。
- [原渲染](<../../web-demo/test-results/cyrene-screenshot-rendering-1793379593/render-verification.json>) **5 组**、[泛红强度](<../../web-demo/test-results/cyrene-screenshot-blush-1793379581/blush-strength-verification.json>) **16 组／362 项**、[泛红与配脸](<../../web-demo/test-results/cyrene-screenshot-appearance-1793379634/appearance-verification.json>) **9 组**、[光照 GPU](<../../web-demo/test-results/cyrene-screenshot-lighting-gpu-1793379581/lighting-verification.json>)、[光照 UI](<../../web-demo/test-results/cyrene-screenshot-lighting-ui-1793379597/lighting-ui-verification.json>) **8 组**、[角色回归](<../../web-demo/test-results/cyrene-screenshot-characters-1793379614/characters-verification.json>) **17 项**及[带场景参考色调 UI](<../../web-demo/test-results/cyrene-screenshot-reference-ui-1793379793/ui-verification.json>) **5 组**均通过。

### 代表色对照

以下为不同画面上明确选取的头发、脸、肩膀、衣料小区域的 **8-bit sRGB 中位数**。采样矩形记录在 GPU 报告，DPR1／2均验证明显向目标靠近；这是调色证据，**不是全图误差、独立泛化指标或逐像素一致声明**。

| 区域 | 改前 | 改后 | 参考图 |
| --- | --- | --- | --- |
| 头发 | 246,215,232 | 229,163,186 | 228,163,187 |
| 脸 | 249,225,219 | 253,199,194 | 253,199,194 |
| 肩膀 | 252,229,223 | 250,199,194 | 250,199,194 |
| 衣料 | 238,238,243 | 211,188,221 | 210,188,221 |

本轮没有重建截图中的紫墙场景，没有还原原游戏脸部 SDF／鼻尖线、动态高光、动态投影或全部材质 pass；也没有通过加大全屏 Bloom、曝光或紫色滤镜染色整张图。

## 复跑（当前 v2＋袖片修正版）

当前配色脚本继续校验 `1775577975` 参考图，并在关闭小角色适配时验证其旧配方基线；小角色新默认输出另由 `test:companion-screenshot` 检查。袖片修正另用 `test:cyrene-sleeves` 检查局部范围。不要对修正后的袖片使用旧 `--expect-restore` 要求全帧与修正前相同；那个模式仅用于历史还原验收。

使用已运行的原4175服务，输出目录必须全新。从 `web-demo` 执行：

```bash
npm test
npm run build
npm run test:cyrene-screenshot -- --out test-results/NEW_SCREENSHOT_DPR1 --baseline test-results/cyrene-screenshot-before-dpr1-1793378670 --reference-image "D:/Games/miHoYo Launcher/games/Star Rail Game/StarRail_Data/ScreenShots/StarRail_Image_1775577975.png"
npm run test:cyrene-screenshot -- --dpr 2 --out test-results/NEW_SCREENSHOT_DPR2 --baseline test-results/cyrene-screenshot-before-dpr2-1793378677 --reference-image "D:/Games/miHoYo Launcher/games/Star Rail Game/StarRail_Data/ScreenShots/StarRail_Image_1775577975.png"
npm run test:cyrene-screenshot-ui -- --out test-results/NEW_SCREENSHOT_UI
npm run test:cyrene-sleeves -- --dpr 2 --baseline test-results/sleeve-cloth-before-1793433992 --out test-results/NEW_SLEEVE_DPR2
```

改前基线由 `test:lighting-controls -- --record-baseline` 在生产修改前分别以 DPR1／2 保存，不能用修改后画面覆盖。验证脚本不启动／停止服务，不改3080聊天界面；参考原图副本、截图及报告仅留被忽略的本机 `test-results`，不部署到 `public/assets`，不入库。此前成年 v2／袖片的源码、测试与文档已在 `fe1cd7f` 本地提交，未 push；后续伙伴适配本轮按用户要求另作本地提交，未 push；派生资产始终不入库。
