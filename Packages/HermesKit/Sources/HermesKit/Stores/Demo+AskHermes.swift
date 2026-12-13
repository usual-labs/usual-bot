#if DEBUG
    import Foundation

    extension ChatThread {
        /// The demo's main Bot answers Ask Hermes's "Connect email" with its plan, as a real one is
        /// asked to: it looks first, then asks before changing anything. Returns whether it played.
        func playDemoAskHermesReply() -> Bool {
            guard contactID == "default", let sent = state.items.last, case .user(let text) = sent.content,
                text.localizedCaseInsensitiveContains("email")
            else { return false }
            let command: JSONValue = ["command": "hermes connectors list"]
            var script: [(pause: Double, type: String, payload: JSONValue)] = [
                (0.3, "thinking.delta", ["text": "(¬‿¬) pondering..."]),
                (
                    0.8, "tool.start",
                    ["tool_id": "demo-mail", "name": "terminal", "context": "hermes connectors list", "args": command]
                ),
                (
                    1.1, "tool.complete",
                    [
                        "tool_id": "demo-mail", "duration_s": 1.1,
                        "result": [
                            "output": "gmail             not connected\ngoogle_calendar   not connected",
                            "exit_code": 0,
                        ],
                    ]
                ),
            ]
            let chunks = [
                "Gmail and Google Calendar can both connect. Here's my plan:\n\n",
                "1. I send you a Google sign-in link. You allow access there, not here.\n",
                "2. I check it works by reading the subjects of your last three emails.\n",
                "3. I add your calendar the same way.\n\n",
                "Nothing changes until you say go. Shall I start?",
            ]
            script += chunks.enumerated().map { ($0 == 0 ? 1.0 : 0.35, "message.delta", ["text": .string($1)]) }
            script.append((0.3, "message.complete", [:]))
            Task {
                for step in script {
                    try? await Task.sleep(for: .seconds(step.pause))
                    apply(GatewayEvent(type: step.type, sessionID: "sample", seq: nil, payload: step.payload))
                }
            }
            return true
        }
    }

    extension AppModel {
        /// The Home demo's main Bot runs commands on the gateway's computer. With
        /// `USUALBOT_DEMO_SANDBOX=1` it runs them in Docker, so Ask Hermes shows the command to run
        /// instead.
        func showDemoMainBotTerminal() {
            let sandboxed = ProcessInfo.processInfo.environment["USUALBOT_DEMO_SANDBOX"] == "1"
            threads["default"]?.terminalBackend = TerminalBackend(name: sandboxed ? "docker" : "local")
        }
    }
#endif
