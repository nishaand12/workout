import Foundation

// Runs on Linux too:
//   swiftc -o /tmp/figures tests/main.swift ios/App/App/HealthFigures.swift && /tmp/figures
let days = HealthCalendar(timeZone: TimeZone(identifier: "America/Toronto")!)
let format = DateFormatter()
format.locale = Locale(identifier: "en_US_POSIX")
format.timeZone = days.calendar.timeZone
format.dateFormat = "yyyy-MM-dd HH:mm"
func at(_ text: String) -> Date { format.date(from: text)! }
func span(_ a: String, _ b: String) -> Span { Span(start: at(a), end: at(b)) }
var failed = 0
func check<T: Equatable>(_ got: T, _ want: T, _ what: String) {
    if got != want { failed += 1; print("FAILED \(what): got \(got), wanted \(want)") }
}

// A night across midnight is one day, the day it ends on.
check(days.sleepMinutes([span("2026-12-28 22:00", "2026-12-28 23:30"), span("2026-12-28 23:45", "2026-12-29 06:00")]),
      ["2026-12-29": 465], "a night")
// A watch and a phone recording the same night, one inside the other, and out of order.
check(days.sleepMinutes([span("2026-12-29 01:00", "2026-12-29 02:00"), span("2026-12-29 00:00", "2026-12-29 07:00"), span("2026-12-29 06:30", "2026-12-29 07:30")]),
      ["2026-12-29": 450], "overlap")
check(days.sleepMinutes([span("2026-12-29 14:00", "2026-12-29 14:30")]), ["2026-12-29": 30], "a nap")
check(days.sleepMinutes([span("2026-12-29 14:00", "2026-12-29 14:00")]), [:], "nothing")
check(days.days(from: at("2026-12-30 00:00"), to: at("2027-01-02 09:00")),
      ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"], "over new year")
// The clocks change on 8 March and 1 November 2026: no date is skipped or repeated.
check(days.days(from: at("2026-03-07 00:00"), to: at("2026-03-10 12:00")).count, 4, "spring")
check(days.days(from: at("2026-10-31 00:00"), to: at("2026-11-03 12:00")).count, 4, "autumn")
check(days.time(at("2026-12-29 07:05")), "07:05", "time")
let now = at("2026-12-30 09:00")
check(daysToRead(lastSent: nil, now: now), 30, "first send")
check(daysToRead(lastSent: now.addingTimeInterval(-3600), now: now), 3, "an hour later")
check(daysToRead(lastSent: now.addingTimeInterval(-90 * 86_400), now: now), 30, "long gap")
check(daysToRead(lastSent: now.addingTimeInterval(3600), now: now), 30, "clock moved back")
if failed > 0 { exit(1) }
print("health figures ok")
