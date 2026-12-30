import Capacitor

/// What the wourkout web page can ask of HealthSync. The Health page in wourkout.js is the caller.
@objc(WourkoutHealthPlugin)
public class WourkoutHealthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WourkoutHealthPlugin"
    public let jsName = "WourkoutHealth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]

    private let health = HealthSync.shared

    @objc func status(_ call: CAPPluginCall) {
        call.resolve(["available": health.available, "userId": health.connectedUser ?? 0])
    }

    /// Apple shows its permission screen. It never says which switches were left off.
    @objc func authorize(_ call: CAPPluginCall) {
        run(call) { try await self.health.authorize() }
    }

    @objc func start(_ call: CAPPluginCall) {
        guard let key = call.getString("token"), !key.isEmpty, let user = call.getInt("userId"), user > 0 else {
            call.reject("Sign in again, then connect Apple Health.")
            return
        }
        run(call) { try self.health.start(key: key, user: user) }
    }

    @objc func sync(_ call: CAPPluginCall) {
        run(call) { try await self.health.sync(force: true) }
    }

    @objc func stop(_ call: CAPPluginCall) {
        health.stop()
        call.resolve()
    }

    private func run(_ call: CAPPluginCall, _ work: @escaping () async throws -> Void) {
        Task {
            do {
                try await work()
                call.resolve()
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }
}

class WourkoutViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WourkoutHealthPlugin())
        bridge?.registerPluginInstance(WourkoutSignInPlugin())
    }
}
