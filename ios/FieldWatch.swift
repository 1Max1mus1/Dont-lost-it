import CoreLocation
import WebKit
import UserNotifications

// Internal trial only. No raw observation history is retained.
final class FieldWatch: NSObject, CLLocationManagerDelegate, UNUserNotificationCenterDelegate {
    private let manager = CLLocationManager()
    private let center = UNUserNotificationCenter.current()
    private weak var web: WKWebView?
    private var resolve: (([Double]?) -> Void)?
    private var anchor: CLLocation?
    private var since: Date?
    private var last = Date.distantPast
    private var key = "", phase = "", session = "", epoch = 0
    private var important = false, count = 0
    private var sample = ""
    private var sawOutside = false
    private var queue = [[String:Any]]()
    private var sending = false
    var ready = false
    private var allowed: Bool {
        manager.authorizationStatus == .authorizedWhenInUse || manager.authorizationStatus == .authorizedAlways
    }

    func configure(_ browser: WKWebView) {
        web = browser
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
        manager.pausesLocationUpdatesAutomatically = false
        manager.showsBackgroundLocationIndicator = true
        center.delegate = self
        let pause = UNNotificationAction(identifier: "pause", title: "只是暂离", options: .foreground)
        let check = UNNotificationAction(identifier: "check", title: "准备离开", options: .foreground)
        let depart = UNNotificationCategory(identifier: "depart", actions: [pause,check], intentIdentifiers: [], options: [])
        center.setNotificationCategories([depart])
    }

    func prepare(_ result: @escaping ([Double]?) -> Void) {
        guard resolve == nil else { result(nil); return }
        center.requestAuthorization(options: [.alert,.sound]) { ok,_ in
            DispatchQueue.main.async {
                guard ok else { result(nil); return }
                self.resolve = result
                if self.manager.authorizationStatus == .notDetermined {
                    self.manager.requestWhenInUseAuthorization()
                } else {
                    self.getFix()
                }
            }
        }
    }

    private var attempt = 0
    private func getFix() {
        guard allowed else { finish(nil);return }
        attempt += 1
        let number = attempt
        manager.startUpdatingLocation()
        DispatchQueue.main.asyncAfter(deadline: .now()+20) { [weak self] in
            guard let self, self.attempt == number, self.resolve != nil else { return }
            self.finish(nil)
        }
    }

    private func finish(_ point: [Double]?) {
        if anchor == nil { manager.stopUpdatingLocation() }
        let completion = resolve
        resolve = nil
        completion?(point)
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if resolve != nil && manager.authorizationStatus != .notDetermined { getFix() }
        if !allowed && anchor != nil {
            manager.stopUpdatingLocation()
            anchor = nil
            enqueue("manual")
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        if (error as? CLError)?.code == .locationUnknown { return }
        if resolve != nil { finish(nil) }
        if anchor != nil { manager.stopUpdatingLocation();anchor = nil;enqueue("manual") }
    }

    func sync(_ state: [String:Any]) -> Bool {
        session = state["id"] as? String ?? ""
        epoch = state["epoch"] as? Int ?? 0
        let next = "\(session)-\(epoch)"
        phase = state["phase"] as? String ?? ""
        let enabled = state["auto"] as? Bool == true
        sample = state["sample"] as? String ?? ""
        count = state["count"] as? Int ?? 0
        important = state["important"] as? Bool ?? false
        if next != key {
            if phase == "guarding" { sawOutside = false }
            if phase == "waiting" { sawOutside = true }
            if phase != "waiting" { center.removeAllPendingNotificationRequests() }
            // Do not withdraw the alert we just posted when WebKit acknowledges departure.
            if phase != "waiting" { center.removeAllDeliveredNotifications() }
            since = nil
            key = next
            if phase == "paused", let until = state["until"] as? Double {
                let delay = until / 1000 - Date().timeIntervalSince1970
                if delay > 0 {
                    notify("暂离时间到了，可延长暂离或开始核对。离场提醒仍暂停。", "expiry", delay)
                }
            }
        }
        if !enabled && phase == "waiting" {
            center.removeAllPendingNotificationRequests()
            center.removeAllDeliveredNotifications()
        }
        if !enabled || !allowed || phase == "checking" || phase == "searching" {
            anchor = nil
            manager.stopUpdatingLocation()
            manager.allowsBackgroundLocationUpdates = false
            return !enabled || allowed
        }
        guard let point = state["point"] as? [Double], point.count == 2 else { return false }
        anchor = CLLocation(latitude: point[0], longitude: point[1])
        manager.allowsBackgroundLocationUpdates = true
        manager.startUpdatingLocation()
        return true
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let fix = locations.last, fix.horizontalAccuracy >= 0,
              fix.horizontalAccuracy <= 35, abs(fix.timestamp.timeIntervalSinceNow) < 15,
              fix.timestamp > last else { return }
        if resolve != nil { finish([fix.coordinate.latitude, fix.coordinate.longitude]); return }
        guard let anchor else { return }
        if fix.timestamp.timeIntervalSince(last) > 45 { since = nil }
        last = fix.timestamp
        let d = fix.distance(from: anchor)
        let paused = phase == "paused" || phase == "prompted"
        if d - fix.horizontalAccuracy > 100 { sawOutside = true }
        if paused && !sawOutside { return }
        let matches = paused ? d + fix.horizontalAccuracy < 65 : d - fix.horizontalAccuracy > 100
        guard matches else { since = nil;return }
        if phase == "waiting" {
            let elapsed = Date().timeIntervalSince1970 - UserDefaults.standard.double(forKey:"firstTime")
            if elapsed >= 120 && elapsed <= 180 && important && fix.speed > 0.5 &&
                UserDefaults.standard.string(forKey:"follow") != key {
                UserDefaults.standard.set(key, forKey:"follow")
                notify("还有重要物品未确认，请打开完整清单。","follow",0)
            }
            return
        }
        guard let start = since else { since = last;return }
        guard last.timeIntervalSince(start) >= 12 else { return }
        if paused {
            center.removePendingNotificationRequests(withIdentifiers:[key+"-expiry"])
            enqueue("return")
        } else if phase == "guarding" && fix.speed > 0.5 {
            if UserDefaults.standard.string(forKey:"first") != key {
                UserDefaults.standard.set(key, forKey:"first")
                UserDefaults.standard.set(Date().timeIntervalSince1970, forKey:"firstTime")
                notify("\(sample) 在等你！点开核对全部 \(count) 件。","depart",0)
            }
            enqueue("depart")
        }
    }

    private func notify(_ message:String,_ kind:String,_ delay:Double) {
        let content = UNMutableNotificationContent()
        content.title = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "一样不落"
        content.body = message
        content.sound = .default
        content.categoryIdentifier = kind == "expiry" ? "expiry" : "depart"
        content.userInfo = ["id":session, "epoch":epoch, "departure":kind == "depart"]
        let trigger = delay > 0 ? UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false) : nil
        let requestKey = key
        center.add(UNNotificationRequest(identifier:key+"-"+kind, content:content, trigger:trigger)) { err in
            if err != nil && kind != "expiry" {
                DispatchQueue.main.async { if self.key == requestKey { self.enqueue("manual") } }
            }
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completion: @escaping (UNNotificationPresentationOptions)->Void) {
        completion([.banner,.sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completion: @escaping ()->Void) {
        let content = response.notification.request.content
        let info = content.userInfo
        DispatchQueue.main.async {
            defer { completion() }
            guard content.categoryIdentifier == "depart", let id = info["id"] as? String,
                  var epoch = info["epoch"] as? Int else { return }
            if info["departure"] as? Bool == true {
                self.enqueue("depart", id, epoch)
                epoch += 1
            }
            self.enqueue(response.actionIdentifier == "pause" ? "choosePause" : "check", id, epoch)
        }
    }

    func resume() {
        guard ready else { return }
        if phase == "guarding" && UserDefaults.standard.string(forKey:"first") == key { enqueue("depart") }
        center.getNotificationSettings { settings in
            DispatchQueue.main.async {
                if settings.authorizationStatus == .denied && self.anchor != nil { self.enqueue("manual") }
            }
        }
        drain()
    }

    private func enqueue(_ kind:String, _ id:String? = nil, _ version:Int? = nil) {
        let name = id ?? session, number = version ?? epoch
        if !queue.contains(where: { $0["kind"] as? String == kind && $0["id"] as? String == name && $0["epoch"] as? Int == number }) {
            queue.append(["kind":kind,"id":name,"epoch":number])
        }
        drain()
    }

    private func drain() {
        guard ready, !sending, let event = queue.first, let web else { return }
        sending = true
        web.callAsyncJavaScript("return await window.deviceEvent(event)", arguments:["event":event],
                                in: nil, in: .page) { result in
            self.sending = false
            if case .success(let response) = result, response as? Bool == true {
                self.queue.removeFirst()
                self.drain()
            } else {
                DispatchQueue.main.asyncAfter(deadline:.now()+1) { self.drain() }
            }
        }
    }
}
