import UIKit

struct ROIRegion {
    var center: CGPoint
    var diameter: CGFloat
    var margin: CGFloat = 0.12

    func pixelRect(in imageSize: CGSize) -> CGRect {
        let minimumSide = min(imageSize.width, imageSize.height)
        let side = min(minimumSide, minimumSide * diameter * (1 + margin * 2))
        let center = CGPoint(x: center.x * imageSize.width, y: center.y * imageSize.height)
        let origin = CGPoint(
            x: max(0, min(imageSize.width - side, center.x - side / 2)),
            y: max(0, min(imageSize.height - side, center.y - side / 2))
        )
        return CGRect(origin: origin, size: CGSize(width: side, height: side))
    }
}

enum ROIImageProcessor {
    static func normalized(_ image: UIImage) -> UIImage? {
        guard image.imageOrientation != .up else { return image }
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        format.opaque = false
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
    }

    static func crop(_ image: UIImage, region: ROIRegion) -> UIImage? {
        guard let normalized = normalized(image) else { return nil }
        let rect = region.pixelRect(in: normalized.size)
        let format = UIGraphicsImageRendererFormat()
        format.scale = normalized.scale
        format.opaque = false
        return UIGraphicsImageRenderer(size: rect.size, format: format).image { _ in
            normalized.draw(in: CGRect(
                x: -rect.origin.x,
                y: -rect.origin.y,
                width: normalized.size.width,
                height: normalized.size.height
            ))
        }
    }
}

@MainActor
final class VisionROISegmentationAdapter: ImageSegmentationAdapter {
    let region: ROIRegion

    init(region: ROIRegion) {
        self.region = region
    }

    func analyze(_ image: UIImage) async throws -> [StickerCandidate] {
        guard let cropped = ROIImageProcessor.crop(image, region: region) else {
            throw SegmentationSpikeError.invalidImage
        }
        return try await VisionSegmentationAdapter().analyze(cropped)
    }
}
