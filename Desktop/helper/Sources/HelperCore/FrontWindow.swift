/// The window that was in front, from the window server's list: front to back, with no permission
/// needed for owners and numbers.
public struct FrontWindow: Equatable, Sendable {
    public let pid: Int32
    public let window: UInt32
    public let app: String?

    public init(pid: Int32, window: UInt32, app: String?) {
        self.pid = pid
        self.window = window
        self.app = app
    }

    public struct Listed: Sendable {
        public let pid: Int32
        public let window: UInt32
        public let app: String?
        /// 0 is an ordinary window: not a menu, the Dock or a floating panel.
        public let layer: Int
        public let width: Double
        public let height: Double

        public init(pid: Int32, window: UInt32, app: String?, layer: Int, width: Double, height: Double) {
            self.pid = pid
            self.window = window
            self.app = app
            self.layer = layer
            self.width = width
            self.height = height
        }
    }

    /// The first ordinary window that isn't `own` (the app that asks). Some apps keep a window of a
    /// few points in front, which nobody would call the window they were in.
    public static func first(in list: [Listed], excluding own: Int32) -> FrontWindow? {
        list.first { $0.layer == 0 && $0.pid != own && $0.width >= 60 && $0.height >= 40 }
            .map { FrontWindow(pid: $0.pid, window: $0.window, app: $0.app) }
    }
}
