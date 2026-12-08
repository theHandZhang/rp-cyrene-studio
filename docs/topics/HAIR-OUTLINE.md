> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# v06：源切线驱动的 Hair 内部发束轮廓

> 2026-10-22。源数据与Web近似分开记录；74/74单测、构建及第6节三组正式浏览器回归已通过。原GPU shader程序仍未恢复。
> 本轮只读既有本地解包与工具 metadata/IL，没有启动游戏、修改游戏文件或重新全索引扫描。

## 1. 本轮解决什么

v05 的 Hair 外壳用 `NotEqual Hair stencil`，因此不仅排除同一发束，也排除后层 Hair；再加粗无法得到前层发束压在后层上的内部边界。
本轮保留 v05 外壳，新增限定在**最终可见 Hair 像素**中的内部壳，不改本体光照、脸部、月桂 bloom、表情或动画。
既有策略与边界见 [RENDERING](<RENDERING.md#7-v05-描边可见度修正>)；本轮独立复核见 [实现评审](<../../cyrene/export/game-extract/web-hair-outline-v06/shader-audit/IMPLEMENTATION-REVIEW.md>)。

## 2. 使用了哪些本地游戏证据

| 证据 | 已核实内容 |
|---|---|
| [原 Hair Mesh](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/meshes/Hair__-2766121499668695016.json>) | PathID `-2766121499668695016`，5919 源顶点，7846 三角形；含原 tangent、normal、UV、color |
| [原 Hair Material](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/materials/CAB-21ec2f869bcf41fb0aa8c8de6fe3afeb__8576022929609829971.json#L50-L59>) | `_OutlineNormalFrom=1`、`_OutlineWidth=.03`、`_OutlineBlendWeight=.28` |
| [Hair 属性声明](<../../cyrene/export/game-extract/render-tests/material-v01/shaders02/shaders/CAB-d140c6d290d70e92fb3a5e385720ea83__-8335713502764873453.properties.json#L4-L9>) | 明文 `Vertex Color B (outline width)`；[方向枚举](<../../cyrene/export/game-extract/render-tests/material-v01/shaders02/shaders/CAB-d140c6d290d70e92fb3a5e385720ea83__-8335713502764873453.properties.json#L1046-L1057>)为Normal/Tangent/UV2 |
| [已保存 Shader raw](<../../cyrene/export/game-extract/render-tests/material-v01/shaders02/shaders/CAB-d140c6d290d70e92fb3a5e385720ea83__-8335713502764873453.dat>) | PathID `-8335713502764873453`，716108 bytes；用于有界顺序metadata审计，不是已恢复的shader源码 |

### 源T映射与独立 sidecar

- [完整映射报告](<../../cyrene/export/game-extract/web-hair-outline-v06/source-mapping/report.json#L33-L68>)：导出 **5934/5934 顶点各有唯一源对应**，覆盖全部5919源顶点，0 unresolved、0 fallback。数量差来自导出属性缝拆点，不是新增发束。
- **7846/7846 三角形唯一对应**，覆盖全部源三角形，验证反向winding及完整有向三角形多重集一致；不是“最近位置挑第一条T”。
- 匹配先筛POSITION、两套UV、COLOR_1和法线容差，再以相邻三角拓扑消歧；法线只作候选门控，不用于翻T。
- 最大位置误差 `1.7881e-7`，UV误差 `2.5e-8`；方向float32误差 `2.9743e-8`。
- [sidecar manifest](<../../web-demo/public/assets/cyrene-hair-outline-v06/manifest.json>)与[方向数据](<../../web-demo/public/assets/cyrene-hair-outline-v06/directions.f32.bin>)独立于[原GLB](<../../web-demo/public/assets/cyrene-v3-prayer-face/avatar.glb>)；方向按 `(-T.x,T.y,T.z)` 转到GLB同一rest-space，保存时不归一化。
- 不乘T.w，不按 `dot(T,N)`翻半球。旧诊断表明25.6%的T可与美术N相反，但与实际几何面方向相反的仅0.83% corners；见[旧方案陷阱](<../../cyrene/export/game-extract/render-tests/material-v01/hair-tech-probe-20261017T0516/DIAGNOSIS.md#L21-L45>)。
- 原模型、动画、纹理不重导。GLB SHA-256仍为 `87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c`。

## 3. 后续 pass：比 prefix 多知道了什么

[源shader审计](<../../cyrene/export/game-extract/web-hair-outline-v06/shader-audit/REPORT.md>)与[验证摘要](<../../cyrene/export/game-extract/web-hair-outline-v06/shader-audit/verified-state-summary.json>)记录9段state的原生构造器复核，所有字段匹配，0 mismatch。
其中第6号（从0计）`OpaqueHairOutline` 的raw状态范围为 `[171400,173304)`：

- `LightMode=RPGOutline`，`Cull Front=1`，`ZTest LEqual=4`，**`ZWrite=1`**，`Blend One Zero`。
- stencil compare引用 `_OutlineStencilComp`，默认8=Always；ref引用 `_StencilEye` 默认17，readMask255、writeMask254、Pass Replace。
- outline polygon offset factor/units引用属性默认0。源ref17/writeMask254不是Web的角色标签，**未直接移植**。

**仍有明确缺口：** 每个完整native pass构造器均比候选下一边界早4 bytes，9个零word语义未解释；跨过它们后，9个pass及subshader/shader尾部连续一致，但不能称“9pass全consume”。
GPU vertex/fragment编译程序没有解码，真实运行顺序、runtime覆盖、完整挤出与颜色方程均未恢复；首 `ForwardEmission` 的ZWrite0不代表Outline。
顶点metadata还绑定距离和全局outline scale，因此原`.03`不能直接当世界米或像素。

## 4. 当前 Web 实现

入口：[内部壳材质](<../../web-demo/src/rendering/hair-detail-material.js>)、[辅助网格与顺序](<../../web-demo/src/rendering/avatar-materials.js>)、[共享骨架](<../../web-demo/src/rendering/avatar-render-geometry.js#L44-L53>)。

| 项目 | 当前策略 |
|---|---|
| 方向 | 原T.xyz经共享skin按w=0变换，再归一化；不套美术N的符号修正 |
| 宽度 | 基准 **1.3 CSS px**，原`COLOR_1.B`门控；保留三维方向的投影XY缩短幅度，DPR只乘一次 |
| 深度 | BackSide、LEqual、ZWrite1；**0.0012 world-unit view-depth后推**，只修改clipZ保持屏幕XY |
| 模板 | **Equal3（最终可见Hair）**、writeMask0、所有stencil op Keep，不画到可见Face/Body/背景样本 |
| 双壳 | v05外壳order10保留；内部壳order12；眉眼overlay order30读取原role模板 |
| 颜色/开关 | 沿用v05原色×white-neutral贴图策略；关闭outlines或hairDetails可关闭内部壳；emission pass不画它 |

宽度、B的重标定、XY缩短、depth bias与模板白名单都是**Web presentation policy**；原输入和部分静态state有源证据，不等于恢复原shader。
[离线数值检查](<../../cyrene/export/game-extract/web-hair-outline-v06/shader-audit/implementation-numerics.json>)确认正偏置深度后移、XY漂移0；当前Hair无morph且近单位均匀scale。不能将此结论无条件推广到任意非uniform变换或新投影方式。

### Fail-closed 载入

[loader](<../../web-demo/src/resources/hair-outline-source.js#L31-L83>)只在以下条件**全部满足**后添加属性，否则关闭新增内部壳、保留v05：

1. 实际获取GLB bytes的SHA-256匹配；准确mesh/material名称及GLTF parser关联的mesh/primitive/material索引匹配。
2. 顶点数一致、全顶点唯一映射、0 fallback/0 unresolved；源顶点覆盖完整；三角数量、唯一覆盖、bijection和winding声明齐全。
3. 必需6项 `POSITION/NORMAL/TEXCOORD_0/TEXCOORD_1/COLOR_1/indices` 的维度、编码、字节长与canonical SHA全部匹配。
4. 方向buffer为float32-le×3，长度/数量/SHA一致，每个方向有限且非零；缺失资源、WebCrypto或任一校验失败都不偷偷改用最近点/美术N。

原Mesh来源SHA作为提取审计provenance保存；浏览器不重复加载原解包Mesh，因此不将其误称为运行时重新验证了该源文件。

## 5. 已有校准记录（非最终验收）

- [calibration-01记录](<../../cyrene/export/game-extract/web-hair-outline-v06/calibration-01/hair-outline-verification.json#L5018-L5031>)：同姿态开关改变11268像素，alpha差0，正面固定脸中心ROI差0，右发束ROI改变3869像素。不是相对实机的还原率。
- 实际前视：[关闭内部壳](<../../cyrene/export/game-extract/web-hair-outline-v06/calibration-01/01-front-off.png>) / [默认开启](<../../cyrene/export/game-extract/web-hair-outline-v06/calibration-01/01-front-on.png>)。脸侧双层卷发、耳后内线得到区分，独立评审未见旧式大片根部黑楔；1.3/.0012比1.8候选保守。
- [multiview-01记录](<../../cyrene/export/game-extract/web-hair-outline-v06/multiview-01/hair-outline-verification.json#L5028-L5173>)已有±30°、右60°、俯仰、背面及祈愿开关样本，所列alpha差均0。固定屏幕脸ROI在换角度后可能覆盖Hair，不能把该ROI数值当语义皮肤mask。
- 实际截图：[右60°](<../../cyrene/export/game-extract/web-hair-outline-v06/multiview-01/view-right60-on.png>)、[背面](<../../cyrene/export/game-extract/web-hair-outline-v06/multiview-01/view-back-on.png>)、[祈愿](<../../cyrene/export/game-extract/web-hair-outline-v06/multiview-01/prayer-on.png>)。

## 6. 最终验收

- **74/74单测、build通过**；新增9项[源方向与材质测试](<../../web-demo/tests/resources/hair-outline-source.test.mjs>)。构建仅保留约705KB主包体积警告。
- [内部发束专项](<../../cyrene/export/game-extract/web-hair-outline-v06/hair-qa-final/hair-outline-verification.json>)、[原渲染专项](<../../cyrene/export/game-extract/web-hair-outline-v06/render-qa-final/render-verification.json>)、[完整原功能回归](<../../cyrene/export/game-extract/web-hair-outline-v06/browser-qa-final/browser-verification.json>)均passed，原表情/眨眼/Wink/祈愿/JSON/移动布局继续通过，无shader/console/page/request错误。
- 同姿态前视开关差11205像素，右侧发束ROI差3848，alpha与固定脸中心ROI差0；±30°、60°、俯仰、背面、祈愿所测画面的alpha均不变，关闭后逐像素回到基线。固定ROI在大角度/祈愿下不再对应语义脸部，不能把那些ROI计数误当穿脸。
- 17个小角度采样（azimuth −.04..+.04 rad、步长.005）的描边面积max/min≈**1.031**，没有检测到大面积突跳；所测中心脸ROI/alpha不变。它是限定采样验证，**不是全时间、全角度或所有设备无闪烁的保证**。
- 新增浏览器负例：损坏方向bytes、错误primitive编号、缺少COLOR_1指纹均关闭内部壳，而主viewer仍ready、原toon不降级。零线宽连同零bias也完全关闭内部壳，不出现未挤出的背面填色；非法tuning原子拒绝。
- [原资产hash核验](<../../cyrene/export/game-extract/web-hair-outline-v06/asset-verification.json>)passed：GLB与21 PNG不变。源方向生成器的只读`--verify`重新计算映射、指纹、三角witness及方向bytes，亦passed。
- 已实看正侧背面、俯仰及祈愿；目标双层卷发与耳后边界可见，所看视图未见旧式大片根部黑楔。同一暂停姿态的[之前](<../../cyrene/export/game-extract/web-hair-outline-v06/comparison/before.png>)/[现在](<../../cyrene/export/game-extract/web-hair-outline-v06/comparison/after.png>)为340×480原生DPR2浏览器局部截屏，**没有后期描线**；[记录](<../../cyrene/export/game-extract/web-hair-outline-v06/comparison/verification.json>)确认身体/表情不变。

复验（在当前目录运行，QA输出目录必须为新目录）：

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run test:hair-outline -- --out ../cyrene/export/game-extract/web-hair-outline-v06/hair-qa-new
python -B ../tools/inspection/export-web-hair-outline.py --verify
```

[映射工具](<../../tools/inspection/export-web-hair-outline.py>)默认拒绝覆盖已有包；`--verify`只读。v04/v05及中间校准产物保留，不改写旧报告。
