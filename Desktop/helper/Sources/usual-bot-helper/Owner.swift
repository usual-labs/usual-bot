import LocalAuthentication

/// Whether the person at the Mac is its owner, for the app's lock: Touch ID, or the login password.
/// Electron's own prompt needs Touch ID, so a Mac without it had nothing to ask with.
enum Owner {
    static var canAsk: Bool { LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) }

    static var hasTouchID: Bool {
        let context = LAContext()
        // `biometryType` is set by asking, even when no finger is enrolled yet.
        _ = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
        return context.biometryType == .touchID
    }

    static func isHere(_ reason: String) async -> Bool {
        (try? await LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason)) ?? false
    }
}
