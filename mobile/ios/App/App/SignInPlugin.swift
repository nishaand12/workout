import AuthenticationServices
import Capacitor

/// Shows a sign-in page in the system's own sign-in window, which Google accepts, and gives its
/// answer back to the page. iOS delivers that answer to this app only.
@objc(WourkoutSignInPlugin)
public class WourkoutSignInPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "WourkoutSignInPlugin"
    public let jsName = "WourkoutSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)
    ]

    private var session: ASWebAuthenticationSession?

    @objc func open(_ call: CAPPluginCall) {
        guard let text = call.getString("url"), let url = URL(string: text), url.scheme == "https",
              let scheme = call.getString("scheme") else {
            call.reject("That sign-in page could not be opened.")
            return
        }
        DispatchQueue.main.async { [self] in
            session?.cancel()
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { answer, error in
                if let answer = answer {
                    call.resolve(["url": answer.absoluteString])
                } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                    call.reject("Sign-in was cancelled.", "CANCELLED")
                } else {
                    call.reject("Sign-in did not finish. Try again.")
                }
            }
            session.presentationContextProvider = self
            self.session = session
            if !session.start() { call.reject("Sign-in could not be opened. Try again.") }
        }
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}
