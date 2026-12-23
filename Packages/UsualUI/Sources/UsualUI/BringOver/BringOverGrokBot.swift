import HermesKit
import SwiftUI
import UniformTypeIdentifiers

/// Grok Bot keeps everything in its cloud account and has no export button, so each Bot packs
/// itself up when asked, in Hermes's own words. You add the files it writes; the app reads them.
struct GrokBotSteps: View {
    let model: AppModel
    let progress: BringOverProgress
    let connect: (() -> Void)?
    let getHermes: (() -> Void)?

    @Environment(\.bringOverClose) private var close
    @State private var choosing = false
    @State private var isDropTarget = false

    var body: some View {
        SheetForm(
            title: Text("Bring your Grok Bots"),
            back: SheetBack(label: Text("Back to where you're coming from")) { progress.page = .sources },
            cancel: close,
            action: SheetAction(title: "Continue", isEnabled: model.isSignedIn && !progress.readable.isEmpty) {
                progress.problem = nil
                progress.page = .grokPreview
            }
        ) {
            Form {
                Section {
                    HermesStep(model: model, connect: connect, getHermes: getHermes)
                    BringOverStep(
                        number: 2, title: Text("Ask each Grok Bot to pack up"),
                        detail: Text("Paste this message in each one's chat")
                    ) {
                        BringOverCopyButton(
                            text: BringOverMessage.grokBotExport, label: Text("Copy the message for your Grok Bots"))
                    }
                    BringOverStep(
                        number: 3, isDone: !progress.readable.isEmpty, title: Text("Add the files they write")
                    ) {
                        EmptyView()
                    } below: {
                        files
                    }
                } header: {
                    Text("Nothing changes in Grok Bot.").textCase(nil)
                } footer: {
                    #if os(macOS)
                        Text("Or drop the files here.")
                    #endif
                }
            }
            #if os(macOS)
                .overlay {
                    if isDropTarget {
                        RoundedRectangle(cornerRadius: 12)
                        .strokeBorder(Theme.ink.opacity(0.4), style: StrokeStyle(lineWidth: 2, dash: [6]))
                        .padding(8)
                        .allowsHitTesting(false)
                    }
                }
                .onDrop(of: [.fileURL], isTargeted: $isDropTarget) { providers in
                    let dropped = DroppedItems.capture(providers)
                    Task { progress.addExports(await dropped.load(limit: nil, keeps: false).attachments) }
                    return true
                }
            #endif
        }
        .fileImporter(isPresented: $choosing, allowedContentTypes: [.json, .text], allowsMultipleSelection: true) {
            result in
            guard case .success(let urls) = result else { return }
            Task {
                var picked: [Attachment] = []
                for url in urls {
                    if let attachment = await AttachmentLoader.load(url) { picked.append(attachment) }
                }
                progress.addExports(picked)
            }
        }
        // The demo's two exports, there from the start.
        .task { if progress.exports.isEmpty { progress.addExports(model.demoBringOverFiles) } }
    }

    @ViewBuilder private var files: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(progress.exports) { file in
                BringOverFileRow(name: file.attachment.name, problem: problem(of: file)) {
                    progress.exports.removeAll { $0.id == file.id }
                }
            }
            Button("Add Files", systemImage: "plus") { choosing = true }
                .buttonStyle(.clickable(.borderless))
                .foregroundStyle(Theme.ink)
        }
        .padding(.top, 4)
    }

    private func problem(of file: BringOverProgress.ExportFile) -> String? {
        if case .failure(let problem) = file.result { return problem.text }
        return nil
    }
}

/// What the files bring over, read here, before anything is sent or written.
struct GrokBotPreviewPage: View {
    let model: AppModel
    let progress: BringOverProgress
    let opened: (Contact.ID) -> Void

    @Environment(\.bringOverClose) private var close

    var body: some View {
        let preview = progress.preview
        SheetForm(
            title: Text("Ready to bring over"),
            back: SheetBack(label: Text("Back to the files")) { progress.page = .grokBot },
            cancel: close,
            action: SheetAction(
                title: "Bring Over", isEnabled: !preview.bots.isEmpty && model.mainBotState.bringOverProblem == nil
            ) { send(preview) },
            busy: progress.isSending ? "Sending…" : nil
        ) {
            Form {
                Section {
                    BringOverCountRow(
                        icon: "person.2", title: Text("^[\(preview.bots.count) Bot](inflect: true)"),
                        detail: Text("Same names and roles"))
                    BringOverCountRow(
                        icon: "lock", title: Text("What they know about you"),
                        detail: Text("^[\(preview.notes) note](inflect: true)"))
                    BringOverCountRow(
                        icon: "sparkles", title: Text("Skills"), detail: Text(verbatim: "\(preview.skills)"))
                    BringOverCountRow(
                        icon: "clock.arrow.circlepath", title: Text("Routines"),
                        detail: Text("\(preview.routines) · paused until you turn them on"))
                } header: {
                    Text("From \(BringOverNames.list(preview.names)). Nothing is written yet.").textCase(nil)
                }
                Section("Stays behind") {
                    BringOverCountRow(
                        icon: "arrow.uturn.backward", title: Text("Event routines and sign-ins"),
                        detail: Text(preview.leftBehindSummary))
                }
                if !progress.refused.isEmpty {
                    Section("Not coming") {
                        ForEach(progress.refused) { file in
                            BringOverCountRow(
                                icon: "exclamationmark.triangle", title: Text(verbatim: file.name),
                                detail: Text(file.problem.text))
                        }
                    }
                }
                MainBotNotice(model: model)
                if let problem = progress.problem {
                    Section { Text(problem).foregroundStyle(Theme.danger) }
                }
            }
        }
    }

    private func send(_ preview: GrokBotPreview) {
        guard !progress.isSending else { return }
        progress.problem = nil
        progress.isSending = true
        Task {
            defer { progress.isSending = false }
            do throws(BringOverFailure) {
                let bot = try await model.bringOverGrokBots(preview, files: progress.readable)
                opened(bot.id)
            } catch {
                progress.problem = error.text
            }
        }
    }
}
