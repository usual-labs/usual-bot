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
    #if os(iOS)
        @State private var shared: SharedFile?
    #endif

    var body: some View {
        Section {
            Toggle(isOn: Binding(get: { records }, set: { Diagnostics.setRecording($0) })) {
                Text("Record diagnostics")
                Text(
                    "Saves timings and counts on this device to help find slow moments. Never messages, names or keys.")
            }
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
            if usage.map({ $0.bytes > 0 }) == true {
                HStack {
                    Button(exporting ? "Exporting" : "Export", action: export)
                        .disabled(exporting)
                    Spacer()
                    Button("Delete…", role: .destructive) { asksToDelete = true }
                        .disabled(exporting)
                }
                #if os(iOS)
                    // Two buttons in one row: borderless, or a tap anywhere presses both.
                    .buttonStyle(.borderless)
                #endif
            }
            if let problem {
                Text(problem).foregroundStyle(.secondary)
            }
        } header: {
            Text("Diagnostics")
        } footer: {
            Text(
                "Kept for \(Diagnostics.keptDays) days, \(Diagnostics.keptBytes / 1_000_000) MB at most. Nothing leaves this device unless you export it."
            )
        }
        .task(id: records) { if shownUsage == nil { await refresh() } }
        // As Sign Out's (`signOutConfirmation`).
        .confirmationDialog("Delete Diagnostics?", isPresented: $asksToDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                Task {
                    await Task.detached { Diagnostics.deleteAll() }.value
                    await refresh()
                }
            }
        } message: {
            Text("This can't be undone.")
        }
        #if os(iOS)
            .sheet(item: $shared) { file in
                ActivitySheet(url: file.url).ignoresSafeArea()
            }
        #endif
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
                    shared = SharedFile(url: url)
                #endif
            case .failure:
                problem = String(localized: "Couldn't make the zip. Try again.")
            }
            await refresh()
        }
    }
}

#if os(iOS)
    private struct SharedFile: Identifiable {
        let url: URL
        var id: URL { url }
    }

    /// The system's share sheet for a file.
    private struct ActivitySheet: UIViewControllerRepresentable {
        let url: URL

        func makeUIViewController(context: Context) -> UIActivityViewController {
            UIActivityViewController(activityItems: [url], applicationActivities: nil)
        }

        func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
    }
#endif
