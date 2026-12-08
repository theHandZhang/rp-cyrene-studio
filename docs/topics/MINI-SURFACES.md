> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 小昔涟：下巴轮廓与侧发明暗修复

原 [4175 Demo](http://127.0.0.1:4175/?character=mini-cyrene) 已修复用户指出的两处问题；此前「默认关闭场景，仅角色」改动保留，后续新增透视默认关闭。模型、贴图、源法线、动作与骨架未改写。用户随后要求提交，本次将这些源码、验证脚本、测试与文档一并纳入本地提交；不push，不提交模型资产、派生资源或验收截图。

## 定位与修复

- **下巴无轮廓**：原外轮廓用整个角色的 stencil 标记排除覆盖，因此脸挡住同角色脖子时，轮廓也被排除。现在仅小昔涟的 Face 外壳排除可见 Face／眼部标记，允许画在后方 Neck／Body 上。原线宽、来源颜色、深度测试与 stencil 只读保持，前方头发仍能遮住这条线；不额外复制模型或加粗全身轮廓。
- **侧发条状暗块**：同姿态关闭描边后暗块仍在，关闭明暗后消失；原贴图没有这些明显的硬条。参考色调的窄明暗分带把局部发束法线差异放大为硬暗块。新[头发光照模块](<../../web-demo/src/rendering/mini-hair-lighting.js>)从已验证的3601个头发顶点建立头部局部椭球，参考色调的头发漫反射使用92%平滑体积方向＋8%原法线，并拓宽过渡。它跟随头部／相机变换，保留原法线供描边和边缘光使用，也保留贴图中的发束阴影、高光和白发。

头发修正只在小昔涟「柔和明暗＋实机参考色调」开启时生效；关闭参考色调回旧明暗，但**不会撤销下巴描边修复**。查看原色仍保持源色。成年昔涟与迷迷不启用该光照代理。

这是 Web 光照近似，不是原游戏法线、SDF、物理投影或 Shader 的完整恢复；也不保证任意未测试动作／角度与游戏完全一致。

## 实际效果

[局部前后对照](<../../web-demo/test-results/mini-surfaces-fix-v01/comparison.html>)／[对照图](<../../web-demo/test-results/mini-surfaces-fix-v01/comparison.png>)由同姿态原生浏览器截图裁切排版，没有后期补线或重绘。[原页面实拍](<../../web-demo/test-results/mini-surfaces-fix-v01/live-stage-final.png>)确认默认场景 off，修复已生效。

## 验证

- **369/369 单测及生产构建通过**；只有既有约863KB主包体积提示。
- [新增体积光照单测](<../../web-demo/tests/rendering/mini-hair-lighting.test.mjs>)及[材质测试](<../../web-demo/tests/rendering/companion-rendering.test.mjs>)覆盖坐标变换、头部旋转、原数据不变、角色隔离、下巴 stencil／深度与回退。
- [DPR1 对照](<../../web-demo/test-results/mini-surfaces-fix-v01/mini-surface-verification.json>)：7视角×6模式，与[修复前基线](<../../web-demo/test-results/mini-surfaces-before-v01/mini-surface-verification.json>)比较，42组 alpha 逐字节相同，原色RGB差0，骨骼／morph／时钟保持。关闭参考色调后正面仅增加452个暗线像素，不是全脸重绘。
- [DPR2 检查](<../../web-demo/test-results/mini-surfaces-fix-dpr2-v01/mini-surface-verification.json>)：同样42个角度／模式捕获，shader／浏览器错误为零，姿态保持；没有拿DPR1缩放图冒充DPR2之前基线。
- [独立角色回归](<../../web-demo/test-results/mini-surfaces-characters-v01/characters-verification.json>)8场景15项、[成年渲染回归](<../../web-demo/test-results/mini-surfaces-adult-v01/render-verification.json>)5项通过。已实看正面、问题侧面、背面、仰角和原页面。

复跑 `node scripts/specialized/verify-mini-surfaces.mjs --out test-results/NEW_DIRECTORY --reference test-results/mini-surfaces-before-v01`；新输出目录不可已存在。高密度用 `--dpr 2` 不加DPR1 reference。上轮 `verify-game-reference` 的旧逐像素基线含有「缺下巴线」旧结果，不能继续把该旧基线当作本修复后默认输出不变的判据。
