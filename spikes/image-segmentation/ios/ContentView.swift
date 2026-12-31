import PhotosUI
import SwiftUI

@MainActor
final class SegmentationSpikeModel: ObservableObject {
    enum Adapter: String, CaseIterable, Identifiable {
        case vision = "Vision 整图"
        case visionKit = "VisionKit 整图"
        case visionROI = "Vision 点选 ROI"
        case sam2Backend = "SAM2 后端点提示"
        var id: String { rawValue }
    }

    @Published var adapter: Adapter = .vision
    @Published var candidates: [StickerCandidate] = []
    @Published var selectedImage: UIImage?
    @Published var status = "请选择授权测试照片"
    @Published var isProcessing = false
    @Published var roiCenter = CGPoint(x: 0.5, y: 0.5)
    @Published var roiDiameter = 0.32
    @Published var backendURL = "http://127.0.0.1:8765"

    var region: ROIRegion {
        ROIRegion(center: roiCenter, diameter: roiDiameter)
    }

    var usesPointPrompt: Bool {
        adapter == .visionROI || adapter == .sam2Backend
    }

    func prepareImage(_ image: UIImage) {
        selectedImage = image
        candidates = []
        roiCenter = CGPoint(x: 0.5, y: 0.5)
        status = usesPointPrompt ? "点选照片中的目标物品，再开始分析" : "照片已选择，可以开始分析"
    }

    func updateROICenter(_ point: CGPoint) {
        roiCenter = point
        candidates = []
        status = usesPointPrompt ? "目标点已更新，开始分析后生成候选" : "ROI 已更新，开始分析后生成候选"
    }

    func analyze(_ image: UIImage) async {
        guard !isProcessing else { return }
        let start = ContinuousClock.now
        func elapsedMS() -> Int {
            let parts = (ContinuousClock.now - start).components
            return Int(parts.seconds * 1000 + parts.attoseconds / 1_000_000_000_000_000)
        }
        isProcessing = true
        candidates = []
        if adapter == .sam2Backend {
            status = "正在通过实验后端分析，照片将发送到所填地址"
        } else {
            status = adapter == .visionROI ? "正在裁剪 ROI 并本地分析" : "正在本地分析，不会上传照片"
        }
        defer { isProcessing = false }
        do {
            switch adapter {
            case .vision:
                candidates = try await VisionSegmentationAdapter().analyze(image)
            case .visionKit:
                candidates = try await VisionKitSegmentationAdapter().analyze(image)
            case .visionROI:
                candidates = try await VisionROISegmentationAdapter(region: region).analyze(image)
            case .sam2Backend:
                guard let url = URL(string: backendURL), let scheme = url.scheme, ["http", "https"].contains(scheme) else {
                    status = "请输入有效的后端地址，例如 http://192.168.x.x:8765"
                    return
                }
                candidates = try await SAM2BackendSegmentationAdapter(baseURL: url, point: roiCenter).analyze(image)
            }
            status = "发现 \(candidates.count) 个候选 · 端到端 \(elapsedMS()) ms"
        } catch {
            status = "\(error.localizedDescription) · 失败耗时 \(elapsedMS()) ms，可重试。"
        }
    }
}

struct AspectFitMapping {
    let imageSize: CGSize
    let viewSize: CGSize

    private var scale: CGFloat {
        min(viewSize.width / imageSize.width, viewSize.height / imageSize.height)
    }

    private var displayedSize: CGSize {
        CGSize(width: imageSize.width * scale, height: imageSize.height * scale)
    }

    private var origin: CGPoint {
        CGPoint(
            x: (viewSize.width - displayedSize.width) / 2,
            y: (viewSize.height - displayedSize.height) / 2
        )
    }

    func normalizedPoint(for location: CGPoint) -> CGPoint {
        CGPoint(
            x: max(0, min(1, (location.x - origin.x) / displayedSize.width)),
            y: max(0, min(1, (location.y - origin.y) / displayedSize.height))
        )
    }

    func viewRect(for normalizedRect: CGRect) -> CGRect {
        CGRect(
            x: origin.x + normalizedRect.origin.x * displayedSize.width,
            y: origin.y + normalizedRect.origin.y * displayedSize.height,
            width: normalizedRect.width * displayedSize.width,
            height: normalizedRect.height * displayedSize.height
        )
    }
}

struct ContentView: View {
    @StateObject private var model = SegmentationSpikeModel()
    @State private var selection: PhotosPickerItem?

    var body: some View {
        NavigationStack {
            List {
                Section("实验配置") {
                    Picker("对照路径", selection: $model.adapter) {
                        ForEach(SegmentationSpikeModel.Adapter.allCases) { adapter in
                            Text(adapter.rawValue).tag(adapter)
                        }
                    }
                    .pickerStyle(.menu)
                    PhotosPicker("选择授权测试照片", selection: $selection, matching: .images)
                        .onChange(of: selection) { _, newSelection in
                            guard let newSelection else { return }
                            Task {
                                do {
                                    guard let data = try await newSelection.loadTransferable(type: Data.self),
                                          let image = UIImage(data: data) else { return }
                                    await MainActor.run { model.prepareImage(image) }
                                } catch {
                                    await MainActor.run { model.status = "照片读取失败，请重新选择。" }
                                }
                            }
                        }
                    if model.adapter == .sam2Backend {
                        TextField("SAM2 后端地址，例如 http://192.168.x.x:8765", text: $model.backendURL)
                            .keyboardType(.URL)
                            .autocorrectionDisabled()
                            .textInputAutocapitalization(.never)
                            .textFieldStyle(.roundedBorder)
                        Text("实验后端会收到所选照片，仅使用授权素材和可信网络。")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                    Button(model.isProcessing ? "正在分析…" : model.adapter == .sam2Backend ? "开始后端分析" : "开始本地分析") {
                        guard let image = model.selectedImage else { return }
                        Task { await model.analyze(image) }
                    }
                    .disabled(model.isProcessing || model.selectedImage == nil)
                    Text(model.status)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }

                if let selectedImage = model.selectedImage {
                    Section(model.usesPointPrompt ? "点选目标并预览 ROI" : "原始照片") {
                        GeometryReader { geometry in
                            let mapping = AspectFitMapping(imageSize: selectedImage.size, viewSize: geometry.size)
                            ZStack(alignment: .topLeading) {
                                Image(uiImage: selectedImage)
                                    .resizable()
                                    .scaledToFit()
                                    .frame(width: geometry.size.width, height: geometry.size.height)
                                if model.usesPointPrompt {
                                    let pixelRect = model.region.pixelRect(in: selectedImage.size)
                                    let normalizedRect = CGRect(
                                        x: pixelRect.origin.x / selectedImage.size.width,
                                        y: pixelRect.origin.y / selectedImage.size.height,
                                        width: pixelRect.width / selectedImage.size.width,
                                        height: pixelRect.height / selectedImage.size.height
                                    )
                                    let rect = mapping.viewRect(for: normalizedRect)
                                    Rectangle()
                                        .stroke(Color.accentColor, lineWidth: 3)
                                        .frame(width: rect.width, height: rect.height)
                                        .offset(x: rect.minX, y: rect.minY)
                                }
                            }
                            .background(Color.black.opacity(0.08))
                            .contentShape(Rectangle())
                            .onTapGesture { location in
                                guard model.usesPointPrompt else { return }
                                model.updateROICenter(mapping.normalizedPoint(for: location))
                            }
                        }
                        .frame(height: 280)
                        if model.adapter == .visionROI {
                            Text("目标中心 \(Int(model.roiCenter.x * 100))%, \(Int(model.roiCenter.y * 100))%")
                            Slider(value: $model.roiDiameter, in: 0.15...0.65, step: 0.01)
                            Text("ROI 直径为短边的 \(Int(model.roiDiameter * 100))%，四周额外保留 12% 边距")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                Section("候选贴纸 \(model.candidates.count)") {
                    ForEach(model.candidates) { candidate in
                        HStack {
                            Image(uiImage: candidate.image)
                                .resizable()
                                .scaledToFit()
                                .frame(width: 100, height: 100)
                                .background(Color.secondary.opacity(0.12))
                            VStack(alignment: .leading) {
                                Text("候选 \(candidate.sourceIndex)")
                                Text(model.adapter == .sam2Backend ? "后端编码与推理 \(candidate.elapsedMilliseconds) ms" : "分析 \(candidate.elapsedMilliseconds) ms")
                                Text("输出 \(Int(candidate.image.size.width)) × \(Int(candidate.image.size.height))")
                            }
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        }
                    }
                }

                Section("实验边界") {
                    Text("仅用于一次性技术验证，不命名物品、不推断具体 Item、不保存照片或结果。失败时使用重试、已有贴纸或名称标签。")
                        .font(.footnote)
                }
            }
            .onChange(of: model.adapter) { _, _ in
                model.candidates = []
                model.status = "已切换路径，请重新分析"
            }
            .disabled(model.isProcessing)
            .navigationTitle("抠图对照 Spike")
        }
    }
}
