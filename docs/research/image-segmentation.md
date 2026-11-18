@wiki id=dont-lost-it-image-segmentation-research type=runbook domain=projects state=draft
@summary iPhone 原生物品主体提取、实例分割、透明贴纸与云端备选路径的只读调研。
@terms subject lifting, ImageAnalysis, VisionKit, Vision, segmentation, Sticker Variant
@links dont-lost-it-prd, dont-lost-it-architecture, dont-lost-it-current-progress

# Don't Lose It：iPhone 物品识别与透明抠图技术路径

> 对应 [GitHub Issue #4](https://github.com/1Max1mus1/Dont-lost-it/issues/4)。
>
> 调研与网页访问日期：**2026-11-04**。
>
> 状态：**官方资料调研完成；尚未进行真机、样本集、延迟、成本或分割质量验证。本文不把任何性能写成已验证结论。**

## 结论先行

1. **建议 spike 以 iOS 17+ 为候选技术基线，同时实现 Vision 与 VisionKit 两个薄适配器，暂不以云端为默认路径。**这是待实测的实验建议，不是最终最低系统版本决策。
2. **Vision 更适合作为自定义贴纸流水线的主候选。**`VNGenerateForegroundInstanceMaskRequest` 能返回多个前景实例的掩码，并可生成背景透明的高分辨率图像；自定义点选、轮廓、白边和 Core Image 合成更直接。[Apple API 文档](https://developer.apple.com/documentation/vision/vngenerateforegroundinstancemaskrequest)、[WWDC23：Lift subjects from images in your app](https://developer.apple.com/videos/play/wwdc2023/10176/)（访问：2026-11-04）。
3. **VisionKit 更适合作为低开发量的系统交互对照组。**它能提供系统式 subject lifting、主体集合、点选查询、高亮和去背景 `UIImage`，但公开的主体模型主要给出图像和矩形边界，不等同于向 App 暴露可自由编辑的逐像素掩码。[Apple：ImageAnalysisInteraction](https://developer.apple.com/documentation/visionkit/imageanalysisinteraction)、[Apple：Subject](https://developer.apple.com/documentation/visionkit/imageanalysisinteraction/subject)（访问：2026-11-04）。
4. **“识别主体”不等于“识别物品名称”，更不等于“认出这是用户的哪一个 Item”。**主体分割、通用分类、已有物品匹配应分开测量；外观相同的物品必须继续由用户确认。
5. **官方文档只证明 API 能力，不证明桌面物品召回率、重叠拆分、透明/反光物体边缘、耗时或离线行为。**这些均是本 Issue 的真机验收内容。

## 1. 先分清四个任务

| 任务 | 本项目所需输出 | 原生能力边界 |
| --- | --- | --- |
| 主体检测与分割 | 可点选区域、实例掩码、透明贴纸 | VisionKit / Vision 可覆盖，但“前景主体”不保证等于每个目标物品 |
| 通用命名 | “耳机”“水杯”等可编辑建议名称 | 可另用图像分类，但不是主体分割 API 的自动产物 |
| 具体 Item 匹配 | 关联到用户已有的某一件物品 | 需要独立的相似度/匹配策略与用户确认，不能由分割结果推断 |
| 贴纸后处理 | 透明 PNG、轮廓、白边、缩略图 | Vision 掩码或 VisionKit 去背景图像之上的 App 图像处理工作 |

Apple 的 `VNClassifyImageRequest` 返回图像分类结果，`VNGenerateImageFeaturePrintRequest` 返回用于后续相似度计算的 feature print；两者都不是透明分割接口，也没有在文档中承诺解决本项目的具体物品身份问题。[Apple：分类](https://developer.apple.com/documentation/vision/vnclassifyimagerequest)、[Apple：Feature Print](https://developer.apple.com/documentation/vision/vngenerateimagefeatureprintrequest)（访问：2026-11-04）。

## 2. Apple 官方可确认的能力

### 2.1 VisionKit：`ImageAnalyzer` + `ImageAnalysisInteraction`

**系统版本与输入**

- `ImageAnalyzer` 和 `ImageAnalysisInteraction` 的类文档标注 **iOS 16.0+**；subject lifting 的系统交互也在 iOS 16 引入。[Apple：ImageAnalyzer](https://developer.apple.com/documentation/visionkit/imageanalyzer)、[Apple：ImageAnalysisInteraction](https://developer.apple.com/documentation/visionkit/imageanalysisinteraction)、[WWDC23](https://developer.apple.com/videos/play/wwdc2023/10176/)（访问：2026-11-04）。
- 但本项目需要直接读取的 `ImageAnalysisInteraction.Subject`（主体图像、边界等）文档标注 **iOS 17.0+**。因此不能把“iOS 16 有系统主体提取”误写为“iOS 16 已具备本文全部可编程主体 API”。[Apple：Subject](https://developer.apple.com/documentation/visionkit/imageanalysisinteraction/subject)（访问：2026-11-04）。
- `ImageAnalyzer` 接受 `UIImage`、`CGImage`、`CVPixelBuffer`、`CIImage` 或图片 URL，并有方向参数；返回 `ImageAnalysis`。另有 `ImageAnalyzer.isSupported` 运行时可用性检查。[Apple：ImageAnalyzer](https://developer.apple.com/documentation/visionkit/imageanalyzer)（访问：2026-11-04）。

**输出、透明背景与多物体**

- 将 `preferredInteractionTypes` 设为 `.imageSubject` 可只保留主体交互；分析结果赋给 `ImageAnalysisInteraction.analysis`。[Apple：ImageAnalysisInteraction](https://developer.apple.com/documentation/visionkit/imageanalysisinteraction)（访问：2026-11-04）。
- `subjects` 是识别出的主体集合；`subject(at:)` 可按点查询，`highlightedSubjects` 可由代码管理高亮。`Subject.bounds` 是相对交互视图边界的主体矩形。[Apple：ImageAnalysisInteraction](https://developer.apple.com/documentation/visionkit/imageanalysisinteraction)、[Apple：Subject](https://developer.apple.com/documentation/visionkit/imageanalysisinteraction/subject)（访问：2026-11-04）。
- `Subject.image` 给出单个去背景主体；`image(for:)` 可异步生成包含指定多个主体的去背景 `UIImage`。因此官方可以确认“透明背景主体图像”能力，但导出后的 alpha、尺寸和方向仍应在项目中做技术断言。[Apple：ImageAnalysisInteraction](https://developer.apple.com/documentation/visionkit/imageanalysisinteraction)（访问：2026-11-04）。
- 官方明确说明一张图可有多个主体，例如三个杯子可成为三个主体；但重叠物体无法分离时，多个物体可能合并为一个主体。这正好覆盖本项目最重要的风险之一。[Apple：Subject](https://developer.apple.com/documentation/visionkit/imageanalysisinteraction/subject)（访问：2026-11-04）。

**一般桌面物品与交互差异**

- 官方称 `.imageSubject` 可识别“wide variety of objects”；WWDC 进一步说明主体不限于人或宠物，可以是建筑、食物、鞋等。这支持把一般桌面物品纳入实验，但不构成对充电线、触控笔、门禁卡等目标品类的覆盖保证。[Apple：ImageAnalysisInteraction](https://developer.apple.com/documentation/visionkit/imageanalysisinteraction)、[WWDC23](https://developer.apple.com/videos/play/wwdc2023/10176/)（访问：2026-11-04）。
- 用户可长按高亮主体；App 也能查询主体、设置高亮并取得图像，适合快速验证“点选—剪下”的交互。它不是现成的完整贴纸编辑器，物品清单、白边、动画和纠错仍由 App 实现。[WWDC23](https://developer.apple.com/videos/play/wwdc2023/10176/)（访问：2026-11-04）。
- WWDC 说明 VisionKit 在进程外分析并有图片尺寸限制，而 Vision 在 App 进程内、分辨率限制较少；官方未在该场 session 给出 VisionKit 的具体尺寸上限，不能自行填数。[WWDC23](https://developer.apple.com/videos/play/wwdc2023/10176/)（访问：2026-11-04）。

### 2.2 Vision：`VNGenerateForegroundInstanceMaskRequest`

**系统版本、输入与输出**

- 请求和 `VNInstanceMaskObservation` 均标注 **iOS 17.0+**。请求用途是从背景中分离“noticeable objects”。[Apple：请求](https://developer.apple.com/documentation/vision/vngenerateforegroundinstancemaskrequest)、[Apple：observation](https://developer.apple.com/documentation/vision/vninstancemaskobservation)（访问：2026-11-04）。
- 使用 `VNImageRequestHandler` 对输入图片执行请求。结果通常由一个 `VNInstanceMaskObservation` 汇总全部实例，而不是简单地把 `results` 数组理解成“一物一个 observation”。`allInstances` 给出不含背景的实例索引，`instanceMask` 是标记实例索引的像素缓冲区。[Apple：observation](https://developer.apple.com/documentation/vision/vninstancemaskobservation)、[WWDC23](https://developer.apple.com/videos/play/wwdc2023/10176/)（访问：2026-11-04）。
- `generateMaskedImage(ofInstances:from:croppedToInstancesExtent:)` 可生成高分辨率图像：指定实例之外为透明黑色；可选择保持原画布或裁剪到实例范围。`generateScaledMaskForImage` 可生成高分辨率软掩码，便于 Core Image 合成。[Apple：observation](https://developer.apple.com/documentation/vision/vninstancemaskobservation)、[WWDC23](https://developer.apple.com/videos/play/wwdc2023/10176/)（访问：2026-11-04）。

**一般物品、多物体与交互差异**

- WWDC 将这一能力称为 **class agnostic**：任何前景物体无论语义类别都“ potentially ”可被分割。这支持一般物品实验，但“potentially”不能改写成“所有物品均可”。[WWDC23](https://developer.apple.com/videos/play/wwdc2023/10176/)（访问：2026-11-04）。
- 多实例可通过索引子集分别提取，也可用实例掩码做点击命中测试；实例 ID 的顺序没有保证，App 不应把索引当成跨照片稳定身份。[WWDC23](https://developer.apple.com/videos/play/wwdc2023/10176/)（访问：2026-11-04）。
- Vision 不提供现成 UI。点选、轮廓、高亮、选中状态、动画和失败反馈都要自行实现，但更适合已有 `Sticker Creation Module` 的自定义流水线。[WWDC23](https://developer.apple.com/videos/play/wwdc2023/10176/)（访问：2026-11-04）。
- Apple 提醒该任务资源开销较高，应在后台执行以避免阻塞 UI；实际耗时、内存与热状态必须实测。[WWDC23](https://developer.apple.com/videos/play/wwdc2023/10176/)（访问：2026-11-04）。
- Apple 的[官方 sample：Applying visual effects to foreground subjects](https://developer.apple.com/documentation/vision/applying-visual-effects-to-foreground-subjects)要求 iOS 17 真机，演示前景分割、单实例点选及 Core Image 合成，适合作为 spike 起点（访问：2026-11-04）。

### 2.3 不应混用的其他 Vision API

- `VNGeneratePersonSegmentationRequest` 虽为 **iOS 15+** 并输出人物 matte，但对象是人，不是一般桌面物品；不能用它降低本项目的通用物品分割基线。[Apple：Person Segmentation](https://developer.apple.com/documentation/vision/vngeneratepersonsegmentationrequest)（访问：2026-11-04）。
- 当前 `GenerateIterativeSegmentationRequest` 官方页标注 **iOS 27.0+**：可用种子点、矩形或涂抹生成灰度掩码，再用包含/排除点迭代修正。它很适合将来补“手动圈选”，但不能作为 iOS 17 基线能力；目标设备与实际发布环境也需另行核对。[Apple：Iterative Segmentation](https://developer.apple.com/documentation/vision/generateiterativesegmentationrequest)（访问：2026-11-04）。
- Vision 从 iOS 18 起另有 Swift-only API 风格；本文使用 iOS 17 可用的 `VN...` 名称，以免把新接口名称误当成最低版本要求。[Apple：Vision 总览](https://developer.apple.com/documentation/vision)（访问：2026-11-04）。

## 3. 能力问题：官方确认与真机待证

| 问题 | 可由官方文档确认 | 必须真机/样本实测 |
| --- | --- | --- |
| 一般桌面物品 | API 面向广泛前景物体，Vision 为 class agnostic | 耳机、充电线、触控笔、卡片、水杯等逐类召回和边缘质量 |
| 多物体 | VisionKit 有主体集合；Vision 有实例索引和子集提取 | 一张桌面照片中的漏检、误检、合并、拆分和点选命中率 |
| 透明背景 | VisionKit 返回去背景图像；Vision 可返回透明区域和高分辨率掩码 | PNG alpha 是否完整保存、白边效果、透明/反光/细线边缘和方向一致性 |
| 最低系统 | 两条所需可编程路径均以 iOS 17 为实际候选基线 | 最低支持 iPhone 的运行时可用性、性能、内存和系统版本差异 |
| 物品名称与具体身份 | 分割接口不提供具体 Item 身份；分类和 feature print 是独立任务 | 建议名称正确率、相似物品混淆、阈值与人工纠错成本 |
| 原生隐私与离线 | 官方说明 VisionKit 进程外、Vision 进程内处理 | 飞行模式下完整流程是否可用；不得仅凭“原生框架”推断所有版本/设备均离线可用 |
| 延迟与成本 | Vision 属资源密集任务；云端按请求传输并计费 | 最旧目标设备冷/热耗时、峰值内存、云端总耗时和实际账单 |

**文档未覆盖或仍不确定：**各目标物品的准确率、透明材质语义上的透光保真、遮挡恢复、稳定跨照片身份、VisionKit 的具体分辨率上限、不同 iPhone 的耗时、主体/实例结果的统一质量置信分，以及云服务商在本项目合同与区域配置下的最终数据保留条件。

## 4. 云端方案简要比较

本节只核对服务输入输出和当前可用性，**没有运行任何云端模型，也不编造模型性能排名**。

| 方案 | 官方可确认 | 对本项目的意义与缺口 |
| --- | --- | --- |
| remove.bg API | HTTP 上传图片或 URL；支持带 alpha 的 PNG/WebP，或颜色图加 alpha matte 的 ZIP；支持 ROI，但输出是前景移除结果而非明确的多物品实例列表。[官方 API](https://www.remove.bg/api)（访问：2026-11-04） | 可作为单张/单区域云端对照，不应默认它能自动拆出每件桌面物品。多物品仍需检测、裁剪或另一实例分割步骤；上传、保留、区域和密钥管理需单独隐私评审。官网还公告自 **2026-12-01** 起背景移除迁移至 Leonardo.Ai，供应商迁移风险必须在选型前复核。[同一官方 API 页](https://www.remove.bg/api)（访问：2026-11-04） |
| Google Cloud Vision Object Localization | 可检测多个对象，返回英文名称、score 和矩形边界；该文档没有给出透明掩码输出。[官方对象本地化文档](https://cloud.google.com/vision/docs/object-localizer)（访问：2026-11-04） | 可做名称/框选对照，但不能单独完成透明贴纸，仍需分割服务或自托管模型。Google 说明在线请求图片在内存处理、不永久写盘，同时会暂存部分请求元数据；异步批量路径不同，不能混用其保留承诺。[官方数据使用 FAQ](https://cloud.google.com/vision/docs/data-usage)（访问：2026-11-04） |
| Azure Image Analysis 4.0 Background Removal | 官方明确标注 Segment API 与背景移除服务于 **2025-03-31 退役**，调用会失败。[Microsoft 官方说明](https://learn.microsoft.com/en-us/azure/ai-services/computer-vision/concept-background-removal)（访问：2026-11-04） | **排除，不进入 spike。**不要依据旧文章仍把它当成可用云服务。 |
| 自托管云端分割 | 可自由组合检测、提示分割和后处理 | 灵活但引入 GPU、部署、模型资产、监控、扩容和数据删除责任；没有本项目基准前，不声称比原生或托管 API 更好。最小 spike 不先承担这部分运维。 |

**建议的云端决策顺序：**先跑原生对照；只有原生未达到下述项目建议门槛时，才用同一批授权/合成照片测试一个托管 API。云端必须另记录每次守护调用数、上传字节、实际计费、区域、保留/训练条款、超时和断网行为；不得把 API key 或私人照片写入仓库。

## 5. 适合本项目的最小 spike

### 5.1 实验实现

1. 从 Apple 的 iOS 17 官方 sample 起步，保留一个仅用于实验的 App，不先改生产架构。
2. 同一输入、方向和降采样策略下实现两个适配器：
   - **A：Vision**——请求全部前景实例，按实例点选，生成透明图与软掩码，再做白边。
   - **B：VisionKit**——`.imageSubject` 分析，读取主体集合/边界，点选或高亮，导出主体图，再做相同白边。
3. 两个适配器输出统一的实验记录：实例/主体数、选中区域、透明图、方向、尺寸、各阶段耗时、错误类型。不要把实例 ID 当 Item ID。
4. 第一轮不接云端；只有原生门槛失败后，增加一个云端适配器并复用相同指标。
5. 保留“重试 / 改拍 / 添加已有物品 / 手写名称标签”，使任何分割失败都不会阻塞手动守护。

### 5.2 测试照片（数量与分组均为项目建议，不是行业标准）

建议最小 **48 张、8 组各 6 张**，每张预先登记实际可见目标物品，允许一张含 1–6 件：

1. 常见单物品、简单桌面、正常光线。
2. 多物品混合：耳机、笔记本电脑/平板、触控笔、充电器、水杯、钥匙、合成门禁卡。
3. 细线与不规则形状：缠绕/展开充电线、挂绳、剪刀状轮廓。
4. 反光与高光：金属、屏幕、亮面塑料。
5. 透明/半透明：玻璃杯、透明瓶、透明包装。
6. 深色低对比与弱光：深色物品置于深色桌面。
7. 重叠、遮挡、相邻同色及小物品。
8. 复杂背景、不同俯拍角度和边缘出框。

只使用合成或团队明确授权照片；不含人脸、私人文件、真实卡号、屏幕通知、可识别住址或精确位置。入库前移除 EXIF/GPS；原图和抠图结果默认不提交仓库，只保存匿名编号、分组、授权记录和聚合指标。

### 5.3 指标

- **目标检出召回率**：被至少一个候选覆盖的已登记目标数 ÷ 已登记目标总数；同时单列误候选数/照片。
- **实例纯度**：分别记录漏检、多个目标合并、一个目标拆分、背景误纳入；合并率与拆分率均以全部已登记目标为分母，不能用总召回率掩盖合并问题。
- **端到端直接可用贴纸率**：无需修边即可用于手账的目标数 ÷ 全部已登记目标数，漏检也计为失败。
- **边缘人工评分**：2=直接用，1=可接受但需修边/重拍，0=不可用；按反光、透明、深色、重叠等分组报告，不只报总均值。
- **输出正确性**：非空、方向正确、尺寸正确、背景 alpha 有效、选中实例与导出贴纸一致；在白底、黑底和棋盘格上复核。
- **交互成功率**：目标点选命中、快速连续多选、合并/漏检后的纠错完成率与纠错耗时。
- **性能**：拍照到候选可点的延迟、点击到贴纸的延迟，冷/热分开，报告中位数、p95、失败和峰值内存；按设备与系统版本分层。
- **云端额外指标**：上传/下载字节、端到端网络延迟、每次守护调用数、实际费用、超时/限流/断网成功率。

### 5.4 预设门槛（均为首轮项目建议，不是行业标准或已验证性能）

| 指标 | 首轮建议通过线 |
| --- | --- |
| 全部已登记目标检出召回率 | 总体 ≥90%，任一困难分组 ≥75% |
| 端到端直接可用贴纸率 | 总体 ≥85%，任一分组 ≥70% |
| 多目标合并/拆分 | 分别 ≤10%，且重要物品合并必须能被发现并纠正 |
| 候选可点延迟（最旧目标设备） | 中位数 ≤1.5 秒，p95 ≤3 秒 |
| 点击到贴纸延迟（最旧目标设备） | p95 ≤1 秒，动画不得阻塞下一次选择 |
| 输出技术正确性 | 已保存贴纸的方向、非空尺寸、alpha 和选中实例一致性 100%；崩溃为 0 |
| 失败降级 | 无结果、重叠、超时和处理失败后，均可在 10 秒内进入重试或名称标签路径 |
| 云端调用 | 建议每次守护最多 1 次；金额上限由团队在实验前按当时报价另定，不在本文虚构预算 |

样本量很小，分组比例只用于是否继续工程实验，不应外推成普遍模型性能。门槛未达时，应记录失败分组并选择收窄拍摄引导、增加用户点选/改拍、评估云端或降低自动多物品承诺，而不是调低事后口径。

## 6. 真机验证步骤

1. 选一台拟支持的最旧 iPhone（iOS 17）和一台较新 iPhone；模拟器结果只用于开发，不作为性能证据。
2. 先运行 Apple 官方 sample，再运行 A/B 两个适配器；检查 `ImageAnalyzer.isSupported`，记录设备、iOS、图片尺寸和请求配置。
3. 用本地匿名测试集跑同一输入；首轮冷启动单列，之后每张照片至少重复 3 次，避免只报告最快一次。
4. 验证全部候选展示、单件点选、连续多选、全选、合并、漏检、背景误检和空结果；确认快速点击不被动画阻塞。
5. 导出透明 PNG，在白/黑/棋盘格背景检查透明通道、白边、细线、反光、透明材质、遮挡、方向和出框物品。
6. 在飞行模式下运行原生完整路径并记录结果；只有实测后才能描述其在相应设备/系统配置下的离线行为。
7. 测试处理中退后台、返回、重试、内存压力和超大图片；确保原图仍按临时本地资产管理，失败不会生成虚假贴纸或照片证据。
8. 若进入云端对照，只用授权/合成照片，在独立测试配置中保存凭据；验证断网、超时、限流和费用记录，不上传私人照片、精确位置或仓库凭据，也不提交到任何模型“改进计划”。
9. 验证降级闭环：改拍、选择已有贴纸、手写名称标签均可继续守护；名称标签不得伪造透明抠图或最近出现的照片证据。
10. 最终只提交匿名聚合结果和决策证据；若需展示边缘案例，使用合成或明确授权且已脱敏的样例，并再次确认授权范围。

## 7. 建议的决策规则

- **Vision 与 VisionKit 都过门槛：**优先 Vision 用于需要掩码、自定义轮廓和白边的主流水线；若 VisionKit 质量相当且系统交互明显减少开发与纠错成本，也可选 VisionKit。该取舍仍需实现工作量证据。
- **只有一条过门槛：**保留过门槛路径，另一条不进入生产；不要为“双方案”增加长期维护成本。
- **原生均不过门槛：**先判断是否是拍摄引导或少数困难分组问题，再决定是否做一次云端对照；云端还须同时通过质量、延迟、隐私和实际成本审查。
- **所有自动路径都不足：**收窄为“用户辅助选择 + 重拍 + 已有贴纸/名称标签”，保留手动守护价值，不承诺一键识别所有桌面物品。
- **iOS 27 的迭代分割：**只作为后续高版本手动修边实验，不作为当前基线或首轮失败的唯一补救。
