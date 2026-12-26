import HermesKit
import SwiftUI

#if os(macOS)
    import AppKit
#else
    import UIKit
#endif

/// Settings › General › Diagnostics: the switch, what's saved, Export and Delete. Nothing is sent
/// anywhere; Export hands the person a zip to share themselves.
struct DiagnosticsSection: View {
    @AppStorage(Diagnostics.recordKey) private var records = false
    @AppStorage(Diagnostics.turnedOffKey) private var turnedOff = false
    @State private var usage: Diagnostics.Usage?
    /// Stills only: a usage to show without reading the disk.
    private let shownUsage: Diagnostics.Usage?

    init(usage: Diagnostics.Usage? = nil) {
        shownUsage = usage
        _usage = State(initialValue: usage)
    }
    @State private var exporting = false
    @State private var asksToDelete = false
    @State private var problem: String?
    @State private var keepsCrashes = CrashReports.keeps
    @State private var crashReports: [CrashKeptReport] = []

    var body: some View {
        Section {
            Toggle(isOn: Binding(get: { records }, set: { Diagnostics.setRecording($0) })) {
                Text("Record diagnostics")
                Text(
                    "Saves timings, counts, how a run ended, what a freeze was doing, keyboard and box motion, and what calls, dictation and the transcript did. Never messages, names or keys."
                )
            }
            // On a row, not the section: a form gives a section's modifiers to each of its rows.
            .task(id: records) { if shownUsage == nil { await refresh() } }
            if turnedOff, !records {
                Text("Recording was turned off because the app didn't finish starting with it on.")
                    .foregroundStyle(.secondary)
            }
            if let usage, usage.bytes > 0 || records {
                LabeledContent("Saved", value: Self.describe(usage))
            }
            if records {
                #if os(macOS)
                    Text("When something feels slow, choose Help › Mark a Slow Moment (⇧⌘M).")
                        .foregroundStyle(.secondary)
                #else
                    Text(
                        "When something feels slow, run Mark a Slow Moment from Shortcuts, Back Tap or the Action button."
                    )
                    .foregroundStyle(.secondary)
                #endif
            }
            Toggle(
                isOn: Binding(
                    get: { keepsCrashes },
                    set: {
                        keepsCrashes = $0
                        CrashReports.setKeep($0)
                    })
            ) {
                Text("Keep crash reports")
                Text("Saves a report on this device when the app quits unexpectedly. Never messages, names or keys.")
            }
            ForEach(crashReports) { report in
                crashRow(report)
            }
            if usage.map({ $0.bytes > 0 }) == true || !crashReports.isEmpty {
                #if os(macOS)
                    HStack {
                        if usage.map({ $0.bytes > 0 }) == true { exportButton }
                        Spacer()
                        deleteButton
                    }
                #else
                    // A row each, with an icon, as Settings › General's Pause Every Bot and Resume All.
                    if usage.map({ $0.bytes > 0 }) == true { exportButton }
                    deleteButton
                #endif
            }
            if let problem {
                Text(problem).foregroundStyle(.secondary)
            }
        } header: {
            Text("Diagnostics")
        } footer: {
            Text(
                "Kept for \(Diagnostics.keptDays) days, \(Diagnostics.keptBytes / 1_000_000) MB at most. Crash reports are kept \(CrashReports.keptDays) days, \(CrashReports.keptCount) at most. Nothing leaves this device unless you export it."
            )
        }
        .task { refreshCrashes() }
        .onReceive(NotificationCenter.default.publisher(for: .crashReportsChanged)) { _ in
            refreshCrashes()
        }
    }

    private func crashRow(_ report: CrashKeptReport) -> some View {
        HStack {
            Text(Self.crashLine(report.crashedAt))
            Spacer()
            Button("Share") { shareCrash(report) }
        }
        .accessibilityElement(children: .contain)
    }

    /// "Crash on 24 Dec at 10:41"
    static func crashLine(_ date: Date, timeZone: TimeZone = .current) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let day = date.formatted(
            Date.FormatStyle(
                locale: Locale(identifier: "en_GB"), calendar: calendar, timeZone: timeZone
            ).day().month(.abbreviated))
        let time = date.formatted(
            Date.FormatStyle(
                locale: Locale(identifier: "en_GB"), calendar: calendar, timeZone: timeZone
            ).hour(.twoDigits(amPM: .omitted)).minute(.twoDigits))
        return String(localized: "Crash on \(day) at \(time)")
    }

    private func refreshCrashes() {
        keepsCrashes = CrashReports.keeps
        crashReports = CrashReports.keptReports()
    }

    private func shareCrash(_ report: CrashKeptReport) {
        guard let file = try? CrashReports.shareCopy(of: report) else { return }
        #if os(macOS)
            CrashSharePicker.presentFromSettings(file)
        #else
            ShareSheet.present(file)
        #endif
    }

    private var exportButton: some View {
        // The Mac shows the zip in Finder; iPhone asks where it goes, in the share sheet.
        #if os(macOS)
            Button(exporting ? "Exporting" : "Export", action: export).disabled(exporting)
        #else
            Button(exporting ? "Exporting…" : "Export", systemImage: "square.and.arrow.up", action: export)
                .disabled(exporting)
        #endif
    }

    /// Asks on its own button, as Sign Out does (`signOutConfirmation`), so the question points at it.
    private var deleteButton: some View {
        Group {
            #if os(macOS)
                Button("Delete", systemImage: "trash", role: .destructive) { asksToDelete = true }
                    .disabled(exporting)
                    .labelStyle(.titleOnly)
            #else
                // Settings paints a row's icon with the ink, while the destructive role keeps the
                // title red. The icon takes the red too, and goes back to the ink with the title
                // while an export runs. A tint on the button doesn't reach the icon.
                Button(role: .destructive) {
                    asksToDelete = true
                } label: {
                    Label {
                        Text("Delete")
                    } icon: {
                        DestructiveIcon(systemName: "trash")
                    }
                }
                .disabled(exporting)
            #endif
        }
        .confirmationDialog(
            "Delete Diagnostics?", isPresented: $asksToDelete, titleVisibility: .visible
        ) {
            Button("Delete", role: .destructive) {
                Task {
                    await Task.detached {
                        Diagnostics.deleteAll()
                        CrashReports.deleteAll()
                    }.value
                    await refresh()
                    refreshCrashes()
                }
            }
            #if os(iOS)
                // iOS 26 hides a confirmation dialog's cancel-role button: the dialog is a
                // popover, and a tap outside dismisses it. A plain Cancel stays visible.
                Button("Cancel") {}
            #endif
        } message: {
            Text("This can't be undone.")
        }
    }

    /// "3.4 MB from the last 2 days".
    static func describe(_ usage: Diagnostics.Usage, now: Date = .now) -> String {
        let size = ByteCountFormatter.string(fromByteCount: usage.bytes, countStyle: .file)
        guard let oldest = usage.oldest, usage.bytes > 0 else { return size }
        let days = max(1, Int((now.timeIntervalSince(oldest) / 86_400).rounded(.up)))
        return days == 1
            ? String(localized: "\(size) from today") : String(localized: "\(size) from the last \(days) days")
    }

    private func refresh() async {
        usage = await Task.detached { Diagnostics.usage() }.value
    }

    private func export() {
        exporting = true
        problem = nil
        Task {
            #if os(macOS)
                let directory = URL.applicationSupportDirectory.appending(path: "Diagnostics Exports")
            #else
                let directory = URL.temporaryDirectory.appending(path: "Diagnostics Exports")
            #endif
            let result = await Task.detached { () -> Result<URL, any Error> in
                // One export at a time is kept: the folder holds the newest.
                try? FileManager.default.removeItem(at: directory)
                return Result { try Diagnostics.export(to: directory) }
            }.value
            exporting = false
            switch result {
            case .success(let url):
                #if os(macOS)
                    NSWorkspace.shared.activateFileViewerSelecting([url])
                #else
                    ShareSheet.present(url)
                #endif
            case .failure:
                problem = String(localized: "Couldn't make the zip. Try again.")
            }
            await refresh()
        }
    }
}

#if os(iOS)
    /// The system's share sheet for the zip, presented by UIKit over whatever shows (Settings),
    /// not by a SwiftUI sheet in the form: a form gives a section's modifiers to each of its rows,
    /// and the export's own refresh rebuilt them, which closed the share sheet and Settings with it.
    /// Nothing in Settings' state can close it now; the person does.
    @MainActor enum ShareSheet {
        static func present(_ url: URL) {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            guard let window = scenes.flatMap(\.windows).first(where: \.isKeyWindow),
                var top = window.rootViewController
            else { return }
            while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
            let controller = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            // An iPad shows it as a popover: from the middle of the screen, with no arrow.
            if let popover = controller.popoverPresentationController {
                popover.sourceView = top.view
                popover.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 0, height: 0)
                popover.permittedArrowDirections = []
            }
            top.present(controller, animated: true)
        }
    }
#endif

#if os(iOS)
    /// A destructive row's icon: red while the button is enabled, as its title is.
    private struct DestructiveIcon: View {
        let systemName: String
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            if isEnabled {
                Image(systemName: systemName).foregroundStyle(.red)
            } else {
                Image(systemName: systemName)
            }
        }
    }
#endif
