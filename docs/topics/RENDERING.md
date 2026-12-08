> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 渲染证据与 Web 近似边界

> 状态：本文件保留v04/v05源数据调查及历史验收；最新v06已接入原切线的内部发束描边，见[专门说明](<HAIR-OUTLINE.md>)。没有运行游戏客户端，也没有恢复完整游戏shader程序；原输入、已验证静态state和新Web公式保持分层。
>
> 文件链接以本目录为基准；文本证据附行号。GLB/PNG 的分析来自现有二进制资产，无法附文本行号，已单独标成“本次数值分析”。本文是新增文档，不覆盖旧提取产物。

## 1. 证据等级

1. **源事实**：原 Material 保存值、Shader 属性声明及默认值、已解析的序列化状态、原 Mesh/Texture 数据。
2. **导出事实**：当前 [manifest](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json>) 和 [GLB](<../../web-demo/public/assets/cyrene-v3-prayer-face/avatar.glb>) 的材质、primitive、属性及纹理对应。
3. **分析结论**：读取上述几何/纹理得到的 UV、空间范围、通道分布；不是原 shader 方程的证明。
4. **Web policy**：选择性 bloom、眉眼穿发合成、描边挤出和 mipmap/抗锯齿等浏览器策略。即使使用原参数，也不能称为原游戏渲染还原。

[原 shader 提取记录](<../../cyrene/export/game-extract/render-tests/material-v01/shaders02/selected-shaders.json#L30-L38>)明确记录 `completeParsedForm=false`、`shaderSourceRecovered=false`。[静态状态解析范围](<../../cyrene/export/game-extract/render-tests/material-v01/shaders-prefix01/effective-material-state.json#L1-L12>)仅覆盖第一个 subshader 的**第一个 pass**，不包含运行时覆盖、完整程序和后续 pass。

当前 [manifest 的 fallback 说明](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L4124-L4138>)明确：原 shader 未恢复，EyeShadow 特殊 stencil/multiply pass 未复现，Face_Mask 自定义 GBuffer 网格与 Blender 描边壳未导出。

## 2. 白月桂究竟在哪里

### 2.1 原角色、网格、材质与导出对应

**白月桂外圈的叶片和枝条属于角色 Body 网格第 3 号材质槽（从 0 开始），不是 Hair 网格，也不是 Body_S 的前侧花形饰物。**

| 项目 | 已核实值与证据 |
| --- | --- |
| 原角色层级 | `/Player_Maid_Cyrene_00/Body`；[renderer 映射](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/renderer-materials.json#L2-L30>) |
| 原 Mesh | `Body`，PathID `-5669026649739472293`，CAB `CAB-698ce686953ea02b2fdd8beb97f44282`；[原网格元数据](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/meshes/Body__-5669026649739472293.json#L1-L12>) |
| 原 Material | `Cyrene_00_Mat_Deco_D`，PathID `-6074852013368155780`，CAB `CAB-3a6b106124b53461b06b28ba45cb1bea`；[材质身份](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/materials/CAB-3a6b106124b53461b06b28ba45cb1bea__-6074852013368155780.json#L1-L9>)、[Body slot 3 映射](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/renderer-materials.json#L4470-L4494>) |
| 原 submesh | `firstByte=185706`，`indexCount=3543`，即 1181 个三角形；[原 submesh 3](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/meshes/Body__-5669026649739472293.json#L642111-L642130>) |
| Web 对应 | `WEB__Cyrene_00_Mat_Deco_D`，glTF material 3，Body primitive 3；[manifest 身份](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L2345-L2359>)、[primitive 对应](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3003-L3009>) |
| 源资源位置 | 原材质和原网格均来自 `e75b7711d2627de1406111d4646efabe.block`，材质 bundleOffset `169025`，网格 bundleOffset `1377913`；完整原安装路径见上面的身份记录。本轮只读已有解包文件，没有读取或运行游戏客户端。 |

本次数值分析：[当前 GLB](<../../web-demo/public/assets/cyrene-v3-prayer-face/avatar.glb>) 中该 primitive 有 **1105 个导出顶点、1181 个三角形**，rest-space bounds 为：

```text
X = [-0.131348,  0.132798]
Y = [ 1.449110,  1.687219]
Z = [-0.119483, -0.001593]
```

全部位于头部后侧外圈，几何分量表现为重复叶片及细枝。1105 是导出 primitive 的实际顶点数，不应拿原 submesh 元数据的 `vertexCount=3464` 跨范围值直接替换。

### 2.2 提取贴图和数值资源

| 作用 | 原提取资源 | Web 资源与元数据 |
| --- | --- | --- |
| 主色 | [Deco Color 原 PNG](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/textures/Avatar_Cyrene_00_Deco_Color_A__8153228100236869957.png>) | [Web Deco Color](<../../web-demo/public/assets/cyrene-v3-prayer-face/textures/Avatar_Cyrene_00_Deco_Color_A__8153228100236869957.png>)；2048×2048、sRGB、BC7、Repeat、Bilinear、aniso 1、mipCount 1；[metadata](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L2490-L2531>) |
| LightMap | [Deco LightMap 原 PNG](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/textures/Avatar_Cyrene_00_Deco_LightMap__-8786407215347266098.png>) | [Web Deco LightMap](<../../web-demo/public/assets/cyrene-v3-prayer-face/textures/Avatar_Cyrene_00_Deco_LightMap__-8786407215347266098.png>)；1024×1024、linear、BC7、Repeat、Bilinear、aniso 1、mipCount 1；[metadata](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L2447-L2488>) |
| Material LUT | [原 RGBAHalf 数值](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/textures/CAB-a871fdedd69da7f7e0dc92c9fc1a8dcc__2707760413753355438.rgba-half.json>) | [Web RGBAHalf 数值](<../../web-demo/public/assets/cyrene-v3-prayer-face/textures/CAB-a871fdedd69da7f7e0dc92c9fc1a8dcc__2707760413753355438.rgba-half.json>)；8×8、Point/Clamp；[manifest](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L2533-L2580>)注明 LUT 路由未恢复，PNG 会丢失数值精度。 |

Deco 为源 `_IS_DUALFACE` 材质，front 使用 UV0、back 使用 UV1；[manifest](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L2947-L2997>)。GLB UV 已处理 V 翻转，外置 PNG 用 `flipY=false`，不要再次翻转网格 UV；[UV 约定](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L2529-L2530>)。

### 2.3 发光和 mask：知道什么，不知道什么

**源事实：**

- Deco 保存 `_EmissionIntensity=1`、`_EmissionThreshold=0`、`_UsingDitherAlpha=1`；[manifest](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L2670-L2739>)。
- 保存 `_mBloomIntensity2=0.35`、`_mBloomIntensity3=0.35`，其他已保存槽为 `0.02/0.03`；[原 Material](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/materials/CAB-3a6b106124b53461b06b28ba45cb1bea__-6074852013368155780.json#L282-L309>)、[manifest](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L2733-L2739>)。
- 原 Shader 对 LightMap 的声明是 **R=specular intensity、G=diffuse threshold、B=specular threshold、A=material id**；[属性声明](<../../cyrene/export/game-extract/render-tests/material-v01/shaders02/shaders/CAB-d140c6d290d70e92fb3a5e385720ea83__-7016092255023927970.properties.json#L441-L456>)。**LightMap.A 是材质分类通道，不是已证明的 emission mask。**
- [Deco 原 Material](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/materials/CAB-3a6b106124b53461b06b28ba45cb1bea__-6074852013368155780.json>)没有保存 `_EmissionTex` 绑定。Shader 虽声明 `_EmissionTex`，默认是 **black**，`_EmissionTintColor` 默认 `(1,1,1,1)`；[属性声明](<../../cyrene/export/game-extract/render-tests/material-v01/shaders02/shaders/CAB-d140c6d290d70e92fb3a5e385720ea83__-7016092255023927970.properties.json#L6451-L6479>)。不能仅凭 intensity=1 推断专用发光贴图已启用。

**本次数值分析：**

对 [当前 GLB](<../../web-demo/public/assets/cyrene-v3-prayer-face/avatar.glb>) 的 Body primitive 3，在 UV0/UV1 各采样“全部 1105 顶点 + 1181 三角中心”，每通道共 **2286 点**；对重复 UV 先取小数部分，读取原尺寸 PNG 的最近 texel。这是静态覆盖抽样，不是 GPU 的逐片元/双线性采样复现。

- 主色全部近白，主值 `(235,238,240)`；alpha 主值为 `255` 和 `252`，有少量压缩/边缘差异。**MainTex.A 并非局部亮暗发光图。**
- UV0 的 LightMap：`(255,255,0,112)` 1148 点，`(255,255,0,80)` 789 点，`(255,255,0,79)` 317 点，其余为少量边缘或 BC7 差异。
- UV0/UV1 的 LightMap.A 抽样均落在 **79..113**。叶片中心常为 `112`，枝条常为 `79/80`；例如 repeat 后 UV `(0.4,0.095)` 与 `(0.0529,0.85)`。
- 主色、空间范围和 UV0/UV1 抽样一致支持该 primitive 是整圈白月桂，未发现服装区域混入。

**建议 Web policy：**

1. 选择性 bloom 首先按 **Deco_D / Body primitive 3** 限定，不要只按贴图名识别。`Effect_D` 也绑定相同 Deco 贴图；[Effect_D 绑定](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L1677-L1840>)。
2. 可将 LightMap.A 的 **`[64/255,128/255)`** 区间作为本角色已采样月桂区域的二级门控，并为边缘留软过渡；不要精确比较 `A==80/255` 或 `112/255`。
3. “第 2/3 档”的解释属于分桶近似，**ID 编码及 LUT 方程未还原**。旧 [lightingRecipe](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3781-L3801>) 的 `round(A*255/32)` 本来就标为假设，且实际诊断固定 row 0；直接用于新 bloom 会把 80/112 推到不同档位。不要把旧诊断字符串当源方程。
4. 原 `0.35` 可作发光/bloom强度参考；HDR 提升、亮度阈值、核半径和合成增益属于 Web 调色，须另行标注。屏幕 glow 不是让整个角色或整个共享贴图统一增亮。
5. 辉光应仍受脸、头发及其他前景深度遮挡；背面月桂不能穿脸发光。透明裁切仍独立遵循原 `_FRAGMENT_CLIP` / `_AlphaCutoff=0.021`；[alpha 证据](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L2947-L2982>)。

## 3. Hair：透眉眼、多 pass 与 stencil

### 3.1 确定的源参数

[Hair 保存参数](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3245-L3264>)：

```text
_HairBlendWeight    = 0.828
_HairBlendOffset    = -0.209
_OutlineBlendWeight = 0.28
_OutlineNormalFrom  = 1
_OutlineWidth       = 0.03
```

[Hair keyword](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3351-L3366>)包含 `_OUTLINENORMALFROM_TANGENT`、`_RAMP_OUTLINE`、`_RIM_BACKLIGHT_ON`，没有保存禁用 pass。

[Hair prefix](<../../cyrene/export/game-extract/render-tests/material-v01/shaders-prefix01/CAB-d140c6d290d70e92fb3a5e385720ea83__-8335713502764873453.prefix.json#L3978-L3982>)记录 **1 个 subshader、9 个 pass**。“多 pass”是源事实；“双 pass”只能是 Web 简化策略，不能说原 shader 只有两个 pass。

已解析的首 pass：

- `ForwardEmission`，tag `Geometry+20` / `Opaque`；[状态](<../../cyrene/export/game-extract/render-tests/material-v01/shaders-prefix01/effective-material-state.json#L2509-L2527>)。
- `ZTest=4`（LEqual）、`ZWrite=0`、Cull 默认 `2`（Back）；[状态](<../../cyrene/export/game-extract/render-tests/material-v01/shaders-prefix01/effective-material-state.json#L2547-L2566>)。
- RT0 `Blend One One`，加法；[状态](<../../cyrene/export/game-extract/render-tests/material-v01/shaders-prefix01/effective-material-state.json#L2694-L2728>)。
- Forward stencil ref 默认 `1`、comp 默认 `8`（Always），pass/fail/zFail Keep；[状态](<../../cyrene/export/game-extract/render-tests/material-v01/shaders-prefix01/effective-material-state.json#L2605-L2642>)。

**这不是普通半透明本体 pass 的状态证明。** 后续 pass、运行时顺序、blend 方程未恢复。

[Hair stencil 属性声明](<../../cyrene/export/game-extract/render-tests/material-v01/shaders02/shaders/CAB-d140c6d290d70e92fb3a5e385720ea83__-8335713502764873453.properties.json#L2672-L2845>)：

| Shader 默认值 | 数值 |
| --- | --- |
| `_StencilEye` / `_StencilRef` | 17 / 17 |
| `_HairStencilOp` | 2（Replace） |
| `_HairStencilComp` | 6（NotEqual） |
| `_HairStencilMask` | 0 |
| `_FixBackEyeStencil` | 0 |
| `_EyeMaskStencilOp` | 2（Replace） |
| `_ForwardStencilRef` / `_ForwardStencilComp` | 1 / 8 |
| `_OutlineStencilComp` | 8 |

这些是声明默认值，**不代表所有后续 pass 的实际状态**，也不能忽略运行时覆盖。

### 3.2 Face 的眉眼证据与易误用通道

- Face 保存 `_StencilFace=16`；[manifest](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3602-L3624>)。
- [Face shader 默认值](<../../cyrene/export/game-extract/render-tests/material-v01/shaders02/shaders/CAB-d140c6d290d70e92fb3a5e385720ea83__-7682587881522096242.properties.json#L2194-L2313>)为 `_StencilEye=17`、`_StencilFace=31`、`_StencilMask=254`（Write Mask）、`_StencilComp=8`、`_StencilOP=2`、`_EyeMaskStencilComp=8`、`_EyeMaskStencilOp=2`。**Face 保存的 16 优先于默认 31。**
- `_FaceMap` 的 R 是 specular field、A 是 distance field；`_FaceExpression` 的 RGB 是 Cheek/Shy/Shadow；[属性语义](<../../cyrene/export/game-extract/render-tests/material-v01/shaders02/shaders/CAB-d140c6d290d70e92fb3a5e385720ea83__-7682587881522096242.properties.json#L232-L252>)。它们不是已声明的眉眼穿发 mask。
- 原 [Face_Mask 网格](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/meshes/Face_Mask__-6413856767685489888.json#L1-L12>)存在且只有 114 顶点，但它是被 Web 省略的自定义 GBuffer 网格，不能仅凭名字认定它就是眼眉专用 mask。
- Face 主材质是同一个 primitive 1、4248 三角形；[导出对应](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3747-L3753>)。当前没有独立命名的眉毛材质。

本次数值分析，[当前 GLB](<../../web-demo/public/assets/cyrene-v3-prayer-face/avatar.glb>) 中：

- 两侧眉毛岛各 28 顶点，主要权重分别属于 `eyebrow_Inn/Mid/Out_L/R`；UV0 约 `U=[0.3367,0.6587]、V=[0.8235,0.8645]`，对应 [Face Color](<../../web-demo/public/assets/cyrene-v3-prayer-face/textures/Avatar_Cyrene_00_Face_Color__-9146300784841977531.png>) 下方眉毛岛。
- 眼球/虹膜独立岛分别 123/122 顶点，纯 `eyeEnd_L/R` 权重，UV0 约 `U=[0.0176,0.2432]、V=[0.7266,0.9807]`。
- 眉毛和虹膜的 `COLOR_1` 都可为 `(255,0,0,0)/255`，这不是唯一分类标记。
- **不要把 `COLOR_1.G>0.5` 当眼眉 mask**：G=230 的 138 顶点在嘴唇（lip 骨权重，Y≈1.402）；G=252/255 的两组各 82 顶点在左右脸颊。
- 主色 alpha 也不是普通透明度：皮肤、虹膜、眼白、睫毛样点的 alpha 可为 0；[manifest](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3743-L3745>)明确禁止将 MainTex alpha 无条件用作通用 opacity。

**建议 Web policy：**保留不透明头发主体，仅对明确筛选的眉眼几何/UV mask 在前侧刘海遮挡区域做受控合成；限制视角与深度，避免后脑透眼或整脸蒙透。`0.828/-0.209` 可保留为源参数参考，但角度映射、opacity 映射与 pass 顺序必须标为 Web 近似。不要将全头 `opacity=0.828` 说成源还原。

## 4. 描边：颜色、宽度、顶点色、方向

### 4.1 源事实与当前缺口

- Shader 明文写明 **Vertex Color B = outline width**；[Body 帮助文本](<../../cyrene/export/game-extract/render-tests/material-v01/shaders02/shaders/CAB-d140c6d290d70e92fb3a5e385720ea83__-7016092255023927970.properties.json#L4-L9>)。
- `_OutlineNormalFrom` 枚举是 `Normal, Tangent, UV2`；[Hair 声明](<../../cyrene/export/game-extract/render-tests/material-v01/shaders02/shaders/CAB-d140c6d290d70e92fb3a5e385720ea83__-8335713502764873453.properties.json#L1046-L1057>)。保存值为 1 且启用 `_OUTLINENORMALFROM_TANGENT`，支持“原意使用 tangent”，不支持“当前 glTF NORMAL 就是原描边方向”。
- 原 Body/Hair/Face 宽度分别 `0.04/0.03/0.04`；[Body](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L694-L697>)、[Hair](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3248-L3252>)、[Face](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3613-L3618>)。源单位、投影/距离补偿未知，不可直接当世界米数或像素宽度。
- 当前导出明确 `export_tangents=False`；[导出配置](<../../tools/blender-automation/export_cyrene_web_demo.py#L554-L558>)。对 [当前 GLB](<../../web-demo/public/assets/cyrene-v3-prayer-face/avatar.glb>) 逐 primitive 检查也确认**没有 TANGENT 属性**。
- 原 tangent 仍在 [Body 原 Mesh](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/meshes/Body__-5669026649739472293.json#L181889>)、[Hair 原 Mesh](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/meshes/Hair__-2766121499668695016.json>)；Blender 准备过程另存 `SourceTangent` / `SourceTangentW`；[恢复逻辑](<../../tools/blender-automation/prepare_town_materials.py#L387-L394>)。
- 本次数值分析确认源 mask 在当前 GLB 的 **`COLOR_1`**；`COLOR_0` 与 Body/Hair 的 `COLOR_2` 是白色。典型 B 为 `128/255`：Hair 的 5885/5934 顶点为该值，Deco 的 1105 顶点全部为该值。不要误用全白 `COLOR_0.B`。

### 4.2 原色可以使用，但混合方程未知

- Hair `_OutlineColor0=(0.6698113,0.18325026,0.5060477,1)`；[保存颜色](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3272-L3277>)。
- Hair 另绑定 [原 Outline PNG](<../../cyrene/export/game-extract/render-tests/material-v01/extract03/textures/Avatar_Cyrene_00_Hair_Outline__-8068776058957800905.png>) / [Web Outline PNG](<../../web-demo/public/assets/cyrene-v3-prayer-face/textures/Avatar_Cyrene_00_Hair_Outline__-8068776058957800905.png>)，128×128、sRGB、Repeat/Bilinear、mipCount 1；[绑定证据](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3201-L3242>)。
- Body_D 有八个保存的 outline color，例如 `_OutlineColor1=(0.32159624,0.17924526,0.35849056,1)`；[完整颜色组](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L784-L831>)。
- Face `_OutlineColor=(0.54901963,0.36862746,0.3647059,1)`；[保存颜色](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3693-L3698>)。

`OutlineColorTex`、`_OutlineBlendWeight=0.28` 和颜色常量是真实输入，但 `mix(tex, color, 0.28)` 或反向混合**不是已恢复的方程**；颜色空间、视角/距离作用与 ramp/LUT 路由也不能凭属性名认定。

**建议 Web policy：**用 `COLOR_1.B` 调制经过镜头校准的轮廓宽度；缺少原 tangent 时明确使用 NORMAL fallback，必要时限定 Body 的服装槽与 Hair，避免对白月桂、脸部小几何统一粗描边。正确处理 skinned transform，保持背面壳/深度关系，不通过大幅 polygonOffset 掩盖所有问题。[既有 Blender 描边说明](<../../tools/blender-automation/town_outline.py#L9-L35>)同样将宽度及归一化 tangent 挤出标为近似。

### 4.3 不重导出 GLB 的 tangent 后续路线

只读尝试了 `POSITION + UV0 + UV1 + COLOR_1` 键（小数 4 位量化，后验最大差小于 `2e-5`）：源坐标到 GLB 为 X 取反、Y/Z 保留，UV V 取 `1-V`。

| primitive | 直接匹配 / 导出顶点数 | 相同键下有不同源 tangent 候选的导出顶点数 |
| --- | ---: | ---: |
| Body 0 | 5882 / 5894 | 0 |
| Body 1 | 19952 / 20464 | 24 |
| Hair 0 | 5917 / 5934 | 38 |

未匹配点可能需要跨量化边界容差查找；候选冲突必须继续用源 submesh、法线、三角邻接或 skin 对应验证。已匹配点的源法线与 GLB NORMAL 最大角差约 Body <0.175°、Hair 0.638°。**这些结果不是完整映射验收，也不能按最近位置取第一条 tangent。** 后续可生成经过唯一性/误差检查的小型 sidecar，而不是重导整个动画 GLB；本轮未生成 sidecar。

## 5. 摩尔纹与 mipmap 新策略

### 5.1 源证据不等于浏览器最佳采样

关键纹理 metadata 多为 `mipCount=1`、`filterMode=1`（Bilinear）、`aniso=1`，例如 [Hair Color](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L3158-L3199>)、[Deco Color](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L2490-L2531>)。这证明提取的资源/设置是什么，**不证明游戏运行时所有 LOD、后处理或抗锯齿状态都相同**。

高频衣纹、细发纹、薄枝条在缩小时容易产生采样混叠；描边壳与本体的近共面关系又可能产生另一类闪烁。没有对当前浏览器像素和相机运动验证前，不应把所有“摩尔纹”归为同一根因。

### 5.2 建议的 Web policy，等待实现与验证

| 数据类型 | 建议 |
| --- | --- |
| 连续 RGB 主色、连续描边色图 | 在 GPU 生成 mipmap；缩小使用三线性过滤，按设备上限设置合理 anisotropy。只改运行时采样，不覆盖原 PNG。 |
| LightMap 的连续照明通道 | 可评估平滑/LOD，但保留 linear 数据色域，不当 sRGB。 |
| LightMap.A 材质 ID / 新月桂门控 | 避免把跨材质 mip 平均值误当新 ID。可单独选择无 mip 分类采样，或使用稳定区间门控与边缘软化；分类规则是 Web policy。 |
| Ramp、离散 Material LUT | 保持行/texel语义；不能对所有纹理一键生成 mip、改成各向异性过滤。[8×8 RGBAHalf LUT](<../../web-demo/public/assets/cyrene-v3-prayer-face/manifest.json#L2533-L2580>)尤其不能改用有损 PNG 数值。 |
| 细小几何与硬阈值 | 配合 MSAA/后处理 AA、适当输出分辨率、导数感知阈值；不要用新的高频 Bayer/dither 图案代替问题。 |
| 深度冲突 | 独立检查壳厚、正反面、重复表面、depthWrite/depthTest；mipmap 不能修复真实 z-fighting。 |

这套策略有意不同于逐项照搬源 `mipCount=1`，应称为 **Web 抗混叠采样策略**，而不是声称提取到了新的原游戏采样模式。

## 6. v04 实现与验收记录（2026-10-22）

本节保留v04验收；后续用户要求更明显的描边，最新校准与验收见第7节。

实际代码入口：[材质/着色](<../../web-demo/src/rendering/avatar-materials.js>)、[骨骼部位筛选](<../../web-demo/src/rendering/avatar-render-geometry.js>)、[采样策略](<../../web-demo/src/rendering/render-policy.js>)、[线性色域/MSAA/选择性辉光](<../../web-demo/src/rendering/avatar-render-pipeline.js>)。原材质参数与前述源事实不改写；当前Web执行策略是：

- Hair主体不透明；raw index连通分量＋骨权＋已审计UV岛筛选出**52眉毛＋374上睫毛/眼角三角形**，不含iris、主体脸皮、嘴。共享源骨架，只有最终可见Hair stencil才绘制，新的正面视角淡出避免后脑透脸。`1−.828=.172`是新Web透射映射，`-.209`仅保留证据、不猜其角度意义。
- 描边使用原`COLOR_1.B`、保存的OutlineWidth比例和Hair原色/纹理，基准1.15 CSS px；NORMAL背面壳按部位stencil限制。原TANGENT缺失仍未修复，不称原游戏内部线条全部复现。
- Deco月桂用原`.35 × 新Web增益3`，A区间软门控和1.15亮芯为新策略；单独发光层仍渲染全角色深度遮挡，Gaussian后合成强度.65。衣服/皮肤没有亮度阈值泛光。
- 空间图生成mipmap＋三线性，标准最高8×各向异性；ramp无mipmap。标准DPR 1.5～2、MSAA最高4；节能DPR≤1、最高2且保留mipmap。实际样本数受设备上限限制，不承诺所有设备达到60/30fps预算。
- 透明裁切保留源阈值，**存活样本alpha=1、A2C关闭**。独立像素试验证明“分数alpha＋A2C”会重复应用覆盖率、把已不透明背景alpha降至1以下；不能仅靠RGB预乘修正。MSAA负责几何边缘，toon明暗带另有导数平滑，不新增Bayer/dither图案。

### 已通过

- **63/63单测及生产build**，仅保留约693kB的Vite主包体积提示。[渲染单测](<../../web-demo/tests/rendering/render-policy.test.mjs>)覆盖空间图/ramp区别、精确部位白名单、共享骨架、同尺寸MSAA质量切换重新分配以及幂等释放。
- [最终渲染专项报告](<../../cyrene/export/game-extract/web-render-v04/render-qa-final/render-verification.json>) **passed / errors=[]**；使用[浏览器脚本](<../../web-demo/scripts/verify/verify-rendering.mjs>)在同一个暂停姿态中立即读取GPU像素。1245×1185绘制缓冲、差异阈值>1/255：透发开关改变690像素，范围仅眉睫；发光开关改变25628像素，仅头顶月桂周围，两者画面下部（y>0.6H）差异均0；描边开关改变9991像素；全部开关复位后逐像素一致。
- 实际侧视、背视、闭眼微笑与祈愿截图均保存；**后脑视角透发开关像素差0**。正/背面不以全局FrontSide裁切掩盖问题。黑/白CSS背景、标准↔节能往返及390px移动布局检查通过。
- [最终完整浏览器报告](<../../cyrene/export/game-extract/web-render-v04/browser-qa-final/browser-verification.json>) **passed**，shader、console、page、request errors均0。Chrome headless / WebGL2，实际ANGLE Radeon RX6750 GRE；9种持有表情、Wink、祈愿锁脸/自然闭眼、零强度、退出恢复最新脸/腮红、暂停、快速反向、旧JSON及移动布局10组既有检查通过。不把该台设备结果推广为全部手机性能保证。
- [原资产hash验证](<../../cyrene/export/game-extract/web-render-v04/asset-verification.json>)通过；[验证脚本](<../../web-demo/scripts/legacy/verify-render-assets.mjs>)核对原v03 GLB和**21张PNG**。GLB仍为`87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c`，本轮不重导/覆盖源模型、动画或贴图。
- [独立代码复核](<../../cyrene/export/game-extract/web-render-v04-analysis/final-code-review.md>)实际检查所选389顶点×21动画采样点，辅助网格与源Face本地/世界坐标误差全0。A2C覆盖率和同尺寸sample数切换两个发现均已修复后再做正式QA。

实际查看：[最终正面](<../../cyrene/export/game-extract/web-render-v04/render-qa-final/10-final-portrait.png>)、[背面](<../../cyrene/export/game-extract/web-render-v04/render-qa-final/08-orbit-back.png>)、[白背景](<../../cyrene/export/game-extract/web-render-v04/render-qa-final/04-alpha-white.png>)、[完整QA的祈愿自然闭眼](<../../cyrene/export/game-extract/web-render-v04/browser-qa-final/batch3-pray-native-closed.png>)。暂停截图的15fps是暂停刷新预算，不是实时动画性能测量。

### 验证范围与剩余限制

- 摩尔纹依据是旧无mipmap/各向异性实际未启用的实现缺陷、细纹前后实际截图及新采样状态；**没有给出全角度动态摩尔纹消除率**，也没有原游戏TAA可作逐帧复现。左右45°的全部姿态组合和跨手机GPU尚未穷尽验证。
- [原几何审查](<../../cyrene/export/game-extract/web-render-v04-analysis/review-findings.md>)未发现大范围服装重复面；极少数近共面发片仍保留，不能把所有未来闪烁都说成纹理问题。mipmap不修复真实z-fighting。
- 原TANGENT、游戏光照/SDF/完整9-pass shader和运行时混合方程仍未还原。原GLB不变也不等于Web渲染是逐像素游戏复刻。
- 早期render-qa-01把尚在阻尼运动的相机画面作A/B比较而失败；后改为等待实际连续渲染帧相机收敛，同时修复镜头回正残留阻尼。render-qa-02是A2C修复前的中间验收，**本节只以render-qa-final和browser-qa-final为正式结果**；旧报告全部保留。

## 7. v05 描边可见度修正

用户补充实机图并指出“描边不够明显”。此次仅调整[描边策略](<../../web-demo/src/rendering/render-policy.js>)与[描边Shader](<../../web-demo/src/rendering/avatar-materials.js>)，不改主色照明、月桂bloom、透发、骨骼或资产。

### 原因与修正

1. 原[Hair Outline图](<../../web-demo/public/assets/cyrene-v3-prayer-face/textures/Avatar_Cyrene_00_Hair_Outline__-8068776058957800905.png>)大面积为白/浅蓝，v04线性`mix(原色,贴图,.28)`显著提亮轮廓。现在采用原色×`mix(白,贴图,.28)`，白色不再冲淡原色，再以Hair `.82`、Body/Face `.9`线性增益适度加深。这是明确Web乘色校准，不冒称恢复原混合公式。
2. 本次直接读取原[GLB](<../../web-demo/public/assets/cyrene-v3-prayer-face/avatar.glb>)：Face的`COLOR_1.B`为0的顶点有**2986/3172**，其余186为128/255。不能把衣发宽度mask原样套到未还原的Face pass；现在Face采用单独轮廓宽度，衣发继续使用原B，保留Hair47个及Body_S99个B=0顶点的零宽度。
3. Hair基准从v04的`.03/.04×1.15=.8625`提高到**1.8 CSS px**；Body **1.65 CSS px**，Face **1.2 CSS px**。各自仍乘原OutlineWidth相对其角色基准的比例，明确源width=0继续禁用。
4. 旧法线`abs(z)>.82`裁切过早去掉正面刘海边线，改为Hair `.995`、其余`.98`。保留BackSide壳、深度偏置/测试和自身stencil排除，不用关闭深度测试把轮廓硬贴到眼睛上，也不为加粗启用A2C或去掉mipmap。

描边参数由`outlineStyles`诊断公开，实际draw-buffer宽度始终等于CSS宽度×DPR；不会在节能模式再次额外缩细。当前仍缺原TANGENT，不声称全体发束内部线条或所有角度均等同游戏原shader。

### 验收

- **65/65单测与build通过**，新增2项描边回归；Vite仅提示约694kB主包体积。
- [v05渲染专项](<../../cyrene/export/game-extract/web-outline-v05/render-qa-final/render-verification.json>)与[完整功能QA](<../../cyrene/export/game-extract/web-outline-v05/browser-qa-final/browser-verification.json>)均passed，无shader/console/page/request错误。测试核对三类真实宽度、Face独立mask、乘色策略及标准/节能DPR宽度比例；原表情/祈愿/眨眼/Wink契约继续通过。
- 暂停同姿态的描边开关对照影响16311像素，开关复位后逐像素一致；此数字是有/无当前描边的差异面积，**不是相对实机的还原率，也不是不同运行时刻的旧/新版像素比较**。
- 已实看[正面](<../../cyrene/export/game-extract/web-outline-v05/render-qa-final/10-final-portrait.png>)、[侧面](<../../cyrene/export/game-extract/web-outline-v05/render-qa-final/08-orbit-side.png>)、[背面](<../../cyrene/export/game-extract/web-outline-v05/render-qa-final/08-orbit-back.png>)和[祈愿](<../../cyrene/export/game-extract/web-outline-v05/render-qa-final/06-prayer-natural-closed.png>)；这些视图中未见粗壳遮脸，头发/肩臂外缘及下颌更清楚。
- [DPR2细节图](<../../cyrene/export/game-extract/web-outline-v05/closeup/outline-detail.png>)是浏览器原生940×1240局部截屏，非后期描线/放大重绘；[细节检查记录](<../../cyrene/export/game-extract/web-outline-v05/closeup/verification.json>)确认DPR2及正确像素宽度、shader errors=[]。
