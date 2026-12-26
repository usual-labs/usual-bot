import HermesKit
import Observation
import UsualUI
import WidgetKit

#if os(macOS)
    import AppKit
#endif

/// Keeps the widgets' `Glance` current while the app runs: who waits on you and who works. It
/// watches the model, waits a moment so a burst of changes is one write, and writes and reloads
/// the widgets only when what they show changed. The Mac's menu bar takes the count from here
/// too. Nothing updates while iOS has the app suspended; each widget says when it was updated.
/// It also leaves every Bot's avatar there, drawn as the app draws it, for the widgets
/// (`AvatarSnapshot`).
@MainActor
final class GlanceWatcher {
    private let model: AppModel
    /// `nil` in a build with no App Group, and in the demo unless asked for (`UsualBotApp`).
    private let store: GlanceStore?
    /// Told each new glance; the menu bar's count.
    var changed: (Glance) -> Void = { _ in } {
        didSet { if let last { changed(last) } }
    }
    private var last: Glance?
    /// The avatars written, as they looked then.
    private var drawn: [Contact.ID: AvatarSnapshot.Look] = [:]
    private var pending: Task<Void, Never>?
    #if os(macOS)
        private var appearanceObservation: NSKeyValueObservation?
    #endif

    /// One write at most this often, so a streaming reply doesn't write on every word.
    private static let settle: Duration = .milliseconds(800)
    /// Avatars drawn in one look.
    private static let drawnAtOnce = 4

    init(model: AppModel, store: GlanceStore?) {
        self.model = model
        self.store = store
        look()
        watchPictureAppearance()
    }

    /// Writes now, without waiting: the app is about to stop running.
    func flush() {
        pending?.cancel()
        pending = nil
        // Watching again too: a change already seen was waiting on the write just cancelled.
        look()
        writePictureAppearance()
    }

    /// Theme, else the device: the word a push reads beside the pictures.
    func writePictureAppearance() {
        guard let store else { return }
        let dark = SystemPictureAppearance.isDark
        guard store.pictureAppearanceIsDark() != dark else { return }
        try? store.writePictureAppearance(dark: dark)
    }

    /// Theme in Settings, and the phone's appearance while the app runs.
    private func watchPictureAppearance() {
        writePictureAppearance()
        NotificationCenter.default.addObserver(
            forName: UserDefaults.didChangeNotification, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.writePictureAppearance() }
        }
        #if os(macOS)
            // Not `NSApp`: SwiftUI makes the application after `UsualBotApp.init`, which makes this,
            // so it's still nil here and reading it crashed the app as it launched.
            appearanceObservation = NSApplication.shared.observe(\.effectiveAppearance) { [weak self] _, _ in
                Task { @MainActor in self?.writePictureAppearance() }
            }
        #endif
    }

    private func look() {
        let seen = withObservationTracking { () -> (glance: Glance, looks: [Contact.ID: AvatarSnapshot.Look])? in
            // Not while the saved sign-in is read: it would say you're signed out.
            guard !model.isRestoring else { return nil }
            return (Glance.of(model), store == nil ? [:] : looks())
        } onChange: { [weak self] in
            Task { @MainActor in self?.scheduleLook() }
        }
        guard let seen else { return }
        let drew = draw(seen.looks)
        publish(seen.glance, reload: drew)
    }

    /// Every Bot's, not only those in the glance, so a Bot's picture is already there when it joins.
    private func looks() -> [Contact.ID: AvatarSnapshot.Look] {
        var looks: [Contact.ID: AvatarSnapshot.Look] = [:]
        for contact in model.contacts where contact.kind == .agent {
            looks[contact.id] = AvatarSnapshot.look(of: contact, pictures: model.pictures)
        }
        return looks
    }

    /// Writes the avatars whose look changed and removes those of Bots that are gone; whether any
    /// changed. About 3 ms a picture, so a few at a time: the rest follow a moment later rather
    /// than stalling a launch.
    private func draw(_ looks: [Contact.ID: AvatarSnapshot.Look]) -> Bool {
        guard let store else { return false }
        if let gateway = model.activeGateway {
            if store.gatewayTag() != gateway.id { try? store.writeGateway(gateway.id) }
            let key = ShareTargets.key(for: gateway.address)
            if store.shareKey() != key { try? store.writeShareKey(key) }
        }
        writePictureAppearance()
        guard looks != drawn else { return false }
        for (id, look) in looks.filter({ drawn[$0.key] != $0.value }).prefix(Self.drawnAtOnce) {
            if let contact = model.contacts.first(where: { $0.id == id }) {
                for dark in [false, true] {
                    guard let png = AvatarSnapshot.png(of: contact, pictures: model.pictures, dark: dark) else {
                        continue
                    }
                    do {
                        try store.writePicture(png, for: id, dark: dark)
                    } catch {
                        Trace.event("glance.picture_failed", "reason=\(Trace.reason(error))")
                    }
                }
            }
            // Kept as drawn even if it failed, so it isn't tried on every change.
            drawn[id] = look
        }
        let gone = Set(drawn.keys).subtracting(looks.keys)
        if !gone.isEmpty {
            store.keepPictures(of: Set(looks.keys))
            for id in gone { drawn[id] = nil }
        }
        if drawn != looks { scheduleLook() }
        return true
    }

    private func scheduleLook() {
        guard pending == nil else { return }
        pending = Task { [weak self] in
            try? await Task.sleep(for: Self.settle)
            guard let self, !Task.isCancelled else { return }
            self.pending = nil
            self.look()
        }
    }

    /// `reload`: the avatars changed, so the widgets draw again even if the glance didn't.
    private func publish(_ glance: Glance, reload: Bool) {
        guard !glance.sameContent(as: last) else {
            if reload { WidgetCenter.shared.reloadAllTimelines() }
            return
        }
        last = glance
        changed(glance)
        guard let store else { return }
        do {
            try store.write(glance)
            WidgetCenter.shared.reloadAllTimelines()
        } catch {
            Trace.event("glance.write_failed", "reason=\(Trace.reason(error))")
        }
    }
}
