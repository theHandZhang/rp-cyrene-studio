> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 昔涟 · 袖片与胸前衣料色调一致性

用户截图指出肩臂衣服偏灰白、胸前偏淡紫。本轮只修正**两侧袖片、肩部中性衣料和前／后肩部连接衣带**，继续保留用户选定的暖桃 v2 配色、头发无动态暗部、头发 1.06 倍提亮及肤色 1.16 提亮。不是重新采用已撤回的室内 v3，也不是全局曝光或贴图改色。

刷新 **http://127.0.0.1:4175/**，保持「实机参考色调」开启即可。

- [同姿态修复前／后对照](<../../web-demo/test-results/sleeve-cloth-final-dpr2-1793435762/comparison.html>)
- [肩臂近景修复后](<../../web-demo/test-results/sleeve-cloth-final-dpr2-1793435762/sleeves-right-after.png>)

## 原因与范围

实际模型射线探测确认：胸前使用 `Cyrene_00_Mat_Body_S`，袖片使用单独的 `Cyrene_00_Mat_Effect_D`。二者取到的中性底色都为约 `235,238,240`，但 Effect_D 之前没有进入胸前的参考配色路径，因而显示灰白而非淡紫。

**不能直接给整个 Effect_D 套身体配方**：它还包含头部发片、饰件和腰部片段，并且正反面使用不同 UV、带 alpha clip。

- [cyrene-sleeve-cloth.js](<../../web-demo/src/rendering/cyrene-sleeve-cloth.js>) 绑定当前 GLB SHA256、精确材质名、2977 顶点／2889 三角形及源索引拓扑。按原蒙皮归属选择完整连通分量，不按当前世界高度或屏幕位置硬裁。
- 肩部／肩带骨骼占分量权重多数的部分入选；另外纳入四个已核验的前后肩部连接衣带。后侧连接带混有 Scapula／Chest／Neck 权重，专属 ChestRibbon 权重约44%，因此单独用40%门槛；**不会把通用胸、肩胛或颈骨本身视为入选依据**。
- 最终 **267/314 个分量、2240/2977 个顶点、2130/2889 个三角形**入选。每个源三角形的私有运行时属性恒为0或1，不改变位置、原 UV、索引或骨骼权重。模型／拓扑／选择数不匹配时禁用这项局部校正，不扩大到整个材质。
- [avatar-materials.js](<../../web-demo/src/rendering/avatar-materials.js>) 再用较窄的**中性衣料源颜色筛选**排除皮肤色、金饰、彩色边饰和暗线。选中的衣料与胸前共用 [cyrene-screenshot-look.js](<../../web-demo/src/rendering/cyrene-screenshot-look.js>) 的 `cyreneScreenshotFabric`，使用同一亮暗色与光向。
- 未选中的头部／腰部 Effect 几何和整个 Deco 材质保持旧路径；发光 pass 在本次调色之前返回。正反面 UV、0.401 alpha cutoff、深度、stencil、描边与 Bloom 不变。

前一稿已修正袖片，但检查近景发现斜向肩带仍灰白，因此追加了上述四个连接分量；没有以修改全材质来掩盖遗漏。

## 行为与验证

沿用 `referenceLighting` 与 `screenshotReference` 开关，没有新增用户面板。两者都开启且源身份有效时才生效；旧配方、原色 fallback 和另两位角色不受影响。诊断可读取 `viewer.getDebugState().sleeveCloth`。

- **405/405 单测、生产构建通过**；新增9项检查覆盖选择范围、完整三角形、连接带混合权重、姿态无关性、坏数据／身份不符安全降级及共享布料函数。保留既有大于500KB的包体提示。
- [DPR2 专项32项](<../../web-demo/test-results/sleeve-cloth-final-dpr2-1793435762/sleeve-verification.json>)与[DPR1 专项29项](<../../web-demo/test-results/sleeve-cloth-final-dpr1-1793435762/sleeve-verification.json>)通过：9个镜头、祈愿／插腰／背手、左右光、画质切换、开关往返。所有 A/B 的 alpha、骨骼／morph／时钟、几何身份和原 UV 保持。
- 显著像素变化均位于所选源三角形的投影内，允许2个绘图缓冲像素的抗锯齿边界余量。投影界限保守包含被遮挡的三角形，不冒称是精确可见像素遮罩。DPR2 关闭局部校正时的正面／背面／正交画面与本轮改前基线逐字节相同。
- [原配色 GPU 53项](<../../web-demo/test-results/sleeve-cloth-reference-final-1793435775/screenshot-look-verification.json>)验证头发／肤色／胸前代表色保持，小昔涟、迷迷、旧 autumn／town 与发光基线不变；原模型与21PNG哈希核验通过。
- [实际 UI 5组](<../../web-demo/test-results/sleeve-cloth-final-ui-1793435808/screenshot-ui-verification.json>)、[渲染5组](<../../web-demo/test-results/sleeve-cloth-final-rendering-1793435787/render-verification.json>)、[光照 GPU](<../../web-demo/test-results/sleeve-cloth-final-lighting-1793435843/lighting-verification.json>)及[泛红／配脸9组](<../../web-demo/test-results/sleeve-cloth-final-appearance-1793435762/appearance-verification.json>)通过。

DPR2同姿态、相同源底色且处于近似亮面的小区域中位数：

| 区域 | 修复前 | 修复后 |
| --- | --- | --- |
| 左袖片 | 220,214,212 | 212,189,222 |
| 右袖片 | 220,214,212 | 212,189,222 |
| 胸前衣料 | 212,189,222 | 212,189,222 |
| 金饰 | 237,214,151 | 237,214,151 |
| 蓝色边饰 | 132,180,208 | 132,180,208 |
| 手臂皮肤 | 250,204,200 | 250,204,200 |
| 脸 | 253,204,200 | 253,204,200 |

这说明配方已对齐，**不代表不同法线、受光角度或原纹理的每个衣料像素都应该一样亮**。颜色筛选是明确 Web 近似，不是官方材质分类遮罩。

## 复跑

现有4175服务保持运行，从 `web-demo` 执行，输出目录必须全新：

```bash
npm test
npm run build
npm run test:cyrene-sleeves -- --dpr 2 --baseline test-results/sleeve-cloth-before-1793433992 --out test-results/NEW_SLEEVE_DPR2
npm run test:cyrene-sleeves -- --dpr 1 --out test-results/NEW_SLEEVE_DPR1
npm run test:cyrene-screenshot-ui -- --out test-results/NEW_SLEEVE_UI
```

专项通过当前生产材质的私有 uniform 做同姿态 A/B，仅用于验收，不增加用户开关；没有重绘／后期改色截图。原模型、贴图、动画没有写入；报告与原生截图只保留在忽略的本机 `test-results`。源码、测试与文档按用户要求本地提交，未 push；模型与验收产物不入库。

此前「还原 v2」的全帧相同报告是袖片修复前的历史结果；现在袖片是用户明确要求的新局部变化，不应再用旧 `--expect-restore` 要求这些像素也与旧版完全一致。
