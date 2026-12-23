import HermesKit
import SwiftUI

extension View {
    /// The chat's model list over this view while `isPresented`, as a failed reply's Switch Model
    /// and the limit notice open it: a popover on the Mac, a sheet on iPhone. The list loads
    /// again as it opens, and a pick that needs a yes or fails asks here. Whether there's a list to
    /// open is `ChatThread.modelSwitchUnavailable`.
    func modelListPopover(isPresented: Binding<Bool>, thread: ChatThread, agentName: String) -> some View {
        modifier(ModelListPopover(isPresented: isPresented, thread: thread, agentName: agentName))
    }
}

private struct ModelListPopover: ViewModifier {
    @Binding var isPresented: Bool
    let thread: ChatThread
    let agentName: String
    @State private var picking = ModelPicking()

    func body(content: Content) -> some View {
        content
            .popover(isPresented: $isPresented, arrowEdge: .bottom) {
                ModelList(thread: thread, agentName: agentName, agentDefault: nil, picking: picking) {
                    isPresented = false
                }
                #if os(iOS)
                    .presentationDetents([.medium, .large])
                #endif
                .task { await thread.loadModels() }
            }
            .modelPickingAlerts(picking, thread: thread)
    }
}
