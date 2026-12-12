import HermesKit
import Observation
import UsualUI
import WidgetKit

/// Keeps the widgets' `Glance` current while the app runs: who waits on you and who works. It
/// watches the model, waits a moment so a burst of changes is one write, and writes and reloads
/// the widgets only when what they show changed. The Mac's menu bar takes the count from here
/// too. Nothing updates while iOS has the app suspended; each widget says when it was updated.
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
    private var pending: Task<Void, Never>?

    /// One write at most this often, so a streaming reply doesn't write on every word.
    private static let settle: Duration = .milliseconds(800)

    init(model: AppModel, store: GlanceStore?) {
        self.model = model
        self.store = store
        look()
    }

    /// Writes now, without waiting: the app is about to stop running.
    func flush() {
        pending?.cancel()
        pending = nil
        // Watching again too: a change already seen was waiting on the write just cancelled.
        look()
    }

    private func look() {
        let glance = withObservationTracking {
            // Not while the saved sign-in is read: it would say you're signed out.
            model.isRestoring ? nil : Glance.of(model)
        } onChange: { [weak self] in
            Task { @MainActor in self?.scheduleLook() }
        }
        if let glance { publish(glance) }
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

    private func publish(_ glance: Glance) {
        guard !glance.sameContent(as: last) else { return }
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
