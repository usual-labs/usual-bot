extension ThreadState {
    /// The reply running now has said it left the chat's model for a fallback (Hermes's
    /// `status.update`, shown as a notice). Ends with the reply.
    public var isReplyingOnFallback: Bool {
        guard isRunning else { return false }
        return items[min(turnStart, items.count)...].contains {
            guard case .notice(let text) = $0.content else { return false }
            return LiveActivity.isFallback(["text": .string(text)])
        }
    }
}
