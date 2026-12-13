import Foundation

/// A bot Hermes's importer (`hermes migrate <agent>`, from the `agent-importers` plugin) brings
/// over. Grok Bot lives in the cloud and packs itself up; the others keep their files on a
/// computer, which Hermes reads, so they have to be on the same one.
public enum BringOverSource: String, CaseIterable, Identifiable, Sendable {
    case openClaw = "openclaw"
    case grokBot = "grok-bot"
    case openBot = "openbot"
    case claudeCode = "claude-code"
    case codex
    case cursor

    public var id: String { rawValue }

    /// Product names, never translated.
    public var name: String {
        switch self {
        case .openClaw: "OpenClaw"
        case .grokBot: "Grok Bot"
        case .openBot: "OpenBot"
        case .claudeCode: "Claude Code"
        case .codex: "Codex"
        case .cursor: "Cursor"
        }
    }

    /// The importer's name for it: `hermes migrate <agent>`.
    public var agent: String { rawValue }
}

/// What the app asks the main Bot, and the old bot, to do. Text sent to a Bot: it names the
/// commands, as the user sees each one and approves it in the chat.
public enum BringOverMessage {
    /// Hermes's own message for a Grok Bot to export itself: `EXPORT_PROMPT` in the importer's
    /// `agent-importers/grok_bot.py`, word for word, so the file it writes is one the importer reads.
    public static let grokBotExport = """
        I'm moving to another assistant and need a complete, machine-readable copy of your setup. \
        Do not change, pause or delete anything.

        Write one JSON document with exactly this shape, then save it as grok-bot-export-<your name>.json \
        (your name in lowercase, spaces as hyphens): in my Downloads folder if you can write to my computer, \
        otherwise in your workspace, and attach it to your reply. If you cannot attach files, put the whole \
        document in a single ```json code block instead.

        {
          "format": "grok-bot-export",
          "version": 1,
          "bots": [
            {
              "name": "your name",
              "title": "your label/job title, or empty",
              "instructions": "your full role, job description and lasting rules, verbatim where you can",
              "memories": ["each thing you remember about the work, one string per fact"],
              "user_facts": ["each fact you know about me (name, time zone, preferences), one per string"],
              "skills": [
                {"name": "skill name", "description": "when to use it",
                 "instructions": "the COMPLETE skill text, every step, rule and output format, verbatim"}
              ],
              "routines": [
                {"name": "routine name",
                 "instruction": "the COMPLETE instruction the routine runs, verbatim",
                 "trigger": "schedule | slack | github | linear | sentry | pagerduty | email | webhook | other",
                 "schedule_cron": "5-field cron expression in the routine's time zone, e.g. 0 8 * * 1-5 \
        (empty when not on a schedule)",
                 "schedule_text": "When to run, in words, as the app shows it",
                 "timezone": "IANA time zone, e.g. America/New_York",
                 "paused": false,
                 "skills": ["names of skills this routine uses"],
                 "trigger_details": "for event triggers: channel, repository, phrase, senders, etc."}
              ],
              "apps": [{"name": "connected app or MCP server name", "mcp_url": "remote MCP URL if any, else empty"}]
            }
          ]
        }

        Rules: include EVERY routine you own (paused ones too) and EVERY skill enabled for you, with full \
        text, not summaries. If you cannot read something (a routine's schedule, a skill's text), leave \
        it out and tell me in your reply what you left out; never guess or fill it in from memory. Never \
        include passwords, API keys, tokens, webhook keys, cookies or card \
        numbers: leave those out entirely. Output valid JSON only (no comments).
        If it is too long for one message or file, split it: send several documents, each complete and \
        valid in this same shape with the same bot name, each holding the part the others do not. They \
        are imported together.

        """

    /// For the main Bot, with the export files attached: a Bot for each exported one, then the
    /// importer into each, routines left paused (no `--activate-routines`). `--clone` copies the main
    /// Bot's SOUL.md, and a Bot's role only replaces Hermes's default one (otherwise it becomes a
    /// memory, Hermes issue #265), so a new profile loses that copy first, as the importer's own does.
    public static func grokBotImport(_ bots: [GrokBotExport.Bot]) -> String {
        let lines = bots.map { bot in
            let profile = BringOverNames.profile(for: bot.name)
            return """
                - \(bot.name), from \(bot.file): `hermes profile create \(profile) --clone --no-alias`, \
                delete the SOUL.md it copied (only if you just made it), then \
                `hermes -p \(profile) migrate grok-bot --source <\(bot.file)> --bot "\(bot.name)" --yes`
                """
        }
        return """
            I'm bringing my Grok Bots over to Hermes. The attached files are their exports.

            For each Bot below, make a Bot with the same name (skip that if it's already there), then import \
            its file into it. Leave the routines paused: don't pass --activate-routines.

            \(lines.joined(separator: "\n"))

            When you're done, tell me in a few plain lines what came over and what didn't.
            """
    }

    /// For the main Bot: the importer's preview, in plain words, before anything is written. OpenClaw
    /// can bring its keys too, which the user decides first.
    public static func localImport(_ source: BringOverSource) -> String {
        var text = "I'm moving from \(source.name) to Hermes."
        if source == .openClaw {
            text += """
                 Before you start, ask me whether my OpenClaw keys and bot tokens should come too. If I say \
                yes, add --migrate-secrets to both commands.
                """
        }
        return text + """


            Run `hermes migrate \(source.agent) --dry-run` and tell me in plain words what would come over and \
            what wouldn't. Don't change anything yet. When I say go, run `hermes migrate \(source.agent) --yes`, \
            then tell me what came over.
            """
    }

    /// For the user to paste into a bot the importer doesn't know: it writes itself down as Markdown.
    public static let writeItDown = """
        I'm moving to another assistant. Without changing anything, write down your setup for me as \
        Markdown, with these four sections:

        ## What you know about me
        Every fact you know about me, one per line.

        ## Your role and instructions
        Your whole role and your lasting rules, word for word where you can.

        ## Routines
        Each routine: its name, when it runs (with the time zone), and the whole instruction it runs.

        ## Skills
        Each skill: its name, when to use it, and its whole text.

        Leave out passwords, keys and tokens. If you can't read something, say what you left out.
        """

    /// For the main Bot, with what the old bot wrote, pasted or attached.
    public static func setUpWrittenDown(_ pasted: String) -> String {
        let pasted = pasted.trimmingCharacters(in: .whitespacesAndNewlines)
        let intro = """
            I'm moving from another bot to Hermes. It wrote down what it knows\
            \(pasted.isEmpty ? " (attached)" : ", below"). Please:

            1. Remember what it knows about me.
            2. Make a Bot for each role it describes, with those instructions.
            3. Make its routines, paused, so they don't run twice while the old bot still has them.
            4. Save its skills.

            Ask me before you change anything, and tell me in a few plain lines what you set up.
            """
        return pasted.isEmpty ? intro : intro + "\n\n---\n\n" + pasted
    }

    /// For Ask Hermes, after an import: what didn't come over, to rebuild here. Ask Hermes adds the
    /// line about plans, approval and keys.
    public static func rebuildLeftBehind(bots: [String], leftBehind: [String]) -> String {
        """
        \(BringOverNames.list(bots)) came over from Grok Bot, but these didn't: \
        \(leftBehind.joined(separator: "; ")). Help me rebuild them here.
        """
    }
}

/// Names as the importer and the roster spell them.
public enum BringOverNames {
    /// The profile the importer gives a Bot: `Account Health` → `account-health`, and never the
    /// built-in `default` (`_bot_profile_name` and `_slug` in the importer).
    public static func profile(for name: String) -> String {
        let slug = slug(name)
        return slug == "default" ? "default-bot" : slug
    }

    static func slug(_ name: String) -> String {
        var slug = ""
        var gap = false
        for character in name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
            if character.isASCII, character.isLetter || character.isNumber {
                if gap, !slug.isEmpty { slug.append("-") }
                slug.append(character)
                gap = false
            } else {
                gap = true
            }
        }
        let cut = String(slug.prefix(64))
        return cut.isEmpty ? "grok-bot" : cut
    }

    /// Whether `contact` is the Bot imported as `name`: its profile, or its name, spelled alike.
    static func matches(_ contact: Contact, _ name: String) -> Bool {
        let wanted = slug(name)
        let id = contact.details?.profile ?? contact.id
        return id == profile(for: name) || id == wanted || id == wanted + "-bot" || slug(contact.name) == wanted
    }

    /// "Scout", "Scout and Penny", "Scout, Penny and Kite".
    public static func list(_ names: [String]) -> String {
        names.formatted(.list(type: .and))
    }
}
