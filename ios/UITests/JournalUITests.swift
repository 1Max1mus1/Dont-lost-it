import XCTest

// Only runs on a disposable simulator. The driver supplies a synthetic draft.
final class JournalUITests: XCTestCase {
    @MainActor
    func testJournal() throws {
        #if !targetEnvironment(simulator)
        throw XCTSkip("Requires the disposable simulator from scripts/ios_simulator.py")
        #else
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()

        func capture(_ name: String) {
            let screen = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            screen.name = name
            screen.lifetime = .keepAlways
            add(screen)
        }
        @discardableResult
        func button(_ label: String) throws -> XCUIElement {
            let match = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
            guard match.waitForExistence(timeout: 15) else {
                capture("99-failure")
                print(app.debugDescription)
                throw NSError(domain: "Missing button: " + label, code: 1)
            }
            return match
        }
        func tap(_ label: String) throws {
            let control = try button(label)
            // WKWebView's accessibility hit point can omit the top safe area.
            // Its frame is in screen coordinates. Tap that frame in the app window.
            Thread.sleep(forTimeInterval: 0.45)
            let bounds = control.frame
            let window = app.frame
            let point = CGVector(dx: bounds.midX - window.minX, dy: bounds.midY - window.minY)
            guard !bounds.isEmpty, window.contains(CGPoint(x: bounds.midX, y: bounds.midY)) else {
                capture("99-failure")
                throw NSError(domain: "Control outside viewport: " + label, code: 2)
            }
            print("Tap", label, point)
            app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(point).tap()
        }
        func page(_ name: String, _ label: String) throws {
            try button(label)
            // Let the sheet transition and first frame settle after the control appears.
            Thread.sleep(forTimeInterval: 0.6)
            capture(name)
        }

        try page("00a-draft", "继续整理")
        try tap("继续整理")
        try page("01-list", "确认清单")
        try tap("确认清单")
        try page("02-confirm", "先用手动核对")
        try tap("先用手动核对")
        try page("03-guard", "只是暂离")
        try tap("只是暂离")
        try tap("10 分钟")
        try page("04-away", "我回来了")
        // Check real file persistence by terminating the iOS process.
        app.terminate()
        app.launch()
        try tap("我回来了")
        try button("只是暂离")
        try tap("准备离开")
        try page("05-check", "确认其余普通物品")
        try tap("确认其余普通物品")
        try button("还没找到")
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == %@", "已带走")).count, 1)
        try tap("已带走")
        try button("分享本日")
        Thread.sleep(forTimeInterval: 4)
        capture("06-journal")
        try tap("分享本日")
        try tap("预览分享卡")
        try page("07-preview", "确认分享")
        try tap("关闭")
        try tap("物品栏")
        try page("08-library", "创建包包模板")
        #endif
    }
}
