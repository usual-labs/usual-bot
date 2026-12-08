import HermesKit
import SwiftUI
import UniformTypeIdentifiers

/// OpenClaw, OpenBot, Claude Code, Codex and Cursor keep their files on a computer, which Hermes's
/// importer reads there. The main Bot runs its preview and tells you what would come over; nothing
/// is written until you say go in its chat.
struct LocalBotPage: View {
    let source: BringOverSource
    let model: AppModel
    let progress: BringOverProgress
    let connect: (() -> Void)?
    let getHermes: (() -> Void)?
    let opened: (Contact.ID) -> Void

    @Environment(\.bringOverClose) private var close

    var body: some View {
        SheetForm(
            title: Text("Bring over \(source.name)"),
            back: SheetBack(label: Text("Back to where you're coming from")) { progress.page = .sources },
            cancel: close,
            action: SheetAction(
                title: "Show What Comes Over", isEnabled: model.isSignedIn && mainBotIsReady, perform: send),
            busy: progress.isSending ? "Sending…" : nil
        ) {
            Form {
                Section {
                    HermesStep(model: model, connect: connect, getHermes: getHermes)
                    BringOverStep(number: 2, title: Text("\(source.name) on the same computer as Hermes"))
                    BringOverStep(
                        number: 3, title: Text("Bring it over"),
                        detail: source == .openClaw
                            ? Text("You'll see everything first, and choose whether keys come too.")
                            : Text("You'll see everything before it's written."))
                } header: {
                    Text("Hermes reads \(source.name)'s files, so both need to be on the same computer.")
                        .textCase(nil)
                }
                if model.isSignedIn { MainBotNotice(model: model) }
                if let problem = progress.problem {
                    Section { Text(problem).foregroundStyle(Theme.danger) }
                }
            }
        }
    }

    private var mainBotIsReady: Bool { model.mainBotState.bringOverProblem == nil }

    private func send() {
        guard !progress.isSending else { return }
        progress.problem = nil
        progress.isSending = true
        Task {
            defer { progress.isSending = false }
            do throws(BringOverFailure) {
                opened(try await model.sendToMainBot(BringOverMessage.localImport(source)).id)
            } catch {
                progress.problem = error.text
            }
        }
    }
}

/// Any other bot: it writes down what it knows, and the main Bot sets that up here.
struct WrittenDownPage: View {
    let model: AppModel
    let progress: BringOverProgress
    let connect: (() -> Void)?
    let getHermes: (() -> Void)?
    let opened: (Contact.ID) -> Void

    @Environment(\.bringOverClose) private var close
    @State private var choosing = false

    var body: some View {
        @Bindable var progress = progress
        let hasAnswer =
            !progress.writtenDown.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !progress.writtenFiles.isEmpty
        SheetForm(
            title: Text("Bring over your bot"),
            back: SheetBack(label: Text("Back to where you're coming from")) { progress.page = .sources },
            cancel: close,
            action: SheetAction(
                title: "Send to \(model.mainBot?.name ?? String(localized: "Hermes"))",
                isEnabled: model.isSignedIn && hasAnswer && mainBotIsReady, isDefault: false, perform: send),
            busy: progress.isSending ? "Sending…" : nil
        ) {
            Form {
                Section {
                    HermesStep(model: model, connect: connect, getHermes: getHermes)
                    BringOverStep(
                        number: 2, title: Text("Ask your old bot to write it down"),
                        detail: Text("Paste this message in its chat")
                    ) {
                        BringOverCopyButton(
                            text: BringOverMessage.writeItDown, label: Text("Copy the message for your old bot"))
                    }
                    BringOverStep(number: 3, isDone: hasAnswer, title: Text("Add what it writes"))
                } header: {
                    Text("Your old bot writes down what it knows.").textCase(nil)
                }
                Section {
                    TextField(
                        "What it wrote", text: $progress.writtenDown, prompt: Text("Paste what it wrote"),
                        axis: .vertical
                    )
                    .lineLimit(4...12)
                    .textInputTint()
                    ForEach(progress.writtenFiles) { file in
                        BringOverFileRow(name: file.name) { progress.writtenFiles.removeAll { $0.id == file.id } }
                    }
                    Button("Add File", systemImage: "plus") { choosing = true }
                        .buttonStyle(.clickable(.borderless))
                        .foregroundStyle(Theme.ink)
                } footer: {
                    Text("Your main Bot sets it up here, with routines paused.")
                }
                if model.isSignedIn { MainBotNotice(model: model) }
                if let problem = progress.problem {
                    Section { Text(problem).foregroundStyle(Theme.danger) }
                }
            }
        }
        .fileImporter(isPresented: $choosing, allowedContentTypes: [.text], allowsMultipleSelection: true) { result in
            guard case .success(let urls) = result else { return }
            Task {
                for url in urls {
                    if let file = await AttachmentLoader.load(url) { progress.writtenFiles.append(file) }
                }
            }
        }
    }

    private var mainBotIsReady: Bool { model.mainBotState.bringOverProblem == nil }

    private func send() {
        guard !progress.isSending else { return }
        progress.problem = nil
        progress.isSending = true
        let text = BringOverMessage.setUpWrittenDown(progress.writtenDown)
        let files = progress.writtenFiles
        Task {
            defer { progress.isSending = false }
            do throws(BringOverFailure) {
                opened(try await model.sendToMainBot(text, attachments: files).id)
            } catch {
                progress.problem = error.text
            }
        }
    }
}
