# The Focus Initiative

**183 days. 183 heroes. One franchise.**

A study and work hours tracker built as a Marvel Studios-themed game. You start
with a scrappy comics imprint — 5.5% of the comics market, $50M in assets, and
an audience of nobody. Every day you actually put in the hours, you log them on
the calendar. Those hours push five business indicators up and sign one more
hero to your roster. Fill all 183 slots and the franchise is made.

Runs entirely in the browser. No build step, no server, no account, no tracking.

---

## Deploying to GitHub Pages

1. Create a new repository on GitHub.
2. Upload everything in this folder to the repository root — including the
   `assets/`, `css/` and `js/` folders and the `.nojekyll` file.
3. Go to **Settings → Pages**.
4. Under **Source**, pick **Deploy from a branch**, choose `main` and `/ (root)`,
   then hit Save.
5. Wait a minute or two. Your site appears at
   `https://<your-username>.github.io/<your-repo-name>/`.

The `.nojekyll` file matters — without it GitHub's Jekyll processor can skip
files and folders in ways that break the asset paths. Leave it in place.

### Running it locally

Opening `index.html` directly from the file system mostly works, but some
browsers block the intro video over `file://`. A one-line local server avoids that:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

---

## What's in here

```
index.html            the whole interface
css/style.css         all styling
js/heroes.js          the 183-hero roster: names, tiers, stats, write-ups
js/engine.js          state, storage, and the studio economy model
js/app.js             rendering, interaction, and the unlock sequence
assets/logo.webp      Marvel Studios logo
assets/intro.mp4      the studio intro that plays on each unlock
assets/heroes/        183 character images, sorted into tier folders
.nojekyll             tells GitHub Pages to serve files as-is
```

---

## How the game works

### Logging

Open the **Calendar** tab and tap a day. Add one row for each thing you did —
every subject and every project gets its own row and its own hours. One hour
total is the minimum to sign a hero. Quarter-hours are fine.

A full day might look like this:

| | | |
|---|---|---|
| Study | Physics | 2h |
| Study | Maths | 2h |
| Work | GAP | 2h |
| Work | Uniqlo | 4h |

That's 10 hours across 4 sessions — 2 subjects and 2 projects. Start typing and
past subjects and projects come up as suggestions; type something new and it's
saved for next time automatically.

**Splitting a day never costs you anything.** Boost bands are worked out from
your *daily total* in each category, not row by row. Four hours of study is +5%
whether you logged it as one row or four, so tracking honestly is never
penalised. Tony's day above: 4h study (+5%) and 6h work (+9%) = **+14%**.

**One hero per calendar day.** Logging 12 hours on a Tuesday signs exactly one
hero, same as logging 1 hour — but the 12-hour day moves your indicators far
more. You can't rush the roster, only the business.

### Points

Tags apply to the whole day; subjects and projects belong to individual sessions.


| Hours | Study | Work |
|---|---|---|
| 1–2 | +1% | +1.5% |
| 2–3 | +2.5% | +3% |
| 3–4 | +3% | +5% |
| 4–6 | +5% | +7% |
| 6–8 | +7% | +9% |
| 8+ | +10% | +11% |

Log both on the same day and the boosts add together. Five hours of study plus
three of work is 5% + 5% = a 10% boost.

### The five indicators

These are modelled on how a studio actually grows, which is why they don't all
move at the same speed.

- **Popularity** (0–100) — climbs toward 100, but each boost only closes part of
  the remaining gap. Going from 5 to 20 is easy; 90 to 95 is brutal. Audience
  saturation is real.
- **Comics market share** — same saturating curve, capped at 42%. No single
  publisher takes the whole market.
- **Box office** — cumulative. Earns every logged day, scaled by Popularity, plus
  a wide release every 12 logged days that lands a lump sum.
- **Net worth** — seed capital plus retained earnings across three divisions:
  theatrical (18% net margin), comics (28%), licensing (45%).
- **Brand valuation** — royalty-relief method, the same approach real brand
  valuations use: trailing one-year revenue × a royalty rate (5–9%, rising with
  fame) × an earnings multiple (8–22).

The 183-day run stands in for roughly three years of studio operation — about 15
wide releases at five a year. That's why brand value is built on a trailing year
of revenue rather than a lifetime total.

A consistent 4-hour-a-day run finishes near $33B in box office and a $61B brand
valuation, which lands close to the real MCU's lifetime gross and Marvel's
estimated brand value. The model was tuned against those anchors on purpose.

### The roster

Heroes sign in tier order, weakest reputation first:

| Tier | Name | Heroes | Days |
|---|---|---|---|
| 5 | Notable Heroes | 53 | 1–53 |
| 4 | Established Heroes | 40 | 54–93 |
| 3 | Prominent Heroes | 40 | 94–133 |
| 2 | Major Heroes | 30 | 134–163 |
| 1 | The Absolute Icons | 20 | 164–183 |

The icons don't sign with a studio that hasn't proven anything yet.

---

## Your data

Everything lives in your browser's `localStorage`, on your device only. Nothing
is uploaded anywhere.

That does mean clearing your browser data will wipe your progress, and your
progress won't follow you to another device on its own. **Settings → Export a
backup** gives you a JSON file you can re-import anywhere. There's also a CSV
export if you want your hours in a spreadsheet.

Made a mistake? Tap any past day to edit it. The indicators recalculate from
scratch every time anything changes, so nothing ever gets stuck on a wrong
number. Delete a day and the heroes after it shift back one slot.

---

## Editing the game

Most of the tuning lives in the `CFG` object at the top of `js/engine.js` — the
starting position, market sizes, margins, film cadence, and growth damping are
all named constants. The `BANDS` object just below it holds the hours-to-boost
tables. Change a number, reload, done.

Colors and fonts are CSS custom properties at the top of `css/style.css`.

---

## A note on the assets

The Marvel logo, the studio intro, and all 183 character images were supplied by
the user of this project. Marvel, Marvel Studios, and all character names and
images are trademarks of Marvel Characters, Inc. and The Walt Disney Company.

This is an unofficial personal project, unaffiliated with and unendorsed by
Marvel or Disney. It's built for personal use — not for distribution, sale, or
public hosting as a product. If you publish your copy to GitHub Pages, keep it
personal and don't monetize it.
