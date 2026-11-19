# iOS 原生抠图 Spike

这是一次性 SwiftUI 实验代码，不是生产应用。对应 GitHub Issue #4 和 `docs/research/image-segmentation.md`。

## 能力范围

- `VisionSegmentationAdapter`：iOS 17 的 `VNGenerateForegroundInstanceMaskRequest`，逐个实例导出透明背景图片。
- `VisionKitSegmentationAdapter`：`ImageAnalyzer` + `.imageSubject`，逐个主体导出系统去背景图片。
- `VisionROISegmentationAdapter`：先归一化方向，按用户点选生成带边距的 ROI，再复用 Vision 单区域分割。
- 用户通过 PhotosPicker 主动选择授权照片；没有相机、定位、云端上传或持久化。
- 只显示候选与耗时，不推断物品名称或具体 Item，不承诺检测率和性能。

## 运行前置

需要 macOS、Xcode 和支持 iOS 17 的 iPhone。整图 Vision / VisionKit 已由用户真机运行；新增 ROI 适配器尚未编译或真机验证，Windows 开发机不能代为完成这些设备检查。

## 运行步骤

1. 在 Xcode 创建 iOS App，SwiftUI、Swift、最低部署版本 iOS 17。
2. 将 `ContentView.swift`、`SegmentationAdapters.swift` 和 `VisionROISegmentationAdapter.swift` 加入同一 target，替换模板中的同名 `ContentView.swift`。
3. 在真机运行；模拟器只用于界面检查，不作为性能证据。
4. 选择团队明确授权且已移除 EXIF/GPS 的桌面照片，先运行整图 Vision 作为基线。
5. 切换到“Vision 点选 ROI”，在照片上点选目标，调整 ROI 直径，再运行同一目标。
6. 比较目标命中、错误合并、透明背景、方向、输出尺寸和端到端耗时。ROI 会额外归一化方向，必须单独检查旋转图片。
7. 将整图与 ROI 分组测量分别录入 `../results.html`，避免混算两组指标。
8. 按 `../ROI_PROTOCOL.md` 记录对照结果，按 `../PROTOCOL.md` 记录后续完整验证。不要把实例索引当成稳定 Item ID。

## 需要真机补充的验证

- 实际编译与 API 可用性、不同 iOS 17+ 设备差异。
- 多物品漏检、合并、拆分与点选命中。
- 透明/反光/细线/深色/重叠物体的边缘。
- 旋转图片、输出尺寸、alpha 和选中实例一致性。
- 冷热启动、p50/p95、峰值内存、后台中断和飞行模式行为。
- 重试、改拍、已有贴纸和名称标签降级。

上述验证未完成前，不进入生产实现，也不把 iOS 17 写成最终最低支持版本。
