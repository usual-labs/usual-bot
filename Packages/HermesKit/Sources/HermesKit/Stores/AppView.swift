import Foundation

/// The app's two views. Simple, the default, shows what Bots say and what they need from you;
/// Advanced also shows how they work: commands, tool steps, branches, models and tokens. Picked
/// once you're in, and in Settings › General. Two views rather than a switch for each part, the
/// developer's call (December 2026): one choice someone can make without knowing the parts.
public enum AppView {
    public static let advancedKey = "advancedView"

    /// For words written where nothing watches the setting, such as a notification's. Views read
    /// it with `@AppStorage(AppView.advancedKey)`.
    public static var isAdvanced: Bool { UserDefaults.standard.bool(forKey: advancedKey) }
}
