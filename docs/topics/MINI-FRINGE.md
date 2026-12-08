> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 小昔涟：额前刘海交界描线

原 [4175 Demo](http://127.0.0.1:4175/?character=mini-cyrene) 已补上额前刘海和脸部之间缺失的细轮廓。参考用户提供的 `屏幕截图 2026-10-29 221924.png` 与游戏实机 `StarRail_Image_1793191262.png`；只修描线缺口，不调整模型、贴图、头发明暗、动作或镜头默认值。没有重启服务，没有修改3080。实现阶段未自动提交；用户随后要求“commit changes”，本次将描线源码、测试、验证脚本与文档纳入本地提交，不push，不包含参考图片、模型资产或验收截图。

## 原因与范围

旧外轮廓拒绝整个角色的 stencil；旧内部发束轮廓只接受 Hair。刘海前景覆盖 Face 时，两者都不会绘制这条边界，并非实机原本没有描线，也不是只需提高头发对比度。

- [材质](<../../web-demo/src/rendering/companion-materials.js>)给已验证的小昔涟两个 Hair primitive 新增 `hair-face` 壳，精确接受自己的 Face/eye tag `0x4c`，只读 stencil。环境、Hair、Body、其他角色的标记均不接受。
- 沿用原 PMX NORMAL、edgeScale、edgeColor 与现有描边着色器；[配方](<../../web-demo/src/rendering/companion-render-policy.js>)采用 **1.10 CSS px 基准**，小于原1.65px外轮廓，并受原 material edgeSize、vertex edgeScale 和投影横向分量调制。不是固定1.1px的屏幕画线，也不增加粗黑边。
- BackSide / LEqual / depthWrite=false，后推 `.00065`，order12。保留前方遮挡；原有眉睫透发 order30、透明眼部 order40不变。共享原 geometry、skeleton、morph，没有复制整套变形数据。
- 跟随已有「轮廓描边」和「轮廓细节」开关；关闭任一、发光pass、无stencil、源校验失败或shader回退时不显示。关闭「实机参考色调」不会撤销补线。
- 成年昔涟与迷迷不创建这层壳；原外轮廓、Hair-on-Hair内部线和下巴线保持原样。诊断新增 `characterRender.hairFaceOutline`。

这是基于原PMX信息的 **Web描边近似**，不是恢复了游戏原生切线、阴影投射或完整Shader，也不宣称与实机像素一致。

## 实际对照

[实机／修复前／修复后并排](<../../web-demo/test-results/mini-fringe-comparison-v01/comparison.png>)仅由实机截图及同姿态浏览器截图裁切排版，没有后期补线。中、右两图只切换新增壳，原内部发束线始终开启。

[原页面特写](<../../web-demo/test-results/mini-fringe-live-v01/live-closeup.png>)与[页面状态](<../../web-demo/test-results/mini-fringe-live-v01/live-verification.json>)确认修复启用，默认场景off／正交；只为检查手动切换特写并放大，没有改变启动设置。

## 验证

- **373/373单测＋生产build通过**，只有既有主包体积提示。[新增4项测试](<../../web-demo/tests/rendering/companion-rendering.test.mjs>)覆盖范围、源线宽比例、独立stencil、深度／颜色／共享几何、开关、DPR与回退。
- [DPR1最终专项](<../../web-demo/test-results/mini-fringe-gpu-final-v01/mini-fringe-verification.json>)、[DPR2最终专项](<../../web-demo/test-results/mini-fringe-gpu-final-dpr2-v01/mini-fringe-verification.json>)各19组：正交／透视、近照、左右／侧／背面、俯仰、原生闭眼＋交谈、标准／节能、开关与前景遮挡。GPU A/B的alpha逐字节相同，姿态不变，off→on→off→on以及画质往返RGB差0。
- 独立GPU stencil覆盖检查在 **order11、透明眼层之前** 采样，所有变化像素都在本角色Face/eye接受区域；不把最终透明眼层覆盖后的标记误当作描边阶段的标记。普通前景tag0与故意同Face tag的前景分别验证stencil和深度遮挡，开／关新增线的差均0。背面与关闭任一描边开关同样差0。早期 `mini-fringe-gpu-v01` / `diagnostic-v01` 的oracle采样阶段错误，记录保留，不算通过。
- [42组既有视角／模式对照](<../../web-demo/test-results/mini-fringe-candidate-v01/mini-surface-verification.json>)与[改动前](<../../web-demo/test-results/mini-fringe-before-v01/mini-surface-verification.json>)比较：alpha全不变；原色、关闭细节、关闭轮廓以及背面RGB差0。
- [独立角色回归](<../../web-demo/test-results/mini-fringe-characters-v01/characters-verification.json>)8场景15项、[成年渲染回归](<../../web-demo/test-results/mini-fringe-adult-v01/render-verification.json>)5项通过。最终正常browser/shader错误为0。已实看实机局部、正侧与仰角、原页面高DPR特写。

复跑：

```sh
node scripts/specialized/verify-mini-fringe.mjs --out test-results/NEW_DIRECTORY
node scripts/specialized/verify-mini-fringe.mjs --out test-results/ANOTHER_NEW_DIRECTORY --dpr 2
```

输出目录必须全新。脚本只连接已有服务；截图与报告留在本机忽略目录，不提交游戏派生资源。
