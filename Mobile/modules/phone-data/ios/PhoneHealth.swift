import Foundation
import HealthKit

/// Apple Health, for a Bot you let read it or log to it, in the categories and units Hermes Mobile's
/// `mobile_health_*` tools name. iOS says whether you may log a category, but never what it lets a Bot
/// read: one you left out looks as though nothing was measured.
enum PhoneHealth {
  static let store = HKHealthStore()

  struct Measure: Sendable {
    let type: HKQuantityType
    let unit: HKUnit
    let name: String
    /// Added up over a day, such as steps. Otherwise it has an average, a least and a most.
    let adds: Bool
    /// Health keeps percentages as parts of one.
    var scale = 1.0

    func value(_ quantity: HKQuantity?) -> Double? { quantity.map { $0.doubleValue(for: unit) * scale } }
    func quantity(_ value: Double) -> HKQuantity { HKQuantity(unit: unit, doubleValue: value / scale) }
  }

  private static func sum(_ id: HKQuantityTypeIdentifier, _ unit: HKUnit, _ name: String) -> Measure {
    Measure(type: HKQuantityType(id), unit: unit, name: name, adds: true)
  }
  private static func each(_ id: HKQuantityTypeIdentifier, _ unit: HKUnit, _ name: String, scale: Double = 1) -> Measure {
    Measure(type: HKQuantityType(id), unit: unit, name: name, adds: false, scale: scale)
  }

  private static let beats = HKUnit.count().unitDivided(by: .minute())
  private static let mg = HKUnit.gramUnit(with: .milli)
  static let measures: [String: Measure] = [
    "weight": each(.bodyMass, .gramUnit(with: .kilo), "kg"),
    "body_fat": each(.bodyFatPercentage, .percent(), "percent", scale: 100),
    "lean_body_mass": each(.leanBodyMass, .gramUnit(with: .kilo), "kg"),
    "body_mass_index": each(.bodyMassIndex, .count(), "kg/m2"),
    "height": each(.height, .meterUnit(with: .centi), "cm"),
    "dietary_energy": sum(.dietaryEnergyConsumed, .kilocalorie(), "kcal"),
    "protein": sum(.dietaryProtein, .gram(), "g"),
    "carbohydrates": sum(.dietaryCarbohydrates, .gram(), "g"),
    "fat": sum(.dietaryFatTotal, .gram(), "g"),
    "sugar": sum(.dietarySugar, .gram(), "g"),
    "fiber": sum(.dietaryFiber, .gram(), "g"),
    "sodium": sum(.dietarySodium, mg, "mg"),
    "caffeine": sum(.dietaryCaffeine, mg, "mg"),
    "water": sum(.dietaryWater, .literUnit(with: .milli), "mL"),
    "steps": sum(.stepCount, .count(), "steps"),
    "walking_running_distance": sum(.distanceWalkingRunning, .meterUnit(with: .kilo), "km"),
    "cycling_distance": sum(.distanceCycling, .meterUnit(with: .kilo), "km"),
    "flights_climbed": sum(.flightsClimbed, .count(), "flights"),
    "active_energy": sum(.activeEnergyBurned, .kilocalorie(), "kcal"),
    "resting_energy": sum(.basalEnergyBurned, .kilocalorie(), "kcal"),
    "exercise_minutes": sum(.appleExerciseTime, .minute(), "min"),
    "stand_minutes": sum(.appleStandTime, .minute(), "min"),
    "heart_rate": each(.heartRate, beats, "bpm"),
    "resting_heart_rate": each(.restingHeartRate, beats, "bpm"),
    "walking_heart_rate": each(.walkingHeartRateAverage, beats, "bpm"),
    "heart_rate_variability": each(.heartRateVariabilitySDNN, .secondUnit(with: .milli), "ms"),
    "vo2_max": each(.vo2Max, HKUnit(from: "ml/kg*min"), "mL/kg/min"),
    "respiratory_rate": each(.respiratoryRate, beats, "breaths/min"),
    "blood_oxygen": each(.oxygenSaturation, .percent(), "percent", scale: 100),
    "blood_glucose": each(.bloodGlucose, HKUnit(from: "mg/dL"), "mg/dL"),
    "wrist_temperature": each(.appleSleepingWristTemperature, .degreeCelsius(), "degC"),
  ]
  private static let pressures = [
    "systolic": each(.bloodPressureSystolic, .millimeterOfMercury(), "mmHg"),
    "diastolic": each(.bloodPressureDiastolic, .millimeterOfMercury(), "mmHg"),
  ]
  private static let sleep = HKCategoryType(.sleepAnalysis)
  private static let mindful = HKCategoryType(.mindfulSession)
  static let readable = measures.keys.sorted() + ["blood_pressure", "sleep", "mindful_minutes", "workouts"]
  private static let logged = [
    "weight", "body_fat", "dietary_energy", "protein", "carbohydrates", "fat", "sugar", "fiber", "sodium", "caffeine", "water", "mindful_minutes",
  ]

  private static func sampleType(_ metric: String) -> HKSampleType? { metric == "mindful_minutes" ? mindful : measures[metric]?.type }

  // MARK: What iOS allows

  static func permission(logging: Bool) async -> String {
    guard HKHealthStore.isHealthDataAvailable() else { return "denied" }
    guard logging else {
      let asked = try? await store.statusForAuthorizationRequest(toShare: [], read: readTypes)
      return asked == .unnecessary ? "allowed" : "notAsked"
    }
    if !loggable().isEmpty { return "allowed" }
    return logged.compactMap(sampleType).contains { store.authorizationStatus(for: $0) == .notDetermined } ? "notAsked" : "denied"
  }

  static func ask(logging: Bool) async -> String {
    guard HKHealthStore.isHealthDataAvailable() else { return "denied" }
    try? await store.requestAuthorization(toShare: logging ? Set(logged.compactMap(sampleType)) : [], read: logging ? [] : readTypes)
    return await permission(logging: logging)
  }

  /// The categories you let the app log.
  static func loggable() -> [String] {
    guard HKHealthStore.isHealthDataAvailable() else { return [] }
    return logged.filter { sampleType($0).map(store.authorizationStatus(for:)) == .sharingAuthorized }
  }

  private static var readTypes: Set<HKObjectType> {
    Set((Array(measures.values) + Array(pressures.values)).map { $0.type as HKObjectType } + [sleep, mindful, HKWorkoutType.workoutType()])
  }

  // MARK: Reading

  static func summary(_ arguments: [String: JSONValue]) async -> PhoneResult {
    guard let start = arguments["start"]?.stringValue.flatMap(PhoneTime.date),
      let end = arguments["end"]?.stringValue.flatMap(PhoneTime.date), end > start
    else { return .failed("start and end are ISO 8601 dates and times with a time zone, end after start.") }
    let days = end.timeIntervalSince(start) / 86400
    guard days <= 732 else { return .failed("Ask for two years or less.") }
    let interval = arguments["interval"]?.stringValue ?? (days <= 92 ? "day" : "week")
    guard let step = Step(rawValue: interval) else { return .failed("interval is hour, day, week or month.") }
    guard days <= step.mostDays else { return .failed("A range this long needs a longer interval than \(interval).") }
    let asked = arguments["metrics"]?.phoneItems?.compactMap(\.stringValue) ?? readable
    let range = Range(start: start, end: end, step: step)
    do {
      let found = try await withThrowingTaskGroup(of: (String, JSONValue).self) { group in
        for metric in Set(asked) where readable.contains(metric) { group.addTask { (metric, try await read(metric, in: range)) } }
        return try await group.reduce(into: [String: JSONValue]()) { $0[$1.0] = $1.1 }
      }
      var data: [String: JSONValue] = [
        "start": .string(PhoneTime.string(start)), "end": .string(PhoneTime.string(end)), "interval": .string(interval),
        "time_zone": .string(TimeZone.current.identifier),
        "buckets": .array(range.buckets.map { ["start": .string(PhoneTime.string($0.start)), "end": .string(PhoneTime.string($0.end))] }),
        "metrics": .object(found.filter { !["sleep", "mindful_minutes", "workouts"].contains($0.key) }),
      ]
      data["sleep"] = found["sleep"]
      data["mindfulness"] = found["mindful_minutes"]
      data["workouts"] = found["workouts"]
      return .succeeded(.object(data))
    } catch let error as HKError where error.code == .errorDatabaseInaccessible {
      return .unavailable("Health can't be read while the iPhone is locked. Ask the user to unlock it, then try again.")
    } catch {
      return .failed("Health didn't answer: \(error.localizedDescription)")
    }
  }

  enum Step: String {
    case hour, day, week, month

    var mostDays: Double { self == .hour ? 4 : self == .day ? 92 : 732 }
    func components(_ count: Int = 1) -> DateComponents {
      switch self {
      case .hour: DateComponents(hour: count)
      case .day: DateComponents(day: count)
      case .week: DateComponents(day: 7 * count)
      case .month: DateComponents(month: count)
      }
    }
  }

  private struct Range: Sendable {
    let start: Date
    let end: Date
    let step: Step
    /// Whole hours or days, the first with `start` in it.
    let buckets: [DateInterval]

    init(start: Date, end: Date, step: Step) {
      self.start = start
      self.end = end
      self.step = step
      let calendar = Calendar.current
      let first = step == .hour ? calendar.dateInterval(of: .hour, for: start)!.start : calendar.startOfDay(for: start)
      var buckets: [DateInterval] = []
      var from = first
      // From the first each time: a month after January 31 is the end of February, and two are March 31.
      while from < end {
        let next = calendar.date(byAdding: step.components(buckets.count + 1), to: first)!
        buckets.append(DateInterval(start: from, end: next))
        from = next
      }
      self.buckets = buckets
    }

    var samples: NSPredicate { HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate) }
    var touching: NSPredicate { HKQuery.predicateForSamples(withStart: start, end: end) }
  }

  private static func read(_ metric: String, in range: Range) async throws -> JSONValue {
    switch metric {
    case "sleep": return try await nights(in: range)
    case "mindful_minutes": return try await sessions(in: range)
    case "workouts": return try await workouts(in: range)
    case "blood_pressure":
      let both = try await [read(pressures["systolic"]!, in: range), read(pressures["diastolic"]!, in: range)]
      return both.allSatisfy { $0 == .null } ? .null : ["systolic": both[0], "diastolic": both[1]]
    default: return try await measures[metric].asyncMap { try await read($0, in: range) } ?? .null
    }
  }

  private static func read(_ measure: Measure, in range: Range) async throws -> JSONValue {
    let samples = HKSamplePredicate.quantitySample(type: measure.type, predicate: range.samples)
    let options: HKStatisticsOptions = measure.adds ? .cumulativeSum : [.discreteAverage, .discreteMin, .discreteMax, .mostRecent]
    guard let whole = try await nothing({ try await HKStatisticsQueryDescriptor(predicate: samples, options: options).result(for: store) }) else { return .null }
    let parts = try await HKStatisticsCollectionQueryDescriptor(
      predicate: samples, options: options, anchorDate: range.buckets[0].start, intervalComponents: range.step.components()
    ).result(for: store)
    let series = range.buckets.map { bucket -> JSONValue in
      let part = parts.statistics(for: bucket.start)
      return number(measure.value(measure.adds ? part?.sumQuantity() : part?.averageQuantity()))
    }
    if measure.adds {
      guard let total = measure.value(whole.sumQuantity()) else { return .null }
      return ["unit": .string(measure.name), "total": number(total), "series": .array(series)]
    }
    guard let average = measure.value(whole.averageQuantity()) else { return .null }
    var value: [String: JSONValue] = [
      "unit": .string(measure.name), "average": number(average), "minimum": number(measure.value(whole.minimumQuantity())),
      "maximum": number(measure.value(whole.maximumQuantity())), "series": .array(series),
    ]
    if let latest = measure.value(whole.mostRecentQuantity()), let date = whole.mostRecentQuantityDateInterval()?.end {
      value["latest"] = ["value": number(latest), "date": .string(PhoneTime.string(date))]
    }
    return .object(value)
  }

  /// Health says "no data" as an error, for one of its queries and not the other.
  private static func nothing<T>(_ query: () async throws -> T?) async throws -> T? {
    do { return try await query() } catch let error as HKError where error.code == .errorNoData { return nil }
  }

  private static func number(_ value: Double?) -> JSONValue { value.map { .number(($0 * 100).rounded() / 100) } ?? .null }

  // MARK: Sleep

  private static let stages: [(name: String, values: Set<HKCategoryValueSleepAnalysis>)] = [
    ("asleep", HKCategoryValueSleepAnalysis.allAsleepValues), ("in_bed", [.inBed]), ("awake", [.awake]), ("core", [.asleepCore]),
    ("deep", [.asleepDeep]), ("rem", [.asleepREM]),
  ]

  /// Hours of each stage, in all and by the night, which counts to the day you woke up on. A phone and
  /// a watch measure the same night, so what overlaps counts once.
  private static func nights(in range: Range) async throws -> JSONValue {
    let samples = try await HKSampleQueryDescriptor(
      predicates: [.categorySample(type: sleep, predicate: range.touching)], sortDescriptors: [SortDescriptor(\.startDate)]
    ).result(for: store)
    guard !samples.isEmpty else { return .null }
    let calendar = Calendar.current
    let nights = Dictionary(grouping: samples) { calendar.startOfDay(for: $0.startDate.addingTimeInterval(12 * 3600)) }.sorted { $0.key > $1.key }
    var data = hours(samples)
    data["unit"] = "h"
    data["nights"] = .array(
      nights.prefix(92).map { day, samples in
        var night = hours(samples)
        night["date"] = .string(PhoneTime.day(calendar.dateComponents([.year, .month, .day], from: day)) ?? "")
        night["start"] = .string(PhoneTime.string(samples[0].startDate))
        night["end"] = .string(PhoneTime.string(samples.map(\.endDate).max()!))
        return .object(night)
      })
    data["nights_measured"] = .number(Double(nights.count))
    return .object(data)
  }

  private static func hours(_ samples: [HKCategorySample]) -> [String: JSONValue] {
    var hours: [String: JSONValue] = [:]
    for (name, values) in stages {
      let these = samples.filter { HKCategoryValueSleepAnalysis(rawValue: $0.value).map(values.contains) == true }
      hours[name] = these.isEmpty ? .null : number(covered(these) / 3600)
    }
    return hours
  }

  /// The time the samples cover together, in seconds. They come by their start.
  private static func covered(_ samples: [HKSample]) -> TimeInterval {
    var total: TimeInterval = 0
    var until = Date.distantPast
    for sample in samples where sample.endDate > until {
      total += sample.endDate.timeIntervalSince(max(sample.startDate, until))
      until = sample.endDate
    }
    return total
  }

  private static func sessions(in range: Range) async throws -> JSONValue {
    let samples = try await HKSampleQueryDescriptor(
      predicates: [.categorySample(type: mindful, predicate: range.samples)], sortDescriptors: [SortDescriptor(\.startDate)]
    ).result(for: store)
    guard !samples.isEmpty else { return .null }
    let minutes = { (samples: [HKCategorySample]) in samples.reduce(0) { $0 + $1.endDate.timeIntervalSince($1.startDate) } / 60 }
    return [
      "sessions": .number(Double(samples.count)), "total_minutes": number(minutes(samples)),
      "series": .array(range.buckets.map { bucket in number(minutes(samples.filter { $0.startDate >= bucket.start && $0.startDate < bucket.end })) }),
    ]
  }

  // MARK: Workouts

  private static func workouts(in range: Range) async throws -> JSONValue {
    let found = try await HKSampleQueryDescriptor(
      predicates: [.workout(range.samples)], sortDescriptors: [SortDescriptor(\.startDate, order: .reverse)], limit: 60
    ).result(for: store)
    return found.isEmpty ? .null : .array(found.map(workout))
  }

  private static func workout(_ workout: HKWorkout) -> JSONValue {
    var value: [String: JSONValue] = [
      "activity_type": .string(name(workout.workoutActivityType)), "start": .string(PhoneTime.string(workout.startDate)),
      "end": .string(PhoneTime.string(workout.endDate)), "duration_minutes": number(workout.duration / 60),
      "source": .string(workout.sourceRevision.source.name),
    ]
    var statistics: [String: JSONValue] = [:]
    for (metric, measure) in measures {
      guard let part = workout.statistics(for: measure.type) else { continue }
      if measure.adds {
        statistics[metric] = ["unit": .string(measure.name), "total": number(measure.value(part.sumQuantity()))]
      } else {
        statistics[metric] = [
          "unit": .string(measure.name), "average": number(measure.value(part.averageQuantity())),
          "maximum": number(measure.value(part.maximumQuantity())),
        ]
      }
    }
    if !statistics.isEmpty { value["statistics"] = .object(statistics) }
    if let climbed = workout.metadata?[HKMetadataKeyElevationAscended] as? HKQuantity { value["elevation_gain_m"] = number(climbed.doubleValue(for: .meter())) }
    if let indoor = workout.metadata?[HKMetadataKeyIndoorWorkout] as? Bool { value["indoor"] = .bool(indoor) }
    return .object(value)
  }

  /// iOS has no names for them.
  private static func name(_ type: HKWorkoutActivityType) -> String {
    switch type {
    case .walking: "walking"
    case .running: "running"
    case .cycling: "cycling"
    case .hiking: "hiking"
    case .swimming: "swimming"
    case .traditionalStrengthTraining: "strength_training"
    case .functionalStrengthTraining: "functional_strength_training"
    case .highIntensityIntervalTraining: "high_intensity_interval_training"
    case .coreTraining: "core_training"
    case .crossTraining: "cross_training"
    case .mixedCardio: "mixed_cardio"
    case .elliptical: "elliptical"
    case .rowing: "rowing"
    case .stairClimbing: "stair_climbing"
    case .stairs: "stairs"
    case .stepTraining: "step_training"
    case .jumpRope: "jump_rope"
    case .yoga: "yoga"
    case .pilates: "pilates"
    case .barre: "barre"
    case .flexibility: "flexibility"
    case .cooldown: "cooldown"
    case .mindAndBody: "mind_and_body"
    case .cardioDance, .socialDance: "dance"
    case .taiChi: "tai_chi"
    case .boxing: "boxing"
    case .kickboxing: "kickboxing"
    case .martialArts: "martial_arts"
    case .wrestling: "wrestling"
    case .climbing: "climbing"
    case .soccer: "soccer"
    case .basketball: "basketball"
    case .volleyball: "volleyball"
    case .tennis: "tennis"
    case .tableTennis: "table_tennis"
    case .badminton: "badminton"
    case .squash: "squash"
    case .pickleball: "pickleball"
    case .golf: "golf"
    case .americanFootball: "american_football"
    case .baseball: "baseball"
    case .rugby: "rugby"
    case .hockey: "hockey"
    case .handball: "handball"
    case .downhillSkiing: "downhill_skiing"
    case .crossCountrySkiing: "cross_country_skiing"
    case .snowboarding: "snowboarding"
    case .skatingSports: "skating"
    case .surfingSports: "surfing"
    case .paddleSports: "paddling"
    case .sailing: "sailing"
    case .waterFitness: "water_fitness"
    case .equestrianSports: "horse_riding"
    case .fitnessGaming: "fitness_gaming"
    case .swimBikeRun: "multisport"
    default: "other"
    }
  }

  // MARK: Logging

  static func log(_ arguments: [String: JSONValue]) async -> PhoneResult {
    let entries = (arguments["entries"]?.phoneItems ?? []).compactMap { entry -> (String, Double)? in
      guard let metric = entry["metric"]?.stringValue, let value = entry["value"]?.phoneNumber else { return nil }
      return (metric, value)
    }
    guard !entries.isEmpty, entries.count == arguments["entries"]?.phoneItems?.count, entries.allSatisfy({ $0.1 > 0 }) else {
      return .failed("Each entry needs a metric and a value over zero.")
    }
    let given = arguments["date"]?.stringValue
    guard let date = given.map(PhoneTime.date) ?? .now else { return .failed("date is an ISO 8601 date and time with a time zone.") }
    guard date <= .now.addingTimeInterval(60), date >= .now.addingTimeInterval(-366 * 86400) else {
      return .failed("date is in the past, at most a year ago.")
    }
    let allowed = Set(loggable())
    guard entries.allSatisfy({ allowed.contains($0.0) }) else { return .unavailable(PhoneWords.notShared) }
    var about: [String: Any] = [HKMetadataKeyWasUserEntered: true]
    if let food = arguments["food"]?.stringValue, !food.isEmpty { about[HKMetadataKeyFoodType] = food }
    let samples = entries.map { metric, value -> HKSample in
      guard let measure = measures[metric] else {
        return HKCategorySample(
          type: mindful, value: HKCategoryValue.notApplicable.rawValue, start: date.addingTimeInterval(-value * 60), end: date, metadata: [HKMetadataKeyWasUserEntered: true])
      }
      return HKQuantitySample(type: measure.type, quantity: measure.quantity(value), start: date, end: date, metadata: about)
    }
    do {
      try await store.save(samples)
    } catch let error as HKError where error.code == .errorDatabaseInaccessible {
      return .unavailable("Health can't be changed while the iPhone is locked. Ask the user to unlock it, then try again.")
    } catch {
      return .failed("Health didn't save it: \(error.localizedDescription)")
    }
    return .succeeded([
      "date": .string(PhoneTime.string(date)),
      "logged": .array(entries.map { ["metric": .string($0.0), "value": .number($0.1), "unit": .string(measures[$0.0]?.name ?? "min")] }),
    ])
  }
}

extension Optional {
  fileprivate func asyncMap<T>(_ work: (Wrapped) async throws -> T) async rethrows -> T? {
    guard let self else { return nil }
    return try await work(self)
  }
}
