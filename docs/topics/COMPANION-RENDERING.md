> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 小昔涟与迷迷：描边、边缘高亮与色调

刷新原本机 Demo **http://127.0.0.1:4175/** 即可看到。仍使用之前交付的两份附件模型与现成动作；没有替换模型、改原贴图、改动作或改变成年昔涟的独立控制。

## 2026-10-28 色调校准：以昔涟为基准消除额外泛白

这次检查确认是**Web光照配方不同**，不是应通过全局曝光或重复 gamma 修正的问题。三角色本来就共用线性中间帧缓冲、最终 sRGB 输出及选择性辉光管线；两个小角色没有可靠发光通道，普通白色部件也不进入 bloom。

旧伙伴的中性明暗增益为 `.80–1.00`，再叠加强度 `.38`、范围较宽且不乘底色的浅紫边缘光；昔涟则使用 `.76–.86` 和自己的有色 ramp。旧伙伴脸部缺少昔涟的暖色处理。叠加效果会抬亮暗色、削弱深浅层次，造成额外的偏白观感。

本次仅修改运行时材质：

- [共享光照配方](<../../web-demo/src/rendering/character-lighting.js>)保留成年昔涟所有原数值及原导出接口，伙伴使用相同的 glTF 光向 `[-.35,.52,.78]`、`.76–.86` 增益、明暗带和独立暖脸 `sRGB [1,.97,.96]`。亮部增益已实际绑定到 shader，不只是更改配置。
- [边缘光](<../../web-demo/src/rendering/companion-shaders.js>)强度 `.38→.12`、边缘范围 `.40–.92→.70–.97`，增量乘原底色和剩余亮度空间：`texel * rimColor * rim * edge * litEdge * (1-clamp(shaded,0,1))`。黑色不会被抬白，单独开边缘光时也不额外冲白满亮通道；默认 toon+rim 不超过原主色通道。
- 脸部使用与昔涟相同的恒定暖光，不直接套衣发 `.86` 压暗；头发偏移只作用已核验的 hair，迷迷的混合 body 材质不改分类。
- 原色对比、描边宽度、alpha/depth/stencil、眉睫透发和原资源保持。没有借用昔涟的 LightMap、ramp、顶点遮罩、泛红或辉光素材。原图本来较浅的粉色／白色仍保留，不宣称三种不同模型逐像素相同或恢复原游戏 shader。

### 本轮验证

- **354/354完整单测**与生产构建通过（[单测日志](<../../web-demo/test-results/render-tone-20261028-tests.log>)／[构建日志](<../../web-demo/test-results/render-tone-20261028-build.utf8.log>)；构建仅保留既有大chunk警告），另有[共享系数与光照预算测试](<../../web-demo/tests/rendering/character-lighting.test.mjs>)、[实际材质 uniform 接线及色域测试](<../../web-demo/tests/rendering/companion-rendering.test.mjs>)。
- [同姿态前后对照报告](<../../web-demo/test-results/render-tone-20261028-after/tone-verification.json>)通过：3角色 × 正面／侧面／背面／正交共12组。成年昔涟四组原始 RGBA **最大差异均为0**；两位伙伴的“查看原色”逐字节不变，骨骼／morph／时间不变，透明覆盖无超过1级的变化。画质往返只出现成年透明抗锯齿边缘最大1级8位舍入差，测试容差为2级，不要求浮点MSAA重建后所有边缘逐字节相同。
- 正面不透明像素的显示域加权亮度均值：小昔涟 `146.32→134.17`、迷迷 `194.12→182.51`。这只是各自前后比较，不把不同角色的全图均值当成必须相等的目标。变化不靠屏幕整体调暗，也不改背景。
- [DPR2专项](<../../web-demo/test-results/render-tone-20261028-dpr2/tone-verification.json>)通过：四种视角、原色／明暗／边缘光开关及画质恢复。独立材质验收页的两次通过运行各保留一条重复加载 Three.js 的 harness 警告；无 page/console/shader 错误，不将此说成零警告。
- [实际独立角色页面回归](<../../web-demo/test-results/render-tone-20261028-characters/characters-verification.json>)8组／15项通过，包括原祈愿、两位伙伴全部表情与动作、原色切换及角色设置隔离、直接入口、390px和加载失败恢复。使用原4175端口的项目服务，不修改3080聊天GUI。

[可放大的前后对照页](<../../web-demo/test-results/render-tone-20261028-after/comparison.html>) · [对照截图](<../../web-demo/test-results/render-tone-20261028-after/comparison.png>)。下文307项测试、同框版截图及GPU报告为历史验收，不冒充本轮结果。首次新增验收脚本曾把浮点MSAA画质往返要求为逐字节相同，检出1级舍入差；[失败记录](<../../web-demo/test-results/render-tone-20261028-before/tone-verification.json>)保留，未覆盖。

```powershell
# web-demo目录；连接已经运行的4175服务，输出目录必须不存在。
npm.cmd test
npm.cmd run build
npm.cmd run test:character-tone -- --out test-results/NEW_TONE_QA
npm.cmd run test:character-tone -- --dpr 2 --out test-results/NEW_TONE_DPR2
# 对原始版本先运行一次保存基线，再在修改版本用相同DPR复跑：
npm.cmd run test:character-tone -- --out test-results/NEW_AFTER --reference test-results/EXISTING_BEFORE
npm.cmd run test:characters -- --out test-results/NEW_CHARACTERS_QA
```

按用户要求将本轮源码、测试和文档纳入本地提交，未push；派生资源与验收产物继续仅保留本机。

## 已启用的效果

| 效果 | 小昔涟 | 迷迷 | 依据与范围 |
|---|---|---|---|
| 轮廓描边 | 开 | 开 | 原 PMX 材质 edge 开关、颜色、尺寸及精确顶点 edgeScale；Web CSS 像素宽度校准 |
| 轮廓细节 | 开 | 开 | 深度测试的法线反壳，限定自身角色／部件；不是成年昔涟的原游戏切线发束 |
| 边缘高亮 | 开 | 开 | 窄范围、保留底色和亮度余量的柔和边缘光；不照亮整张脸，不进入辉光 |
| 柔和明暗 | 开 | 开 | 共享昔涟的明暗参数，脸部独立恒定暖光；保留自己的原主色，无原游戏 LightMap/ramp 的冒用 |
| 眉睫透发 | 开 | 未启用 | 小昔涟精确独立眉／睫材质，只透过自己的可见头发，侧后视角渐退 |
| 局部辉光 | 未启用 | 未启用 | 附件没有可靠的源发光通道；白饰品和星点不能仅凭明亮就认作发光 |

**旧面板时期**，当前角色侧栏提供独立的画面增强开关和原色对比；下方截图记录该阶段。当前伙伴画面增强面板已隐藏，使用方式见 [Web README](../../web-demo/README.md#页面操作)，公共契约见 [INTEGRATION](../../web-demo/INTEGRATION.md#风格与低层渲染)。底层按角色保存的渲染能力仍保留，历史同框截图不代表当前交互。

- [小昔涟原色](<../../web-demo/test-results/companion-render-v02/mini-cyrene-00-original.png>)／[增强后](<../../web-demo/test-results/companion-render-v02/mini-cyrene-01-enhanced.png>)
- [迷迷原色](<../../web-demo/test-results/companion-render-v02/mem-00-original.png>)／[增强后](<../../web-demo/test-results/companion-render-v02/mem-01-enhanced.png>)
- [原村庄中的最终三人同框](<../../web-demo/test-results/companion-render-v02/final-scene-group.png>)／[390px独立开关](<../../web-demo/test-results/companion-render-v02/mobile-390-controls.png>)

## 材质实现接口示例

下面用于说明侧包提供的能力，不另行维护公共 API；当前完整调用契约见 [INTEGRATION](../../web-demo/INTEGRATION.md#风格与低层渲染)。

```js
const viewer = window.__CYRENE_DEMO__.viewer;
await viewer.selectCharacter('mini-cyrene');
viewer.setRenderFeatures({ outlines: true, innerContours: true, rim: true, toon: true, hairBlend: true });
await viewer.selectCharacter('mem');
viewer.setRenderFeatures({ rim: false });
viewer.getDebugState().characterRender;
```

每个补丁必须非空、只含已知布尔字段；尚未加载、context loss、原色回退、开启不支持的功能均返回 `false`，不提交部分设置。`emission` 目前没有可用来源，不能开启。`setRenderFeatures()`只影响当前角色；昔涟仍使用自己的特征集合。小角色没有写入昔涟 RP JSON 或泛红控制。旧 `setCompanionRenderFeatures(id, patch)`是同框版API，不是当前主页面入口。

## 原始依据：不是重写模型

新增 [PMX侧包提取工具](<../../tools/inspection/export-companion-render-source.py>) 从原 PMX 读取顶点 edgeScale，并利用原 GLB 的 sourceVertexIndices 映射到紧凑 primitive；没有改之前的模型、模型清单和动作侧包。

- **39,746 个实际渲染顶点**（28,959＋10,787）的 edgeScale 全部精确映射，原值都是1；不是假设1。56份源材质逐字段一致，52,373个原引用三角形全覆盖，边宽误差0。
- 侧包同时绑定模型 SHA256、原 PMX SHA256、primitive／材质索引与完整Unicode名字。运行时先校验侧包 SHA256，再核对全部材质、顶点数和角色分类；缺失／损坏时只有该伙伴改回原色，模型和动作仍可使用。
- [独立父端重提取报告](<../../companions/render-source-parent-v01/report.json>) 与 [首次源审计报告](<../../companions/render-audit-v01/render-source-verification.json>)结果相同，重提取的侧包字节／SHA均与正式侧包一致。

| 侧包 | SHA256 |
|---|---|
| [小昔涟](<../../web-demo/public/assets/companions-render-v1/mini-cyrene.json>) | `8de595a45b889fc032dfd535f26f5eddb52c848c4c23aa1d27ca245c95cf5267` |
| [迷迷](<../../web-demo/public/assets/companions-render-v1/mem.json>) | `6ef67c553486cbe91e239ae8658cb09844fa794e174ed208a73aede99d9bcd48` |

这些原 PMX 数值被保留，但 CSS 像素宽度、墨色在 Web 中的 sRGB解释／柔化、光照方向、边缘光颜色强度和内部线深度偏移均是**明确的 Web 美术校准**。没有恢复游戏原 shader、光照 globals 或源 outline tangent。

### 为什么不是全部照搬

- 小昔涟独立材质2「睫」有662三角，材质9「眉」有44三角，可整 primitive 安全叠层。迷迷材质11虽然叫「眉睫」，却含22三角眉、286三角睫和**7三角刘海**；而较大刘海又与身体合在另一材质。精确分区已留在侧包，但本版不把身体都标成头发，不把混合 primitive 整块透发。
- 小昔涟材质18「髪+」不是白头饰，而是后下头部。真正白头饰混在「衣1」的若干源组件中；迷迷星瞳／耳点也是普通主色纹理内容。没有源发光遮罩，因此不整材质发光、不使用全图亮度阈值。
- 成年昔涟的原切线发束、耳前侧壁修补、脸／耳泛红各有资产专属数据。此版**没有将那些遮罩、顶点索引或骨名硬套到伙伴**，也没有重建MMD物理、动态阴影或原游戏完整材质。

## 遮挡、性能和错误隔离

[材质实现](<../../web-demo/src/rendering/companion-materials.js>)、[着色器](<../../web-demo/src/rendering/companion-shaders.js>)和[策略](<../../web-demo/src/rendering/companion-render-policy.js>)与原成年昔涟材质分开。

- 小昔涟模板标签为 `0x40/0x44/0x48/0x4c`；迷迷为 `0x80/0x84/0x88/0x8c`。低2位全部0，不能误中成年昔涟的 `stencil & 3 == 1` 发束遮挡规则。外轮廓只画当前角色之外；内部线和眉睫用自己的精确部件标签，保持只读 stencil、真实深度测试和环境遮挡。
- 原 BLEND 部件仍保留 alpha、side、depthWrite，并在 order40 合成，晚于眉睫 order30。OPAQUE／MASK 的覆盖语义与原 Three 材质一致：不把原本未使用的纹理 alpha 误当透明度。
- 描边和透发辅助网格**直接共享同一个 geometry、skeleton和morph influences对象**，不克隆81／62层 morph 几何，不重算法线，不改原 position 数组。像素宽度同步 DPR 和画质，透视外扩使用完整齐次投影导数并保护近裁面除法。
- 新边缘光只进入 beauty；所有伙伴仍以原 alpha／深度的黑色材质遮挡 emission。它不会把整片皮肤、衣服或外轮廓加入成年昔涟的 bloom。
- 真实着色器错误会识别所属伙伴，仅该伙伴退回原色并隐藏辅助壳；成年昔涟、另一伙伴和原动作继续运行。上下文恢复也经过实际 WebGL 测试。

## 已完成的验证

- **307/307 Web 单测**、生产构建、**21/21 PMX侧包工具测试**通过。主JS约835.74KB，仍有既有大chunk提示，无构建错误。
- [真实GPU渲染专项](<../../web-demo/test-results/companion-render-v02/companion-render-verification.json>)9组通过：逐效果像素A/B、双投影／侧背视角、离轴缩放、原表情／动作、画质与两轮资源回收、390px控件。正常 page／console／shader错误及警告均0。
- 同一暂停姿态下，边缘光使小昔涟24,259像素、迷迷14,496像素发生可见RGB变化，**alpha变化均0**；柔和明暗的alpha变化也为0。小昔涟透发只改变132像素；并非整张脸透出。
- 无场景两轮卸载均回到10 geometry／19 texture／15 program；重载均66／88／26。含原场景时82／99／27，geometry没有因副壳翻倍。帧率受视角、设备与初始化影响，不作手机实机性能保证。
- [最终DPR2复验](<../../web-demo/test-results/companion-render-v03-dpr2/companion-render-verification.json>)再次9组通过；实际覆盖高画质1.5／2倍与节能1倍绘图像素密度。同步修正相机矩阵更新顺序，视角相关边缘光不沿用上一帧相机矩阵。
- [故障隔离与恢复专项](<../../web-demo/test-results/companion-render-guards-v01/render-guards.json>)3组通过：坏侧包SHA只降级迷迷；真实注入小昔涟着色器编译错误只降级她，成年昔涟和迷迷仍增强；真实 WebGL context loss／恢复成功。故意注入的编译错误单列为预期，不混入正常错误数。
- [伙伴全部功能回归](<../../web-demo/test-results/companion-render-functions-v01/companions-verification.json>)10组通过；[成年昔涟渲染回归](<../../web-demo/test-results/companion-render-adult-v01/render-verification.json>)5组通过，涵盖原辉光、描边、眉睫、闭眼／祈愿和视角退隐。

第一次GPU排错 [v01记录](<../../web-demo/test-results/companion-render-v01/companion-render-verification.json>)检出了原OPAQUE贴图alpha被误用的问题，**不是通过证据**；修复覆盖语义后的v02才是有效验收。原失败记录没有覆盖或删除。

```powershell
# 从项目根目录；NEW目录与报告均须不存在
python -B -X utf8 tools/inspection/test-companion-render-source.py -v
python -B -X utf8 tools/inspection/export-companion-render-source.py --out companions/NEW_RENDER_SOURCE --report companions/NEW_RENDER_REPORT.json

# 从 web-demo 目录；下列 legacy 脚本仅复现旧同框页面，不适用于当前独立角色入口。
# 当前页面请用 npm run test:full；旧流程仍需原版本4175页面及相应历史资产。
npm.cmd test
npm.cmd run build
node scripts/legacy/verify-companion-rendering.mjs --out test-results/NEW_RENDER_QA
node scripts/legacy/verify-companion-rendering.mjs --dpr 2 --out test-results/NEW_DPR2_QA
node scripts/legacy/verify-companion-render-guards.mjs --out test-results/NEW_RENDER_GUARDS
```

模型、原始／派生数据和截图仍仅本机使用并被Git忽略。模型编辑流云景、版权miHoYo；附件禁止二次配布及商用，本轮不改变许可。按用户后续要求，仅将源码、工具、测试和文档纳入本地提交，不push，不将资源或验收产物纳入提交。
