import PhotosUI
import SwiftUI

@MainActor
final class SegmentationSpikeModel: ObservableObject {
    enum Adapter: String, CaseIterable, Identifiable {
        case vision = "Vision 实例掩码"
        case visionKit = "VisionKit 主体提取"
        var id: String { rawValue }
    }

    @Published var adapter: Adapter = .vision
    @Published var candidates: [StickerCandidate] = []
    @Published var selectedImage: UIImage?
    @Published var status = "请选择授权测试照片"
    @Published var isProcessing = false

    func analyze(_ image: UIImage) async {
        isProcessing = true
        candidates = []
        selectedImage = image
        status = "正在本地分析，不会上传照片"
        defer { isProcessing = false }
        do {
            let start = ContinuousClock.now
            if adapter == .vision {
                candidates = try await VisionSegmentationAdapter().analyze(image)
            } else {
                candidates = try await VisionKitSegmentationAdapter().analyze(image)
            }
            let elapsed = ContinuousClock.now - start
            status = "发现 \(candidates.count) 个候选 · 总耗时 \(elapsed.components.seconds)s"
        } catch {
            status = "\(error.localizedDescription) 可重试或改用手动名称标签。"
        }
    }
}

struct ContentView: View {
    @StateObject private var model = SegmentationSpikeModel()
    @State private var selection: PhotosPickerItem?

    var body: some View {
        NavigationStack {
            List {
                Section("实验配置") {
                    Picker("适配器", selection: $model.adapter) {
                        ForEach(SegmentationSpikeModel.Adapter.allCases) { adapter in
                            Text(adapter.rawValue).tag(adapter)
                        }
                    }
                    .pickerStyle(.segmented)
                    PhotosPicker("选择授权测试照片", selection: $selection, matching: .images)
                    if let selectedImage = model.selectedImage {
                        Image(uiImage: selectedImage)
                            .resizable()
                            .scaledToFit()
                            .frame(maxHeight: 240)
                    }
                    Button(model.isProcessing ? "正在分析…" : "开始本地分析") {
                        guard let selection else { return }
                        Task {
                            do {
                                guard let data = try await selection.loadTransferable(type: Data.self),
                                      let image = UIImage(data: data) else { return }
                                await model.analyze(image)
                            } catch {
                                model.status = "照片读取失败，请重新选择。"
                            }
                        }
                    }
                    .disabled(model.isProcessing || selection == nil)
                    Text(model.status)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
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
                                Text("分析 \(candidate.elapsedMilliseconds) ms")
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
            .navigationTitle("抠图技术 Spike")
        }
    }
}
