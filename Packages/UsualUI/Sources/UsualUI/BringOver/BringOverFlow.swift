import HermesKit
import SwiftUI

/// Where Bring Over is, and what's been added, kept by whoever shows it, so the flow carries on
/// where it was after Hermes is connected (the Welcome) or the sheet comes back.
@MainActor
@Observable
public final class BringOverProgress {
    enum Page: Equatable {
        case sources
        case grokBot
        case grokPreview
        case local(BringOverSource)
        case other
    }

    /// A Grok Bot export file and what reading it found.
    struct ExportFile: Identifiable {
        let id = UUID()
        let attachment: Attachment
        let result: Result<[GrokBotExport.Bot], GrokBotExport.Problem>
    }

    var page = Page.sources
    var exports: [ExportFile] = []
    /// What the old bot wrote down, pasted, for Something Else.
    var writtenDown = ""
    /// What it wrote down, as files.
    var writtenFiles: [Attachment] = []
    var isSending = false
    var problem: String?

    public init() {}

    /// Back to the start, for the next time.
    func reset() {
        page = .sources
        exports = []
        writtenDown = ""
        writtenFiles = []
        isSending = false
        problem = nil
    }

    /// Reads each file as an export and adds it, leaving out one already added.
    func addExports(_ attachments: [Attachment]) {
        for attachment in attachments where !exports.contains(where: { $0.attachment.name == attachment.name }) {
            exports.append(
                ExportFile(attachment: attachment, result: GrokBotExport.read(attachment.data, file: attachment.name)))
        }
    }

    /// What the readable files bring over.
    var preview: GrokBotPreview {
        GrokBotPreview(exports.flatMap { (try? $0.result.get()) ?? [] })
    }

    /// A file Hermes would refuse, with why.
    struct Refused: Identifiable {
        let name: String
        let problem: GrokBotExport.Problem
        var id: String { name }
    }

    var refused: [Refused] {
        exports.compactMap { file in
            if case .failure(let problem) = file.result { return Refused(name: file.attachment.name, problem: problem) }
            return nil
        }
    }

    var readable: [Attachment] {
        exports.filter { (try? $0.result.get()) != nil }.map(\.attachment)
    }
}

/// "I'm moving from another bot": pick the old bot, then what each needs. Hermes's importer
/// (`hermes migrate`) does the work, run by the main Bot in its chat, where each command asks
/// first. Grok Bot's files are read here for the preview.
public struct BringOverFlow: View {
    let model: AppModel
    let progress: BringOverProgress
    /// Before Hermes is connected: the caller's way to connect, and to get Hermes.
    let connect: (() -> Void)?
    let getHermes: (() -> Void)?
    /// A message went to the main Bot: open its chat. Bring Over is done.
    let opened: (Contact.ID) -> Void
    let close: () -> Void

    public init(
        model: AppModel, progress: BringOverProgress, connect: (() -> Void)? = nil, getHermes: (() -> Void)? = nil,
        opened: @escaping (Contact.ID) -> Void, close: @escaping () -> Void
    ) {
        self.model = model
        self.progress = progress
        self.connect = connect
        self.getHermes = getHermes
        self.opened = opened
        self.close = close
    }

    public var body: some View {
        Group {
            switch progress.page {
            case .sources: sources
            case .grokBot: GrokBotSteps(model: model, progress: progress, connect: connect, getHermes: getHermes)
            case .grokPreview: GrokBotPreviewPage(model: model, progress: progress, opened: opened)
            case .local(let source):
                LocalBotPage(
                    source: source, model: model, progress: progress, connect: connect, getHermes: getHermes,
                    opened: opened)
            case .other:
                WrittenDownPage(
                    model: model, progress: progress, connect: connect, getHermes: getHermes, opened: opened)
            }
        }
        .environment(\.bringOverClose, close)
        #if os(macOS)
            .zoomedFrame(width: 480, height: 600)
        #endif
    }

    private var sources: some View {
        SheetForm(title: Text("Where are you coming from?"), cancel: close) {
            Form {
                Section {
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible())], spacing: 8) {
                        ForEach(BringOverSource.allCases) { source in
                            Button {
                                progress.problem = nil
                                progress.page = source == .grokBot ? .grokBot : .local(source)
                            } label: {
                                SourceTile(name: source.name)
                            }
                            .buttonStyle(.clickable)
                            .accessibilityHint(Text("Shows how to bring it over"))
                        }
                    }
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                } header: {
                    Text("Hermes brings over your Bots, what they know, their skills and routines.")
                        .textCase(nil)
                }
                Section {
                    Button {
                        progress.problem = nil
                        progress.page = .other
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Something else").foregroundStyle(Theme.ink)
                                Text("Your old bot writes down what it knows")
                                    .scaledFont(size: 13)
                                    .foregroundStyle(Theme.secondaryInk)
                            }
                            Spacer(minLength: 8)
                            Image(systemName: "chevron.forward")
                                .foregroundStyle(Theme.secondaryInk)
                                .accessibilityHidden(true)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.clickable)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}

/// A bot to come from: its first letter in a square, then its name. Names only, never logos.
private struct SourceTile: View {
    let name: String

    var body: some View {
        HStack(spacing: 10) {
            Text(verbatim: String(name.prefix(1)))
                .scaledFont(size: 14, weight: .bold)
                .foregroundStyle(Theme.primaryInk)
                .zoomedFrame(width: 30, height: 30)
                .background(Theme.secondaryInk, in: RoundedRectangle(cornerRadius: 8))
                .accessibilityHidden(true)
            Text(verbatim: name)
                .scaledFont(size: 15, weight: .medium)
                .foregroundStyle(Theme.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Spacer(minLength: 0)
        }
        .padding(12)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
        .contentShape(RoundedRectangle(cornerRadius: 16))
    }
}

extension EnvironmentValues {
    /// Cancel on each Bring Over page.
    @Entry var bringOverClose: (() -> Void)?
}

extension View {
    /// Shows Bring Over when `model.requestedBringOver` is set (File › Bring Over from Another Bot…,
    /// the Welcome), and "<Names> are here" once an import's Bots arrive. Before sign-in, Connect
    /// and Get Hermes set the flow aside for the Welcome's screens (`requestedWelcomeStep`), and it
    /// comes back once Hermes is connected. Apply inside the window's `appPreferences()`, so the
    /// sheets take its look and zoom.
    public func bringsOver(model: AppModel) -> some View {
        modifier(BringsOver(model: model))
    }
}

private struct BringsOver: ViewModifier {
    @Bindable var model: AppModel
    @State private var progress = BringOverProgress()
    /// Set aside to connect: shown again once signed in.
    @State private var comesBack = false
    /// What "<Names> are here" asked for, once it has gone: Ask Hermes is a sheet of its own.
    @State private var afterArrival: BringOverArrivalSheet.Next = .nothing

    func body(content: Content) -> some View {
        // Read here, so a Bot arriving or the main Bot finishing updates the sheet.
        let arrival = model.requestedBringOver ? nil : model.bringOverArrival
        content
            .sheet(isPresented: $model.requestedBringOver) {
                BringOverFlow(
                    model: model, progress: progress,
                    connect: { setAside(for: .connect) },
                    getHermes: { setAside(for: .getHermes) },
                    opened: { id in
                        model.requestedBringOver = false
                        model.requestedContactID = id
                        progress.reset()
                    },
                    close: {
                        model.requestedBringOver = false
                        progress.reset()
                    }
                )
            }
            .onChange(of: model.isSignedIn) { _, signedIn in
                // Signed in from the Welcome, `startAfterSignIn` asks again; this covers the rest.
                guard signedIn, comesBack else { return }
                comesBack = false
                model.requestedBringOver = true
            }
            .sheet(
                item: Binding(
                    get: { arrival },
                    set: { if $0 == nil { model.finishBringOver() } }),
                onDismiss: {
                    let next = afterArrival
                    afterArrival = .nothing
                    if case .askHermes(let request) = next { model.askHermes(request) }
                }
            ) { arrival in
                BringOverArrivalSheet(model: model, arrival: arrival) { next in
                    afterArrival = next
                    if case .open(let id) = next { model.requestedContactID = id }
                    model.finishBringOver()
                }
            }
    }

    /// Before sign-in: closes, for the Welcome's address screen or Get Hermes, and comes back once
    /// Hermes is connected.
    private func setAside(for step: FirstRunDetour) {
        comesBack = true
        model.requestedBringOver = false
        model.requestedWelcomeStep = step
    }
}
