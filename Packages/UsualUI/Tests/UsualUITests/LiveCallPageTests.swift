import Foundation
import JavaScriptCore
import Testing

@testable import UsualUI

/// The call page (`live-call.html` with `live-wire.js` inlined) run in JavaScriptCore against a fake
/// peer connection and data channel, on both dialects. The server frames follow the shapes in
/// Hermes's `voice-live.frameless.test.ts` (recorded from a gpt-live-1.1-codex call), with made-up
/// words.
struct LiveCallPageTests {
    /// Frames the page sent on the data channel, what it posted to the app, and a way to deliver
    /// server events, open the channel and move a fake clock (`advance(ms)` runs the timers due).
    private func page(protocol wire: String, greeting: String = "") throws -> JSContext {
        let context = try #require(JSContext())
        context.exceptionHandler = { _, exception in
            Issue.record("JavaScript: \(exception?.toString() ?? "")")
        }
        context.evaluateScript(
            """
            var window = this, sent = [], posted = [], timers = [], remote = null, peerListeners = {};
            var clock = 0, stopped = 0;
            Date.now = function() { return clock };
            function setTimeout(f, ms) { timers.push({f: f, at: clock + (ms || 0)}); return timers.length }
            function clearTimeout(id) { if (timers[id - 1]) timers[id - 1].f = null }
            function setInterval() { return 0 }
            function clearInterval() {}
            function pending() { return timers.filter(t => t.f).length }
            function advance(ms) {
              var end = clock + ms;
              for (;;) {
                var next = null;
                timers.forEach(t => { if (t.f && t.at <= end && (!next || t.at < next.at)) next = t });
                if (!next) break;
                clock = Math.max(clock, next.at);
                var f = next.f; next.f = null; f();
              }
              clock = end;
            }
            // `frames` microphone frames of 100 ms at this RMS.
            function hear(rms, frames) { for (var i = 0; i < frames; i++) { advance(100); micFrame(rms) } }
            // `frames` frames of 100 ms of the Bot's voice at this peak, as the dots read it.
            function voiceBack(peak, frames) { for (var i = 0; i < frames; i++) { advance(100); voiceFrame(peak) } }
            var webkit = {messageHandlers: {live: {postMessage: function(m) { posted.push(m) }}}};
            var channel = {
              readyState: 'connecting', listeners: {},
              addEventListener: function(type, f) { this.listeners[type] = f },
              send: function(raw) { sent.push(JSON.parse(raw)) },
              close: function() {},
            };
            function openChannel() { channel.readyState = 'open'; channel.listeners.open && channel.listeners.open() }
            function receive(frame) { channel.listeners.message({data: JSON.stringify(frame)}) }
            function RTCPeerConnection() {
              this.iceGatheringState = 'complete';
              this.connectionState = 'new';
              this.localDescription = {sdp: 'v=0\\r\\n'};
            }
            RTCPeerConnection.prototype = {
              addEventListener: function(type, f) { peerListeners[type] = f }, addTrack: function() {},
              createDataChannel: function() { return channel },
              createOffer: async function() { return {} },
              setLocalDescription: async function() {},
              setRemoteDescription: async function(d) { remote = d },
              close: function() {},
            };
            function MediaStream(tracks) { this.tracks = tracks }
            function arriveTrack() { peerListeners.track({track: {kind: 'audio'}}) }
            function Audio() { this.muted = false }
            Audio.prototype = {play: function() { return Promise.resolve() }, pause: function() {}};
            var track = {enabled: true, stop: function() { stopped += 1 }, addEventListener: function() {}};
            var navigator = {mediaDevices: {getUserMedia: async function() {
              return {getAudioTracks: function() { return [track] }, getTracks: function() { return [track] }} }}};
            """)
        let html = try #require(LiveCall.page())
        let scripts = try Regex(#"<script>([\s\S]*?)</script>"#)
        let bodies = html.matches(of: scripts).compactMap { $0.output[1].substring.map(String.init) }
        #expect(bodies.count == 2)
        for body in bodies { context.evaluateScript(body) }
        context.evaluateScript("start([])")
        context.evaluateScript("answer('v=0 answer\\r\\n', \(literal(wire)), \(literal(greeting)))")
        context.evaluateScript("openChannel()")
        return context
    }

    private func literal(_ text: String) -> String {
        String(decoding: (try? JSONEncoder().encode(text)) ?? Data(), as: UTF8.self)
    }

    private func json(_ context: JSContext, _ script: String) -> String {
        context.evaluateScript("JSON.stringify(\(script))").toString()
    }

    private func posted(_ context: JSContext, _ type: String) -> String {
        json(context, "posted.filter(m => m.type === '\(type)')")
    }

    /// What a ChatGPT subscription's call accepts (its own error lists them).
    private let framelessAccepted: Set<String> = [
        "session.context.append", "delegation.context.append", "input_audio.pause", "input_audio.resume",
        "session.close",
    ]

    @Test func aSubscriptionCallCaptionsHandsOffAndAnswersOnTheDelegationItem() throws {
        let context = try page(protocol: "frameless_bidi", greeting: "Hi there.")
        #expect(json(context, "remote") == #"{"type":"answer","sdp":"v=0 answer\r\n"}"#)
        context.evaluateScript("receive({type:'session.started'})")
        // The greeting goes out once, on the session's context.
        #expect(posted(context, "started") == #"[{"type":"started"}]"#)
        #expect(
            json(context, "sent")
                == #"[{"event_id":"say_1","type":"session.context.append","channel":"speakable","content":[{"text":"Hi there.","type":"input_text"}]}]"#
        )
        context.evaluateScript(
            """
            receive({type:'input_transcript.added',start_ms:7400,end_ms:7600,item:{id:'item_u',text:' Ask Hermes about the backups',type:'input_transcript'}})
            receive({type:'output_transcript.added',start_ms:8200,end_ms:8400,item:{id:'item_v',text:' On it.',type:'output_transcript'}})
            receive({type:'delegation.created',item:{id:'item_d',target:'client',type:'delegation',handoff_id:'h1'}})
            speak('item_d', 'The backups finished at six.')
            think('item_d', 'Hermes is working: terminal. Not done yet.')
            setMuted(true)
            setMuted(false)
            close()
            """)
        #expect(
            posted(context, "transcript")
                == #"[{"type":"transcript","speaker":"user","text":" Ask Hermes about the backups"},{"type":"transcript","speaker":"assistant","text":" On it."}]"#
        )
        #expect(
            posted(context, "delegation")
                == #"[{"type":"delegation","id":"item_d","prompt":"Ask Hermes about the backups","context":"User: Ask Hermes about the backups\nVoice assistant: On it."}]"#
        )
        let types = Set(try #require(context.evaluateScript("sent.map(f => f.type)").toArray() as? [String]))
        #expect(types.isSubset(of: framelessAccepted))
        #expect(
            json(
                context,
                "sent.filter(f => f.type === 'delegation.context.append')"
                    + ".map(f => [f.channel, f.delegation_item_id, f.content[0].text])")
                == #"[["speakable","item_d","The backups finished at six."],["commentary","item_d","Hermes is working: terminal. Not done yet."]]"#
        )
        #expect(
            json(context, "sent.slice(-3).map(f => f.type)")
                == #"["input_audio.pause","input_audio.resume","session.close"]"#)
    }

    /// An API key's call: the frames are exactly what the page sent before it knew two dialects.
    @Test func anAPIKeyCallSendsTheLiveAPIsEventsAsBefore() throws {
        let context = try page(protocol: "")
        context.evaluateScript("advance(5000)")
        #expect(json(context, "sent") == "[]")
        #expect(posted(context, "started") == "[]")  // the Live API says when it started
        context.evaluateScript(
            """
            receive({type:'session.started',session:{id:'s1'}})
            receive({type:'session.input_transcript.delta',delta:' Check the backups',start_ms:100,end_ms:900})
            receive({type:'session.delegation.created',delegation:{id:'item_1',target:'client',type:'delegation'}})
            speak('item_1', 'The backups finished at six.')
            think('item_1', 'Reading the logs.')
            setMuted(true)
            close()
            """)
        #expect(posted(context, "started") == #"[{"type":"started"}]"#)
        #expect(posted(context, "delegation").contains(#""id":"item_1","prompt":"Check the backups""#))
        #expect(
            context.evaluateScript("sent.map(f => JSON.stringify(f)).join('\\n')").toString()
                == """
                {"type":"session.commentary.append","delegation_id":"item_1","content":"The backups finished at six.","event_id":"say_1"}
                {"type":"session.thinking.append","delegation_id":"item_1","content":"Reading the logs.","event_id":"think_2"}
                {"type":"session.input_audio.mute","event_id":"mute_3"}
                {"type":"session.close"}
                """)
    }

    @Test func anUnknownDialectSaysSoInsteadOfOpeningASilentCall() throws {
        let context = try page(protocol: "frameless_bidi_v9")
        #expect(json(context, "remote") == "null")
        #expect(posted(context, "unsupported") == #"[{"type":"unsupported","protocol":"frameless_bidi_v9"}]"#)
        #expect(json(context, "posted.map(m => m.type)").hasSuffix(#""unsupported","closed"]"#))
    }

    /// A refused request before any words came back is traced; the call goes on. The 12 s
    /// watchdog still ends a call that never answers.
    @Test func aRefusalBeforeWordsDoesntEndTheCallAndNamesTheEvent() throws {
        let context = try page(protocol: "frameless_bidi")
        context.evaluateScript(
            """
            speak(null, 'Hi.')
            receive({type:'error',error:{type:'invalid_request_error',code:'invalid_value',message:"Invalid value: 'ses...end'",event_id:'say_1'}})
            """)
        #expect(
            json(context, "posted.filter(m => m.type === 'error').map(m => [m.rejected, m.refused, m.fatal, m.ends])")
                == #"[["session.context.append",true,false,""]]"#
        )
        #expect(posted(context, "closed") == "[]")
    }

    /// A server error that isn't sign-in or a limit doesn't end the call before words either.
    @Test func aServerErrorBeforeWordsDoesntEndTheCall() throws {
        let context = try page(protocol: "")
        context.evaluateScript(
            "receive({type:'error',error:{type:'server_error',code:'server_error',message:'boom'}})")
        #expect(json(context, "posted.filter(m => m.type === 'error').map(m => [m.fatal, m.ends])") == #"[[false,""]]"#)
        #expect(posted(context, "closed") == "[]")
    }

    /// Sign-in, nested or at the top level, ends a call that hasn't spoken yet.
    @Test func aSignInErrorBeforeWordsEndsTheCall() throws {
        let nested = try page(protocol: "")
        nested.evaluateScript(
            "receive({type:'error',error:{type:'authentication_error',code:'invalid_api_key',message:'Incorrect API key'}})"
        )
        #expect(
            json(nested, "posted.filter(m => m.type === 'error').map(m => [m.fatal, m.ends])")
                == #"[[true,"signin"]]"#)

        let top = try page(protocol: "frameless_bidi")
        top.evaluateScript("receive({type:'error',code:'invalid_api_key',message:'Incorrect API key'})")
        #expect(
            json(top, "posted.filter(m => m.type === 'error').map(m => [m.fatal, m.ends])")
                == #"[[true,"signin"]]"#)
    }

    /// A quota or rate-limit error ends a call that hasn't spoken yet.
    @Test func aLimitErrorBeforeWordsEndsTheCall() throws {
        let quota = try page(protocol: "")
        quota.evaluateScript(
            "receive({type:'error',error:{type:'insufficient_quota',code:'insufficient_quota',message:'You exceeded your quota'}})"
        )
        #expect(
            json(quota, "posted.filter(m => m.type === 'error').map(m => [m.fatal, m.ends])")
                == #"[[true,"limit"]]"#)

        let rate = try page(protocol: "frameless_bidi")
        rate.evaluateScript("receive({type:'error',code:'rate_limit_exceeded',message:'Rate limit'})")
        #expect(
            json(rate, "posted.filter(m => m.type === 'error').map(m => [m.fatal, m.ends])")
                == #"[[true,"limit"]]"#)
    }

    /// After words, a sign-in or limit error is reported and the call goes on.
    @Test func aSignInOrLimitErrorAfterWordsDoesntEndTheCall() throws {
        let context = try page(protocol: "")
        context.evaluateScript(
            """
            receive({type:'session.input_transcript.delta',delta:' Hello',end_ms:500})
            receive({type:'error',error:{type:'authentication_error',code:'invalid_api_key',message:'Incorrect API key'}})
            receive({type:'error',error:{type:'insufficient_quota',code:'insufficient_quota',message:'quota'}})
            """)
        #expect(
            json(context, "posted.filter(m => m.type === 'error').map(m => [m.fatal, m.ends])")
                == #"[[false,"signin"],[false,"limit"]]"#)
        #expect(posted(context, "closed") == "[]")
    }

    @Test func aSignInErrorSaysToSignInAgain() {
        #expect(
            LiveCall.liveErrorText(ends: "signin", reason: "Incorrect API key")
                == String(
                    localized:
                        "GPT-Live couldn't sign in (Incorrect API key). Sign in again, or choose another engine in call settings."
                ))
    }

    @Test func aLimitErrorSaysToTryAgainLater() {
        #expect(
            LiveCall.liveErrorText(ends: "limit", reason: "You exceeded your quota")
                == String(
                    localized:
                        "GPT-Live's limit is reached (You exceeded your quota). Try again later, or choose another engine in call settings."
                ))
    }

    /// Once words came back the call works: a refused late append (a finished hand-off's) is
    /// reported and the call goes on, as Hermes does.
    @Test func aRefusalAfterWordsDoesntEndTheCall() throws {
        for wire in ["frameless_bidi", ""] {
            let context = try page(protocol: wire)
            context.evaluateScript(
                """
                receive(\(literal(wire)) ? {type:'output_transcript.added',start_ms:0,end_ms:500,item:{text:' Hello'}}
                  : {type:'session.output_transcript.delta',delta:' Hello',end_ms:500})
                think('item_d', 'Still going.')
                receive({type:'error',error:{type:'invalid_request_error',code:'invalid_value',message:'gone',event_id:'think_1'}})
                """)
            #expect(
                json(context, "posted.filter(m => m.type === 'error').map(m => [m.refused, m.fatal])")
                    == "[[true,false]]")
            #expect(posted(context, "closed") == "[]")
        }
    }

    /// Codex's frameless errors may put the details at the top level, and name our event as
    /// `client_event_id`, there or under `error`.
    @Test func errorsAreReadInEveryShapeTheyCome() throws {
        let context = try page(protocol: "frameless_bidi")
        context.evaluateScript(
            """
            speak(null, 'Hi.')
            think(null, 'Note.')
            receive({type:'error',code:'invalid_value',message:'Top level',client_event_id:'say_1'})
            receive({type:'error',error:{message:'Nested',client_event_id:'think_2'}})
            """)
        #expect(
            json(context, "posted.filter(m => m.type === 'error').map(m => [m.code, m.rejected, m.message])")
                == #"[["invalid_value","session.context.append","Top level"],["","session.context.append","Nested"]]"#
        )
    }

    @Test func aLaterServerProblemIsReportedWithoutEndingAWorkingCall() throws {
        let context = try page(protocol: "")
        context.evaluateScript(
            """
            receive({type:'session.input_transcript.delta',delta:' Hello',end_ms:500})
            receive({type:'error',error:{type:'server_error',code:'rate_limited',message:'Slow down'}})
            receive({type:'error',error:{code:'context_injection_incomplete',message:'late'}})
            """)
        #expect(
            json(context, "posted.filter(m => m.type === 'error').map(m => [m.code, m.fatal])")
                == #"[["rate_limited",false]]"#)
    }

    /// Hermes greets on `session.started`. The frameless dialect may never send it, so there the
    /// open channel counts after 2 s; whichever comes first greets, once.
    @Test func theGreetingWaitsForTheSessionToStart() throws {
        let greetings = "sent.filter(f => (f.content || [])[0] && f.content[0].text === 'Hi there.').length"
        let startedFirst = try page(protocol: "frameless_bidi", greeting: "Hi there.")
        #expect(json(startedFirst, "sent") == "[]")
        startedFirst.evaluateScript("advance(500); receive({type:'session.started'})")
        #expect(startedFirst.evaluateScript(greetings).toInt32() == 1)
        startedFirst.evaluateScript("advance(5000); receive({type:'session.started'})")
        #expect(startedFirst.evaluateScript(greetings).toInt32() == 1)

        let neverStarted = try page(protocol: "frameless_bidi", greeting: "Hi there.")
        neverStarted.evaluateScript("advance(1999)")
        #expect(json(neverStarted, "sent") == "[]")
        neverStarted.evaluateScript("advance(1)")
        #expect(neverStarted.evaluateScript(greetings).toInt32() == 1)
        #expect(posted(neverStarted, "started") == #"[{"type":"started"}]"#)
        neverStarted.evaluateScript("receive({type:'session.started'})")  // late: no second greeting
        #expect(neverStarted.evaluateScript(greetings).toInt32() == 1)

        let apiKey = try page(protocol: "", greeting: "Hi there.")
        apiKey.evaluateScript("advance(5000)")
        #expect(json(apiKey, "sent") == "[]")  // the Live API's start is its event, never a guess
        apiKey.evaluateScript("receive({type:'session.started',session:{id:'s1'}})")
        #expect(
            json(apiKey, "sent")
                == #"[{"type":"session.commentary.append","delegation_id":null,"content":"Hi there.","event_id":"say_1"}]"#
        )
    }

    @Test func aConnectedCallThatNeverAnswersSaysSo12SecondsAfterTheGreeting() throws {
        let context = try page(protocol: "frameless_bidi", greeting: "Hi there.")
        context.evaluateScript("advance(2000 + 11999)")  // greeted at 2 s, on the open channel
        #expect(posted(context, "silent") == "[]")
        context.evaluateScript("advance(1)")
        #expect(posted(context, "silent") == #"[{"type":"silent","protocol":"frameless_bidi"}]"#)
    }

    /// Someone who starts speaking late gets 12 s from when they were heard, not from the start.
    @Test func speakingLateGetsItsOwn12Seconds() throws {
        let context = try page(protocol: "")
        context.evaluateScript("receive({type:'session.started'}); advance(19500); hear(0.1, 5)")  // heard at 20 s
        context.evaluateScript("advance(11999)")
        #expect(posted(context, "silent") == "[]")
        context.evaluateScript("advance(1)")
        #expect(posted(context, "silent") == #"[{"type":"silent","protocol":"live"}]"#)
    }

    /// A room's noise isn't speech: without a greeting, nobody has said anything, so the call waits.
    @Test func noiseAloneNeverCountsAsSpeaking() throws {
        let context = try page(protocol: "")
        context.evaluateScript("receive({type:'session.started'}); hear(0.01, 600); advance(60000)")
        #expect(posted(context, "silent") == "[]")
        #expect(context.evaluateScript("spokeAt").isNull)
    }

    /// A voice that speaks with no transcripts the page can decode is answering, not silent.
    @Test func aVoiceWithoutTranscriptsIsLeftAlone() throws {
        let context = try page(protocol: "frameless_bidi", greeting: "Hi there.")
        context.evaluateScript("receive({type:'session.started'}); advance(3000); voiceBack(0.3, 5); advance(60000)")
        #expect(posted(context, "silent") == "[]")
        #expect(posted(context, "transcript") == "[]")
    }

    /// Comfort noise or a click on the voice's track isn't it answering: the call still says so.
    @Test func aFaintOrShortVoiceStillCountsAsSilent() throws {
        let context = try page(protocol: "frameless_bidi", greeting: "Hi there.")
        context.evaluateScript(
            "receive({type:'session.started'}); voiceBack(0.05, 50); voiceBack(0.3, 4); voiceBack(0, 1); advance(12000)"
        )
        #expect(posted(context, "silent") == #"[{"type":"silent","protocol":"frameless_bidi"}]"#)
    }

    @Test func aCallThatAnswersIsLeftAlone() throws {
        let context = try page(protocol: "frameless_bidi", greeting: "Hi there.")
        context.evaluateScript(
            """
            hear(0.1, 10)
            advance(2000)
            receive({type:'output_transcript.added',start_ms:0,end_ms:400,item:{text:' Hi there.'}})
            advance(60000)
            """)
        #expect(posted(context, "silent") == "[]")
        #expect(context.evaluateScript("pending()").toInt32() == 0)
    }

    /// The owner's subscription call hissed for its whole length with no voice: the voice's track
    /// played from the moment it arrived. It's muted until the session shows it's live.
    @Test func theVoiceStaysMutedUntilTheSessionIsConfirmed() throws {
        let subscription = try page(protocol: "frameless_bidi", greeting: "Hi there.")
        subscription.evaluateScript("arriveTrack(); advance(2000)")
        #expect(subscription.evaluateScript("audio.muted").toBool())  // the open channel isn't enough
        subscription.evaluateScript(
            "receive({type:'output_transcript.added',start_ms:0,end_ms:200,item:{text:' Hi'}})")
        #expect(!subscription.evaluateScript("audio.muted").toBool())

        let handOff = try page(protocol: "frameless_bidi")
        handOff.evaluateScript("arriveTrack(); receive({type:'error',error:{code:'rate_limited'}})")
        #expect(handOff.evaluateScript("audio.muted").toBool())  // an error confirms nothing
        handOff.evaluateScript(
            "receive({type:'delegation.created',item:{id:'item_d',target:'client',type:'delegation'}})")
        #expect(!handOff.evaluateScript("audio.muted").toBool())

        let apiKey = try page(protocol: "")
        apiKey.evaluateScript("arriveTrack()")
        #expect(apiKey.evaluateScript("audio.muted").toBool())
        apiKey.evaluateScript("receive({type:'session.started',session:{id:'s1'}})")
        #expect(!apiKey.evaluateScript("audio.muted").toBool())
        // A track that arrives after the start plays at once.
        apiKey.evaluateScript("arriveTrack()")
        #expect(!apiKey.evaluateScript("audio.muted").toBool())
    }

    /// Hang-up silences the voice and stops the microphone at once, before the session closes,
    /// and nothing that arrives afterwards is heard or shown.
    @Test func hangingUpSilencesTheCallAtOnce() throws {
        let context = try page(protocol: "")
        context.evaluateScript(
            """
            arriveTrack()
            receive({type:'session.started',session:{id:'s1'}})
            close()
            """)
        #expect(context.evaluateScript("audio.muted").toBool())
        #expect(context.evaluateScript("stopped").toInt32() == 1)
        #expect(json(context, "sent.map(f => f.type)") == #"["session.close"]"#)
        context.evaluateScript(
            """
            receive({type:'session.output_transcript.delta',delta:' Still here',end_ms:500})
            arriveTrack()
            """)
        #expect(context.evaluateScript("audio.muted").toBool())
        #expect(posted(context, "transcript") == "[]")
        context.evaluateScript("receive({type:'session.closed',reason:'client_closed'})")
        #expect(json(context, "posted.filter(m => m.type === 'closed').map(m => m.reason)") == #"["client_closed"]"#)
    }

    /// What the owner's next real call will tell us: the voice track's numbers, the connection's
    /// states and each server event's type, as trace lines without words.
    @Test func theConnectionsNumbersAreTracedEarlyThenNowAndAgain() throws {
        let context = try page(protocol: "")
        context.evaluateScript(
            """
            RTCPeerConnection.prototype.getStats = async function() {
              var stats = [
                {id: 'c1', type: 'codec', mimeType: 'audio/opus', clockRate: 48000, channels: 2},
                {id: 'in', type: 'inbound-rtp', kind: 'audio', codecId: 'c1', packetsReceived: 250, packetsLost: 0,
                 bytesReceived: 20000, jitter: 0.004, audioLevel: 0.0001, totalAudioEnergy: 0.25,
                 concealedSamples: 960, totalSamplesReceived: 240000},
                {id: 'out', type: 'outbound-rtp', kind: 'audio', packetsSent: 251},
                {id: 'mic', type: 'media-source', kind: 'audio', audioLevel: 0.02},
              ];
              return {forEach: function(f) { stats.forEach(f) }};
            };
            arriveTrack()
            receive({type:'session.started',session:{id:'s1'}})
            peer.connectionState = 'connected'; peer.iceConnectionState = 'connected'
            peerListeners.connectionstatechange()
            advance(0)
            """)
        for _ in 0..<20 { context.evaluateScript("advance(2000)") }
        let samples = try #require(
            context.evaluateScript("posted.filter(m => m.type === 'stats')").toArray() as? [[String: Any]])
        // Every 2 s for the first 30 s, then every 10 s: 0, 2, …, 30, 40.
        let times = samples.compactMap { ($0["at"] as? NSNumber)?.intValue }
        #expect(times == Array(stride(from: 0, through: 30_000, by: 2_000)) + [40_000])
        #expect(
            LiveTrace.stats(samples[0])
                == "at=0 codec=audio/opus clockRate=48000 channels=2 packetsReceived=250 packetsLost=0 "
                + "bytesReceived=20000 jitter=0.004 audioLevel=0.0001 totalAudioEnergy=0.25 concealedSamples=960 "
                + "totalSamplesReceived=240000 packetsSent=251 micLevel=0.02 muted=0 paused=0")
        let state = try #require(
            context.evaluateScript("posted.find(m => m.type === 'state')").toDictionary() as? [String: Any])
        #expect(LiveTrace.state(state) == "connection=connected ice=connected")
        #expect(json(context, "posted.filter(m => m.type === 'event').map(m => m.event)") == #"["session.started"]"#)
    }
}
