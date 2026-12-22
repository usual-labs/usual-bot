import Foundation
import JavaScriptCore
import Testing

@testable import UsualUI

/// `live-wire.js`, the call page's translation between the Live API's events and the frameless bidi
/// dialect a ChatGPT subscription's call speaks. The cases mirror Hermes's own
/// `voice-live-wire.ts` and `voice-live.frameless.test.ts` (Hermes 1.0.6).
struct LiveWireTests {
    private func wire() throws -> JSContext {
        let context = try #require(JSContext())
        let script = try #require(LiveCall.resource("live-wire", "js") as String?)
        context.evaluateScript(script)
        #expect(context.exception == nil)
        return context
    }

    private func json(_ context: JSContext, _ script: String) -> String {
        context.evaluateScript("JSON.stringify(\(script))").toString()
    }

    @Test func theDialectIsTheOneTheSessionNamed() throws {
        let context = try wire()
        #expect(json(context, "parseWireProtocol('frameless_bidi')") == #""frameless_bidi""#)
        #expect(json(context, "parseWireProtocol(undefined)") == #""live""#)
        #expect(json(context, "parseWireProtocol('')") == #""live""#)
        #expect(json(context, "parseWireProtocol('live')") == #""live""#)
        // Hermes's app reads this as the Live API; the page refuses it instead of a silent call.
        #expect(json(context, "parseWireProtocol('frameless_bidi_v2')") == "null")
    }

    @Test func theLiveAPIsEventsGoOutUnchanged() throws {
        let context = try wire()
        let event = #"{type:'session.commentary.append',delegation_id:'item_1',content:'It is late.',event_id:'say_1'}"#
        #expect(
            json(context, "encodeClientEvent('live', \(event))")
                == #"[{"type":"session.commentary.append","delegation_id":"item_1","content":"It is late.","event_id":"say_1"}]"#
        )
    }

    @Test func appendsBecomeContextAppendsOnTheirChannel() throws {
        let context = try wire()
        #expect(
            json(
                context,
                "encodeClientEvent('frameless_bidi', {type:'session.commentary.append',delegation_id:'item_1',content:'It is late.',event_id:'say_1'})"
            )
                == #"[{"event_id":"say_1","delegation_item_id":"item_1","type":"delegation.context.append","channel":"speakable","content":[{"text":"It is late.","type":"input_text"}]}]"#
        )
        #expect(
            json(
                context,
                "encodeClientEvent('frameless_bidi', {type:'session.thinking.append',delegation_id:'item_1',content:'Reading the clock.',event_id:'think_2'})"
            )
                == #"[{"event_id":"think_2","delegation_item_id":"item_1","type":"delegation.context.append","channel":"commentary","content":[{"text":"Reading the clock.","type":"input_text"}]}]"#
        )
        // No delegation (the greeting, a steer): the session's own context.
        #expect(
            json(
                context,
                "encodeClientEvent('frameless_bidi', {type:'session.commentary.append',delegation_id:null,content:'Hello.',event_id:'say_3'})"
            )
                == #"[{"event_id":"say_3","type":"session.context.append","channel":"speakable","content":[{"text":"Hello.","type":"input_text"}]}]"#
        )
        #expect(
            json(
                context,
                "encodeClientEvent('frameless_bidi', {type:'session.instructions.append',delegation_id:null,content:'Keep it short.',event_id:'instr_4'})"
            )
                == #"[{"event_id":"instr_4","type":"session.context.append","channel":"commentary","content":[{"text":"Keep it short.","type":"input_text"}]}]"#
        )
    }

    @Test func muteHangUpAndOthersAreRenamedOrKept() throws {
        let context = try wire()
        #expect(
            json(context, "encodeClientEvent('frameless_bidi', {type:'session.input_audio.mute',event_id:'mute_1'})")
                == #"[{"type":"input_audio.pause","event_id":"mute_1"}]"#)
        #expect(
            json(
                context,
                "encodeClientEvent('frameless_bidi', {type:'session.input_audio.unmute',event_id:'unmute_2'})")
                == #"[{"type":"input_audio.resume","event_id":"unmute_2"}]"#)
        #expect(
            json(context, "encodeClientEvent('frameless_bidi', {type:'session.close'})")
                == #"[{"type":"session.close"}]"#)
    }

    @Test func aLongAppendSplitsUnderTheByteLimitWithoutCuttingACharacter() throws {
        let context = try wire()
        context.evaluateScript(
            """
            var answer = 'é'.repeat(400) + '🙂'.repeat(200)
            var frames = encodeClientEvent('frameless_bidi', {type:'session.commentary.append',delegation_id:'item_1',content:answer,event_id:'say_1'})
            var pieces = frames.map(f => f.content[0].text)
            var bytes = pieces.map(p => unescape(encodeURIComponent(p)).length)
            """)
        #expect(context.evaluateScript("pieces.join('') === answer").toBool())
        #expect(context.evaluateScript("bytes.every(b => b <= 500)").toBool())
        #expect(context.evaluateScript("frames.length").toInt32() == 4)
        #expect(json(context, "frames.map(f => f.event_id)") == #"["say_1","say_1_1","say_1_2","say_1_3"]"#)
        #expect(json(context, "chunkUtf8('')") == "[]")
    }

    @Test func transcriptsAndHandOffsAreReadInTheLiveAPIsShape() throws {
        let context = try wire()
        #expect(
            json(
                context,
                "decodeServerEvent({type:'input_transcript.added',start_ms:7400,end_ms:7600,item:{id:'item_a',text:' Hey',type:'input_transcript'}})"
            ) == #"{"delta":" Hey","end_ms":7600,"start_ms":7400,"type":"session.input_transcript.delta"}"#)
        #expect(
            json(
                context,
                "decodeServerEvent({type:'output_transcript.added',start_ms:12200,end_ms:12400,item:{id:'item_b',text:' Sure,',type:'output_transcript'}})"
            ) == #"{"delta":" Sure,","end_ms":12400,"start_ms":12200,"type":"session.output_transcript.delta"}"#)
        #expect(
            json(
                context,
                "decodeServerEvent({type:'delegation.created',item:{id:'item_c',target:'client',type:'delegation',handoff_id:'h1'}})"
            )
                == #"{"delegation":{"id":"item_c","target":"client","type":"delegation"},"#
                + #""type":"session.delegation.created"}"#
        )
        #expect(
            json(
                context,
                "decodeServerEvent({type:'delegation.created',item:{id:'item_d',target:'server',type:'delegation'}})")
                == #"{"type":"delegation.ignored"}"#)
        // The Live API's own events pass through.
        #expect(
            json(context, "decodeServerEvent({type:'session.input_transcript.delta',delta:' Hi'})")
                == #"{"type":"session.input_transcript.delta","delta":" Hi"}"#)
    }
}
