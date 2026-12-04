import BackgroundTasks
import Capacitor
import UIKit
import UserNotifications

/// Bridge for www/app.js, the iOS twin of android/.../AlertsPlugin.java: which sensors to watch,
/// notification permission, a test run. The periodic check is a BGAppRefreshTask; iOS decides when it
/// runs (the app asks for every 15 minutes, as WorkManager does on Android).
@objc(AlertsPlugin)
public class AlertsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AlertsPlugin"
    public let jsName = "Alerts"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "configure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkNow", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openWifiSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "installer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "permission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestNotifications", returnType: CAPPluginReturnPromise),
    ]

    /// Capacitor owns UNUserNotificationCenter's delegate (NotificationRouter); as its local handler
    /// the app shows alerts as banners while it is open too (the test notification is sent from the app).
    override public func load() {
        bridge?.notificationRouter.localNotificationHandler = self
    }

    @objc func configure(_ call: CAPPluginCall) {
        let sensors = call.getArray("sensors") ?? []
        let d = UserDefaults.standard
        d.set(json(sensors), forKey: AlertsChecker.sensorsKey)
        // thresholds come from the map's zones (www/zones.js), the checker keeps the last copy
        if let rules = call.getArray("rules"), !rules.isEmpty { d.set(json(rules), forKey: AlertsChecker.rulesKey) }
        if sensors.isEmpty {
            BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: AlertsChecker.taskId)
        } else {
            AlertsChecker.schedule()
        }
        call.resolve(["watching": sensors.count])
    }

    @objc func checkNow(_ call: CAPPluginCall) {
        let test = call.getBool("test") ?? false
        Task {
            let sent = await AlertsChecker.check(test: test)
            call.resolve(["sent": sent])
        }
    }

    /// Setup step 2. iOS has no public link to the Wi-Fi screen; the app's page in Settings is the closest.
    @objc func openWifiSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            call.resolve()
        }
    }

    /// Android reports the installing store here; on iOS every build comes from Apple.
    @objc func installer(_ call: CAPPluginCall) {
        let sandbox = Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt"
        call.resolve(["installer": sandbox ? "testflight" : "appstore"])
    }

    @objc func permission(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { s in
            call.resolve(["granted": s.authorizationStatus == .authorized || s.authorizationStatus == .provisional])
        }
    }

    @objc func requestNotifications(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
            call.resolve(["granted": granted])
        }
    }

    private func json(_ value: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: value) else { return "[]" }
        return String(decoding: data, as: UTF8.self)
    }
}

/// The air check itself, line for line the logic of android/.../AlertsWorker.java: average the last
/// 30 min of readings per sensor, notify once when the air turns poor, once when it is good again,
/// and once when the sensor has been silent for 2 hours.
enum AlertsChecker {
    static let taskId = "social.sensors.app.alerts"
    static let sensorsKey = "alerts.sensors"
    static let rulesKey = "alerts.rules"
    static let stateKey = "alerts.state"
    private static let api = "https://roseman.robonomics.network/"
    private static let offlineAfter: TimeInterval = 2 * 3600
    // Fallback until the app hands over the map's zones; same numbers as AlertsWorker.DEFAULT_RULES.
    private static let defaultRules = """
    [{"key":"pm25","label":"PM2.5","unit":"µg/m³","dec":1,"good":30,"poor":55,"poorLabel":"Unhealthy"},
     {"key":"pm10","label":"PM10","unit":"µg/m³","dec":1,"good":50,"poor":100,"poorLabel":"Unhealthy"},
     {"key":"co2","label":"CO₂","unit":"ppm","dec":0,"good":1000,"poor":1000,"poorLabel":"Elevated"}]
    """

    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: taskId, using: nil) { task in
            schedule()
            let work = Task {
                _ = await check(test: false)
                task.setTaskCompleted(success: true)
            }
            task.expirationHandler = { work.cancel() }
        }
    }

    static func schedule() {
        let req = BGAppRefreshTaskRequest(identifier: taskId)
        req.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(req)
    }

    private static func array(_ key: String, _ fallback: String) -> [[String: Any]] {
        let s = UserDefaults.standard.string(forKey: key) ?? fallback
        return (try? JSONSerialization.jsonObject(with: Data(s.utf8))) as? [[String: Any]] ?? []
    }

    private static func number(_ v: Any?) -> Double? {
        guard let n = v as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
        return n.doubleValue
    }

    /// Runs one check; returns the number of notifications posted.
    static func check(test: Bool) async -> Int {
        let d = UserDefaults.standard
        let sensors = array(sensorsKey, "[]")
        let rules = array(rulesKey, defaultRules)
        var state = (d.dictionary(forKey: stateKey) as? [String: [String: Any]]) ?? [:]
        let now = Date().timeIntervalSince1970.rounded(.down)
        var sent = 0

        for s in sensors {
            guard let id = s["id"] as? String else { continue }
            let name = (s["name"] as? String) ?? id
            var st = state[id] ?? [:]

            let url = URL(string: "\(api)api/v2/sensor/\(id)/\(Int(now - 3 * 3600))/\(Int(now))")!
            guard let (data, _) = try? await URLSession.shared.data(from: url),
                  let res = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            else { continue } // network trouble: try again next run
            let rows = res["result"] as? [[String: Any]] ?? []

            let last = rows.compactMap { number($0["timestamp"]) }.max() ?? 0
            if last == 0 || now - last > offlineAfter {
                if !(st["offline"] as? Bool ?? false) || test {
                    await post(id + ":offline", name + " is offline", "No readings for over 2 hours. Check power and Wi-Fi.")
                    sent += 1
                }
                st["offline"] = true
                state[id] = st
                continue
            }
            st["offline"] = false

            var reported = false
            for rule in rules {
                guard let k = rule["key"] as? String else { continue }
                let vals = rows.filter { (number($0["timestamp"]) ?? 0) >= last - 1800 }
                    .compactMap { number(($0["data"] as? [String: Any])?[k]) }
                if vals.isEmpty { continue }
                let avg = vals.reduce(0, +) / Double(vals.count)
                let good = number(rule["good"]) ?? 0
                let poor = number(rule["poor"]) ?? 0
                let level = avg > poor ? "poor" : avg <= good ? "good" : "fair"
                let was = st[k] as? String ?? "good"
                let dec = Int(number(rule["dec"]) ?? 1)
                let text = String(format: "%@ %.\(dec)f %@ (30-min average)",
                                  (rule["label"] as? String) ?? k, avg, (rule["unit"] as? String) ?? "")
                if level == "poor" && was != "poor" {
                    await post(id + ":" + k, ((rule["poorLabel"] as? String) ?? "Poor air") + " · " + name, text)
                    sent += 1
                    reported = true
                } else if level == "good" && was == "poor" {
                    await post(id + ":" + k, "Air is good again · " + name, text)
                    sent += 1
                    reported = true
                } else if test && !reported {
                    await post(id + ":test", "Test · " + name, text + ". Alerts are on.")
                    sent += 1
                    reported = true
                }
                // "fair" keeps the previous state, so poor → fair → poor does not notify twice
                if level != "fair" { st[k] = level }
            }
            if test && !reported {
                await post(id + ":test", "Test · " + name, "Alerts are on. No PM or CO₂ readings in the last 30 minutes.")
                sent += 1
            }
            state[id] = st
        }
        d.set(state, forKey: stateKey)
        return sent
    }

    private static func post(_ key: String, _ title: String, _ body: String) async {
        let c = UNMutableNotificationContent()
        c.title = title
        c.body = body
        c.sound = .default
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: key, content: c, trigger: nil))
    }
}

extension AlertsPlugin: NotificationHandlerProtocol {
    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        [.banner, .sound, .list]
    }

    public func didReceive(response: UNNotificationResponse) {}
}
