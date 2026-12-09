> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../INTEGRATION.md) · [使用说明](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；离线提取与对比脚本不在本独立仓中。

# 昔涟头纱上的亮片

星铁 4.6.0 的角色预制体 `Avatar_Cyrene_00` 在头纱物件 `Effect_04` 上启用了 `SkinnedGPUParticles`。组件同时引用这幅头纱的蒙皮网格渲染器和 GPU 粒子渲染组件。后者引用一个平面四边形、亮片材质和同名粒子配置。形态切换会激活挂载这套组件的头纱物件。布面上的蕾丝和星纹来自另一张图集。

## 神环与头纱布面的辉光

**4.6.0 源事实**。神环 `Effect_03` 与后脑白月桂共用 `Cyrene_00_Mat_Deco_D`。神环 1321 个顶点所采样的 `LightMap.A` 均为 79–80，对应材质 ID 2，表中 `_mBloomIntensity2 = 0.35`，线性 `_RimColor2 = (0.37280, 0.24683, 0.52979)`。这里的 alpha 用于材质分类。[月桂采样与材质表](RENDERING.md)

头纱 `Effect_04` 使用 `Eff_Avatar_Cyrene_00_Deco_Effect_02`（`CharacterVeil`），`_mBloomIntensity0 = 0.05`，漫反射渐变贴图为纯白。`_USE_LOD = 1` 关闭布面效果纹理和闪点分支，菲涅耳颜色为零。可见的动态星芒由下文的独立粒子组件生成。

**Web 近似策略**。神环沿用月桂的 3 倍增益，在选择性辉光缓冲中写入线性贴图颜色的 1.05 倍。神环保留深度测试与写入，仅在主画面叠加浅紫掠射边缘，开启发光时亮芯乘 1.15。头纱布面在基础增益上再乘 3，辉光从 0.15 提至 0.45（0.05 × 3 × 3）。头纱保留主画面原色，两个通道都按图集 alpha 做常规透明混合，测试深度但不写入深度，随后绘制亮片。亮片强度独立不变。上述增益与混合方式均为 Web 端校准值。[材质实现](../../src/rendering/cyrene-technique-materials.js)

## 秘技腰后长纱

**4.6.0 源事实**。腰后长纱的网格名为 `Effect_02`，材质为 `Eff_Avatar_Cyrene_00_Deco_Effect_01`，与头纱材质文件名中的编号不同。网格有 514 个顶点、756 个三角形和 36 根蒙皮骨骼。材质启用 5.5 × 5.5 平铺的效果贴图、闪点和菲涅耳分支，布面基础辉光为 0.02。

`StandBy_Fly` 中两根长带的起点都是 `Ribbon_JNT` 的直属子骨。原片段包含 `Root_M` 的旋转，4.6.0 的 60 Hz 采样从第 0 帧到第 167 帧，1.45 秒对应第 87 帧。站立待机和飞行时的父骨朝向不同。

**Web 近似策略**。正式秘技采用方案 B。腰纱挂在 `Root_M` 下，6 根共用骨逐帧跟随站立角色。其余 30 根使用飞行轨道。现有 `waist.glb` 只含根骨以下的轨道，[运行时](../../src/characters/cyrene-waist.js) 用周期曲线拟合飞行根骨旋转，在第 87 帧与原片段对齐。再依次合成飞行时的裙骨和飘带父骨旋转，将两根长带 00 的局部旋转左乘 `inverse(q_live_Ribbon_actor) × q_fly_Ribbon_actor`。两者都在角色空间计算，挂点位置、身体和短带轨道保持原样。

仅修正父骨时，待机定格帧仍有 12 对长尾与裙摆三角面相交。为避开站立裙结，两条长带的 01、02 节向后移 32 毫米、分别向外移 20 毫米，偏移在第 05 节衰减到零。此项调整不改变尾端或挂点。闪点与边缘光的混合增益由 [Web 材质](../../src/rendering/cyrene-waist-material.js) 单独校准。首页和 CLI 的头饰、腰纱及其闪点同步定格在 1.45 秒。全身镜头沿角色中轴取景，同一姿态公转时取景半径固定。

**站立实测**。身体 `body_idle` 和附件均取 1.45 秒，单位为米。骨端取两条长带各自的 07 号关节，网格范围取 514 个蒙皮顶点。

| 方案 B | 左 / 右骨端 X | 网格 X 范围 | 最低 Y | 低于 Y = 0 的顶点数 | 自由段与腿裙相交 |
| --- | --- | --- | ---: | ---: | ---: |
| 修正前 | +1.345 / −0.196 | [−0.875, +1.618] | −0.412829 | 149 | 54 |
| 对齐并避让后 | +0.823 / −0.871 | [−1.098, +0.965] | −0.351684 | 152 | 0 |

历史三角面检测脚本（`studies/cyrene-effect02/clearance.mjs`，不在本独立仓内）单独记录了 68 对腰部接缝与裙摆接触。两种播放方式各以 60 Hz 检查 600 帧，覆盖待机、胸前比心、自抱和挥手切换。长尾自由段与腿裙的相交均为零，短带在部分过渡帧仍与裙摆接触。B 的拖尾保留在脚底参考面以下，姿态变化会改变最低点。仅头部的 A 和抬尾的 C 曾保留于历史试验对比页（已从本独立仓移除）。

**私有资产**。离线导出脚本（`export-effect02-study.py`）位于外部资产提取环境；导出至 `test-results/<NEW_DIR>` 后，可在本仓根目录运行 `node scripts/import-cyrene-waist.mjs --study test-results/<NEW_DIR>`。导入器核对网格和两张贴图的 SHA-256，仅在目标目录不存在时创建 `public/assets/cyrene-waist-v1`。本仓已包含校验后的 `cyrene-waist-v1` 运行资产，正式运行时不读取试验输出目录。

**单测验证**（在项目根目录运行）：

```powershell
node --test tests/rendering/cyrene-veil-sequins.test.mjs tests/rendering/cyrene-technique-materials.test.mjs tests/characters/cyrene-form.test.mjs tests/tooling/runtime-assets.test.mjs
```

## 粒子的生成与外观

| 游戏资源 | 核实的行为 |
| --- | --- |
| `SkinnedGPUParticles_Sequin` 计算着色器 | 配置选用 `Spawn` 和 `Update`。生成程序按线程位置从蒙皮网格取候选顶点。启用顶点色流时，它以顶点色红通道的平方乘以 `_SpawnRate` 作为随机接纳阈值。 |
| `Eff_Avatar_Cyrene_00_SkinnedGPUParticles_Sequin.asset` | `_SpawnRate = 0.7`，`_LifetimeMinMax = (0.1, 2)`，`_FollowRate = 0.95`，`_NormalOffset = -0.01`，`_SpawnSpread = (0.05, 0.2, 0.03)`，`_StartVelocity = (0, 0.003, 0)`。实际每秒数量还取决于派发频率和线程数。 |
| 同名 `.mat` | 片元程序从 3×3 图集按粒子种子选择一格。材质启用 `_BILLBOARD`，尺寸范围为 0–0.039，HDR 色倍率为 `(8.47419, 8.47419, 8.47419, 1)`。 |
| `miHoYo/CRP_Effect/SkinnedGPUParticles/Sequin` 绘制着色器 | 星芒图案的 alpha 乘以生命曲线 alpha，结果低于 0.5 时裁切。通过裁切的像素按 `SrcAlpha / OneMinusSrcAlpha` 混合。最终亮度受场景主光和曝光影响。 |

终结技第二段的附加动画给出了亮片出现的具体时刻。网格路径哈希匹配 `Effect_04`，颜色四分量共享 `CRC32("_Color")` 的低 28 位。在该片段内，RGB 保持 8.47419，alpha 从初始 0 于 1.1 秒变为 1，直到 3.9167 秒的末帧。`Effect_03` 神环也在同一帧激活。[本机解出的动画曲线](../../cyrene/export/game-extract/expressions-v01/decoded-cyrene-v02/clips/0079__Eff_Avatar_Cyrene_00_Skill03_SkinnedGPUParticles_02__-4499859350954824908.curves.json)

## 粒子材质的四张纹理

| 绑定 | 纹理 | 采样 |
| --- | --- | --- |
| `_MainTex` | `IconRankStar_02B` | 256×256 的透明底图集，九格包含四芒星、细多芒星、圆点和碎钻。图案来自 alpha。 |
| `_ColorRandom` | `Eff_Avatar_Cyrene_00_SkinnedGPUParticles_ColorRandom` | 每粒随机取冷粉、淡紫或浅蓝色，使用 sRGB。 |
| `_ColorOverLifetime` | `Eff_Avatar_Cyrene_00_SkinnedGPUParticles_ColorOverLifetime02` | 白色 RGB。Alpha 在第 43/255 处达到 1，之后衰减至接近零。 |
| `_ScaleOverLifetime` | `Eff_Avatar_Cyrene_00_SkinnedGPUParticles_ScaleOverLifetime` | 线性尺寸曲线，在 112/255 至 119/255 处达到最大，之后逐渐收小。 |

三条曲线的原图均为 256×2，两行相同。全部四张纹理均为双线性过滤、边缘钳制、单级 mip；离线提取脚本（`export-cyrene-technique-texture.py`）位于外部资产提取环境，本仓已包含校验后的 `public/assets/cyrene-technique-v1/` 纹理资产。

## 本机 4.6.0 的定位信息

| 对象 | Unity CAB 或容器 | PathID |
| --- | --- | --- |
| 头纱上的 `SkinnedGPUParticles` | `CAB-8ff1513756b42827caa0a63f66b25fae` | `-8618131383591537618` |
| 同物件的 GPU 渲染组件、头纱蒙皮渲染器 | 同一 CAB | `-2564426702252510168`、`4888074278109101725` |
| 亮片粒子配置 | `CAB-47df6e32e22fe586e9b5af238b24ffb5` | `-138767417877013605` |
| 亮片材质 | `CAB-a363614d95a506e23dfe69194e9d7e3b` | `-6349691185818198614` |
| 生成与更新的计算着色器 | `CAB-d140c6d290d70e92fb3a5e385720ea83` | `-5347992668897516025` |
| 绘制着色器 | 同一 CAB | `646395286776901101` |
