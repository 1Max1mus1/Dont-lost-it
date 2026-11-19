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
- 用户已在真机执行整图对照：Vision 与 VisionKit 在多个场景中给出高度一致的显著主体，证实小物品漏检、相邻主体合并和非主体物品忽略是主要问题；单一边缘切割在人物、猫和部分食物上可用。
- 根据整图证据新增 `VisionROISegmentationAdapter`：方向归一化、用户点选、带边距 ROI 裁剪，再复用 Vision 单区域分割；`ContentView` 已加入原图点选和 ROI 预览。
- [ROI 对照协议](../../spikes/image-segmentation/ROI_PROTOCOL.md)已建立，结果分析器已加入“Vision 点选 ROI”并通过模拟记录验证。
- [完整测试协议](../../spikes/image-segmentation/PROTOCOL.md)保留 48 张授权照片、8 个分组及项目专属门槛，等待 ROI 路线判断后执行。

## 尚未完成

- 新增 ROI 代码尚未在 macOS/Xcode 编译或真机运行，尚无 ROI 命中、合并、边缘和延迟结果。
- 整图结果中输出尺寸、旋转照片方向和一次总耗时异常仍需分阶段检查。
- 48 张完整测试、离线、内存和失败恢复证据尚未取得。
- iPhone 后台离场与返回检测尚未开始。
- 三种首页视觉构图尚未选定或组合，完整高保真 Figma、五名学生测试和生产应用代码尚未完成。

## 下一步

最小下一步：在苹果环境将 `VisionROISegmentationAdapter.swift` 加入现有 spike target，用相同的原始照片和同一目标先运行整图，再运行“Vision 点选 ROI”。按[ROI 对照协议](../../spikes/image-segmentation/ROI_PROTOCOL.md)比较目标命中、合并、接受率和端到端耗时，再决定是否保留用户点选路线。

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
