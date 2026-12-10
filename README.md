# Neebo

**Your people. Your place.** A neighbourhood app built on one idea: *I help you, you help me.*

This repository holds the Stage 1 MVP ("My neebos"). The app is built with **Expo (React Native)**, so one codebase runs on iOS, Android and the web. **Supabase** handles phone sign-in, the Postgres database (with the security rules), realtime chat, photo storage and scheduled jobs.

## What's built so far: all of Stage 1 except Pay

| Area | What works |
| --- | --- |
| **Sign-in** | Phone number + SMS code. Nigerian numbers in any common format (`0803…`, `+234…`); diaspora users type their country code. |
| **Onboarding** | Name, who you are (roles), what you do (trades, for pros), interests, where's home (approximate location + area name), joining Blocks, notification preferences. |
| **Home feed** | Asks and Gives from your Blocks, sent privately to you, or nearby (within 10 km), newest first, with "about 2 km, Yaba" distances. Filters: everything / asks / free stuff. |
| **Ask** | Item, service, recommendation, bill paid or ride. Post to everyone nearby, a Block, or one neebo privately. A service ask can name a trade (e.g. Plumbing) to reach pros nearby. |
| **Give** | Free items only (selling comes later), with a photo and description. |
| **Responding** | "I can help" / "I'd like this" opens a private in-app chat. The poster sees everyone who responded and picks one. The chat then gets a "You got neebed!" or "It's yours!" note with safety reminders. |
| **Chat** | Realtime one-to-one messages, unread markers, trust badges, a report button and a **Share my trip** button. |
| **Blocks** | Start a Block (estate, campus hall, association, squad, workplace), public or invite-only, with a 6-character invite code. Discover public Blocks in your area. Block page with its own feed and a monthly points leaderboard. Free plan limit: 5 Blocks. |
| **Block chat, polls and plans** | A group chat per Block with unread counts. Members create polls (2 to 6 options, one vote each, results live) and plans (time, place, going / maybe / can't go). Admins can remove messages. |
| **Streaks and Neebo Points** | Your streak grows each Lagos day you ask, give or help, with bonus points at 3, 7, 14, 30, 60 and 100 days and a 6pm reminder if it's about to break. Points: +20 when you're chosen to help or your give is taken, once per person per day (so two friends can't farm points). |
| **Neebo Hour** | Gives can be held for the evening drop. They appear together at 7pm Lagos time, with an alert to neighbours. Home shows how many are waiting. |
| **Pros (Serve)** | Artisans and professionals set up a pro profile: trade, business name, bio, services and prices, association, up to 6 work photos, "taking jobs" switch. **Find a pro** lists pros within 20 km, best rated first (ratings are weighted so one 5-star review doesn't beat twenty 4.8s). Message any pro directly. After choosing a pro on your ask, you can rate them once for that job. |
| **Share cards** | Branded 9:16 cards (1080 x 1920) for WhatsApp status: an ask, a give, a Block invite with its code, or your streak. Or share as a plain message. Only nearby posts can be shared; Block and private posts stay inside Neebo. |
| **Share my trip** | Before meeting someone, tell up to 5 neebos from your Blocks where you're going, who you're meeting and when you'll be back. If you don't tap "I'm back safe" in time, you and they get an alert. Add time, cancel, or tell someone outside Neebo on WhatsApp. |
| **Trust badges** | Worked out by the database from things people can't edit: Helpful neebo (5+ times chosen), Super neebo (20+), 7- and 30-day streaks, Top rated pro, Association confirmed, Neebo for 6+ months. An **ID checked** badge is ready for when an identity provider (e.g. NIN) is connected. |
| **Help and support** | Chat with the Neebo team from Me. Works even when an account is on hold, so people can appeal. |
| **Neebo team tools** | For staff only: work through reports (hide the post, put the account on hold for 7 days, or dismiss), answer support chats, and confirm pro associations. Every action is logged with who did it. |
| **Trust & safety** | Phone numbers never leave the auth system. Locations are rounded to about 1 km in the database. Safety notes in every exchange. Accounts on hold can read and talk to support, but the database refuses their posts, responses and messages. Hidden posts disappear for everyone except the author (who sees why) and staff. |
| **Me** | Streak and points, recent points, how to earn, your trust badges, stats, your pro profile, help and support, house rules, edit profile (including notification settings), sign out. |
| **Notifications** | Push alerts and an in-app **Activity** list (the bell on Home). Unread badges on the bell, the Chats tab and the app icon. Tapping an alert opens the right screen. |

### Who gets notified

| When | Who | Opens |
| --- | --- | --- |
| Someone responds to your Ask or Give | You, the poster: "Bola can help" / "Bola would like your fan" | The post, so you can choose |
| A new chat message | The other person in the chat (no banner if they already have that chat open) | The chat |
| The poster chooses you | You: "It's yours!" / "Ada is going with you" | The chat |
| An Ask sent privately | Just that neebo | The post |
| An Ask posted to a Block | The Block's other members | The post |
| A service Ask that names a trade (e.g. Plumbing) | Pros with that trade within 10 km, closest first, up to 50 | The post |
| You earn points or a streak bonus | You | Me |
| Your streak is about to break (6pm Lagos) | You | Home |
| Neebo Hour starts (7pm Lagos) with drops near you | Neighbours nearby and in the Blocks with drops | Home |
| A new poll or plan in your Block | The Block's other members | The Block chat |
| The Neebo team replies, removes your post, or changes your account status | You | Help and support |
| Your pro association is confirmed | You | Your pro page |
| Someone shares a trip with you | The neebos they picked | The trip |
| A trip runs late without a check-in | The traveller and the neebos looking out (on a high-priority Safety channel) | The trip |
| The traveller is back safe or cancels | The neebos looking out | The trip |

Turning push off in Edit profile stops pushes, but alerts still appear in Activity.

### Still to come in Stage 1

1. **Pay tab:** airtime, data, TV, electricity and internet through Paystack + VTpass, plus "Pay for them". Needs the payment accounts.

Follow-ups:

- **ID check:** connect an identity provider (for example a NIN verification API) in an Edge Function that sets `profiles.id_verified_at`. The badge then shows automatically.
- **Notifications:** email alerts (the setting is saved but nothing is sent yet), checking Expo push receipts to catch late delivery failures, muting a chat or Block, and quiet hours.
- **Share cards:** set `EXPO_PUBLIC_APP_LINK` once there's a store page or landing page, so it's printed on the cards and messages.
- **Moderation:** alert staff about new reports and support messages (they check the console for now), and more hold lengths than 7 days.

## Project layout

```
src/app/            Screens (Expo Router: every file is a route)
  (tabs)/           Home, Blocks, Post, Chats, Me
  post/[id].tsx     Post detail, respond, choose who gets it, rate a pro
  chat/[id].tsx     Realtime chat
  block/            Block page, start a Block, join with code
  talk/[id].tsx     Block chat with polls and plans (new-poll, new-plan)
  pros.tsx, pro/    Find a pro, pro page (pro-edit.tsx sets one up)
  share.tsx         Share cards for WhatsApp status
  trip/             Share my trip: start one, check in, look out for someone
  support.tsx       Help and support chat (staff use it to reply too)
  staff.tsx         Neebo team tools: reports, support inbox, associations
  compose.tsx       New Ask / Give
  activity.tsx      Notifications list
  onboarding.tsx    The under-a-minute onboarding
src/components/     Shared UI (buttons, cards, chips, post card, share card, badges)
src/lib/            Supabase client, auth, feed, location, push, notifications, Lagos time, trips, sharing
src/theme.ts        Brand colours, type and spacing from the brand guidelines
supabase/
  migrations/       Database schema, security rules, functions, notification triggers and scheduled jobs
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

### 5. Make someone Neebo team staff

Staff can only be added with the service role, never from the app. In **SQL Editor**:

```sql
insert into public.staff (user_id)
select id from auth.users where phone = '2348012345678';
```

They then see **Neebo team tools** on the Me tab.

### Scheduled jobs

If the `pg_cron` extension is available (it is on Supabase), the migrations schedule: streak reminders at 6pm Lagos, the Neebo Hour drop at 7pm Lagos, and overdue-trip alerts every 5 minutes. If you turned `pg_cron` on after running the migrations, schedule them yourself:

```sql
select cron.schedule('neebo-streak-reminders', '0 17 * * *', 'select public.send_streak_reminders()');
select cron.schedule('neebo-hour', '0 18 * * *', 'select public.announce_neebo_hour()');
select cron.schedule('neebo-overdue-trips', '*/5 * * * *', 'select public.flag_overdue_trips()');
```

### Checks

```bash
npm run typecheck
npm run lint
npm run test:unit                                  # push delivery, Lagos time, trip messages
PGHOST=localhost PGUSER=postgres npm run test:db   # needs a Postgres server; see supabase/tests/run.sh
```

The database tests run each file against a fresh database with every migration applied:

- **rls_test**: phone numbers are never exposed; locations are rounded; private Blocks stay hidden; people far away don't see nearby posts; only chat members can read or write messages; nobody can add themselves to someone else's chat; only the poster can choose who gets an item; reporters only see their own reports; the 5-Block limit holds.
- **notifications_test**: each event alerts the right people and nobody else; nobody can read or forge someone else's alerts; a phone's push token moves to whoever signs in on it.
- **streaks_points_test**: streaks count Lagos days; bonuses and points are paid once; nobody can edit their own points, streak or when a held give appears; Neebo Hour drops stay hidden until 7pm.
- **block_talk_test**: only members read or write Block chat; one vote per poll; voters can't see who voted for what; RSVPs; admins can remove messages.
- **pro_profiles_test**: pros can't confirm their own association or set their own rating; only the poster who chose a pro can rate them, once per job; find-a-pro ranking and distance; who you can start a chat with.
- **support_moderation_test**: nobody can make themselves staff or lift their own hold; staff can hide posts and put accounts on hold, and it's logged; hidden posts vanish from the feed and can't be responded to; accounts on hold can't post but can talk to support; support chats are private.
- **trips_badges_test**: only neebos from your Blocks can be picked to look out for you; the person you're meeting can't see your trip; late trips alert once; badges can't be self-awarded.

## Brand

Colours, type and tone follow *Neebo Brand Identity Guidelines v1.0*: Warm Cream canvas, Ink Navy text, Teal for the one primary action, Sage for grouped content, and Apricot kept for rewards. Fonts are Manrope (headings) and DM Sans (body).

Two notes:

- **Accessible teal.** White text on brand teal `#168C7A` measures 4.1:1, just under the 4.5:1 WCAG AA minimum for button-sized text. So filled buttons and chips use a slightly deeper teal, `#14826F` (4.7:1), and small teal text uses `#0F6B5D`. Both are noted in `src/theme.ts`.
- **Logo.** The app icon and splash use the founder-supplied raster symbol, as the guidelines allow. Before the app-store release, replace them with exports from the commissioned vector redraw.
