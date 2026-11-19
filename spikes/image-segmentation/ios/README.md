# iOS 原生抠图 Spike

这是一次性 SwiftUI 实验代码，不是生产应用。对应 GitHub Issue #4 和 `docs/research/image-segmentation.md`。

## 能力范围

- `VisionSegmentationAdapter`：iOS 17 的 `VNGenerateForegroundInstanceMaskRequest`，逐个实例导出透明背景图片。
- `VisionKitSegmentationAdapter`：`ImageAnalyzer` + `.imageSubject`，逐个主体导出系统去背景图片。
- 用户通过 PhotosPicker 主动选择授权照片；没有相机、定位、云端上传或持久化。
- 只显示候选与耗时，不推断物品名称或具体 Item，不承诺检测率和性能。

## 运行前置

需要 macOS、Xcode 和支持 iOS 17 的 iPhone。Windows 开发机不能编译或运行此代码，因此仓库只记录实现，不声称已经通过编译或真机验证。

## 运行步骤

1. 在 Xcode 创建 iOS App，SwiftUI、Swift、最低部署版本 iOS 17。
2. 将 `ContentView.swift` 与 `SegmentationAdapters.swift` 加入同一 target，替换模板中的同名 `ContentView.swift`。
3. 在真机运行；模拟器只用于界面检查，不作为性能证据。
4. 先选择团队明确授权且已移除 EXIF/GPS 的桌面照片，分别运行两个适配器。
5. 检查候选数量、透明背景、方向、区域、错误和耗时。当前样例使用 `UIImage` 默认方向处理，必须在测试集中专门检查旋转图片。
6. 将单件物品测量录入 `../results.html`，计算目标区域可选率、免修复接受率、延迟与失败恢复率。
7. 按 `../PROTOCOL.md` 记录决策。不要把实例索引当成稳定 Item ID。

## 需要真机补充的验证

- 实际编译与 API 可用性、不同 iOS 17+ 设备差异。
- 多物品漏检、合并、拆分与点选命中。
- 透明/反光/细线/深色/重叠物体的边缘。
- 旋转图片、输出尺寸、alpha 和选中实例一致性。
- 冷热启动、p50/p95、峰值内存、后台中断和飞行模式行为。
- 重试、改拍、已有贴纸和名称标签降级。

上述验证未完成前，不进入生产实现，也不把 iOS 17 写成最终最低支持版本。
