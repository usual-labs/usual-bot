import Foundation

extension AppModel {
    /// The Bots Settings › Voice reads and writes: every agent, hidden and paused included.
    public func syncVoiceBots() {
        let agents = (contacts + hiddenBots).filter { $0.kind == .agent }
        var seen: Set<String> = []
        let bots = agents.compactMap { contact -> AllBotsVoice.Bot? in
            let profile = contact.details?.profile ?? contact.id
            guard seen.insert(profile).inserted else { return nil }
            return AllBotsVoice.Bot(profile: profile, name: contact.name)
        }
        let main = agents.first(where: \.isMainBot).map { $0.details?.profile ?? $0.id } ?? "default"
        voice.setBots(bots, main: main)
    }

    /// Reads every Bot's gateway voice when the roster's agents change, if Settings has already
    /// loaded them. A Bot that appears is read, never written: the app writes only on a choice.
    func refreshVoiceIfLoaded() {
        syncVoiceBots()
        guard voice.spoken != nil || !voice.unread.isEmpty else { return }
        // A write in progress reads again when it ends (`AllBotsVoice.refresh`).
        Task { await voice.refresh() }
    }

    #if DEBUG
        /// Atlas and Ops speak with Sonia; the others keep Hermes's Edge Aria. Writes stay in memory.
        func showDemoVoice() {
            voice.isDemo = true
            syncVoiceBots()
            var configs: [String: AllBotsVoice.Config] = [:]
            for contact in (contacts + hiddenBots) where contact.kind == .agent {
                let profile = contact.details?.profile ?? contact.id
                let sonia = profile == "atlas" || profile == "ops"
                configs[profile] = AllBotsVoice.Config(
                    provider: "edge",
                    voices: ["edge": sonia ? "en-GB-SoniaNeural" : "en-US-AriaNeural"],
                    stt: nil)
            }
            voice.demoConfigs = configs
            voice.demoRefuse = []
            voice.demoHoldAfter = nil
            Task { await voice.refresh() }
        }

        /// Stills: twelve Bots, Ledger refused, or a write held at 4 of 12.
        public func showDemoVoiceStills(twelve: Bool, refuseLedger: Bool, holdAtFour: Bool, allSame: Bool) {
            if twelve {
                let extra = [("night-desk", "Night Desk"), ("archive", "Archive"), ("studio", "Studio")].map {
                    Contact(id: $0.0, name: $0.1, details: AgentDetails(profile: $0.0))
                }
                hiddenBots.append(contentsOf: extra.filter { bot in !hiddenBots.contains { $0.id == bot.id } })
            }
            showDemoVoice()
            if allSame {
                for key in voice.demoConfigs.keys {
                    voice.demoConfigs[key] = AllBotsVoice.Config(
                        provider: "edge", voices: ["edge": "en-US-AriaNeural"], stt: nil)
                }
            }
            // Two refusals so a write of twelve reads "Set for 10 of 12 Bots."
            if refuseLedger { voice.demoRefuse = ["ledger", "courier"] }
            if holdAtFour { voice.demoHoldAfter = 4 }
            demoVoiceWriteOnOpen = holdAtFour || refuseLedger
            Task { await voice.refresh() }
        }

    #endif
}
