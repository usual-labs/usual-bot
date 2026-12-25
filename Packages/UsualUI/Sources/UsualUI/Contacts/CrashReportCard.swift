import HermesKit
import SwiftUI

#if os(macOS)
    import AppKit
#else
    import UIKit
#endif

/// The chat list's offer after a crash: one card, shown once. Words from the mockup.
struct CrashReportCard: View {
    let report: CrashKeptReport
    var compact = false
    var onGone: () -> Void
    var onShareHold: () -> Void = {}

    @State private var acceptsPresses = false
    @State private var sharing = false
    #if os(macOS)
        @State private var picker = CrashSharePicker()
    #endif

    var body: some View {
        #if os(macOS)
            if compact {
                EmptyView()
            } else {
                macCard
            }
        #else
            phoneCard
        #endif
    }

    #if os(iOS)
        private var phoneCard: some View {
            VStack(alignment: .leading, spacing: 8) {
                Text("Usual Bot quit unexpectedly")
                    .scaledFont(size: 17, weight: .semibold)
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Text("A report is ready on this iPhone. Nothing is sent unless you share it.")
                    .scaledFont(size: 15)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    notNowPhone
                    sharePhone
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.bubble, in: RoundedRectangle(cornerRadius: 18))
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Usual Bot quit unexpectedly. A report is ready."))
            .accessibilityAction(named: Text("Share Report"), share)
            .accessibilityAction(named: Text("Not Now"), notNow)
            .onAppear(perform: appeared)
        }

        private var notNowPhone: some View {
            Button(action: notNow) {
                Text("Not Now")
                    .scaledFont(size: 17, weight: .semibold)
                    .foregroundStyle(Theme.ink)
                    .frame(maxWidth: .infinity)
                    .frame(height: 44)
                    .background(Theme.selection, in: Capsule())
            }
            .buttonStyle(.clickable(.plain))
            .disabled(!acceptsPresses)
            .accessibilityLabel(Text("Not Now"))
        }

        private var sharePhone: some View {
            Button(action: share) {
                Text("Share Report")
                    .scaledFont(size: 17, weight: .semibold)
                    .foregroundStyle(Theme.primaryInk)
                    .frame(maxWidth: .infinity)
                    .frame(height: 44)
                    .background(Theme.primary, in: Capsule())
            }
            .buttonStyle(.clickable(.plain))
            .disabled(!acceptsPresses)
            .accessibilityLabel(Text("Share Report"))
        }
    #endif

    #if os(macOS)
        private var macCard: some View {
            VStack(alignment: .leading, spacing: 6) {
                Text("Usual Bot quit unexpectedly")
                    .scaledFont(size: 13, weight: .semibold)
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Text("A report is ready. Nothing leaves this Mac unless you share it.")
                    .scaledFont(size: 12)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 6) {
                    Spacer(minLength: 0)
                    macButton("Not Now", prominent: false, action: notNow)
                    macButton("Share Report", prominent: true, action: share)
                        .background { CrashShareAnchor(picker: picker) }
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.selection, in: RoundedRectangle(cornerRadius: 12))
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Usual Bot quit unexpectedly. A report is ready."))
            .accessibilityAction(named: Text("Share Report"), share)
            .accessibilityAction(named: Text("Not Now"), notNow)
            .onAppear(perform: appeared)
        }

        private func macButton(_ title: String, prominent: Bool, action: @escaping () -> Void) -> some View {
            Button(action: action) {
                Text(title)
                    .scaledFont(size: 12)
                    .foregroundStyle(prominent ? Theme.primaryInk : Theme.ink)
                    .padding(.horizontal, 8)
                    .frame(height: 22)
                    .background(
                        prominent ? Theme.primary : Theme.buttonOnGlass, in: RoundedRectangle(cornerRadius: 6)
                    )
                    .overlay {
                        if !prominent {
                            RoundedRectangle(cornerRadius: 6).strokeBorder(Theme.cardOnGlassEdge, lineWidth: 1)
                        }
                    }
            }
            .buttonStyle(.clickable(.plain))
            .disabled(!acceptsPresses)
            .accessibilityLabel(Text(title))
        }
    #endif

    private func appeared() {
        CrashReports.beginOffering(report.id)
        acceptsPresses = false
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(500))
            acceptsPresses = true
        }
    }

    private func notNow() {
        guard acceptsPresses else { return }
        CrashReports.markAllOffered()
        onGone()
    }

    private func share() {
        guard acceptsPresses else { return }
        guard let file = try? CrashReports.shareCopy(of: report) else { return }
        // Hold the card before marking offered: the list would otherwise drop it, and the Mac
        // share menu's anchor with it, while the sheet or menu is still up.
        onShareHold()
        CrashReports.markAllOffered()
        sharing = true
        #if os(macOS)
            picker.ended = {
                sharing = false
                onGone()
            }
            picker.show(file)
        #else
            CrashShareSheet.present(file) {
                sharing = false
                onGone()
            }
        #endif
    }
}

/// Reads the card to show, and refreshes when a report arrives or is offered.
@MainActor @Observable final class CrashReportOffer {
    private(set) var report: CrashKeptReport?
    /// Held while the share sheet or menu is up, so the card (and the Mac menu's anchor) stay.
    private var holding: CrashKeptReport?
    @ObservationIgnored private var observer: (any NSObjectProtocol)?

    var shown: CrashKeptReport? { holding ?? report }

    init() {
        refresh()
        observer = NotificationCenter.default.addObserver(
            forName: .crashReportsChanged, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.refresh() }
        }
    }

    func refresh() {
        report = CrashReports.card()
    }

    func holdForShare() {
        holding = shown
    }

    func gone() {
        holding = nil
        report = nil
        refresh()
    }
}

#if os(macOS)
    @MainActor @Observable final class CrashSharePicker: NSObject, NSSharingServicePickerDelegate {
        private(set) var isShowing = false
        @ObservationIgnored weak var anchor: NSView?
        @ObservationIgnored var ended: () -> Void = {}

        func show(_ file: URL) {
            guard let anchor, !isShowing else {
                ended()
                return
            }
            let picker = NSSharingServicePicker(items: [file])
            picker.delegate = self
            isShowing = true
            picker.show(relativeTo: anchor.bounds, of: anchor, preferredEdge: .minY)
        }

        nonisolated func sharingServicePicker(
            _ picker: NSSharingServicePicker, didChoose service: NSSharingService?
        ) {
            MainActor.assumeIsolated {
                isShowing = false
                ended()
            }
        }
    }

    struct CrashShareAnchor: NSViewRepresentable {
        let picker: CrashSharePicker

        func makeNSView(context: Context) -> NSView {
            let view = NSView()
            picker.anchor = view
            return view
        }

        func updateNSView(_ view: NSView, context: Context) { picker.anchor = view }
    }

    extension CrashSharePicker {
        /// Settings › Diagnostics › Share: the picker from the Settings window.
        static func presentFromSettings(_ file: URL) {
            guard let window = NSApp.keyWindow ?? NSApp.windows.first(where: \.isVisible),
                let view = window.contentView
            else { return }
            let picker = NSSharingServicePicker(items: [file])
            picker.show(relativeTo: view.bounds, of: view, preferredEdge: .minY)
        }
    }
#endif

#if os(iOS)
    @MainActor enum CrashShareSheet {
        static func present(_ url: URL, ended: @escaping () -> Void) {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            guard let window = scenes.flatMap(\.windows).first(where: \.isKeyWindow),
                var top = window.rootViewController
            else {
                ended()
                return
            }
            while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
            let controller = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            controller.completionWithItemsHandler = { _, _, _, _ in
                ended()
            }
            if let popover = controller.popoverPresentationController {
                popover.sourceView = top.view
                popover.sourceRect = CGRect(
                    x: top.view.bounds.midX, y: top.view.bounds.midY, width: 0, height: 0)
                popover.permittedArrowDirections = []
            }
            top.present(controller, animated: true)
        }
    }
#endif
