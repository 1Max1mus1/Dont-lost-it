import UIKit

struct SAM2SegmentRequest: Encodable {
    let image: String
    let point: [Double]
    let negative: [[Double]]
    let crop: [Double]?
}

struct SAM2SegmentResponse: Decodable {
    struct Timing: Decodable {
        let encode: Double
        let predict: Double
    }

    let sticker: String
    let selectedMask: Int
    let timingMs: Timing
}

enum SAM2BackendError: LocalizedError {
    case invalidImage
    case invalidResponse
    case serverStatus(Int)

    var errorDescription: String? {
        switch self {
        case .invalidImage: "无法编码所选照片。"
        case .invalidResponse: "后端没有返回可用的透明贴纸。"
        case .serverStatus(let status): "后端请求失败（\(status)），请检查地址与服务状态。"
        }
    }
}

@MainActor
final class SAM2BackendSegmentationAdapter: ImageSegmentationAdapter {
    let baseURL: URL
    let point: CGPoint
    let negative: [CGPoint]

    init(baseURL: URL, point: CGPoint, negative: [CGPoint] = []) {
        self.baseURL = baseURL
        self.point = point
        self.negative = negative
    }

    func analyze(_ image: UIImage) async throws -> [StickerCandidate] {
        guard let imageData = image.jpegData(compressionQuality: 0.9) else {
            throw SAM2BackendError.invalidImage
        }
        let payload = SAM2SegmentRequest(
            image: imageData.base64EncodedString(),
            point: [point.x, point.y],
            negative: negative.map { [$0.x, $0.y] },
            crop: nil
        )

        var request = URLRequest(url: baseURL.appendingPathComponent("segment"))
        request.httpMethod = "POST"
        request.timeoutInterval = 60
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(payload)

        let (data, response) = try await URLSession.shared.data(for: request)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw SAM2BackendError.invalidResponse
        }
        guard (200...299).contains(httpResponse.statusCode) else {
            throw SAM2BackendError.serverStatus(httpResponse.statusCode)
        }
        let decoded = try JSONDecoder().decode(SAM2SegmentResponse.self, from: data)
        guard let stickerData = Data(base64Encoded: decoded.sticker),
              let output = UIImage(data: stickerData) else {
            throw SAM2BackendError.invalidResponse
        }
        let elapsed = decoded.timingMs.encode + decoded.timingMs.predict
        return [StickerCandidate(
            sourceIndex: decoded.selectedMask,
            image: output,
            elapsedMilliseconds: Int(elapsed)
        )]
    }
}
