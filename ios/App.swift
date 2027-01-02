import UIKit
import WebKit
import Vision
import CoreImage
import UserNotifications

@main
final class App: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        let journal = JournalController()
        window.rootViewController = journal
        self.window = window
        window.makeKeyAndVisible()
        return true
    }
    func applicationDidBecomeActive(_ application: UIApplication) {
        (window?.rootViewController as? JournalController)?.watch.resume()
    }
}

enum Cutout {
    // Return compact instance IDs, never a second copy of the source photo.
    static func instances(_ encoded: String) throws -> (Int, Int, String) {
        guard let data = Data(base64Encoded: encoded), let cg = UIImage(data: data)?.cgImage else {
            throw CocoaError(.fileReadCorruptFile)
        }
        let handler = VNImageRequestHandler(cgImage: cg, options: [:])
        let request = VNGenerateForegroundInstanceMaskRequest()
        try handler.perform([request])
        guard let observation = request.results?.first as? VNInstanceMaskObservation else {
            throw CocoaError(.fileReadUnknown)
        }
        let mask = observation.instanceMask
        CVPixelBufferLockBaseAddress(mask, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(mask, .readOnly) }
        guard CVPixelBufferGetPixelFormatType(mask) == kCVPixelFormatType_OneComponent8,
              let base = CVPixelBufferGetBaseAddress(mask) else { throw CocoaError(.fileReadUnknown) }
        let w = CVPixelBufferGetWidth(mask), h = CVPixelBufferGetHeight(mask)
        var rows = Data(capacity: w * h)
        for y in 0..<h {
            let row = base.advanced(by: y * CVPixelBufferGetBytesPerRow(mask))
            rows.append(row.assumingMemoryBound(to: UInt8.self), count: w)
        }
        return (w, h, rows.base64EncodedString())
    }

    static func make(_ encoded: String, point: [Double], focused: Bool) throws -> String {
        guard let data = Data(base64Encoded: encoded), let cg = UIImage(data: data)?.cgImage,
              point.count == 2, point.allSatisfy({ (0...1).contains($0) }) else {
            throw CocoaError(.fileReadCorruptFile)
        }
        let handler = VNImageRequestHandler(cgImage: cg, options: [:])
        let request = VNGenerateForegroundInstanceMaskRequest()
        try handler.perform([request])
        guard let observation = request.results?.first as? VNInstanceMaskObservation else {
            throw CocoaError(.fileReadUnknown)
        }
        let mask = observation.instanceMask
        CVPixelBufferLockBaseAddress(mask, .readOnly)
        let label: Int
        do {
            defer { CVPixelBufferUnlockBaseAddress(mask, .readOnly) }
            guard CVPixelBufferGetPixelFormatType(mask) == kCVPixelFormatType_OneComponent8,
                  let base = CVPixelBufferGetBaseAddress(mask) else { throw CocoaError(.fileReadUnknown) }
            let w = CVPixelBufferGetWidth(mask), h = CVPixelBufferGetHeight(mask)
            let x = min(w-1, Int(point[0] * Double(w)))
            let y = min(h-1, Int(point[1] * Double(h)))
            let stride = CVPixelBufferGetBytesPerRow(mask)
            let center = Int(base.load(fromByteOffset: y * stride + x, as: UInt8.self))
            // A user-drawn rectangle around a hollow object (headphones, a
            // handle) may have a background centre. Only in this explicit ROI
            // allow the single foreground instance to stand in for that point.
            if focused && center == 0 && observation.allInstances.count == 1,
               let only = observation.allInstances.first {
                label = only
            } else {
                label = center
            }
        }
        guard label > 0, observation.allInstances.contains(label) else { throw CocoaError(.fileReadUnknown) }
        let sticker = try observation.generateMaskedImage(ofInstances: IndexSet(integer: label),
                                                         from: handler, croppedToInstancesExtent: true)
        let ci = CIImage(cvPixelBuffer: sticker)
        guard let out = CIContext().createCGImage(ci, from: ci.extent),
              let png = UIImage(cgImage: out).pngData() else { throw CocoaError(.fileReadUnknown) }
        return png.base64EncodedString()
    }
}

final class JournalController: UIViewController, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    let watch = FieldWatch()
    private var browser: WKWebView!
    private var entry: URL!
    private var revision = 0
    private func storeURL() throws -> URL {
        let fm = FileManager.default
        var dir = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask,
                             appropriateFor: nil, create: true).appendingPathComponent("LocalJournal", isDirectory: true)
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        var flags = URLResourceValues()
        flags.isExcludedFromBackup = true
        try dir.setResourceValues(flags)
        return dir.appendingPathComponent("journal.json")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "guardApp")
        browser = WKWebView(frame: view.bounds, configuration: config)
        browser.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        browser.navigationDelegate = self
        browser.scrollView.contentInsetAdjustmentBehavior = .never
        browser.isOpaque = false
        view.backgroundColor = UIColor(red: 0.97, green: 0.94, blue: 0.87, alpha: 1)
        view.addSubview(browser)
        guard let start = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "app") else {
            let warning = UILabel(frame: view.bounds)
            warning.textAlignment = .center
            warning.text = "手账资源缺失，请重新安装。"
            view.addSubview(warning)
            return
        }
        entry = start
        watch.configure(browser)
        browser.loadFileURL(entry, allowingReadAccessTo: entry.deletingLastPathComponent())
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url == entry ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        watch.ready = false
        webView.reload()
    }
    #if targetEnvironment(simulator)
    // The separate recording build contains the tour and a synthetic photo.
    // Source and UI actions are never read from a URL or from user documents.
    private func startTour() {
        guard let scriptURL = Bundle.main.url(forResource: "photo-tour", withExtension: "js", subdirectory: "app"),
              let script = try? String(contentsOf: scriptURL, encoding: .utf8),
              let input = Bundle.main.url(forResource: "desk", withExtension: "png", subdirectory: "app"),
              let png = try? Data(contentsOf: input) else { return }
        let tmp = FileManager.default.temporaryDirectory
        try? Data().write(to: tmp.appendingPathComponent("tour-ready"), options: .atomic)
        let run = """
        const channel = window.webkit.messageHandlers.guardApp;
        while (!(await channel.postMessage({kind:'phase',phase:'waiting'}))) {
            await new Promise(r=>setTimeout(r,250));
        }
        await new Promise(r=>setTimeout(r,1200));
        const bytes = Uint8Array.from(atob(picture),c=>c.charCodeAt(0));
        const file = new File([bytes],"desk.png",{type:"image/png"});
        return await photoTour(file,1,phase=>window.webkit.messageHandlers.guardApp.postMessage({kind:'phase',phase}));
        """
        browser.callAsyncJavaScript(script + "\n" + run, arguments:["picture":png.base64EncodedString()],
                                    in: nil, in: .page) { result in
            let log: String
            switch result {
            case .success(let value): log = "ok " + String(describing: value)
            case .failure(let error): log = "error " + String(describing: error)
            }
            try? Data(log.utf8).write(to: tmp.appendingPathComponent("tour-finish"), options: .atomic)
        }
    }
    #endif

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.webView === browser, browser.url?.standardizedFileURL == entry.standardizedFileURL,
              let b = message.body as? [String:Any], let kind = b["kind"] as? String else {
            reply(nil, "无效请求"); return
        }
        do {
            switch kind {
            #if targetEnvironment(simulator)
            case "phase":
                guard ProcessInfo.processInfo.arguments.contains("--photo-tour"),
                      let phase = b["phase"] as? String else {reply(nil,"Test only");return}
                if phase == "waiting" {
                    let signal = FileManager.default.temporaryDirectory.appendingPathComponent("tour-recording")
                    reply(FileManager.default.fileExists(atPath: signal.path),nil)
                    return
                }
                let url = FileManager.default.temporaryDirectory.appendingPathComponent("tour-phase")
                try Data(phase.utf8).write(to: url, options: .atomic)
                reply(true,nil)
            #endif
            case "read":
                let url = try storeURL()
                guard FileManager.default.fileExists(atPath: url.path) else { reply("",nil);return }
                let data = try Data(contentsOf: url)
                guard let root = try JSONSerialization.jsonObject(with: data) as? [String:Any],
                      let version = root["revision"] as? Int else { throw CocoaError(.fileReadCorruptFile) }
                revision = version
                reply(String(decoding: data, as: UTF8.self),nil)
            case "write":
                guard let json = b["json"] as? String, b["previous"] as? Int == revision else {
                    reply(nil,"记录已更新，请重新打开。");return
                }
                try Data(json.utf8).write(to: storeURL(), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
                revision += 1
                reply(true,nil)
            case "instances":
                let input = b["image"] as? String ?? ""
                Task {
                    do {
                        let (w, h, data) = try await Task.detached(priority: .userInitiated) {
                            try Cutout.instances(input)
                        }.value
                        reply(["width":w, "height":h, "data":data],nil)
                    } catch { reply(nil,"未分出物品。") }
                }
            case "cut":
                let input = b["image"] as? String ?? "", point = b["point"] as? [Double] ?? []
                let focused = b["focused"] as? Bool == true
                Task {
                    do {
                        let png = try await Task.detached(priority: .userInitiated) {
                            try Cutout.make(input, point: point, focused: focused)
                        }.value
                        reply(png,nil)
                    } catch { reply(nil,"未分出该物品，请重新点选或使用方框剪贴。") }
                }
            case "prepare": watch.prepare { point in reply(point,nil) }
            case "sync": reply(watch.sync(b),nil)
            case "ready":
                watch.ready = true
                watch.resume()
                reply(true,nil)
                #if targetEnvironment(simulator)
                if ProcessInfo.processInfo.arguments.contains("--photo-tour") {
                    startTour()
                }
                if ProcessInfo.processInfo.arguments.contains("--wait-for-journal") {
                    let marker = FileManager.default.temporaryDirectory.appendingPathComponent("journal-ready")
                    try? Data().write(to: marker, options: .atomic)
                }
                #endif
            case "share":
                guard let base64 = b["image"] as? String, let data = Data(base64Encoded: base64),
                      let image = UIImage(data: data) else { reply(nil,"渲染失败");return }
                let share = UIActivityViewController(activityItems: [image], applicationActivities: nil)
                share.popoverPresentationController?.sourceView = view
                share.popoverPresentationController?.sourceRect = view.bounds
                present(share,animated:true)
                reply(true,nil)
            default: reply(nil,"未知请求")
            }
        } catch { reply(nil,"本机记录读写失败。请检查存储空间。") }
    }
}
