import Foundation
import HermesKit

/// Words for a run of tool calls: "Hermes read 2 files, edited 1 and ran 3 commands · 48s".
enum ActivitySummary {
    enum Category: CaseIterable {
        case read, edit, run, search, web, other
    }

    static func category(of tool: String) -> Category {
        switch tool {
        case "read_file", "read_terminal", "skill_view", "skills_list": return .read
        case "write_file", "patch": return .edit
        case "terminal", "execute_code", "process_manage", "close_terminal": return .run
        case "search_files", "session_search": return .search
        case "web_search", "web_extract", "x_search": return .web
        default: return tool.hasPrefix("browser_") ? .web : .other
        }
    }

    /// A short verb for one step in the expanded list.
    static func verb(for tool: String) -> String {
        switch category(of: tool) {
        case .read: return String(localized: "read")
        case .edit: return String(localized: "edit")
        case .run: return String(localized: "run")
        case .search: return String(localized: "search")
        case .web: return String(localized: "web")
        case .other:
            // Hermes Mobile's tools, answered by the iPhone (Phone access).
            if tool.hasPrefix("mobile_") { return String(localized: "iPhone") }
            return otherVerbs[tool] ?? tool.replacingOccurrences(of: "_", with: " ")
        }
    }

    /// Short words for common tools outside the categories, so the step list's verb column holds
    /// one word: "delegate task" broke over two lines there.
    private static let otherVerbs: [String: String] = [
        "delegate_task": String(localized: "helper"),
        "skill_manage": String(localized: "skill"),
        "memory": String(localized: "memory"),
        "hindsight_retain": String(localized: "memory"),
        "hindsight_recall": String(localized: "memory"),
        "todo": String(localized: "to-do"),
        "todo_list": String(localized: "to-do"),
        "cronjob": String(localized: "routine"),
        "text_to_speech": String(localized: "speak"),
        "fish_speak": String(localized: "speak"),
        "vision_analyze": String(localized: "look"),
        "image_generate": String(localized: "image"),
    ]

    /// The icon before a run of steps: what kind of work it was, or that some of it failed.
    static func symbol(for steps: [ToolStep]) -> String {
        if steps.contains(where: { $0.state == .failed }) { return "xmark.circle" }
        let kinds = Set(steps.map { category(of: $0.name) })
        guard kinds.count == 1, let kind = kinds.first else { return "wrench.and.screwdriver" }
        switch kind {
        case .read: return "doc.text"
        case .edit: return "pencil"
        case .run: return "terminal"
        case .search: return "magnifyingglass"
        case .web: return "globe"
        case .other: return "wrench.and.screwdriver"
        }
    }

    /// What the agent is doing right now, while a step runs.
    static func current(in steps: [ToolStep]) -> String? {
        guard let step = steps.last(where: { $0.state == .running }) else { return nil }
        return [doing(step.name), step.progress].compactMap(\.self).joined(separator: " · ")
    }

    /// What using a tool looks like while it runs.
    /// `naming: false`: a tool of another kind is "Using a tool", without its name.
    static func doing(_ tool: String, naming: Bool = true) -> String {
        switch category(of: tool) {
        case .read: return String(localized: "Reading")
        case .edit: return String(localized: "Editing")
        case .run: return String(localized: "Running a command")
        case .search: return String(localized: "Searching")
        case .web: return String(localized: "Browsing the web")
        case .other:
            if tool.hasPrefix("mobile_") { return String(localized: "Asking your iPhone") }
            if !naming { return String(localized: "Using a tool") }
            return String(localized: "Using \(tool.replacingOccurrences(of: "_", with: " "))")
        }
    }

    /// Every `doing` without a tool's name.
    static var plainVerbs: [String] {
        ["read_file", "patch", "terminal", "search_files", "web_search", "mobile_x", "x"].map {
            doing($0, naming: false)
        }
    }

    static func line(for steps: [ToolStep], agent: String) -> String {
        var counts: [Category: Int] = [:]
        for step in steps { counts[category(of: step.name), default: 0] += 1 }
        let pieces = Category.allCases.compactMap { category -> String? in
            guard let count = counts[category] else { return nil }
            return phrase(category, count: count, mixed: counts.count > 1)
        }
        var line = "\(agent) \(joined(pieces))"
        let seconds = steps.compactMap(\.duration).reduce(0, +)
        if seconds >= 1 { line += " · " + duration(seconds) }
        let failed = steps.filter { $0.state == .failed }.count
        if failed > 0 { line += " · " + String(localized: "\(failed) failed") }
        return line
    }

    /// The line stays generic, "edited a file" rather than a path or a command line: the
    /// expanded steps show what each one worked on.
    private static func phrase(_ category: Category, count: Int, mixed: Bool) -> String {
        switch category {
        case .read: return count == 1 ? "read a file" : "read \(count) files"
        case .edit: return count == 1 ? "edited a file" : "edited \(count) files"
        case .run: return count == 1 ? "ran a command" : "ran \(count) commands"
        case .search: return count == 1 ? "searched once" : "searched \(count) times"
        case .web: return "browsed the web"
        case .other:
            if count == 1 { return mixed ? "used another tool" : "used a tool" }
            return mixed ? "used \(count) other tools" : "used \(count) tools"
        }
    }

    private static func joined(_ pieces: [String]) -> String {
        guard pieces.count > 1 else { return pieces.first ?? "" }
        return pieces.dropLast().joined(separator: ", ") + " and " + pieces[pieces.count - 1]
    }

    static func duration(_ seconds: TimeInterval) -> String {
        let total = Int(seconds.rounded())
        return total < 60 ? "\(total)s" : "\(total / 60)m \(total % 60)s"
    }
}
