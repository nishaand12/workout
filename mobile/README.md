# The iPhone app

The wourkout website in a native shell ([Capacitor](https://capacitorjs.com) 9), plus the one thing a website cannot do: read Apple Health. The pages come from https://workout.ceteasystems.org, so a change to the site reaches the app with no new build. Only a change in this folder needs one.

| File in `ios/App/App` | What it does |
| --- | --- |
| `HealthSync.swift` | Reads Apple Health and sends it, in the background too |
| `HealthFigures.swift` | Adds up nights of sleep and dates. Tested by `tests/main.swift`, on Linux as well |
| `HealthPlugin.swift` | Lets the Health page in `wourkout.js` ask for the above |
| `SignInPlugin.swift` | Opens Google sign-in in the system's sign-in window |
| `Info.plist`, `App.entitlements`, `PrivacyInfo.xcprivacy` | The wording Apple shows, the Apple Health permission, and what the app declares it collects |

The server half is `app/health_data.py`.

## What it reads

Sleep, resting heart rate, heart rate variability, steps and workouts: 30 days when connecting, then the last few days each time. iOS decides when to wake the app, at most about once an hour, and not while the phone is locked and its health data is sealed. Opening the app and tapping **Update now** always sends.

The athlete ticks what their coaches see; nothing is ticked to begin with. **Disconnect and delete** erases it all. The phone's upload key can only add to that athlete's data.

## Signing in

Email and password, or Google, which opens in the system's sign-in window (`SignInPlugin.swift`) because Google refuses to work inside an app's own web page. A Google login that matches no account gets a choice: connect it to the account they already have, with that account's password, or make a new one. That matters most for Sign in with Apple, which can hide a person's address.

Sign in with Apple is **not built yet**. It needs the paid membership. The App Store generally expects it beside Google, so add it before a public release. Deleting an account must then also revoke its Apple token.

## Getting it onto phones with TestFlight

No Mac is needed: GitHub's build it (`.github/workflows/ios.yml`). Once:

1. Renew the Apple Developer membership and accept any new agreements.
2. At developer.apple.com → Identifiers, register the App ID `org.ceteasystems.wourkout` with **HealthKit** and its **background delivery** option on. To use another name, change it in `capacitor.config.json` and `ios/App/App.xcodeproj/project.pbxproj` before the first upload. It cannot be changed after.
3. Register the test iPhone under Devices. Signing the first build needs one.
4. At appstoreconnect.apple.com → Apps, add a new iOS app with that ID. The name has to be free on the App Store.
5. Users and Access → Integrations → App Store Connect API, make a team key with the **Admin** role and download it. It downloads once.
6. In this repository's Settings → Secrets and variables → Actions, add the secret `APPLE_API_KEY_P8` (the whole text of the downloaded file) and the variables `APPLE_TEAM_ID`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER_ID`.

7. In Supabase → Authentication → URL Configuration, add the redirect URL `org.ceteasystems.wourkout://signed-in`. Without it, Google sign-in ends on the website inside the sign-in window and never returns to the app.

Then, for each build: Actions → **iPhone app** → Run workflow → tick **TestFlight**. Add testers in App Store Connect → TestFlight.

## Trying it

Apple Health on a real iPhone is the only full test: background updates do not run in the Simulator.

1. Sign in with Google and with a password. Then sign in as an athlete, open **Health**, tick two things and connect.
2. Compare a few days with the Health app.
3. Check, as the coach, Manage users → **Health** shows only the two.
4. Leave the app closed overnight and see that last night's sleep arrived.
5. Disconnect and see the coach's button go.

## Working on it

```bash
npm ci && npx cap sync ios   # Node 24 or newer
npx cap open ios             # needs a Mac with Xcode 27 or newer
```
