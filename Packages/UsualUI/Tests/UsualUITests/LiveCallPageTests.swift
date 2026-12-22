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
    /// server events, open the channel and run its timers.
    private func page(protocol wire: String, greeting: String = "") throws -> JSContext {
        let context = try #require(JSContext())
        context.exceptionHandler = { _, exception in
            Issue.record("JavaScript: \(exception?.toString() ?? "")")
        }
        context.evaluateScript(
            """
            var window = this, sent = [], posted = [], timers = [], remote = null, peerListeners = {};
            function setTimeout(f, ms) { timers.push({f: f, ms: ms}); return timers.length }
            function clearTimeout(id) { if (timers[id - 1]) timers[id - 1].f = null }
            function setInterval() { return 0 }
            function clearInterval() {}
            function runTimers() { var due = timers.splice(0); due.forEach(t => t.f && t.f()) }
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
            var navigator = {mediaDevices: {getUserMedia: async function() {
              return {getAudioTracks: function() { return [] }, getTracks: function() { return [] }} }}};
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
        // The open channel is the start: the greeting goes out once, on the session's context.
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

    /// The likely "noises": a call whose every append is refused. Each refusal names our event.
    @Test func aRefusedEventEndsTheCallAndNamesTheEvent() throws {
        let context = try page(protocol: "frameless_bidi")
        context.evaluateScript(
            """
            receive({type:'input_transcript.added',start_ms:0,end_ms:500,item:{text:' Hello'}})
            speak(null, 'Hi.')
            receive({type:'error',error:{type:'invalid_request_error',code:'invalid_value',message:"Invalid value: 'ses...end'",event_id:'say_1'}})
            """)
        #expect(
            posted(context, "error")
                == #"[{"type":"error","code":"invalid_value","kind":"invalid_request_error","rejected":"session.context.append","fatal":true,"message":"Invalid value: 'ses...end'"}]"#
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

    @Test func aConnectedCallThatNeverAnswersSaysSo() throws {
        let context = try page(protocol: "frameless_bidi", greeting: "Hi there.")
        context.evaluateScript("runTimers()")
        #expect(posted(context, "silent") == #"[{"type":"silent","protocol":"frameless_bidi"}]"#)
    }

    /// The owner's subscription call hissed for its whole length with no voice: the voice's track
    /// played from the moment it arrived. It's muted until the session shows it's live.
    @Test func theVoiceStaysMutedUntilTheSessionIsConfirmed() throws {
        let subscription = try page(protocol: "frameless_bidi", greeting: "Hi there.")
        subscription.evaluateScript("arriveTrack()")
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

    @Test func aCallThatAnswersOrHasHeardNobodyIsLeftAlone() throws {
        let answered = try page(protocol: "frameless_bidi", greeting: "Hi there.")
        answered.evaluateScript(
            "receive({type:'output_transcript.added',start_ms:0,end_ms:400,item:{text:' Hi there.'}}); runTimers()")
        #expect(posted(answered, "silent") == "[]")
        // Nobody has said anything yet: keep waiting.
        let quiet = try page(protocol: "")
        quiet.evaluateScript("runTimers(); runTimers()")
        #expect(posted(quiet, "silent") == "[]")
        #expect(quiet.evaluateScript("timers.length").toInt32() == 1)
    }
}
