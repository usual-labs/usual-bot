import HermesKit
import SwiftUI
import UniformTypeIdentifiers

#if os(macOS)
    /// File ▸ Export Chat… for the chat in front; `nil` where it can't be offered.
    struct ExportChatCommand {
        let open: () -> Void
    }

    extension FocusedValues {
        @Entry var exportChat: ExportChatCommand?
    }
#endif

extension View {
    /// Export Chat for `thread`, when `isPresented`. On the Mac it also puts File ▸ Export Chat… in
    /// the menu bar while this chat is in front.
    func chatExport(isPresented: Binding<Bool>, contact: Contact, thread: ChatThread?) -> some View {
        self
            .sheet(isPresented: isPresented) {
                if let thread { ExportChatSheet(contact: contact, thread: thread) }
            }
            #if os(macOS)
                .focusedSceneValue(
                    \.exportChat,
                    thread?.offersExport == true ? ExportChatCommand { isPresented.wrappedValue = true } : nil)
            #endif
    }
}

/// Saves a Bot Chat as Hermes renders it: Markdown, a web page or JSON, with secrets hidden or
/// not. The save panel on the Mac; the share sheet on iPhone, which has Save to Files.
struct ExportChatSheet: View {
    let contact: Contact
    let thread: ChatThread

    @Environment(\.dismiss) private var dismiss
    @AppStorage("exportFormat") private var format = ChatExportFormat.markdown
    /// On for every export, unless you turn it off for this one: a chat can hold keys pasted into it.
    @State private var hidesSecrets = true
    @State private var exporting = false
    @State private var problem: String?
    /// What Hermes rendered, waiting to be saved or shared. Only iPhone writes it to a file, for
    /// the share sheet; the Mac's save panel writes it from memory.
    @State private var done: (export: ChatExport, name: String, file: URL?)?
    #if os(macOS)
        @State private var saving = false
    #endif

    var body: some View {
        SheetForm(title: Text("Export Chat"), cancel: cancel, action: action, busy: exporting ? "Exporting…" : nil) {
            Form {
                if let done {
                    ready(done)
                } else {
                    options
                }
            }
        }
        #if os(macOS)
            .fileExporter(
                isPresented: $saving, item: done.map { Data($0.export.content.utf8) },
                contentTypes: [contentType], defaultFilename: done?.name
            ) { result in
                if case .success = result { dismiss() }
            }
            .zoomedFrame(width: 440, height: 380)
        #endif
        .onChange(of: format) { problem = nil }
        // The copy holds the whole chat, maybe with its secrets: it goes with the sheet.
        .onDisappear { removeCopy() }
    }

    private func removeCopy() {
        guard let folder = done?.file?.deletingLastPathComponent() else { return }
        try? FileManager.default.removeItem(at: folder)
    }

    /// Cancel until the file is made; then only Done.
    private var cancel: (() -> Void)? {
        guard done == nil else { return nil }
        return { dismiss() }
    }

    private var action: SheetAction {
        guard done == nil else { return SheetAction(title: "Done") { dismiss() } }
        return SheetAction(title: "Export", isEnabled: thread.exportUnavailable == nil) { start() }
    }

    @ViewBuilder private var options: some View {
        Section {
            Picker("Format", selection: $format) {
                Text("Markdown").tag(ChatExportFormat.markdown)
                Text("Web Page (HTML)").tag(ChatExportFormat.html)
                Text("JSON").tag(ChatExportFormat.json)
            }
        } footer: {
            Text(formatNote)
        }
        Section {
            Toggle("Hide secrets", isOn: $hidesSecrets)
        } footer: {
            if hidesSecrets {
                Text(
                    "Hermes masks the keys, tokens and passwords it recognises. Read the file before you share it: it may miss some."
                )
            } else {
                Text("The file has everything in the chat, keys and passwords included.")
            }
        }
        if let note = statusNote {
            Section {
                Text(note).foregroundStyle(problem == nil ? Theme.secondaryInk : Theme.ink)
            }
        }
    }

    @ViewBuilder private func ready(_ done: (export: ChatExport, name: String, file: URL?)) -> some View {
        Section {
            LabeledContent("File", value: done.name)
            #if os(macOS)
                Button("Save…") { saving = true }
            #else
                if let file = done.file {
                    ShareLink(item: file) {
                        Label("Share or Save to Files", systemImage: "square.and.arrow.up")
                    }
                }
            #endif
        } footer: {
            Text("\(contact.name)'s chat is ready.")
        }
    }

    private var formatNote: LocalizedStringKey {
        switch format {
        case .markdown: "Plain text with headings, for notes apps and editors."
        case .html: "A page any browser opens."
        case .json: "Every message and tool call, for other apps to read."
        }
    }

    /// Why it can't export now, what went wrong, or what a running reply means for the file.
    private var statusNote: String? {
        if let problem { return problem }
        if let unavailable = thread.exportUnavailable { return unavailable }
        if thread.state.isRunning {
            return String(localized: "\(contact.name) is still replying. The file has what's saved so far.")
        }
        return nil
    }

    #if os(macOS)
        private var contentType: UTType {
            switch format {
            case .markdown: UTType(filenameExtension: "md") ?? .plainText
            case .html: .html
            case .json: .json
            }
        }
    #endif

    private func start() {
        problem = nil
        exporting = true
        let format = format
        Task {
            defer { exporting = false }
            do {
                let export = try await thread.export(format, hidingSecrets: hidesSecrets)
                let name = export.fileName(botName: contact.name)
                #if os(macOS)
                    done = (export, name, nil)
                    saving = true
                #else
                    // A folder of its own, removed with the sheet.
                    let folder = FileManager.default.temporaryDirectory.appending(
                        path: "UsualBot-export-\(UUID().uuidString)", directoryHint: .isDirectory)
                    let file = folder.appending(path: name)
                    do {
                        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                        try Data(export.content.utf8).write(to: file, options: .completeFileProtection)
                    } catch {
                        problem = String(localized: "Couldn't write the file on this device.")
                        return
                    }
                    done = (export, name, file)
                #endif
                AccessibilityNotification.Announcement(String(localized: "Chat exported")).post()
            } catch {
                problem = AppModel.describe(error)
            }
        }
    }
}
