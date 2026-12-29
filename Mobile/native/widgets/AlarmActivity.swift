import ActivityKit
import AlarmKit
import SwiftUI
import WidgetKit

/// A timer that runs, or an alarm you snoozed, on the Lock Screen and in the Dynamic Island. iOS shows
/// the ringing itself. Without this it may drop what counts down.
struct AlarmActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: AlarmAttributes<PhoneAlarmLook>.self) { context in
      HStack(spacing: 14) {
        symbol(context.attributes).font(.title2)
        Text(context.attributes.metadata?.label ?? "Timer").font(.headline).lineLimit(1)
        Spacer(minLength: 12)
        left(context.state).font(.title.weight(.semibold))
      }
      .padding()
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) { symbol(context.attributes).font(.title2) }
        DynamicIslandExpandedRegion(.center) { Text(context.attributes.metadata?.label ?? "Timer").font(.headline).lineLimit(1) }
        DynamicIslandExpandedRegion(.trailing) { left(context.state).font(.title2.weight(.semibold)) }
      } compactLeading: {
        symbol(context.attributes)
      } compactTrailing: {
        left(context.state).frame(maxWidth: 52)
      } minimal: {
        symbol(context.attributes)
      }
    }
  }

  private func symbol(_ attributes: AlarmAttributes<PhoneAlarmLook>) -> some View {
    Image(systemName: attributes.metadata?.isTimer == false ? "alarm" : "timer").foregroundStyle(attributes.tintColor)
  }

  @ViewBuilder private func left(_ state: AlarmPresentationState) -> some View {
    if case .countdown(let countdown) = state.mode, countdown.fireDate > .now {
      Text(timerInterval: .now...countdown.fireDate, countsDown: true).monospacedDigit().multilineTextAlignment(.trailing)
    }
  }
}
