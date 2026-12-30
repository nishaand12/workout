import Foundation

// The arithmetic behind the daily figures, kept apart from HealthKit so it can be tested anywhere.

struct Span {
    let start: Date
    let end: Date
}

struct HealthCalendar {
    let calendar: Calendar

    init(timeZone: TimeZone = .current) {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        self.calendar = calendar
    }

    /// "2026-12-30", as the server keeps dates, on this phone's clock.
    func day(_ date: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// "07:30"
    func time(_ date: Date) -> String {
        let c = calendar.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
    }

    func startOfDay(_ date: Date, back days: Int = 0) -> Date {
        let start = calendar.startOfDay(for: date)
        return calendar.date(byAdding: .day, value: -days, to: start) ?? start
    }

    /// Every date from start to end, both included.
    func days(from start: Date, to end: Date) -> [String] {
        var out: [String] = []
        var at = calendar.startOfDay(for: start)
        while at <= end, out.count < 60 {
            out.append(day(at))
            guard let next = calendar.date(byAdding: .day, value: 1, to: at) else { break }
            at = next
        }
        return out
    }

    /// A night belongs to the day it ends on, and the sleep day turns over at 6 in the evening, so
    /// falling asleep at 10 pm counts toward tomorrow and an afternoon nap toward today.
    func sleepDay(_ span: Span) -> String {
        let hour = calendar.component(.hour, from: span.end)
        let shifted = hour >= 18 ? calendar.date(byAdding: .day, value: 1, to: span.end) ?? span.end : span.end
        return day(shifted)
    }

    /// Minutes asleep for each day. A watch and a phone can both record one night, so time covered
    /// twice is counted once.
    func sleepMinutes(_ spans: [Span]) -> [String: Int] {
        var byDay: [String: [Span]] = [:]
        for span in spans where span.end > span.start {
            byDay[sleepDay(span), default: []].append(span)
        }
        return byDay.mapValues { night in
            var total: TimeInterval = 0
            var reached = Date.distantPast
            for span in night.sorted(by: { $0.start < $1.start }) {
                let from = max(span.start, reached)
                if span.end > from {
                    total += span.end.timeIntervalSince(from)
                    reached = span.end
                }
            }
            return min(1440, Int((total / 60).rounded()))
        }
    }
}

/// How many days back to read: a month the first time, and afterwards since the last send plus a
/// few days, because a watch can hand over its readings late.
func daysToRead(lastSent: Date?, now: Date) -> Int {
    guard let lastSent = lastSent, lastSent <= now else { return 30 }
    return min(30, Int(now.timeIntervalSince(lastSent) / 86_400) + 3)
}
