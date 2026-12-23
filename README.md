# Christmas Cook Companion

An offline web app that runs the 24 and 25 December cooking plan from a phone. Plain HTML, CSS and JavaScript, no build step. All content is in `plan-data.json`.

## Run it locally

```
python3 -m http.server 8123
```

Open http://localhost:8123. Opening `index.html` as a file won't work.

## Deploy

**GitHub Pages:** push these files to the `main` branch. In the repository go to Settings, Pages, choose "Deploy from a branch", then `main` and `/ (root)`, and save. The address appears there after a minute or two. On a free account the repository must be public.

**Netlify:** drag this folder onto https://app.netlify.com/drop.

**On the phone:** open the address, add it to the home screen, and use only that icon from then on, because the browser and the home-screen app can keep separate progress. Open it once online, tap **Enable sound**, and run **Settings, Test alarm**.

**After changing any file:** bump `VERSION` in `sw.js`, or phones keep the cached copy. The update arrives in the background; reload when the app says so.

## Time travel

- Add `?now=2026-12-25T16:50` to the address, or use Settings.
- The pretend clock keeps running, and timers run on it. Jumping forward can therefore set timers off.
- Reloading keeps the pretend clock. Opening a `?now=` link starts a fresh rehearsal.
- Ticks, timers and shifts made in pretend time are kept apart from the real ones. Closing the tab ends it.

## Where it differs from the spec

- **Running late:** the current step stays put and lasts longer; the steps after it move.
- **Delays before the pie window:** a breakfast delay only extends breakfast. Dinner moves for shifts made from 12:30 onwards.
- **Breakfast ends at its `endTime`** (11:00), then the Now screen shows free time until 12:30.
- **No people in the plan:** steps don't say who does them, so the `who` field, its labels and its show/hide setting are gone.
- **Tables:** the cheese recipe has one, so the Markdown renderer draws it as cards.
- **Long instructions** are shown one sentence per paragraph. The words are unchanged.

## Finishing early

Tick the current step before its time is up and the app shows how far ahead you are and what is safe to start now.

- **24th:** "Move steps up" brings later steps forward. A step that waits for something (stock, cold beef, chilled rolls, braising, reducing) only moves as far as that allows, counted from the real timer if you started it.
- **25th:** suggestions only. Service times never move unless you use the shift buttons, and moving them earlier asks first.

In `plan-data.json`, `early` marks a step that can start ahead (with an optional note), `wait` says why one can't, and `ready` lists what it waits for: `{step}` must be ticked, `{step, minutes, timer}` must have been going that long.

## Safeguards

- **Forgotten timers:** timers marked `critical` in the data (Wellingtons, pie) show a warning if they weren't started.
- **Running late:** a step's `due` warns that food already in the oven keeps cooking, whatever the schedule says.
- **Stray taps:** double taps, and taps just as the screen changes, are ignored.
- **Sound:** a red bar shows on every tab if timers are running but the alarm can't sound.

## Fonts

Brygada 1918 for titles and Figtree for everything else. Both are bundled in `fonts/` under the SIL Open Font License.

## Data changes

The 12:30 to 14:30 steps on the 25th, the pie recipe and a few notes were reworded so they don't refer to a particular person. Times and quantities are unchanged.

Three missing full stops in step details: `25-1630` ("before the starter. Also decant"), `25-1650` ("in the oven. Warm the pea purée") and `25-1730` ("for 15 minutes. Warm the dinner plates").

## Acceptance checklist

Tested on 23 December 2026 in desktop Chromium at 375 × 667 with `tests/acceptance.js`. **Not tested on a real iPhone or Android phone.**

| # | Test | Result |
|---|---|---|
| 1 | Start of prep | Pass |
| 2 | Oven change ahead | Pass |
| 3 | Timer survives a reload | Pass |
| 4 | Range timer: check at 15, final at 20 | Pass |
| 5 | Shift +15 at 16:50 | Pass |
| 6 | +200 at 09:30 warns about 12:30 | Pass |
| 7 | Next oven change | Pass |
| 8 | Probe target | Pass |
| 9 | Recipe sheet and 40-minute timer | Pass |
| 10 | Offline reload, including recipes | Pass |
| 11 | Wake lock | Re-acquire logic passes with a simulated lock. Check on the phone |
| 12 | Ticks persist, reset clears | Pass |

To rerun it: `node tests/acceptance.js` with the local server running (needs Playwright).

## Known limitations

- Alarms only sound while the page is open on screen. A locked phone or another app in front silences them; missed alarms show when you return.
- Browsers lock audio until a tap, so after a reload the first tap anywhere switches sound back on.
- On iPhone, take the phone off silent. The app asks iOS to play regardless, but older versions ignore that. iPhones don't vibrate from web pages.
- Low power mode can block the wake lock. The top bar says "Not awake" when it isn't held.
- Progress lives on one device, in one browser.
