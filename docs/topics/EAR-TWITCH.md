> **专题参考｜按相关功能维护。** 本页负责实现／来源，不维护项目总状态；当前调用契约以主文档为准。
> [当前接口](../../web-demo/INTEGRATION.md) · [使用说明](../../web-demo/README.md) · [文档索引](../../README.md)
> 文内阶段报告、计数与旧界面仅记录当时结果，不代表当前版本重新验收；私有证据可能不在源码克隆中。

# 昔涟 · 一次性抖耳朵

## 当前调整：小幅三拍＋柔和收尾 v5

按「动画结束时耳朵突然停止」的反馈，**保留前1.20秒的节奏和小幅度，只让最后半拍逐渐减速，顺着原方向回到当前待机耳位**。原版虽在数学上归零，却把最后一次接近满幅的下摆收在100ms里，视觉上显得急；现改为600ms的连续减速阶段，不是延长忙碌标记或补静止帧。全程由 **1.52 → 1.82秒**，不追加第四拍或衰减余震。

刚缩小20%的角度增益（上抬9.6°／下压6.4°）、主体半秒节拍、双耳20ms错拍、表情／身体／材质／镜头均保持。[当前原生收尾过程](<../../web-demo/test-results/ear-twitch-ending-dpr2-v01/comparison.html>)。旧版节奏、幅度调整与验收记录保留。

## 使用

刷新 **http://127.0.0.1:4175/**，选择 **昔涟 → 表情 → 愉悦·亲昵 → 抖耳朵**；「全部」中也可找到。卡片使用一次性动作的蓝色样式，播放时高亮，底部当前表现追加「抖耳朵」。保留全部原快捷键，可用鼠标／触屏或聚焦卡片后 Enter／Space 触发。

- 主体按半秒节拍连续上下抖动，第三次上抬之后逐渐减速，最后半拍平顺回位；负向下压仍低于默认耳位，幅度不重新放大，也不增加第四次弹动。右耳略微错拍，全程 **1.82 秒**。
- 收尾阶段界面显示「耳朵逐渐减速，柔和回位」，仍可暂停／恢复；真正回到当前原动画耳位后才结束，不提前清零或解除忙碌状态。
- 这是独立 `gesture`，不是持续表情，也不替换身体姿态。可叠加日常脸、自动眨眼、Wink、手动泛红及身体动作，不重启原动作时钟。
- 不受「表情幅度」控制，0% 时仍完整播放。它不自动触发害羞、泛红或其他脸部变化。
- **祈愿中也可抖耳朵**：自然闭眼与泛红抑制照旧，Wink 仍拒绝；只动耳骨，不以抖耳为由放开锁脸。
- 播放中再次触发返回 false，不叠加、不重头播放、不排队。结束后可再触发。
- 暂停时触发会等到继续播放才开始；播放中暂停则保留当前相位。切走角色／隐藏页面／丢失图形上下文均不补跑时间。恢复当前角色默认会取消该动作并清零次数。
- **仅成年昔涟支持**。小昔涟、迷迷不显示此卡片，也不能通过 API 操作后台昔涟。

当前持续脸仍为24种（含默认）；表情网格为23张非默认持续脸＋Wink＋抖耳朵，合计25张卡片。另两位仍各14种表情。

## API 与事件

```js
const demo = window.__CYRENE_DEMO__;
await demo.selectCharacter('cyrene');
demo.triggerEarTwitch();          // 带界面反馈，返回 boolean
demo.viewer.triggerEarTwitch();   // 直接调用；未就绪/不支持/播放中返回 false
```

表现事件字段仍只有 `expression/gesture/posture/blush`，新增一个明确的 `gesture` ID：

```json
{"gesture":"ear_twitch"}
```

```json
{"expression":"sulky","gesture":"ear_twitch"}
```

- `gesture` 接受 `wink/ear_twitch/none/null` 或省略；不接受别名、数组、外部路径或额外时长参数。`none/null` 维持原「不触发新动作」含义，不取消已播放的动作。
- `viewer.applyPerformanceEvent(...)` 返回 `{event, winkAccepted, earTwitchAccepted}`；非本次请求的动作结果为 null。耳部已在播放时该结果为 false，其他合法字段照常接收并明确反馈，沿用 Wink 的忙碌处理方式。
- 资源不支持抖耳朵时，包含它的组合事件在任何 setter 之前整体拒绝。非法 JSON／组合／泛红设置也不部分应用。
- `getDebugState().capabilities.earTwitch` 表示实际资源能力；`earTwitch` 含 `available/reason/active/settling/time/count/duration/offsets/boneNames/kind/profile`，当前 `profile:'active-rhythmic-soft-end-v5'`。`settling` 标记1.20秒后的减速收尾；退出后与 `active` 一起变为false。原 `gesture/winkTime/winkCount` 仍仅描述脸部 Wink，不覆盖成耳部动作，因此两者可同时运行。

## 实现与边界

[ear-twitch.js](<../../web-demo/src/animation/ear-twitch.js>) 是明确作者设计的 Web 骨骼叠加动作，**不是找到或恢复了原游戏的抖耳剪辑／物理系统**。仅绑定 SHA256 为 `87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c` 的原模型，并检查唯一的 `EarL_00_JNT/EarR_00_JNT` 均为 `Head_M` 下的骨骼且不属于72骨面部遮罩。失败只禁用可选动作，不让模型整体加载失败。

原骨骼局部 X 沿耳朵向外；左右镜像的局部 Y 旋转负责上下摆动，局部 Z 添加轻微后折。旋转基准缩小为12.8°乘有符号权重；左耳每拍上抬9.6°、下压6.4°，右耳增益0.96／延后20ms不变，后折角同步改为1.6°基准乘权重绝对值。只叠加这两根骨骼的 quaternion，位置／缩放、头／脸／身体／头发／耳饰的局部变换不改。

主波形仍为 `w(τ) = 0.125 + 0.625 × sin(4πτ − asin(0.2))`，权重范围`[-.50,.75]`，并保留前120ms的五次平滑渐入；不再乘原来的100ms退场幅度包络。

- 前1.20秒，波形时钟 `τ=t`，与上版逐值相同，包括三次上抬峰值和前两次下压。
- 最后半拍用600ms减速：令 `r=(1.80−t)/0.60`，`τ=1.50−0.60×r⁴×(2.5−3r+r²)`。这是五次速度缓变的积分，波形时钟速度从1连续降到0；拼接与退出时的位置、速度、加速度连续。
- 左耳在1.80秒自然抵达原动画零偏移，右耳延后20ms，到1.82秒结束。沿当前身体采样回位，不恢复触发瞬间的旧姿态；整段仍只有三次上下运动，没有补出第四次回弹。

每帧顺序为：

1. 精确移除上一帧耳部叠加，恢复其已保存的原身体采样结果。
2. 原身体采样器推进／处理姿态过渡，原表情、眨眼、动作配脸与泛红层照常运行。
3. 在**当前最新**身体姿态上叠加耳部旋转，再进入原渲染管线。

必须在身体更新**之前**恢复，否则切姿态时的快照会吸收旧耳偏移，导致回位残留。零时间重绘也不累积角度；结束时回到当时的原动画耳姿，不回到过期的触发时快照。当前独立角色与旧 `createAvatarViewer` 均使用这一层。

`getBodyBoneSample()` 仍返回实际显示的全部身体骨骼，包含正在抖动的耳骨。因此播放期间 `bodySourcePoseMaxError/bodyIdleFallbackMaxError` 相对源剪辑可非零，这是如实报告的两根耳骨叠加差异，不隐藏这些误差。

不改 GLB、原55段动画、21PNG、材质配方、光照、描边、发光、默认镜头或另外两位角色。未增加头发／耳饰物理或碰撞求解；已有头发遮挡仍保留，不宣称所有任意视角零穿插。

## 验证

### 柔和收尾 v5（本次）

**473/473单元测试、生产构建通过**，保留原大JS包体提示。耳部18个单测新增收尾拼接／退出的位置、速度、加速度连续性，回程逐渐减速而非突然归零，以及10／15／24／30／60／144fps不同采样相位下的尾帧残差、收尾暂停／重触发／精确恢复。

[改前／当前曲线数验](<../../web-demo/test-results/ear-twitch-ending-motion-v01.json>)直接读取保存的上版模块：前1.20秒的1201个采样逐值相同，节拍／幅度设置保持；最后下摆之后的主轴回位角速度峰值由约124.9°/s降到35.4°/s。这是局部动画角速度，不是渲染帧率或全设备性能承诺。

[DPR1专项](<../../web-demo/test-results/ear-twitch-ending-dpr1-v01/ear-twitch-verification.json>)、[DPR2专项](<../../web-demo/test-results/ear-twitch-ending-dpr2-v01/ear-twitch-verification.json>)各8组通过。新增真实页面尾段逐帧采样与独立源GLB＋减速时钟核验，实际退出前最后一帧的主轴剩余偏移分别约0.000048°／0.000467°；脸部保持，回到继续推进的原身体动画。收尾中切角色／隐藏页面／丢失上下文后仍精确保留原进度，重置／失效资源拒绝等继续通过。

固定身体下另检查1.40／1.50／1.60／1.70／1.78秒的真实尾部姿态，确认是耳朵继续移动，不是只把按钮保持高亮；主体相位保持、10次GPU保护区检查、正面／侧面精确回位与原24脸基线均通过。正常路径页面／console／请求／shader错误为0。已查看连续收尾截图；节奏观感仍以实时播放为准。

改前模块保存在本机 `test-results/ear-twitch-ending-before-v01/src/ear-twitch.js`。下方旧记录仅为历史验收，不替代本次收尾验证。

### 均匀连抖 v4（缩小幅度，历史记录）

**470/470单元测试、生产构建通过**，保留原大JS包体提示。耳部15个单测重新核验三组等高峰谷、0.50秒周期重复、无峰谷平段／逐拍衰减、起止包络与有符号幅度边界、镜像耳尖实际升降、姿态隔离和回位，并核验缩小后的实际旋转角。

[幅度与时序对照](<../../web-demo/test-results/ear-twitch-small-timing-v01.json>)直接加载保存的改前模块：1921个相位采样逐值相同，全部时序配置不变，仅两个角度增益均变为原先的0.8。

[DPR1专项](<../../web-demo/test-results/ear-twitch-small-dpr1-v01/ear-twitch-verification.json>)与[DPR2专项](<../../web-demo/test-results/ear-twitch-small-dpr2-v01/ear-twitch-verification.json>)各7组通过。真实页面检查三拍上下运动、0%幅度、Wink／祈愿、手动泛红、暂停／切换／隐藏状态／上下文恢复、重置及390px控件。独立标量展开正弦与源GLB重建实际骨骼；固定身体时，三拍同一上抬相位的GPU输出逐字节一致、同一下压相位也逐字节一致，证明没有逐拍变小。六个相位保护区检查、最终逐字节回位及原24种持续脸基线全部通过，正常路径页面／console／请求／shader错误均0。

当前同姿态截图仍只证明形变范围，节奏以实时播放为准。原幅度v4模块保存在本机 `test-results/ear-twitch-small-before-v01/src/ear-twitch.js`，其[原验收报告](<../../web-demo/test-results/ear-twitch-rhythm-dpr2-v01/ear-twitch-verification.json>)保留；v3快照仍在 `test-results/ear-twitch-rhythm-before-v01/src/ear-twitch.js`，下方历史报告不覆盖。

### 主动上下摆动 v3（历史记录）

**470/470单元测试、生产构建通过**，保留原大JS包体提示。耳部15个单测覆盖正负幅度／双侧停顿／两轮上下摆动、加快后的边界时序、无多余余震、姿态隔离与回位；新增按原镜像骨骼基向量验证双耳尖在负相位实际下降，不只检查状态名称或角度符号。

[DPR1专项](<../../web-demo/test-results/ear-twitch-bidirectional-dpr1-v02/ear-twitch-verification.json>)与[DPR2专项](<../../web-demo/test-results/ear-twitch-bidirectional-dpr2-v02/ear-twitch-verification.json>)各7组通过：七个真实相位中两次下压均明确低于原姿态；0%幅度仍完整上下摆动，Wink／祈愿、手动泛红、暂停／角色切换／隐藏状态／上下文恢复、重置与资源拒绝保持。两个下压峰值和一个上抬峰值分别做固定姿态GPU保护区检查；72脸骨及所有非耳身体骨骼保持，退出后全帧逐字节回位；原24种持续脸与首次接入前基线逐字节相同。正常路径页面／console／请求／shader错误均0。

已查看正面默认／下压、左右斜视下压截图；本版截图额外等待暂停与动作HUD同步，避免零时间QA快进后画面与标签不一致。此前v2模块快照保存在本机 `test-results/ear-twitch-bidirectional-before-v01/src/ear-twitch.js`。以下v2与首次接入记录仅为历史验收。

### 主动慢节奏 v2（历史记录）

**469/469单元测试、生产构建通过**，保留原大JS包体提示。耳部14个单测新增／更新了双主动抬耳、停留／中间用力状态、无反向回弹／余震、较慢速度、五次插值边界，以及延长时长后的重触发／暂停／回位验证。

[DPR1专项](<../../web-demo/test-results/ear-twitch-active-dpr1-v02/ear-twitch-verification.json>)与[DPR2专项](<../../web-demo/test-results/ear-twitch-active-dpr2-v02/ear-twitch-verification.json>)各7组通过：七个实际相位、0%幅度时第二次主动抬耳、Wink并行、祈愿锁脸、角色／隐藏状态／上下文恢复、重置、缺失资源及390px控件。按新节奏独立重建原GLB＋耳部旋转，实际骨骼误差低于`1e-6`；保护区、脸部／身体其他骨骼保持，结束后固定姿态GPU逐字节回到起点；原24种持续脸与首次接入前基线逐字节相同。正常路径页面／console／请求／shader错误均0。

已查看主动上抬、半收、第二次提耳与侧面截图；它们用于检查形变范围，主动／被动的观感仍以实时播放体验为准。旧快抖的模块快照保存在本机 `test-results/ear-twitch-active-before-v01/src/ear-twitch.js`，未覆盖先前验收结果。以下首次接入记录不是当前慢节奏的验证替代品。

### 首次接入（历史记录）

**468/468 单元测试、生产构建通过**（构建保留原大 JS chunk 提示）。13个新单测覆盖时序／镜像／边界、重触发、暂停、姿态快照隔离、帧率、失效骨架／释放和事件原子性。

- **DPR1／2 各7组真实浏览器专项通过**：[DPR1报告](<../../web-demo/test-results/ear-twitch-dpr1-v02/ear-twitch-verification.json>)、[DPR2报告](<../../web-demo/test-results/ear-twitch-dpr2-v01/ear-twitch-verification.json>)。独立读取原GLB、用标量四元数计算预期叠加，实际全部身体骨骼最大分量误差约 `1.11e-7`（阈值 `1e-6`）；检查脸部72骨不受影响、0%幅度／Wink并行、祈愿、暂停、隐藏状态模拟、角色切换、上下文恢复、重置、失效资源与390px触屏操作。正常路径页面／console／请求／shader错误均0。
- 固定身体的独立 GPU 对照中，抖耳峰值只在左右耳区域出现变化；保护区域超过1/255的变化像素数为0，结束后与起点**全帧逐字节一致**。接入前保存的 actor 源码作为基线，原24种持续脸的脸／身体采样及固定姿态 GPU 输出均逐字节一致。
- [旧表情／祈愿回归](<../../web-demo/test-results/ear-twitch-browser-v01/browser-verification.json>)10组、[独立角色回归](<../../web-demo/test-results/ear-twitch-characters-v01/characters-verification.json>)17组、[闹别扭回归](<../../web-demo/test-results/ear-twitch-sulky-v01/sulky-verification.json>)6组通过。
- [泛红／配脸回归](<../../web-demo/test-results/ear-twitch-appearance-v02/appearance-verification.json>)9组通过，并核对当前资源的21PNG。此旧专项包含按半身镜头标定的「耳红不得进入画面底部40%」断言，因此使用保留半身取景的 `?sceneManifestUrl=` 入口；新耳部专项使用当前默认特写。直接对默认特写运行的 v01 因旧画面分区假设失败，报告保留，未放宽断言或修改渲染。
- 初次新专项 v01 的失败来自测试脚本把材质模式字符串写成 `toon-approx`，已改为实际既有值 `source-texture-town-toon-approximation`；DPR1最终引用v02。所有旧失败产物保留，不覆盖。

已查看正面峰值／回弹、左右斜视及移动控件的原生截图：[DPR2画面对照](<../../web-demo/test-results/ear-twitch-dpr2-v01/comparison.html>)。截图的身体冻结仅用于同姿态比较；上面的功能检查使用未注入时钟的实际页面，不以按钮高亮替代骨骼生效证明。

### 复跑

保持原4175服务运行，在 `web-demo` 下执行；输出目录必须全新：

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run test:ear-twitch -- --out test-results/YOUR_NEW_EAR_QA --dpr 2
npm.cmd run test:browser -- --out test-results/YOUR_NEW_BROWSER_QA
npm.cmd run test:characters -- --out test-results/YOUR_NEW_CHARACTERS_QA
npm.cmd run test:appearance -- --out test-results/YOUR_NEW_APPEARANCE_QA --url "http://127.0.0.1:4175/?sceneManifestUrl="
```

可加 `--baseline test-results/ear-twitch-before-v01/src/character-actors.js` 重跑本机接入前基线的24脸GPU比较。该快照及验收产物只留本机、不入库；没有快照时仍运行全部新功能检查和同姿态回位验证。

未接LLM/TTS，未更改3080服务。已按用户要求将本轮抖耳朵与此前「闹别扭」的源码、测试和文档一并本地提交，未push；模型、贴图、参考图片、构建输出和本机验收产物不入库。
