import UIKit
import Vision
import VisionKit
import CoreImage

struct StickerCandidate: Identifiable {
    let id = UUID()
    let sourceIndex: Int
    let image: UIImage
    let elapsedMilliseconds: Int
}

enum SegmentationSpikeError: LocalizedError {
    case unsupported
    case invalidImage
    case noSubjects

    var errorDescription: String? {
        switch self {
        case .unsupported: "当前设备不支持主体分析，请改用手动名称标签。"
        case .invalidImage: "无法读取这张照片，请重新选择。"
        case .noSubjects: "没有找到可选主体，可以重试或手动添加物品。"
        }
    }
}

@MainActor
protocol ImageSegmentationAdapter {
    func analyze(_ image: UIImage) async throws -> [StickerCandidate]
}

@MainActor
final class VisionSegmentationAdapter: ImageSegmentationAdapter {
    func analyze(_ image: UIImage) async throws -> [StickerCandidate] {
        guard let cgImage = ROIImageProcessor.normalized(image)?.cgImage else { throw SegmentationSpikeError.invalidImage }
        let started = ContinuousClock.now
        return try await Task.detached(priority: .userInitiated) {
            let request = VNGenerateForegroundInstanceMaskRequest()
            let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
            try handler.perform([request])
            guard let observation = request.results?.first as? VNInstanceMaskObservation else {
                throw SegmentationSpikeError.noSubjects
            }
            let elapsed = ContinuousClock.now - started
            let milliseconds = max(1, Int(elapsed.components.seconds * 1000 + elapsed.components.attoseconds / 1_000_000_000_000_000))
            return try observation.allInstances.map { instance in
                let output = try observation.generateMaskedImage(ofInstances: IndexSet(integer: instance), from: handler, croppedToInstancesExtent: true)
                let ciImage = CIImage(cvPixelBuffer: output)
                guard let rendered = CIContext().createCGImage(ciImage, from: ciImage.extent) else {
                    throw SegmentationSpikeError.invalidImage
                }
                return StickerCandidate(
                    sourceIndex: instance,
                    image: UIImage(cgImage: rendered),
                    elapsedMilliseconds: milliseconds
                )
            }
        }.value
    }
}

@MainActor
final class VisionKitSegmentationAdapter: ImageSegmentationAdapter {
    func analyze(_ image: UIImage) async throws -> [StickerCandidate] {
        guard ImageAnalyzer.isSupported else { throw SegmentationSpikeError.unsupported }
        let started = ContinuousClock.now
        let analyzer = ImageAnalyzer()
        let analysis = try await analyzer.analyze(image, configuration: ImageAnalyzer.Configuration([.visualLookUp]))
        let interaction = ImageAnalysisInteraction()
        interaction.preferredInteractionTypes = [.imageSubject]
        interaction.analysis = analysis
        let subjects = await interaction.subjects.sorted { $0.bounds.origin.x < $1.bounds.origin.x }
        guard !subjects.isEmpty else { throw SegmentationSpikeError.noSubjects }
        let elapsed = ContinuousClock.now - started
        let milliseconds = max(1, Int(elapsed.components.seconds * 1000 + elapsed.components.attoseconds / 1_000_000_000_000_000))
        var candidates: [StickerCandidate] = []
        for (index, subject) in subjects.enumerated() {
            let output = try await interaction.image(for: [subject])
            candidates.append(StickerCandidate(
                sourceIndex: index,
                image: output,
                elapsedMilliseconds: milliseconds
            ))
        }
        return candidates
    }
}
