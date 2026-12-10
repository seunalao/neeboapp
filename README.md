# Neebo

**Your people. Your place.** A neighbourhood app built on one idea: *I help you, you help me.*

This repository holds the Stage 1 MVP ("My neebos"). The app is built with **Expo (React Native)**, so one codebase runs on iOS, Android and the web. **Supabase** handles phone sign-in, the Postgres database, realtime chat and photo storage.

## What's built so far: the core loop

| Area | What works |
| --- | --- |
| **Sign-in** | Phone number + SMS code. Nigerian numbers in any common format (`0803…`, `+234…`); diaspora users type their country code. |
| **Onboarding** | Name, who you are (roles), what you do (trades, for pros), interests, where's home (approximate location + area name), joining Blocks, notification preferences. |
| **Home feed** | Asks and Gives from your Blocks, sent privately to you, or nearby (within 10 km), newest first, with "about 2 km, Yaba" distances. Filters: everything / asks / free stuff. |
| **Ask** | Item, service, recommendation, bill paid or ride. Post to everyone nearby, a Block, or one neebo privately. |
| **Give** | Free items only (selling comes later), with a photo and description. |
| **Responding** | "I can help" / "I'd like this" opens a private in-app chat. The poster sees everyone who responded and picks one. The chat then gets a "You got neebed!" or "It's yours!" note with safety reminders. |
| **Chat** | Realtime one-to-one messages, unread markers, a report button. |
| **Blocks** | Start a Block (estate, campus hall, association, squad, workplace), public or invite-only, with a 6-character invite code and a share button. Discover public Blocks in your area. Block page with its own feed. Free plan limit: 5 Blocks. |
| **Trust & safety** | Phone numbers never leave the auth system. Locations are rounded to about 1 km in the database. Safety notes in every exchange. Reports go to the Neebo team. |
| **Me** | Profile, simple stats, house rules, edit profile (including notification settings), sign out. |
| **Notifications** | Push alerts and an in-app **Activity** list (the bell on Home). See below for who gets what. Unread badges on the bell, the Chats tab and the app icon. Tapping an alert opens the right post or chat. |

### Who gets notified

| When | Who | Opens |
| --- | --- | --- |
| Someone responds to your Ask or Give | You, the poster: "Bola can help" / "Bola would like your fan" | The post, so you can choose |
| A new chat message | The other person in the chat (no banner if they already have that chat open) | The chat |
| The poster chooses you | You: "It's yours!" / "Ada is going with you" | The chat |
| An Ask sent privately | Just that neebo | The post |
| An Ask posted to a Block | The Block's other members | The post |
| A service Ask that names a trade (e.g. Plumbing) | Pros with that trade within 10 km, closest first, up to 50 | The post |

Gives don't send alerts yet; they belong with Neebo Hour. Turning push off in Edit profile stops pushes, but alerts still appear in Activity.

### Still to come in Stage 1

Roughly in this order. Each is a separate piece of work:

1. **Pay tab:** airtime, data, TV, electricity and internet through Paystack + VTpass, plus "Pay for them".
2. **Streaks, Neebo Points and Neebo Hour** (the evening free-items drop).
3. **Block chat, polls and plans.**
4. **Simple pro profiles** for the pilot associations (Serve).
5. **Support chat** with the Neebo team, and a moderation view for reports.
6. **Share cards** for WhatsApp status.
7. **Share my trip** and trust badges (NIN check, ratings).

Notification follow-ups: email alerts (the setting is saved but nothing is sent yet), checking Expo push receipts to catch late delivery failures, muting a chat or Block, and quiet hours.

## Project layout

```
src/app/            Screens (Expo Router: every file is a route)
  (tabs)/           Home, Blocks, Post, Chats, Me
  post/[id].tsx     Post detail, respond, choose who gets it
  chat/[id].tsx     Realtime chat
  block/            Block page, start a Block, join with code
  compose.tsx       New Ask / Give
  activity.tsx      Notifications list
  onboarding.tsx    The under-a-minute onboarding
src/components/     Shared UI (buttons, cards, chips, post card)
src/lib/            Supabase client, auth, feed, location, push and notification helpers
src/theme.ts        Brand colours, type and spacing from the brand guidelines
supabase/
  migrations/       Database schema, security rules, functions and notification triggers
  functions/        Edge Functions: send-push delivers notifications via Expo
  tests/            Database behaviour tests (run with npm run test:db)
assets/brand/       The approved logo references (raster)
```

## Running it

### 1. Install

```bash
npm install
```

### 2. Set up Supabase

**Option A: a hosted project** (easiest)

1. Create a project at [supabase.com](https://supabase.com). Pick a region close to Nigeria, such as `eu-west-2` (London).
2. Apply the schema: run `npx supabase link` then `npx supabase db push`. Or open **SQL Editor** and run each file in `supabase/migrations/`, in order.
3. Turn on phone sign-in: **Authentication → Sign In / Providers → Phone**. Add an SMS provider (Twilio Verify, MessageBird, Vonage or Textlocal). For testing without sending real texts, add **test phone numbers** with fixed codes on the same page, for example `2348000000001` → `123456`.
4. Copy `.env.example` to `.env` and fill in the project URL and anon key from **Project Settings → API**.

**Option B: run Supabase locally** (needs Docker)

```bash
npx supabase start          # applies supabase/migrations and prints the URL and anon key
cp .env.example .env        # paste the local URL and anon key
```

`supabase/config.toml` sets up test numbers `0800 000 0001` to `0800 000 0003`, which all sign in with code `123456`.

### 3. Start the app

```bash
npx expo start
```

Then press `w` for the web, or scan the QR code with **Expo Go** on your phone. Everything except push notifications works in Expo Go.

### 4. Turn on push notifications (one-time setup)

The app works without this step: alerts still appear in Activity. To send real pushes to phones:

**App side**

1. Create an Expo account, then run `npx eas-cli@latest init`. This adds an EAS project ID to `app.json`, which the app needs to get a push token.
2. Android: create a Firebase project, add an Android app with package `app.neebo`, and upload its FCM V1 service-account key with `npx eas-cli@latest credentials`. See [Expo's FCM guide](https://docs.expo.dev/push-notifications/fcm-credentials/).
3. iOS: an Apple Developer account is needed. EAS creates the push key for you during the first build.
4. Make a development build and install it on your phone: `npx eas-cli@latest build --profile development --platform android` (or `ios`). Expo Go can't receive remote pushes on Android.

**Server side**

1. Pick a long random secret, for example from `openssl rand -hex 32`.
2. Deploy the function and give it the secret:
   ```bash
   npx supabase functions deploy send-push --no-verify-jwt
   npx supabase secrets set PUSH_WEBHOOK_SECRET=<your secret>
   ```
3. In **SQL Editor**, tell the database where to send notifications. Use your project ref and the same secret:
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/send-push', 'push_function_url');
   select vault.create_secret('<your secret>', 'push_webhook_secret');
   ```
   This needs the **pg_net** extension. The migration turns it on where it's available; otherwise enable it under **Database → Extensions**.

To check it's working, sign in on your phone, then have someone respond to one of your posts. In the `notifications` table, `push_status` shows `sent`, `no_device`, `push_off` or the error for each alert.

If you later turn on Expo's *enhanced push security*, also run `npx supabase secrets set EXPO_ACCESS_TOKEN=<token>`.

### Checks

```bash
npm run typecheck
npm run lint
npm run test:push                                  # push delivery logic
PGHOST=localhost PGUSER=postgres npm run test:db   # needs a Postgres server; see supabase/tests/run.sh
```

The database tests create two neighbours in Yaba and one in Lekki, then check that: phone numbers are never exposed; locations are rounded; private Blocks stay hidden; people far away don't see nearby posts; only chat members can read or write messages; nobody can add themselves to someone else's chat; only the poster can choose who gets an item; reports can't be read back; and the 5-Block limit holds. The notification tests check that each event alerts the right people and nobody else, that nobody can read or forge someone else's alerts, and that a phone's push token moves to whoever signs in on it.

## Brand

Colours, type and tone follow *Neebo Brand Identity Guidelines v1.0*: Warm Cream canvas, Ink Navy text, Teal for the one primary action, Sage for grouped content, and Apricot kept for rewards. Fonts are Manrope (headings) and DM Sans (body).

Two notes:

- **Accessible teal.** White text on brand teal `#168C7A` measures 4.1:1, just under the 4.5:1 WCAG AA minimum for button-sized text. So filled buttons and chips use a slightly deeper teal, `#14826F` (4.7:1), and small teal text uses `#0F6B5D`. Both are noted in `src/theme.ts`.
- **Logo.** The app icon and splash use the founder-supplied raster symbol, as the guidelines allow. Before the app-store release, replace them with exports from the commissioned vector redraw.
