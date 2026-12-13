import Foundation

/// A card a Hermes plugin posted into a chat (`ctx.post_card`, Hermes 0.23.6): a note nobody typed,
/// with no turn of the Bot's. Hermes stores it as a `user` row of kind `plugin_card` whose text is a
/// line for the model, `[<plugin id> posted a card <reference>]`, with the card's words in
/// `display_text`; attached apps also get the live `plugin.card` event.
///
/// A card can name a directive: a component the plugin's own half of the official app draws. This
/// app has none, so it shows the card's words, which is what every client without that component
/// shows. A card has no buttons in Hermes's contract, so nothing on it runs anything.
public struct PluginCard: Equatable, Sendable, Codable {
    /// The plugin's id in Hermes's registry, such as `collective-wisdom` or `platforms/discord`.
    /// Empty when Hermes didn't say.
    public let plugin: String
    public let text: String

    public init(plugin: String, text: String) {
        self.plugin = plugin
        self.text = text
    }

    /// The plugin as a person reads it: the last part of its id.
    public var pluginName: String {
        plugin.split(separator: "/").last.map(String.init) ?? String(localized: "A plugin")
    }

    static let displayKind = "plugin_card"
    private static let marker = " posted a card "

    /// The live event's `{plugin_id, card_id, text, directive?}`. The directive and anything else
    /// are left alone.
    init?(event payload: JSONValue) {
        guard let text = payload["text"]?.stringValue?.nonBlank else { return nil }
        self.init(plugin: payload["plugin_id"]?.stringValue ?? "", text: text)
    }

    /// The plugin id in Hermes's line for the model. Hermes writes the line itself, and a plugin id
    /// has no spaces. The roster's preview of it may be cut short, so the closing bracket is optional.
    static func plugin(inLine line: String) -> String? {
        guard line.hasPrefix("["), let found = line.range(of: marker) else { return nil }
        let id = line[line.index(after: line.startIndex)..<found.lowerBound]
        guard !id.isEmpty, !id.contains(where: \.isWhitespace) else { return nil }
        return String(id)
    }

    /// How a stored card reads: its words, or a line saying a card came when the row has none.
    static func content(line: String, title: String?) -> TranscriptItem.Content {
        let id = plugin(inLine: line) ?? ""
        if let text = title?.nonBlank { return .pluginCard(PluginCard(plugin: id, text: text)) }
        return .notice(preview(plugin: id))
    }

    /// The sidebar's line when a card is a chat's newest message.
    static func preview(plugin: String) -> String {
        let name = PluginCard(plugin: plugin, text: "").pluginName
        return String(localized: "\(name) posted a card")
    }
}
