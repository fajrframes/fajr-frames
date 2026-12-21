# Fajr Frames

Twice a day this repository makes TikTok photo carousels of Islamic lock screens and keeps the next 9 posts (3 a day) scheduled in Buffer. No manual steps once the two keys are added.

**What one post looks like:** a hook slide, 4 numbered lock-screen mockups, and a last slide ("Which one is your lock screen? Comment the number"). No watermark. The caption lists every verse's reference and English translation, then hashtags.

## How it works

1. **Plan** (`src/plan.js`, `config.json` → `slots`): 3 posts a day.
   - **07:00 UTC, wallpaper carousel**: 4 lock-screen designs, each phone preview followed by the free full-screen wallpaper, so people can save it (turn on downloads in TikTok: Profile → ☰ → Settings and privacy → Privacy → Downloads). Its theme is the Islamic season when there is one (Ramadan, last ten nights, Eid, Dhul Hijjah, new Hijri year, Umm al-Qura calendar), Jumu'ah on Fridays, otherwise the slot's theme list in turn. Verses about Ramadan, Laylat al-Qadr, Hajj and Eid can come at any time (the 'sacred' theme) and are put first on their dates; greetings like Ramadan Mubarak or Eid Mubarak only appear on their dates. Texts are not repeated within 14 days (the bank has 318 texts: 184 Quran passages, 122 entries covering all 99 Names of Allah, 3 hadith and 9 common phrases), hooks within 7.
   - **12:00 UTC, Islamic site slideshow** with a nature sound (`src/sites.js`, `data/sites.json`): one historic site or modern mosque a day, in turn, least recently shown first: cover with a photo, what happened (with the date), one fact, follow slide. The photo must name the site in its tags; if none is found, the slides use a plain background rather than a photo of somewhere else.
   - **18:00 UTC, Arabic word carousel** (`src/words.js`, `data/words.json`): the word, its root, how often it appears in the Quran, the languages that still use it, and a follow slide.
   - **20:00 UTC, evening post** (from 24 Dec 2026, `weekly` in `config.json`): the 99 Names in list order, "Name 12 of 99" (Mon, Wed, Fri, Sun: the Name, a free wallpaper of it, its source); "Pause and reflect" (Tue, Thu: one verse as a 12-second slowly zooming video with a nature sound); "Dua for…" (Sat: Quranic duas for one situation from `data/dua_for.json`, each as a free wallpaper with Pickthall's translation).
   - **Variations**: on Wednesdays and Saturdays the wallpaper post is "Left or right?" (two designs, both free to save). Site and word posts are numbered ("12/100", "14/201"), and every second site post opens with a "Where is this?" quiz slide.
   - **Calendar** (`src/calendar.js`): on the 1st (whole month) and 12th (what is coming up) of each Islamic month, the 12:00 post is a Hijri calendar instead (`calendarSlot`).
2. **Texts**: only from `data/textbank.json`, the verified bank (Quran text from Tanzil, letters checked against QuranEnc; English by Pickthall, 1930, public domain; hadith with their references; the 99 Names from Jami' at-Tirmidhi 3507, where two copies of the text match letter for letter, or word for word from the Quran where the Name appears there). Nothing religious is ever written by AI, and Arabic is always typeset with real fonts.
3. **Photos** (`src/photos.js`): Pixabay API first, then Openverse (CC0 and public-domain photographs only). Photos whose tags mention people, faces, animals, other religions' symbols, alcohol or AI generation are skipped, and every photo is then checked by an object detector (YOLOX-Tiny, Apache-2.0, in `models/`): if it finds a person, an animal or a vehicle anywhere in the picture, even small or from behind, the photo is not used. Every photo is used once only, and its credit is saved in `data/history.json` and `credits.txt`.
4. **Design** (`engine/`, `src/art.js`, `src/render.js`): the same renderer as the Wallpaper Studio, in headless Chrome. Designs are mostly full photos; about 1 post in 3 gets one framed design (arch, border or split), never the same frame twice in a row. Each design is recomposed, colour-graded and finished, so it passes the Studio's 4-point transformation check. If a photo is too bright or busy behind the Arabic, it is darkened, softened, or swapped for another photo.
5. **Slideshows** (`src/video.js`, `src/sounds.js`): the slides are cross-faded into a 15 to 18 second video (ffmpeg) over a nature sound: rain, streams, ocean, wind, birds or night ambience. Sounds are real field recordings that are public domain (CC0 or Public Domain Mark), found automatically on Openverse and Wikimedia Commons, with no music, voices, bells or traffic in their descriptions, cut to 24 seconds, levelled and kept in `assets/sounds` with their credits (`library.json`). Each run adds a few until there are 12; the least recently used one fits each post.
6. **Schedule** (`src/buffer.js`): uploads the video (or the slides of a carousel) to Buffer and schedules the post at its slot time. If Buffer does not take a video, the same slides go out as a photo carousel instead, so a day is never skipped. Buffer then publishes it to TikTok.

## Setup (once)

Add two secrets: **Settings → Secrets and variables → Actions → New repository secret**

| Name | Where to get it |
|---|---|
| `PIXABAY_KEY` | Log in at pixabay.com, open pixabay.com/api/docs and copy the key shown under "Parameters". |
| `BUFFER_API_KEY` | In Buffer: Settings → API (publish.buffer.com/settings/api) → create a key. Tick these scopes: posts:read, posts:write, account:read, assets:read, assets:write. |

Then do a test run: **Actions → Posts → Run workflow** (leave "Preview only" ticked). Nothing is posted in preview mode. When it finishes, switch this repository to the **previews** branch: its page shows the slides and captions of the next 2 days (the run page also has a **preview** download with full-size files).

Every run updates the **previews** branch, so it always shows the posts that were scheduled last.

After that it runs by itself twice a day (05:23 and 17:23 UTC). Scheduled runs always post (preview only applies to manual runs).

To remake everything that is still waiting in Buffer (for example after a design change), run the workflow by hand with "Preview only" unticked and `all` in the "Remake posts waiting in Buffer" box. To remake single posts, write their date and time instead, for example `2026-12-30 12:00` (several separated by commas, or just a date for the whole day).

Without `BUFFER_API_KEY` it only makes previews. Without `PIXABAY_KEY` it uses Openverse only.

## Settings you may want to change (`config.json`)

| Setting | Meaning |
|---|---|
| `phase` | `audience` now (last slide says "follow"). Change to `shop` when the shop opens (last slide says "link in bio"). |
| `startDate` | No post before this date. |
| `slots` | Posting times (UTC) and their themes. 07:00, 12:00, 18:00 UTC = 08:00, 13:00, 19:00 in Germany in winter. Add or remove a slot to change posts per day. |
| `maxScheduled` | Posts kept waiting in Buffer. Buffer Free allows 10 scheduled posts per channel, so keep it at 10 or less. |
| `slots` → `kind`, `format` | What each time posts (`wallpaper`, `site`, `word`) and how (`slideshow` or `carousel`). `themes` is the wallpaper theme rotation; `sounds` the kinds of nature sound for slideshows. |
| `calendarSlot` | Which slot (0, 1 or 2) the Hijri calendar replaces on the 1st and 12th of each Islamic month. |

Hooks, photo searches and hashtags per theme are in `data/themes.json`.

## If something goes wrong

A failed run shows a red ❌ in the Actions tab, and GitHub emails the account owner. The run page says what failed (for example "The TikTok channel is disconnected in Buffer"). Fix it and run the workflow again; days that are already scheduled are skipped.

To skip or remove a post, delete it in Buffer. To have it re-made, also delete its entry in `data/history.json`.

## Rules this follows

- **Pixabay**: modest automated use, photos downloaded rather than hotlinked, and the source credited. The API gives at most 1280 px images, which is enough for TikTok slides but not for selling full-resolution wallpapers. Before the shop opens, apply to Pixabay for full API access, or use other sources for the paid files.
- **Openverse**: only CC0 and Public Domain Mark photographs are requested, within the anonymous rate limit.
- **TikTok**: posts are published through Buffer, an official partner. This code never likes, follows or comments.
- **Fonts**: all SIL Open Font Licence (licences in `engine/fonts/licenses`).
- **Quran text**: Tanzil text is used unchanged, with credit to tanzil.net.
- **Islamic sites** (`data/sites.json`): every date and fact was checked against the sources listed with it (UNESCO, Wikipedia, official tourism and news sites). Wording is kept careful where sources differ. Change an entry only with a source.
- **Arabic words** (`data/words.json`, 201 words, tools in `tools/words`): the Arabic spelling, root, Quran counts and first occurrence are computed by code from the Quranic Arabic Corpus (furqan.co edition). Only 5 headwords that never occur in the Quran as nouns (ʿaql, fikr, ikhlāṣ, tawḥīd, tawakkul) are typed, and checked against the Turkish Language Association's transliteration. The languages that use each word come from the Turkish Language Association dictionary (sozluk.gov.tr), Wikipedia's list of Indonesian loanwords and Merriam-Webster. Counts are lemma counts; other counting methods can differ slightly, which the captions say.
- **Nature sounds**: public domain only (CC0 or Public Domain Mark); credits are kept in `assets/sounds/library.json` and each post's `credits.txt`.

## Local commands

```
npm ci
npm run dry      # preview images into out/ (no posting)
npm test         # offline test with made-up photos and a fake Buffer server
```

Chrome must be installed (set `CHROME_PATH` if it is not found).
