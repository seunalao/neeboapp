# Test builds: Neebo on your phone and your testers' phones

This gets a test version of Neebo onto real phones before launch:

- **iPhone:** through **TestFlight**, Apple's beta-testing app. You can invite friends and family with one public link.
- **Android:** through an **install link** you can send on WhatsApp. No Play Store account is needed yet.

The test version runs on its own backend, with **Paystack and VTpass in test mode**, so nobody can spend real money while testing.

Plan for about a day of setup, mostly waiting on Apple. Do the steps in order.

---

## What you need

| | Cost | Notes |
| --- | --- | --- |
| A computer (Mac or Windows) with [Node.js](https://nodejs.org) LTS | Free | Builds run in Expo's cloud, so you don't need Xcode or Android Studio. |
| [Expo account](https://expo.dev/signup) | Free plan is enough | The free plan includes a monthly allowance of cloud builds. Builds can queue for a while at busy times. |
| [Apple Developer Program](https://developer.apple.com/programs/enroll/) | US$99 a year | Needed for TestFlight. Enrolling as an **individual** is quickest (often within a day). As an **organisation** your company name shows as the seller, but you need a D-U-N-S number, which can take a week or two. If you plan to launch under a company, start the organisation enrolment now. |
| [Supabase project](https://supabase.com) | Free plan is enough for testing | |
| SMS provider for sign-in codes, e.g. [Twilio](https://www.twilio.com) | Pay per text | Optional at first: see "Signing in without SMS" below. |
| Paystack and VTpass accounts | Free in test mode | Only needed to try Pay. |

---

## 1. The backend (Supabase)

Follow **README → Running it → 2. Set up Supabase, Option A**. In short:

1. Create the project. Pick region `eu-west-2` (London), the closest to Nigeria.
2. On your computer, in this project's folder:
   ```bash
   npm install
   npx supabase login
   npx supabase link          # pick the project you just created
   npx supabase db push --remote   # creates all the tables and security rules
   ```
3. Make yourself Neebo team staff after you first sign in (README step 5). This lets you see reports and answer testers in the support chat.

### Signing in without SMS

Neebo signs people in with a code sent by text. Until an SMS provider is set up, use **test phone numbers**:

- Go to **Authentication → Sign In / Providers → Phone**, turn Phone on, and add test numbers with fixed codes, for example `2348000000001=123456`.
- Each tester can be given their own test number and code. No text is sent: they type the number, then the code.

For testers to sign in with their own numbers, add an SMS provider on the same page (Twilio Verify is the simplest). Texts to Nigerian numbers can be held up by DND rules and sender-ID registration. Send a few test texts before inviting people, and keep test numbers as a backup.

### Pay in test mode

To try Pay, follow **README → 6. Turn on Pay** with the **test** keys:

- Use Paystack's `sk_test_...` key and VTpass's sandbox keys. Leave `VTPASS_BASE_URL` unset, so the sandbox is used.
- Add `exp://` to `PAY_RETURN_URLS` only if you also test in Expo Go. Test builds use `neebo://`, which is the default.

At checkout, testers use [Paystack's test cards](https://paystack.com/docs/payments/test-payments/). VTpass's sandbox returns made-up tokens.

### Push notifications

Follow **README → 4. Turn on push notifications**, "Server side". The "App side" is covered by the build steps below:

- **iPhone:** EAS sets up the push key during the first build.
- **Android:** you need the Firebase key from README step 4.

---

## 2. Connect the app to Expo

Install the Expo command-line tool once (if the download keeps dropping, run `npm config set fetch-retries 5` first):

```bash
npm install -g eas-cli
```

```bash
eas login
eas init      # links the app to your Expo account and adds its project ID to app.json
```

Commit the change to `app.json` so later builds use the same project.

Give the builds your Supabase details from **Supabase → Project Settings → API**. These two values are safe to put in the app.

```bash
for ENV in preview production; do
  eas env:create --environment $ENV --name EXPO_PUBLIC_SUPABASE_URL      --value https://<project-ref>.supabase.co --visibility plaintext
  eas env:create --environment $ENV --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <anon key>                         --visibility plaintext
done
```

(On Windows PowerShell, run the two commands once with `preview` and once with `production` instead of the loop.)

---

## 3. iPhone: TestFlight

### First build

```bash
eas build --platform ios --profile production --auto-submit
```

- It asks you to sign in to your Apple account. Say **yes** when it offers to create certificates, the provisioning profile and the push key.
- If it says the bundle identifier `app.neebo` is taken, change `ios.bundleIdentifier` in `app.json` to something unique you own, for example `ng.neebo.app`. Then run the command again.
- The build takes about 15 to 30 minutes in the cloud.
- `--auto-submit` then uploads it to **App Store Connect**, where Apple processes it for another 10 to 30 minutes. You'll get an email when it's ready.

This "production" build is only for TestFlight. Nothing goes to the App Store until you submit it for review yourself.

### You, and up to 100 people you trust: internal testing

1. Install **TestFlight** from the App Store on your iPhone.
2. In [App Store Connect](https://appstoreconnect.apple.com), go to **Apps → Neebo → TestFlight → Internal Testing**. Create a group and add yourself by your Apple ID email.
3. Open the invite email on your iPhone, then install Neebo from TestFlight.

Internal testers must also be added as users of your App Store Connect account (**Users and Access**). That suits a co-founder or a close helper.

### Friends and family: external testing with a public link

1. Go to **TestFlight → External Testing**. Create a group (for example "Friends and family") and add the build.
2. Fill in the **Test Information**:
   - **What to test:** for example "Post an ask or a give, join a Block, try Pay (test mode, no real money)".
   - **Feedback email.**
   - **Sign-in information** for Apple's reviewer: give one of your test phone numbers and its code (e.g. `08000000001`, code `123456`). Note that the code is typed on the next screen.
3. Submit it for **Beta App Review**. The first build usually takes about a day; later builds are often approved straight away.
4. Turn on **Public Link** and send it on WhatsApp. Testers install TestFlight, tap the link, and get Neebo. Up to 10,000 people can join.

Each TestFlight build works for 90 days, so make a fresh build before then.

---

## 4. Android: an install link

```bash
eas build --platform android --profile preview
```

When it finishes (about 15 minutes), EAS gives you a link and a QR code to the app file (APK).

- Send the link on WhatsApp. Testers open it on their phone, tap **Install**, and allow "install unknown apps" for their browser when Android asks.
- Push notifications on Android need the Firebase key from README step 4, uploaded before you build.

Many testers in Nigeria will be on Android, so it's worth doing this alongside TestFlight.

Later, for the launch, build with `--profile production`. That makes the Play Store format and uses the Play Console's own testing tracks.

---

## 5. Sending testers a new version

Fix things, commit, and run the same build command again. Build numbers go up automatically.

- **iPhone:** testers get the new build in TestFlight. Later builds usually skip review.
- **Android:** send the new link. The new version installs over the old one, and testers keep their account and data.

---

## 6. Before you invite people

- [ ] Sign in, finish onboarding, post an ask and a give, and join a Block yourself.
- [ ] Make yourself staff, and check that Me shows **Neebo team tools**.
- [ ] With two phones (or a friend), respond to a post and choose someone. Check that the chat and push alerts work.
- [ ] Try a test payment in Pay. You should get a receipt and an alert.
- [ ] Tell testers how to send feedback. In the app, **Me → Help and support** comes straight to you in Neebo team tools. Or create a WhatsApp group.
- [ ] Remind testers that it's a test: data may be wiped before launch, and Pay uses test cards only.

## Before the real launch (early next year)

- A **separate** Supabase project for real users, so test data doesn't carry over.
- Live Paystack and VTpass keys, with `VTPASS_BASE_URL=https://vtpass.com/api`.
- A real SMS provider set up for Nigerian numbers.
- App Store and Play Store listings: screenshots, description, privacy policy link, and the data-safety answers.
