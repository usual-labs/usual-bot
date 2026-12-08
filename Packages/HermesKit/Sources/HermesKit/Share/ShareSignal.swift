import Foundation

/// The Mac's share extension tells the running app that it left something to send, without
/// bringing the app forward: a Darwin notification named after their App Group, which carries
/// nothing. The app then reads the shared folder (`AppModel.lookForSharedItems`).
public enum ShareSignal {
    /// Posts the signal. Nothing happens when the app isn't running; the extension launches it then.
    public static func post(bundle: Bundle = .main) {
        guard let name = name(bundle: bundle) else { return }
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(name as CFString), nil, nil, true)
    }

    /// Calls `heard` on the main actor each time the extension posts the signal. Once, at launch.
    @MainActor
    public static func observe(bundle: Bundle = .main, _ heard: @escaping @MainActor () -> Void) {
        guard let name = name(bundle: bundle) else { return }
        Self.heard = heard
        CFNotificationCenterAddObserver(
            CFNotificationCenterGetDarwinNotifyCenter(), nil, shareSignalPosted, name as CFString, nil,
            .deliverImmediately)
    }

    @MainActor fileprivate static var heard: (@MainActor () -> Void)?

    private static func name(bundle: Bundle) -> String? {
        ShareContainer.groupIdentifier(bundle: bundle).map { $0 + ".shared" }
    }
}

/// A C callback can't capture anything, so it finds the app's handler through `ShareSignal`.
private func shareSignalPosted(
    _ center: CFNotificationCenter?, _ observer: UnsafeMutableRawPointer?, _ name: CFNotificationName?,
    _ object: UnsafeRawPointer?, _ info: CFDictionary?
) {
    Task { @MainActor in ShareSignal.heard?() }
}
