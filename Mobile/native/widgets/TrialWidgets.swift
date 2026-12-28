import SwiftUI
import WidgetKit

/// The Usual Bot app's widgets, and what a Bot's timer looks like while it runs.
@main
struct TrialWidgets: WidgetBundle {
  var body: some Widget {
    GlanceWidget()
    AlarmActivity()
  }
}
