@wiki id=dont-lost-it-current-progress type=progress domain=projects state=draft
@summary Product discovery and PRD are complete; the next phase is low-fidelity flow design, technical spikes, and a Figma prototype.
@terms Don't Lose It, progress, current status, next steps
@links dont-lost-it-overview, dont-lost-it-prd, dont-lost-it-development-process

# 当前进度

状态日期：2026-11-19（Asia/Shanghai）。当前工作由 Windows 交接至 macOS + Xcode + iPhone 环境。

## 已完成

- 产品定义、24 条交互规则、29 个低保真页面状态和八流程可点击原型已记录；用户已验收当前低保真阶段，外部独立样本未执行。
- [独立可用性测试协议](../design/usability-test.md)与研究模式已准备，可供后续外部测试使用。
- 复古手账方向、三张高保真视觉样页、首页截图、GitHub 简介与 Issues #2–#8 已记录。
- [图片分割官方调研](../research/image-segmentation.md)已完成，区分 Vision 实例掩码、VisionKit 主体提取、物品命名和具体 Item 身份。
- 已编写 iOS 17 的一次性 SwiftUI spike：`spikes/image-segmentation/ios/`，包含 Vision 与 VisionKit 两条薄适配器、授权照片选择、透明候选和耗时展示。
- [测试协议](../../spikes/image-segmentation/PROTOCOL.md)已统一为 48 张授权照片、8 个分组及项目专属质量、延迟、恢复和隐私门槛。
- 结果分析器 `spikes/image-segmentation/results.html` 已用模拟记录验证指标计算和结构化预览；模拟数据不作为性能证据。

## 尚未完成

- 当前 Windows 环境没有 Xcode 或 Swift 工具链，原生 spike 尚未编译或真机运行，iOS 17 仅为实验基线。
- 48 张授权照片、两条原生路径的检出、边缘、延迟、内存、离线和失败恢复证据尚未取得。
- iPhone 后台离场与返回检测尚未开始。
- 三种首页视觉构图尚未选定或组合，完整高保真 Figma、五名学生测试和生产应用代码尚未完成。

## 下一步

最小下一步：在 macOS + Xcode + iOS 17 真机环境运行 `spikes/image-segmentation/ios/`，先用少量授权照片检查编译、API、方向和透明输出，再按协议执行 48 张测试。将匿名测量录入 `http://localhost:4175/results.html`，按预设门槛决定 Vision、VisionKit、云端对照或降级。

并行待办：

1. 开始 iPhone 后台离场与返回检测的官方调研和真机 spike。
2. 根据视觉评审确定首页构图和设计 tokens，再扩展完整高保真 Figma。

## 风险和未定项

- 用户可能忘记手动开启守护；快捷复用路径的帮助尚未测试。
- 短距离过滤、后台提醒与可靠返回仍需真机证据，阈值未定。
- 暂离到期后不回应会持续暂停，必须验证用户是否理解提醒尚未恢复。
- 抠图质量、成本与延迟可能不足，名称回退及复用贴纸目前只是原型方案。
- 照片、定位和通知权限可能降低首次完成率；完整授权恢复流程待细化。
- 待找回局部证据的保存与删除、历史离场结果不被改写，需要生产实现后验证。
- 视觉构图、iOS 技术栈与最低版本、未完成草稿的期限等尚未选择。

## 证据与检查

- 官方调研证据：Apple 官方 API、WWDC 和云服务商一手资料，详见[图片分割调研](../research/image-segmentation.md)。
- 工具证据：原生代码文件和结果分析器已检查；结果分析器使用匿名模拟测量验证了指标与 JSON 输出。
- 两个浏览器原型的 `node --check` 通过；研究数据仅存在内存中，不收集自由文本、私人照片或精确位置。
- 文档本地链接、18 个知识索引目标和 wiki ID 引用检查通过；原有托管页前四行保持不变，UTF-8 与 `git diff --check` 检查通过。
- 阶段标准见[开发流程](../planning/development-process.md)，真机执行见[测试协议](../../spikes/image-segmentation/PROTOCOL.md)。
