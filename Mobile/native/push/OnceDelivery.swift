import UserNotifications

/// Calls the content handler once: the normal path and `serviceExtensionTimeWillExpire` race.
final class OnceDelivery: @unchecked Sendable {
    private let lock = NSLock()
    private var finished = false
    private var handler: ((UNNotificationContent) -> Void)?
    private var fallback: UNNotificationContent?

    func start(fallback: UNNotificationContent, handler: @escaping (UNNotificationContent) -> Void) {
        lock.lock()
        defer { lock.unlock() }
        finished = false
        self.fallback = fallback
        self.handler = handler
    }

    /// Today's look, after the push is opened: expiry delivers this, not the sealed banner.
    func setFallback(_ content: UNNotificationContent) {
        lock.lock()
        defer { lock.unlock() }
        fallback = content
    }

    func deliver(_ content: UNNotificationContent) {
        lock.lock()
        defer { lock.unlock() }
        guard !finished else { return }
        finished = true
        let handler = self.handler
        self.handler = nil
        handler?(content)
    }

    func deliverFallback() {
        lock.lock()
        let fallback = self.fallback
        lock.unlock()
        if let fallback { deliver(fallback) }
    }
}

/// The new notification, held until the read ones are down. iOS calls back on its own queue, and
/// nothing else touches these meanwhile.
struct Finished: @unchecked Sendable {
    let content: UNNotificationContent
    let handler: (UNNotificationContent) -> Void
}
