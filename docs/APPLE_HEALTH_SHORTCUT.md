# Apple Health → Nhịp: the morning Shortcut

How last night's data gets from your Helio Strap into Nhịp with one tap, or none.

```
Helio Strap ──Bluetooth──▶ Zepp app ──▶ Apple Health ──Shortcut──▶ Nhịp
                                                         #hrv=58&rhr=54&sleep=26640
```

The numbers travel after the `#` in the link. Browsers never send that part to a server, so your data goes from the Health app to the Nhịp page on your phone and nowhere else.

A web page can't read Apple Health or the strap by itself (iOS doesn't allow it), so the Shortcut is the bridge.

Written against iOS 18/26 Shortcuts. Older versions name a few things differently; those are noted in brackets.

---

## 1. One-time checks (2 min)

1. **Health → Sharing → Apps → Zepp:** turn on **Heart Rate Variability**, **Resting Heart Rate** and **Sleep**.
2. **Health → Browse → Heart → Heart Rate Variability → Show All Data:** confirm there are entries from **Zepp** for last night. If there are none, open Zepp so it syncs with the strap. If there are still none, update the strap in Zepp (HRV sharing needs Helio Strap firmware 3.3.10.3 or later).
3. Open **https://www.duychinhdinh.com/nhip** once in Safari (your website; the app also answers at chinh-recovery.vercel.app, but use one address so your data stays in one place). The old /chinh-recovery address redirects to /nhip, so old links still work, but point your Shortcuts at /nhip. Use Safari for Nhịp, not a home-screen icon: iOS keeps separate storage for each, and the Shortcut opens Safari.

## 2. Build the Shortcut (5 min)

Shortcuts → **+** → name it **Health Sync**.

**Two habits that avoid most errors:**

- Before adding an action, **tap the action it should go under**. Each new action then lands in the right place and picks up the previous result automatically.
- On every **Find Health Samples**, add the filter **Source is Zepp**. Other apps (the iPhone itself, Bevel, a watch) also write to Health; without this filter their numbers get mixed in. Sleep in particular comes out doubled.

### HRV: average of the last 24 h

1. **Find Health Samples**
   - **Type** is **Heart Rate Variability**
   - **Add Filter** → **Start Date** is in the last **1 day**
   - **Add Filter** → **Source** is **Zepp**
   - If a **Value is anything** filter appears, remove it with **⊖**.
2. **Get Details of Health Samples** → tap **Detail** → **Value**. It should read *Get Value from Health Samples*.
3. **Calculate Statistics** → **Average**
4. **Round Number** → **Integer** *(older iOS: Ones Place)*
5. **Set Variable** → tap **Variable Name** → `HRV`

### Resting heart rate: latest reading

6. **Find Health Samples**
   - **Type** is **Resting Heart Rate**
   - **Start Date** is in the last **1 day**
   - **Source** is **Zepp**
   - **Sort by** Start Date, **Order** Latest First, **Limit** on, **1**
7. **Get Details of Health Samples** → **Value**
8. **Set Variable** → `RHR`

### Sleep: total time asleep last night

9. **Find Health Samples**
   - **Type** is **Sleep** *(older iOS: Sleep Analysis; not "Sleep Changes")*
   - **Start Date** is in the last **1 day**
   - **Source** is **Zepp**
   - **Add Filter** → **Value** is not **In Bed**
   - **Add Filter** → **Value** is not **Awake**
   - Check it says **where All of the following are true**.
   - The two Value filters aren't there by default: add them yourself. Without them, time lying awake in bed is counted as sleep.
10. **Get Details of Health Samples** → **Duration**
11. **Calculate Statistics** → **Sum**. It may read *Calculate the Sum of Duration*; that's correct.
12. **Set Variable** → `Sleep`

### Send it to Nhịp

13. **Text**: type the link and insert the variables where shown (tap **Select Variable** above the keyboard, then tap the matching **Set Variable** action). No spaces or line breaks:
    ```
    https://www.duychinhdinh.com/nhip#hrv=[HRV]&rhr=[RHR]&sleep=[Sleep]
    ```
14. **Open URLs**

Tap ▶︎ once. iOS asks for Health permission: allow all three types.

**Test as you go:** add **Show Result** at the bottom after each part and tap ▶︎. Expect HRV as a whole number (e.g. `78`), resting HR around 40–70, and sleep as seconds (e.g. `25859` = 7 h 11 min). Delete Show Result when you're done.

## 2b. Upgrade to v2 (10 min, recommended)

v2 makes the numbers more trustworthy: overnight-only HRV, and bed and wake times for your body clock and sleep need. Every part is optional, and old links keep working.

**HRV: overnight only, with a reading count.** Nhịp marks a day "high confidence" only when HRV is overnight with 2+ readings.
1. In the HRV **Find Health Samples** (step 1), change the date filter to **Start Date is after** → *Start of Today*. Add **Date** → Current Date → **Adjust Date** → *Get Start of Day*, then press-and-hold the filter date → Select Variable.
2. Under the HRV **Get Details** (step 2), add **Count** → *Items*, then **Set Variable** `HRVn`.

**Sleep: the main night only, plus bed and wake times.**
3. In the sleep **Find Health Samples** (step 9), change the date filter to **Start Date is after** *yesterday 18:00*: **Date** → **Adjust Date** *Get Start of Day* → **Adjust Date** *Subtract 6 hours*. This keeps afternoon naps out.
4. **Bed time:** duplicate that Find, then set **Sort by Start Date**, **Oldest First**, **Limit 1**. Add **Get Details** → *Start Date* → **Format Date** (Custom `HH:mm`) → **Set Variable** `Bed`.
5. **Wake time:** duplicate it again, then set **Sort by End Date**, **Latest First**, **Limit 1**. Add **Get Details** → *End Date* → **Format Date** (`HH:mm`) → **Set Variable** `Wake`.

**New link** (step 13):
```
https://www.duychinhdinh.com/nhip#hrv=[HRV]&hrvn=[HRVn]&hw=o&rhr=[RHR]&sleep=[Sleep]&bed=[Bed]&wake=[Wake]
```

Test it without the Shortcut:
`https://www.duychinhdinh.com/nhip#hrv=58&hrvn=3&hw=o&rhr=54&sleep=7.4&bed=23:05&wake=07:01`

## 2c. More from your strap (M7, optional, 15 min)

These add training load from your heart rate, steps and active energy, overnight blood oxygen, and sleep stages. Every part is optional: add only the lines you want, and Nhịp ignores anything missing.

**One-time check first: how often the strap records heart rate during exercise.**
1. After a workout with the strap on, open **Health → Browse → Heart → Heart Rate → Show All Data**.
2. Look at the times of the Zepp entries during the workout. If they're about a minute apart, you're done. If they're 30 s apart, add `&hri=30` to the link; if 5 minutes, `&hri=300`.

**Turn on sharing:** **Health → Sharing → Apps → Zepp**: **Heart Rate**, **Steps**, **Active Energy**, **Blood Oxygen**.

**"Yesterday" filter.** Several Finds below use it: **Start Date is in the last 1 day** isn't quite right, so build it once:
**Date** → Current Date → **Adjust Date** *Get Start of Day* → **Set Variable** `Today0`. Then **Adjust Date** `Today0` *Subtract 1 day* → **Set Variable** `Yday0`.
Each "yesterday" Find uses **Start Date is after** `Yday0` **and Start Date is before** `Today0`.

**Heart-rate zones (training load).** Nhịp shows your five zone limits in bpm on its **Training load** card. Until it has learned your max heart rate (10 days of `hrmax`), use 220 − your age as the max: zone 1 is 50–60 % of it, zone 2 60–70 %, zone 3 70–80 %, zone 4 80–90 %, zone 5 90–100 %.
1. **Find Health Samples** → Type **Heart Rate**, yesterday filter, **Source is Zepp**, and **Value is between** zone 1's limits (for example 92 and 110).
2. **Count** → *Items* → **Set Variable** `Z1`.
3. Duplicate the pair four times for `Z2` … `Z5`, changing only the Value limits.
4. **Max heart rate:** the same Find without a Value filter, **Sort by Value**, **Largest First**, **Limit 1** → **Get Details** *Value* → **Set Variable** `HRmax`.

**Steps and active energy (yesterday).**
5. **Find Health Samples** → **Steps**, yesterday filter, Source is Zepp → **Calculate Statistics** *Sum* → **Round Number** → **Set Variable** `Steps`.
6. The same for **Active Energy** → `Kcal`.

**Overnight blood oxygen.**
7. **Find Health Samples** → **Blood Oxygen Saturation**, **Start Date is after** *yesterday 18:00* (as for sleep in 2b), Source is Zepp → **Calculate Statistics** *Average* → **Set Variable** `SpO2`.
8. The same Find → **Calculate Statistics** *Minimum* → `SpO2min`. Health may give `0.96` instead of `96`; Nhịp reads both.

**Sleep stages (only if Zepp writes them).** Check **Health → Sleep → Show All Data** for Core, Deep and REM entries from Zepp. If there are none, skip this.
9. Duplicate the sleep Find from 2b and add **Value is Deep** → **Calculate Statistics** *Sum* of durations → **Set Variable** `Deep`. Repeat with **REM** and **Core**. Minutes or seconds both work.

**New link** (add to the end of the v2 link, step 13):
```
&z=[Z1],[Z2],[Z3],[Z4],[Z5]&hrmax=[HRmax]&st=[Steps]&ae=[Kcal]&spo2=[SpO2]&spo2min=[SpO2min]&deep=[Deep]&rem=[REM]&core=[Core]
```

**Where it's stored:**
- **Yesterday's record:** zones, max HR, steps and energy describe yesterday, so they're saved on yesterday's day.
- **Auto-detected sessions:** a day with a load of 60 or more counts as a training session, typed from your weekly plan.
- **Today's record:** oxygen and sleep stages are about last night, so they're saved on today.

**Test it without the Shortcut:**
`https://www.duychinhdinh.com/nhip#hrv=58&hrvn=3&hw=o&rhr=54&sleep=7.4&z=12,30,25,10,2&hrmax=181&st=9450&ae=640&spo2=96&spo2min=92&deep=62&rem=95&core=240`

**What Nhịp does with it:**

| Signal | Used for | Never used for |
|---|---|---|
| Heart-rate zones | Training load card (this week vs the last 4); automatic sessions; how long you take to recover from football | Changing today's decision: the load ratio is advice only |
| Max HR | Your zone limits (98th percentile of 90 days, so one glitchy spike doesn't count) | |
| Steps, active energy | Vitals vs your 30-day median; the "big day" habit tag; an easy walk on restoration days after < 5,000 steps | The score |
| Blood oxygen | Backing up a raised resting-HR warning when it's 2+ points under your normal | A warning on its own; a night with a minimum under 88 % is treated as a loose strap |
| Sleep stages | A bar on the recovery card | The score or directions: wrist staging isn't accurate enough to act on |

## 2d. Sync in the background, no Safari (server, optional)

Once server sync is set up (`docs/SUPABASE_SETUP.md`, section 7), Health Sync can send the link to Nhịp's server instead of opening Safari. The server scores the day with the same engine, saves it, keeps a decision record, and answers with one line for a notification. Open Nhịp whenever you like: it already has today.

In **Health Sync**, keep everything up to the **Text** action that builds the link, then replace **Open URLs** with:

1. **Get Contents of URL**
   - URL: `https://chinh-recovery.vercel.app/api/ingest`
   - Tap **Show More** → **Method**: **POST**
   - **Headers** → **Add new header**: key `Authorization`, value `Bearer ` followed by your sync token (the `INGEST_TOKEN` from section 7, with one space after `Bearer`)
   - **Request Body**: **JSON** → **Add new field** → **Text**: key `link`, value the **Text** variable (the link)
2. **Get Dictionary Value** → **Value** for key `summary` in **Contents of URL**
3. **Show Notification** → **Dictionary Value**

Run it once. You should get a notification like *"78% · Balanced flow day · Cap intensity at RPE 7"*. Nhịp, if it's open on any device, updates within a second.

If something's wrong, the notification shows the reason instead, e.g. *"Wrong or missing token."* Your token is a password: keep it only in this Shortcut, and don't share the Shortcut with it inside.

## 2e. Your calendar and football (M9, optional, 10 min)

Nhịp can fit the plan around your real day. The Shortcut sends **busy times only**: start and end of each event, never titles. A football event (title contains your keyword, for example "football") is sent as its kick-off time instead, so Nhịp can add the pre-match meal, the FIFA 11+ warm-up and the recovery dinner. Tomorrow's busy times come too, ready for tomorrow's wake-time guidance.

Add these actions to **Health Sync** before the **Text** action that builds the link:

1. **Date** → Current Date → **Adjust Date** *Get Start of Day* → **Set Variable** `Today0`. **Adjust Date** `Today0` *Add 1 day* → `Tomorrow0`. **Adjust Date** `Tomorrow0` *Add 1 day* → `DayAfter0`.
2. **Find Calendar Events** where **Start Date is between** `Today0` and `Tomorrow0`. Pick the calendars you want Nhịp to plan around.
3. **Repeat with Each** event:
   - **If** *Title* **contains** `football`: **Get Details of Calendar Events** → *Start Date* → **Format Date** (Custom `HHmm`) → **Set Variable** `FB`.
   - **Otherwise**: **Format Date** *Start Date* (`HHmm`) → `EvStart`; **Format Date** *End Date* (`HHmm`) → `EvEnd`; **Text** `[EvStart]-[EvEnd]` → **Add to Variable** `BusyList`.
4. **Combine Text** `BusyList` with separator `,` → **Set Variable** `Busy`.
5. Repeat steps 2–4 for tomorrow (**Start Date is between** `Tomorrow0` and `DayAfter0`) into `Busy1`. Tomorrow's football needs no separate handling: tomorrow's own sync will see it.

**New link** (add to the end of your current link):
```
&busy=[Busy]&fb=[FB]&busy1=[Busy1]
```

Notes:
- An empty `Busy` (a clear day) is fine: Nhịp reads it as no busy blocks.
- All-day events come through as 00:00–23:59. If that would block the whole day, exclude the calendar that holds them, or filter them out with **Is All Day is false** if your iOS offers it.
- Busy times and kick-offs are stored on the day and are **never shown on the public dashboard**: the server strips them, like bed and wake times.
- London weather needs no Shortcut work: the page fetches it from Open-Meteo itself.

**Test it without the Shortcut:**
`https://www.duychinhdinh.com/nhip#hrv=58&rhr=54&sleep=7.4&busy=0930-1030,1400-1500&fb=1900`

## 2f. Focus ratings (M13, optional, 3 min)

The "Khung giờ tập trung" card estimates your best focus window from sleep timing. Two quick ratings replace the estimate with your own numbers: each morning, rate **yesterday's** focus in the morning and in the afternoon-evening, 1 (scattered) to 5 (deep focus). After 10 days with both ratings, the card compares your real averages.

Add to **Health Sync** before the **Text** action:

1. **Ask for Input** → Number, prompt `Tập trung sáng hôm qua (1-5)?` → **Set Variable** `FocusAm`.
2. **Ask for Input** → Number, prompt `Tập trung chiều-tối hôm qua (1-5)?` → **Set Variable** `FocusPm`.
3. Add to the end of your link: `&fam=[FocusAm]&fpm=[FocusPm]`

Notes:
- The ratings are stored on **yesterday's** record, like the strap's activity data. Values outside 1-5 are ignored.
- They are private: the server strips `focusAm`/`focusPm` from the public dashboard, like bed and wake times.
- Skip the questions any morning you like by deleting the two parameters that day; nothing breaks. There is no evening check-out: both ratings happen inside the morning sync.

**Test it without the Shortcut:**
`https://www.duychinhdinh.com/nhip#hrv=58&rhr=54&sleep=7.4&fam=4&fpm=3`

## 3. What happens when it runs

Nhịp opens, saves today's check-in and shows the plan. **There is no form to fill in.** Soreness, ankle/hip stiffness and mental energy carry over from the last time you rated them, and a banner says which day they're from.

The banner also asks **"How rested do you feel?"** (Poor / OK / Great). Until you tap one, sleep is scored on duration only, so an old quality rating can't skew today's score.

Tap **Update check-in** only when something has changed, for example the ankle feels worse or you slept badly. Your new ratings then carry forward from that day.

## 4. Make it automatic

Shortcuts → **Automation** → **+** → **Alarm** → **Is Stopped** → choose **Wake-Up** (or a specific alarm) → **Run Immediately** → pick **Health Sync**.

Zepp only writes to Health after it syncs with the strap, so open Zepp for about 15 seconds before turning off the alarm, or right after. (Shortcuts' **Open App** action doesn't list Zepp on some iPhones, so the Shortcut can't do this step for you.)

## 5. Backfill your last 30 days (run once)

Without history, Nhịp needs 5 check-ins before it can compare you with yourself. This second Shortcut sends the last 30 days from Apple Health in one go, so your baselines are personal from day one. It only fills gaps and never overwrites a real check-in, so it's safe to run again. If you're signed in to sync, the 30 days also upload to your database.

**First, one setting:** 30 days is about 800 Health items, more than Shortcuts shares by default. Turn on **Settings → Apps → Shortcuts → Advanced → Allow Sharing Large Amounts of Data**. Without it the run stops with *"This action is trying to share 803 Health items, which is not allowed"*.

New Shortcut → name it **BackFill**:

1. **Repeat** → **30** times. Everything down to step 14 goes **inside** the Repeat.

   **Work out the day's time window**

2. **Date** → Current Date
3. **Adjust Date** → **Subtract** `Repeat Index` **days**
4. **Adjust Date** → **Get Start of Day**
5. **Adjust Date** → **Add** **12 hours** → **Set Variable** `WindowEnd` *(midday on that day)*
6. **Adjust Date** → **Subtract** **24 hours** from `WindowEnd` → **Set Variable** `WindowStart` *(midday the day before)*

   **Read that day's numbers.** Each **Get Details** goes directly under its **Find** (tap the Find first), otherwise it reads the wrong input.

   To put a variable into a date filter, **press and hold** the date slot → **Select Variable** → tap the matching **Set Variable** action. A plain tap only opens the date picker.

7. **Find Health Samples**: Type **Heart Rate Variability** · Start Date **is between** `WindowStart` and `WindowEnd` · **Source is Zepp**
   → **Get Details** **Value** → **Calculate Statistics** **Average** → **Round Number** **Integer** → **Set Variable** `HRV`
8. **Find Health Samples**: Type **Resting Heart Rate** · the same two filters · Sort **Start Date**, **Latest First**, Limit **1**
   → **Get Details** **Value** → **Set Variable** `RHR`
9. **Find Health Samples**: Type **Sleep** · the same two filters · Value **is not In Bed** · Value **is not Awake**
   → **Get Details** **Duration** → **Calculate Statistics** **Sum** → **Set Variable** `Sleep`

   *(Midday to midday covers the whole night before, so sleep needs no window of its own.)*

    **Add one row**

   **v2 (optional, more accurate):**
   - For HRV, use a window of 00:00–10:00 of that day: **Adjust Date** `WindowEnd` *Subtract 12 hours* → `NightStart`; *Subtract 2 hours* → `NightEnd`. Add **Count** → `HRVn`.
   - Get `Bed` (earliest sleep Start Date) and `Wake` (latest End Date) as `HH:mm`, as in section 2b.

10. **Text**: `[WindowEnd],[HRV],[RHR],[Sleep]`. Insert all four as variables, commas between, no spaces.
    v2 rows add three more columns: `[WindowEnd],[HRV],[RHR],[Sleep],[HRVn],[Bed],[Wake]`. Nhịp reads 4-, 5- and 7-column rows.
    The date can come out as `2026-10-16` or `16 Oct 2026 at 12:00`; Nhịp reads both. If you'd like the short form, tap the WindowEnd chip → **Date** → **Custom** → `yyyy-MM-dd`.
11. **Add to Variable** → `Rows`
12. **End Repeat**

    **Send everything to Nhịp**

13. **Combine Text** → `Rows`, separator **Custom** `;`
14. **URL Encode** → Combined Text. **Don't skip this:** dates with spaces make an invalid link, and Open URLs then fails silently.
15. **Text** → `https://www.duychinhdinh.com/nhip#history=[URL Encoded Text]`
16. **Open URLs**

It takes 10–30 seconds. Nhịp shows **"Imported 30 days from Apple Health (N with HRV)"**, and the bottom of the recovery card switches to **"Baseline: your last 30 days"**. Days with no data are left empty, so a few gaps are fine.

**Check it before importing:** temporarily swap **Open URLs** for **Quick Look** and set Repeat to **2**. Each row should look like `16 Oct 2026 at 12:00,77,48,24039` (date, HRV, resting HR, sleep seconds).

**Test the import without the Shortcut:**
`https://www.duychinhdinh.com/nhip#history=2026-10-13,58,54,7.4;2026-10-14,61,53,7.1`

## What Nhịp does with it

| Step | What happens |
|---|---|
| Parse | Reads `hrv`, `rhr`, `sleep` from the link. Sleep can be seconds, minutes or hours. Then clears the numbers from the address bar. |
| Check in | Saves today with the synced numbers plus your last soreness, energy and sleep-quality ratings. No form. |
| Baseline | After 5 days of history, compares you with your own 30-day average and spread instead of fixed numbers. |
| Score | Sleep 35% · HRV & RHR 35% · Soreness 20% · Energy 10%. |
| Directions | Flags what to stop, adjust or push today, with the number behind each. |
| Plan | Rewrites the schedule: swaps training on low-HRV days, moves wind-down earlier when you're in sleep debt, blocks football on ankle flares. |

## Troubleshooting

| You see | Fix |
|---|---|
| *"Couldn't convert from Text to Health sample"* | A **Get Details** action is reading the wrong input. Delete it, tap the **Find** action above, and add Get Details again so it lands directly underneath. It should read *Get Value (or Duration) from Health Samples*. |
| Sleep about 14 h (around 50 000 s) | Two apps are writing sleep. Add **Source is Zepp** to the sleep Find. Nhịp ignores anything over 14 h, so the day gets no sleep value until this is fixed. |
| Shortcut fails with no samples | Zepp hasn't synced. Open Zepp, wait for it to finish, run again. |
| Safari opens but nothing is filled in | Check the Text action: no spaces, and the HRV/RHR/Sleep chips were inserted as variables rather than typed. |
| **Open App** doesn't list Zepp | Skip it. Open Zepp yourself before running the Shortcut. |
| No "Start Date … hours" option | Use **1 day**. A daytime nap the day before then counts towards sleep; adjust the hours with Update check-in on those days. |
| BackFill rows start with `12:00` or all show today's date | The date chip in the row Text is formatting the time, or a date that doesn't change each loop. Use the **WindowEnd** variable in the row (step 10). |
| BackFill sleep empty in every row | Get Details under the sleep Find is reading the wrong input. Delete it and add it again directly under the Find. |
| Notification says "Wrong or missing token" | The header must read `Bearer <token>`: the word Bearer, one space, then exactly the `INGEST_TOKEN` set in Vercel. |
| Notification says "Server sync isn't set up yet" | Vercel is missing one of the four environment variables, or the project hasn't been redeployed since you added them (section 7 of `SUPABASE_SETUP.md`). |
| BackFill runs but nothing imports | Missing **URL Encode** (step 14), or the large-data setting is off. |
| Test without the Shortcut | Open `https://www.duychinhdinh.com/nhip#hrv=58&rhr=54&sleep=7.4`. |

**Keep HRV from one source.** Baselines only make sense if every day's HRV comes from the same place, so keep **Source is Zepp** on and don't mix in values typed from another app.
