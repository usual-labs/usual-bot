import HermesKit
import SwiftUI

/// One app: where it runs, its switch, its tools from a connection test (each with a switch where
/// Hermes takes them), sign-in when it uses the provider's page, and removing it.
struct AppDetailSheet: View {
    let list: MCPServerList
    let agentName: String

    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var isRemoving = false
    private let opened: MCPServer

    init(list: MCPServerList, server: MCPServer, agentName: String) {
        self.list = list
        self.opened = server
        self.agentName = agentName
    }

    /// The server as the list has it now, so the switch and status stay current.
    private var server: MCPServer { list.servers.first { $0.id == opened.id } ?? opened }

    var body: some View {
        SheetForm(title: Text(server.name), action: SheetAction(title: "Done") { dismiss() }) {
            #if os(macOS)
                if !server.isFromPlugin { removeButton }
            #endif
        } content: {
            Form {
                Section { header }
                if !server.isFromPlugin { Section { onOff } }
                if server.usesSignIn && !server.isFromPlugin {
                    Section("Sign-in") { signIn }
                }
                Section {
                    tools
                    Button("Test Connection") { Task { await list.test(server) } }
                        .disabled(list.checks[server.id] == .running)
                } header: {
                    Text("Tools")
                } footer: {
                    if !server.envNames.isEmpty {
                        Text("Keys saved on the gateway: \(server.envNames.joined(separator: ", "))")
                    }
                }
                if let problem = list.problem {
                    Section {
                        Text(problem).foregroundStyle(Theme.danger)
                    }
                }
                #if os(iOS)
                    if !server.isFromPlugin { Section { removeButton } }
                #endif
            }
        }
        #if os(macOS)
            .zoomedFrame(width: 440, height: 520)
        #endif
        .task {
            // Show its tools straight away, unless it's off or already tested.
            async let switches: Void = list.checkToolSwitches()
            if server.enabled, list.checks[server.id] == nil { await list.test(server) }
            await switches
        }
        .confirmationDialog(
            "Remove “\(server.name)”?", isPresented: $isRemoving, titleVisibility: .visible
        ) {
            Button("Remove", role: .destructive) {
                Task { if await list.remove(server) { dismiss() } }
            }
        } message: {
            Text("\(agentName) loses its tools. A key or sign-in saved for it stays on the gateway.")
        }
    }

    private var removeButton: some View {
        Button("Remove…", role: .destructive) { isRemoving = true }
    }

    private var header: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: AppSymbol.name(for: server))
                .zoomedFont(size: 18)
                .foregroundStyle(Theme.secondaryInk)
                .zoomedFrame(width: 36, height: 36)
                .background(Theme.selection, in: RoundedRectangle(cornerRadius: 9))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(server.url ?? ([server.command ?? ""] + server.args).joined(separator: " "))
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
                if let plugin = server.plugin {
                    Group {
                        if list.switchesTools(of: server) {
                            Text("Comes with the \(plugin) plugin. Only its tools can be switched here.")
                        } else {
                            Text("Comes with the \(plugin) plugin, so it can't be changed or removed here.")
                        }
                    }
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private var onOff: some View {
        Toggle(
            isOn: Binding(
                get: { server.enabled },
                set: { enabled in Task { await list.setEnabled(enabled, for: server) } })
        ) {
            Text("Available to \(agentName)")
                .scaledFont(size: 14)
                .foregroundStyle(Theme.ink)
        }
        .toggleStyle(.systemSwitch)
    }

    @ViewBuilder private var signIn: some View {
        Group {
            switch list.signIns[server.id] {
            case .starting:
                Label {
                    Text("Starting…")
                } icon: {
                    ProgressView().controlSize(.mini)
                }
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
            case .waiting:
                Text(
                    "Finish signing in on the page that opened in your browser, then come back here. This updates on its own."
                )
                .scaledFont(size: 13)
                .foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
                Button("Cancel Sign-In") { Task { await list.cancelSignIn(server) } }
            case .failed(let message):
                Text(message)
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.danger)
                    .fixedSize(horizontal: false, vertical: true)
                signInButton("Try Again")
            case nil:
                if case .passed = list.checks[server.id] {
                    Text("Signed in. The gateway keeps the sign-in, not this device.")
                        .scaledFont(size: 13)
                        .foregroundStyle(Theme.secondaryInk)
                        .fixedSize(horizontal: false, vertical: true)
                    signInButton("Sign In Again")
                } else {
                    Text(
                        "\(server.name) asks you to sign in with its provider. The gateway keeps the sign-in, not this device."
                    )
                    .scaledFont(size: 13)
                    .foregroundStyle(Theme.secondaryInk)
                    .fixedSize(horizontal: false, vertical: true)
                    signInButton("Sign In")
                }
            }
        }
    }

    private func signInButton(_ title: LocalizedStringKey) -> some View {
        Button(title) {
            let server = server
            Task { await list.signIn(server) { openURL($0) } }
        }
    }

    @ViewBuilder private var tools: some View {
        switch list.checks[server.id] {
        case .running:
            Label {
                Text("Connecting from the gateway…")
            } icon: {
                ProgressView().controlSize(.mini)
            }
            .scaledFont(size: 13)
            .foregroundStyle(Theme.secondaryInk)
        case .passed(let tools) where tools.isEmpty:
            Text("It connected, but offers no tools.")
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
        case .passed(let tools):
            ForEach(tools) { tool in
                if list.switchesTools(of: server) {
                    Toggle(
                        isOn: Binding(
                            get: { server.isToolOn(tool.name) },
                            set: { on in Task { await list.setTool(tool.name, on: on, for: server) } })
                    ) {
                        AppToolLabel(tool: tool, descriptionLines: 1)
                    }
                    .toggleStyle(.systemSwitch)
                } else {
                    AppToolLabel(tool: tool, descriptionLines: 3)
                }
            }
        case .failed(let message):
            Text(message)
                .scaledFont(size: 13)
                .foregroundStyle(Theme.danger)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
        case nil:
            Text(
                server.enabled
                    ? "Test the connection to see its tools." : "It's off. Test the connection to see its tools."
            )
            .scaledFont(size: 13)
            .foregroundStyle(Theme.secondaryInk)
        }
    }
}

/// A tool's name, what its server says it does to things, and its description.
private struct AppToolLabel: View {
    let tool: MCPTool
    let descriptionLines: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(tool.name)
                    .scaledFont(size: 13.5, design: .monospaced)
                    .foregroundStyle(Theme.ink)
                if let effect {
                    Text(effect)
                        .scaledFont(size: 11.5)
                        .foregroundStyle(Theme.secondaryInk)
                }
            }
            if let description = tool.description, !description.isEmpty {
                Text(description)
                    .scaledFont(size: 12.5)
                    .foregroundStyle(Theme.secondaryInk)
                    .lineLimit(descriptionLines)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var effect: LocalizedStringKey? {
        switch tool.effect {
        case .readsOnly: "Reads only"
        case .changesThings: "Can change things"
        case nil: nil
        }
    }
}
