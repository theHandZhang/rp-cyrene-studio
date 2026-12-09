> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../INTEGRATION.md) · [使用说明](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 小昔涟／迷迷：六种日常表情

> 后续范围更新：本页记录早期从 8 种扩充至 14 种日常表情的阶段实现；当前完整目录已扩充至小昔涟 **23** 种基础脸、迷迷 **20** 种基础脸，并支持独立眉／嘴局部层，详见 [Studio 使用说明](../../README.md#角色表情与姿态)、[INTEGRATION](../../INTEGRATION.md#表情身体与一次动作) 与 [角色速查表](../../skills/render-cyrene/references/character-catalog.md)。

当时在原有8种（含默认）之外，每位新增6种，阶段共 **14种**。入口仍是 **http://127.0.0.1:4175/**；刷新后选择角色，在右侧「表现」面板直接点击。暂停时保留原有语义：选择会暂存，继续播放后平滑过渡。

- [两位新增表情原生实拍](<../../test-results/companion-faces-accepted-dpr2/comparison.html>)，可展开查看原有八种；迷迷另提供脸部特写。
- [小昔涟实际面板](<../../test-results/companion-faces-character-ui-v2/mini-cyrene-unified-controls.png>)／[迷迷实际面板](<../../test-results/companion-faces-character-ui-v2/mem-unified-controls.png>)。

## 新增项目

| ID | 小昔涟 | 迷迷 | 分类 |
| --- | --- | --- | --- |
| `doubt` | 疑惑：单侧眉形、小幅收眼、问询嘴形 | 好奇：好奇眉眼配小圆口 | 小情绪 |
| `expectant` | 期待：睁眼浅笑、等待回应 | 期待：睁圆眼睛、等待夸奖 | 愉悦 · 亲昵 |
| `aggrieved` | 委屈：低落眉眼、轻撇嘴 | 委屈：更明显的低落眉眼与小撇嘴 | 小情绪 |
| `angry` | 小生气：轻皱眉、抿嘴不满 | 气呼呼：收紧眼形、撅嘴不满 | 小情绪 |
| `sleepy` | 无语，半眯着眼看向对方 | 无语，半眯着眼慢眨一下才应声 | 小情绪 |
| `proud` | 得意：半眯眼、自信小笑 | 得意：半眯眼、较明显的得意笑 | 愉悦 · 亲昵 |

两位不是共用一套权重。先逐个预览原生眉、眼、嘴组件，再分别调校组合；没有新增问号、眼泪、汗滴、爱心或自动脸红，也不强行改变迷迷原贴图中的星形虹膜。

原有顺序与权重不变：默认、微笑、开心、闭眼笑、单眼笑、惊讶、担心、轻闭眼。新项目追加在其后，不抢快捷键：**0仍回默认，1–7仍选旧七种，8不会触发成年昔涟的Wink**。新表情可通过卡片、原生键盘焦点激活或API选择。

## 实现与边界

- [companion-expressions.js](<../../src/animation/companion-expressions.js>)保存冻结的两份角色配方，使用现有PMX顶点形变，不复制成年昔涟的脸骨动画。名称、组合、权重与慢眨眼是 **Web设计**，不是恢复了原游戏表情片段或状态机。
- 仅在模型SHA256精确匹配、实际加载的形变名字齐全时追加选项。缺某个新组件只禁用依赖它的项目；未知模型保留原清单能力。新ID与清单已有ID冲突时保留清单定义，不覆盖。缺失原有表情／眨眼组件仍沿用原失败保护。
- [companion-animation.js](<../../src/animation/companion-animation.js>)在运行时合并配方。原 `public/assets/companions-v1/*/manifest.json` 仍保留8个原配置，模型、贴图、动作侧包及模型元数据都不改写，**不需要重新导出模型或重新打包资产**。
- 新眼部形变加入精确眨眼覆盖集合：眨眼时仅淡出对应眼部目标，眉和嘴保持当前表情；闭眼笑／单眼笑／轻闭眼的原有抑制规则不变。没有将所有面部形变都当眼皮一起压掉。
- 「无语」只减慢眨眼时钟，不减慢身体动作。达到稳定表情后，小昔涟的原0.20s眨眼约变为 **0.36s**，迷迷约为 **0.42s**；眨眼间隔相应变慢。进入／退出时平滑改变速度，不重启正在进行的眨眼相位；关闭自动眨眼仍保持半眯眼形。
- 表情与动作继续独立：不重置动作进度、不强制切换动作、不新增身体摆动。暂停、切换角色时冻结，切回保持；每位独立记忆，仅当前页面会话有效。
- [character-panel.js](<../../src/ui/character-panel.js>)沿用共享卡片与筛选，新项目标注「原生形变 · Web配方」，悬停有简短说明；周期刷新不重建卡片。没有给小角色开放未支持的幅度、泛红、祈愿或成年角色事件协议。
- 本轮未改变材质／光照、描边、透明度、场景、镜头默认或Bloom。几何基础数据不变；表情通过既有morph产生预期的顶点位移。

## API与诊断

```js
const demo = window.__CYRENE_DEMO__;
await demo.selectCharacter('mini-cyrene');
demo.viewer.setExpression('doubt');       // 小昔涟：疑惑
await demo.selectCharacter('mem');
demo.viewer.setExpression('doubt');       // 迷迷：好奇
// 其余共用ID：expectant / aggrieved / angry / sleepy / proud

demo.viewer.setExpression('sleepy');
demo.viewer.setAutoBlink(true);           // 「无语」使用慢眨眼
console.log(demo.getState().expressionOptions);
console.log(demo.getState().expressionProfile);
// { id, matched, enabled, unavailable, reason, policy }
console.log(demo.getState().blinkTimeScale);
```

`setExpression` 不支持／未就绪时返回false，不静默回退到另一个表情。`expressionProfile.enabled` 只列出实际成功追加的ID，`unavailable`说明缺组件或已有ID冲突；诊断快照不能反向修改控制器。

## 验证

- **444/444单测、生产构建通过**。新增16项测试覆盖角色区分、形变与ID检查、缺资源降级、精确权重、回默认、工具形变保护、眨眼眉嘴隔离、慢眨眼速度、旧配方采样、快速切换／暂停、卡片分类与快捷键；保留既有500KB包体提示。
- [DPR2生产材质专项](<../../test-results/companion-faces-accepted-dpr2/companion-expressions-verification.json>) **124帧、220项检查、12组真实眨眼峰值**通过。原八种×两角色×正面／左右侧共 **48帧** 与本轮改前基线RGBA逐字节相同；新六种与其他选项均有可见像素差异，并检查真实mesh形变数组，而不只看按钮或请求值。
- [DPR1专项](<../../test-results/companion-faces-final-dpr1/companion-expressions-verification.json>) **124帧、172项检查、12组眨眼峰值**通过。此DPR没有改前基线，不把它计入48帧的改前对照。
- 专项检查每个新目标的稳定输出、眨眼不修改眉／嘴、眨眼释放后精确恢复、退出新脸回默认、快速切换、暂停不推进、几何／UV／morph属性身份不变。对照拍摄时，QA工具将骨骼恢复到同一原生待机姿态，以隔离表情差异；主页面不会锁骨骼，动作独立性另有单测及真实UI验证。
- [真实界面与独立角色回归](<../../test-results/companion-faces-character-ui-v2/characters-verification.json>) **8场景／17组**通过：全部14种点击、HUD、分类、旧快捷键、动作、角色切换、新表情独立记忆、局部重置、独立加载、故障隔离及390px布局。早期 `companion-faces-character-ui` 因遗留的“8个按钮”断言失败，已更新为14且完整重跑；未削弱对旧快捷键或实际形变的检查。
- [真实WebGL上下文恢复](<../../test-results/companion-faces-context-guards/character-guards.json>)4组通过，迷迷「无语」的暂停姿态、形变与慢眨眼速度精确恢复；三轮角色重载GPU资源计数稳定。
- [原光照回归](<../../test-results/companion-faces-lighting-dpr2/lighting-verification.json>)96项通过，三角色reference／town默认的18帧与既有改前基线逐字节相同。两位模型和动作侧包SHA256仍与原清单一致。

仅本机Chrome/WebGL验收；390px是浏览器触屏模拟，不宣称实体手机或跨浏览器覆盖。实拍对照、基线、RGBA与报告留本机，不提交源模型／纹理或验收图片；本轮已按用户要求纳入本地提交，未push，原有 `outputs/` 未动。

### 复跑

原浏览器 GPU 专项（`test:companion-expressions`、`test:characters`、`verify-character-guards.mjs`）已从本独立仓移除。在项目根目录运行对应单测或完整检查：

```powershell
node --test tests/animation/companion-expressions.test.mjs tests/animation/companion-face-regions.test.mjs tests/characters/companions.test.mjs
npm.cmd run check
```
