import Capacitor
import Foundation

/// Altruist devices on the phone's Wi-Fi, the iOS twin of android/.../LocalDevicesPlugin.java:
/// Bonjour browse for _altruist._tcp (declared in NSBonjourServices; the first browse shows the
/// local-network prompt with NSLocalNetworkUsageDescription), each service resolved to its IPv4
/// address and device_model from TXT. Calls that arrive during a browse share its result.
@objc(LocalDevicesPlugin)
public class LocalDevicesPlugin: CAPPlugin, CAPBridgedPlugin, NetServiceBrowserDelegate, NetServiceDelegate {
    public let identifier = "LocalDevicesPlugin"
    public let jsName = "LocalDevices"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "browse", returnType: CAPPluginReturnPromise),
    ]

    private var browser: NetServiceBrowser?
    private var services: [NetService] = []
    private var found: [String: [String: Any]] = [:]
    private var waiting: [CAPPluginCall] = []

    @objc func browse(_ call: CAPPluginCall) {
        let timeout = max(1000, min(10000, call.getInt("timeout") ?? 3000))
        DispatchQueue.main.async {
            self.waiting.append(call)
            if self.browser != nil { return }
            self.found = [:]
            let b = NetServiceBrowser()
            b.delegate = self
            self.browser = b
            b.searchForServices(ofType: "_altruist._tcp.", inDomain: "local.")
            DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(timeout)) { self.finish() }
        }
    }

    private func finish() {
        browser?.stop()
        browser = nil
        services.forEach { $0.stop() }
        services = []
        let result: [String: Any] = ["devices": Array(found.values)]
        waiting.forEach { $0.resolve(result) }
        waiting = []
    }

    public func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
        services.append(service)
        service.delegate = self
        service.resolve(withTimeout: 2.5)
    }

    public func netServiceDidResolveAddress(_ sender: NetService) {
        guard let ip = sender.addresses?.compactMap(Self.ipv4).first else { return }
        var model = ""
        if let txt = sender.txtRecordData(), let m = NetService.dictionary(fromTXTRecord: txt)["device_model"] {
            model = String(data: m, encoding: .utf8) ?? ""
        }
        found[sender.name] = ["name": sender.name, "ip": ip, "port": sender.port, "model": model]
    }

    private static func ipv4(_ data: Data) -> String? {
        data.withUnsafeBytes { raw -> String? in
            guard raw.count >= MemoryLayout<sockaddr_in>.size,
                  let sa = raw.baseAddress?.assumingMemoryBound(to: sockaddr_in.self),
                  sa.pointee.sin_family == sa_family_t(AF_INET) else { return nil }
            var addr = sa.pointee.sin_addr
            var buf = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
            guard inet_ntop(AF_INET, &addr, &buf, socklen_t(INET_ADDRSTRLEN)) != nil else { return nil }
            return String(cString: buf)
        }
    }
}
