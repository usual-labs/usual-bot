import Foundation

/// A model ID as people say it: `claude-sonnet-5-5` reads "Claude Sonnet 5.5", `openai/gpt-5.1`
/// "GPT-5.1". Only the families below; any other ID shows as it is, minus its vendor folder, since a
/// guess at a name could name the wrong model. An ID with capitals is already a name
/// ("Hermes-4-405B").
public enum ModelName {
    public static func display(_ id: String) -> String {
        let short = id.split(separator: "/").last.map(String.init) ?? id
        guard short == short.lowercased() else { return short }
        var parts = short.split(separator: "-").map(String.init)
        // A dated snapshot or "latest" names the same model.
        parts.removeAll { $0 == "latest" || ($0.count == 8 && $0.allSatisfy(\.isNumber)) }
        guard let family = parts.first else { return short }
        switch family {
        case "gpt":
            // "gpt-5.1-codex-mini" reads "GPT-5.1 Codex Mini".
            guard parts.count > 1 else { return "GPT" }
            return (["GPT-" + parts[1]] + parts.dropFirst(2).map(capitalized)).joined(separator: " ")
        case "claude", "gemini", "grok", "llama", "mistral", "kimi":
            return words(parts)
        default:
            return short
        }
    }

    /// Words capitalized, and runs of one- or two-digit numbers joined into a version: `claude`,
    /// `opus`, `4`, `1` reads "Claude Opus 4.1".
    private static func words(_ parts: [String]) -> String {
        var out: [String] = []
        var version: [String] = []
        func flush() {
            if !version.isEmpty { out.append(version.joined(separator: ".")) }
            version = []
        }
        for part in parts {
            if part.count <= 2, part.allSatisfy(\.isNumber) {
                version.append(part)
            } else {
                flush()
                out.append(part.first?.isNumber == true ? part : capitalized(part))
            }
        }
        flush()
        return out.joined(separator: " ")
    }

    private static func capitalized(_ word: String) -> String {
        word.prefix(1).uppercased() + word.dropFirst()
    }
}
