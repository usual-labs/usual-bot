import HermesKit
import SwiftUI

/// What Messaging apps asks over the page: Connect's sheet, Remove and Install. The form that
/// holds the sections presents them (`messagingDialogs(_:model:)`), not a section: a form gives a
/// section's modifiers to each of its rows, which presented one sheet several times and closed
/// Settings. And Connect's row goes once its app connects, while the sheet still has more to say.
@MainActor
@Observable
final class MessagingDialogs {
    var connecting: MessagingSetup.Platform?
    var removing: PairedUser?
    var installing: MessagingCatalogApp?
}

extension View {
    /// Presents `dialogs` over this view, and gives it to the Messaging apps sections inside.
    func messagingDialogs(_ dialogs: MessagingDialogs, model: AppModel) -> some View {
        modifier(MessagingDialogsHost(dialogs: dialogs, model: model))
    }
}

private struct MessagingDialogsHost: ViewModifier {
    @Bindable var dialogs: MessagingDialogs
    let model: AppModel

    private var apps: MessagingApps { model.messaging }
    private var isUnencrypted: Bool {
        if case .signedIn(let gateway) = model.session { return gateway.isUnencrypted }
        return true
    }

    func body(content: Content) -> some View {
        content
            .environment(dialogs)
            .sheet(item: $dialogs.connecting) { platform in
                MessagingConnectSheet(apps: apps, platform: platform, isUnencrypted: isUnencrypted) {
                    dialogs.connecting = nil
                }
                .environment(\.gatewayOnline, model.isOnline)
            }
            .confirmationDialog(
                "Remove \(dialogs.removing?.displayName ?? "")?", isPresented: present($dialogs.removing),
                titleVisibility: .visible, presenting: dialogs.removing
            ) { user in
                Button("Remove", role: .destructive) { Task { await apps.revoke(user) } }
            } message: { user in
                Text("They can't message your Bots on \(apps.name(of: user.platform)) until you approve them again.")
            }
            .confirmationDialog(
                "Install \(dialogs.installing?.title ?? "")?", isPresented: present($dialogs.installing),
                titleVisibility: .visible, presenting: dialogs.installing
            ) { app in
                Button("Install") { Task { await apps.install(app) } }
            } message: { app in
                Text(MessagingAppsSections.installMessage(app))
            }
    }

    private func present<T>(_ item: Binding<T?>) -> Binding<Bool> {
        Binding(get: { item.wrappedValue != nil }, set: { if !$0 { item.wrappedValue = nil } })
    }
}
