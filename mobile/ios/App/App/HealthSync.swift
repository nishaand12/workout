import Foundation
import HealthKit
import Security

/// Reads the athlete's daily figures from Apple Health and sends them to wourkout. It works
/// without the web page: iOS starts the app in the background when there is something new.
///
/// Nothing here logs a health figure or keeps one on the phone.
final class HealthSync {
    static let shared = HealthSync()

    enum Failure: LocalizedError {
        case notConnected, locked, refused, server(Int)

        var errorDescription: String? {
            switch self {
            case .notConnected: return "Apple Health is not connected on this phone."
            case .locked: return "Unlock your phone and try again."
            case .refused: return "This phone was disconnected. Connect Apple Health again."
            case .server: return "wourkout could not be reached. Try again in a few minutes."
            }
        }
    }

    private let store = HKHealthStore()
    private let settings = UserDefaults.standard
    private let lock = NSLock()
    private var running: Task<Void, Error>?
    private var observers: [HKObserverQuery] = []

    var available: Bool { HKHealthStore.isHealthDataAvailable() }

    private var readTypes: [HKSampleType] {
        let quantities: [HKQuantityTypeIdentifier] = [.stepCount, .restingHeartRate, .heartRateVariabilitySDNN]
        return quantities.compactMap { HKQuantityType.quantityType(forIdentifier: $0) }
            + [HKCategoryType.categoryType(forIdentifier: .sleepAnalysis)].compactMap { $0 }
            + [HKObjectType.workoutType()]
    }

    // MARK: Connecting

    /// Called each time the app starts, including when iOS starts it in the background.
    func launch() {
        // iOS keeps the keychain when an app is deleted. A fresh install starts disconnected.
        if !settings.bool(forKey: "health.installed") {
            UploadKey.delete()
            settings.set(true, forKey: "health.installed")
        }
        if connectedUser != nil { observe() }
    }

    /// Whose account this phone sends to.
    var connectedUser: Int? {
        let id = settings.integer(forKey: "health.user")
        return id > 0 ? id : nil
    }

    func authorize() async throws {
        try await store.requestAuthorization(toShare: [], read: Set(readTypes))
    }

    func start(key: String, user: Int) throws {
        stop()
        try UploadKey.save(key)
        settings.set(user, forKey: "health.user")
        observe()
    }

    func stop() {
        lock.lock()
        let watching = observers
        observers = []
        let sending = running
        running = nil
        lock.unlock()
        sending?.cancel()
        watching.forEach { store.stop($0) }
        store.disableAllBackgroundDelivery { _, _ in }
        UploadKey.delete()
        settings.removeObject(forKey: "health.user")
        settings.removeObject(forKey: "health.sent")
    }

    /// Ask iOS to wake the app when something new is recorded. It decides when, at most hourly.
    private func observe() {
        guard available else { return }
        lock.lock()
        defer { lock.unlock() }
        guard observers.isEmpty else { return }
        for type in readTypes {
            let query = HKObserverQuery(sampleType: type, predicate: nil) { [weak self] _, done, error in
                guard let self = self, error == nil else { done(); return }
                Task {
                    // iOS stops waking an app that does not answer, so it is always answered.
                    try? await self.sync(force: false)
                    done()
                }
            }
            observers.append(query)
            store.execute(query)
            store.enableBackgroundDelivery(for: type, frequency: .hourly) { _, _ in }
        }
    }

    // MARK: Sending

    /// Five kinds of data can wake the app at once. They share one send, and unforced sends are
    /// kept a few minutes apart.
    func sync(force: Bool) async throws {
        try await task(force: force)?.value
    }

    private func task(force: Bool) -> Task<Void, Error>? {
        lock.lock()
        defer { lock.unlock() }
        if let running = running { return running }
        if !force, let sent = settings.object(forKey: "health.sent") as? Date,
           abs(sent.timeIntervalSinceNow) < 300 { return nil }
        let task = Task { [self] in
            defer { lock.withLock { running = nil } }
            try await send()
        }
        running = task
        return task
    }

    private func send() async throws {
        guard let user = connectedUser, let key = UploadKey.read() else { throw Failure.notConnected }
        let now = Date()
        let last = settings.object(forKey: "health.sent") as? Date
        let body = try await collect(daysBack: daysToRead(lastSent: last, now: now), now: now)
        try Task.checkCancellation()

        guard let address = Bundle.main.object(forInfoDictionaryKey: "WourkoutUploadURL") as? String,
              let url = URL(string: address) else { throw Failure.server(0) }
        var request = URLRequest(url: url, timeoutInterval: 20)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (_, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        // Connected again, or to someone else, while this was on its way: the answer is not theirs.
        guard connectedUser == user, UploadKey.read() == key else { return }
        if status == 401 {
            stop()
            throw Failure.refused
        }
        guard status == 200 else { throw Failure.server(status) }
        settings.set(now, forKey: "health.sent")
    }

    // MARK: Reading

    private func collect(daysBack: Int, now: Date) async throws -> [String: Any] {
        let days = HealthCalendar()
        let start = days.startOfDay(now, back: daysBack)
        let perMinute = HKUnit.count().unitDivided(by: .minute())

        let steps = try await daily(.stepCount, unit: .count(), options: .cumulativeSum, from: start, to: now, days)
        let resting = try await daily(.restingHeartRate, unit: perMinute, options: .discreteAverage, from: start, to: now, days)
        let hrv = try await daily(.heartRateVariabilitySDNN, unit: .secondUnit(with: .milli), options: .discreteAverage, from: start, to: now, days)
        // The first night began the evening before the first day.
        let sleep = days.sleepMinutes(try await asleep(from: days.startOfDay(now, back: daysBack + 1), to: now))

        // A figure with no reading is sent as null, so one deleted in Apple Health goes from
        // wourkout too.
        let rows: [[String: Any]] = days.days(from: start, to: now).map { day in
            [
                "date": day,
                "steps": steps[day].map { $0 as Any } ?? NSNull(),
                "resting_hr": resting[day].map { $0 as Any } ?? NSNull(),
                "hrv_ms": hrv[day].map { $0 as Any } ?? NSNull(),
                "sleep_minutes": sleep[day].map { $0 as Any } ?? NSNull()
            ]
        }
        let workouts: [[String: Any]] = try await self.workouts(from: start, to: now).map { workout in
            [
                "source_id": workout.uuid.uuidString,
                "date": days.day(workout.startDate),
                "started": days.time(workout.startDate),
                "name": workout.workoutActivityType.wourkoutName,
                "minutes": min(10_080, Int((workout.duration / 60).rounded()))
            ]
        }
        return ["days": rows, "workouts_from": days.day(start), "workouts": workouts]
    }

    /// One figure a day. HealthKit adds up steps itself, counting a phone and a watch once.
    private func daily(_ id: HKQuantityTypeIdentifier, unit: HKUnit, options: HKStatisticsOptions,
                       from start: Date, to end: Date, _ days: HealthCalendar) async throws -> [String: Int] {
        guard let type = HKQuantityType.quantityType(forIdentifier: id) else { return [:] }
        return try await withCheckedThrowingContinuation { answer in
            let query = HKStatisticsCollectionQuery(
                quantityType: type,
                quantitySamplePredicate: HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate),
                options: options, anchorDate: start, intervalComponents: DateComponents(day: 1))
            query.initialResultsHandler = { _, found, error in
                if let error = error, !Self.isEmpty(error) {
                    answer.resume(throwing: Self.readable(error))
                    return
                }
                var out: [String: Int] = [:]
                found?.enumerateStatistics(from: start, to: end) { row, _ in
                    let quantity = options.contains(.cumulativeSum) ? row.sumQuantity() : row.averageQuantity()
                    if let value = quantity?.doubleValue(for: unit) {
                        out[days.day(row.startDate)] = Int(value.rounded())
                    }
                }
                answer.resume(returning: out)
            }
            store.execute(query)
        }
    }

    private func samples(_ type: HKSampleType, from start: Date, to end: Date) async throws -> [HKSample] {
        try await withCheckedThrowingContinuation { answer in
            let query = HKSampleQuery(
                sampleType: type,
                predicate: HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate),
                limit: HKObjectQueryNoLimit,
                sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: false)]
            ) { _, found, error in
                if let error = error, !Self.isEmpty(error) {
                    answer.resume(throwing: Self.readable(error))
                } else {
                    answer.resume(returning: found ?? [])
                }
            }
            store.execute(query)
        }
    }

    private func asleep(from start: Date, to end: Date) async throws -> [Span] {
        guard let type = HKCategoryType.categoryType(forIdentifier: .sleepAnalysis) else { return [] }
        // In bed and awake are left out.
        let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map { $0.rawValue })
        return try await samples(type, from: start, to: end)
            .compactMap { $0 as? HKCategorySample }
            .filter { asleep.contains($0.value) }
            .map { Span(start: $0.startDate, end: $0.endDate) }
    }

    private func workouts(from start: Date, to end: Date) async throws -> [HKWorkout] {
        // The server takes up to 1000. A month never comes near it.
        try await samples(HKObjectType.workoutType(), from: start, to: end).prefix(1000).compactMap { $0 as? HKWorkout }
    }

    /// "No data" is an answer, not a fault. Any other error stops the send, so a phone that is
    /// locked never looks like a phone with nothing on it.
    private static func isEmpty(_ error: Error) -> Bool {
        (error as? HKError)?.code == .errorNoData
    }

    private static func readable(_ error: Error) -> Error {
        (error as? HKError)?.code == .errorDatabaseInaccessible ? Failure.locked : error
    }
}

/// The key the server gave this phone. It can only upload, and it is readable while the phone is
/// locked (after its first unlock) because background sends happen then. It never leaves this phone.
private enum UploadKey {
    private static var item: [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "org.ceteasystems.wourkout.health", kSecAttrAccount: "upload"]
    }

    static func save(_ key: String) throws {
        delete()
        var add = item
        add[kSecValueData] = Data(key.utf8)
        add[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(add as CFDictionary, nil)
        guard status == errSecSuccess else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
    }

    static func read() -> String? {
        var query = item
        query[kSecReturnData] = true
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete() {
        SecItemDelete(item as CFDictionary)
    }
}

private extension HKWorkoutActivityType {
    var wourkoutName: String {
        switch self {
        case .running: return "Run"
        case .walking: return "Walk"
        case .hiking: return "Hike"
        case .cycling, .handCycling: return "Cycling"
        case .swimming: return "Swim"
        case .rowing: return "Rowing"
        case .elliptical: return "Elliptical"
        case .stairClimbing, .stairs, .stepTraining: return "Stairs"
        case .traditionalStrengthTraining, .functionalStrengthTraining: return "Strength training"
        case .coreTraining: return "Core training"
        case .crossTraining: return "Cross training"
        case .highIntensityIntervalTraining: return "Interval training"
        case .mixedCardio: return "Cardio"
        case .jumpRope: return "Jump rope"
        case .yoga: return "Yoga"
        case .pilates: return "Pilates"
        case .flexibility: return "Stretching"
        case .cooldown: return "Cooldown"
        case .preparationAndRecovery: return "Recovery"
        case .basketball: return "Basketball"
        case .soccer: return "Soccer"
        case .americanFootball, .australianFootball: return "Football"
        case .hockey: return "Hockey"
        case .baseball: return "Baseball"
        case .softball: return "Softball"
        case .volleyball: return "Volleyball"
        case .tennis: return "Tennis"
        case .lacrosse: return "Lacrosse"
        case .rugby: return "Rugby"
        case .golf: return "Golf"
        case .trackAndField: return "Track and field"
        case .gymnastics: return "Gymnastics"
        case .martialArts: return "Martial arts"
        case .boxing, .kickboxing: return "Boxing"
        case .wrestling: return "Wrestling"
        case .climbing: return "Climbing"
        case .skatingSports: return "Skating"
        case .crossCountrySkiing, .downhillSkiing: return "Skiing"
        case .snowboarding: return "Snowboarding"
        case .cardioDance, .socialDance: return "Dance"
        default: return "Workout"
        }
    }
}
