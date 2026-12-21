# Fajr Frames

Every morning this repository makes TikTok photo carousels of Islamic lock screens and schedules them in Buffer, a week ahead. No manual steps once the two keys are added.

**What one post looks like:** a hook slide, 4 lock-screen mockups (numbered, watermarked with @fajrframes114), and a last slide ("Which one is your lock screen? Comment the number"). The caption lists every verse's reference and English translation, then hashtags.

## How it works

1. **Plan** (`src/plan.js`): picks a theme for the day. Islamic dates come first (Ramadan, last ten nights, Eid, Dhul Hijjah, new Hijri year, using the Umm al-Qura calendar, which can differ from local moon sighting by a day). Other days follow the weekday plan in `config.json`. Texts are not repeated within 18 days, hooks within 21.
2. **Texts**: only from `data/textbank.json`, the verified bank (Quran text from Tanzil, letters checked against QuranEnc; English by Pickthall, 1930, public domain; hadith with their references). Nothing religious is ever written by AI, and Arabic is always typeset with real fonts.
3. **Photos** (`src/photos.js`): Pixabay API first, then Openverse (CC0 and public-domain photographs only). Photos whose tags mention people, faces, animals, other religions' symbols, alcohol or AI generation are skipped. Every photo is used once only, and its credit is saved in `data/history.json` and `credits.txt`.
4. **Design** (`engine/`, `src/art.js`, `src/render.js`): the same renderer as the Wallpaper Studio, in headless Chrome. Each design is recomposed, colour-graded and finished, so it passes the Studio's 4-point transformation check, and it is darkened or moved onto paper until the Arabic is readable.
5. **Schedule** (`src/buffer.js`): uploads the 6 slides to Buffer and schedules the post for 18:00 UTC. Buffer then publishes it to TikTok.

## Setup (once)

Add two secrets: **Settings → Secrets and variables → Actions → New repository secret**

| Name | Where to get it |
|---|---|
| `PIXABAY_KEY` | Log in at pixabay.com, open pixabay.com/api/docs and copy the key shown under "Parameters". |
| `BUFFER_API_KEY` | In Buffer: Settings → API (publish.buffer.com/settings/api) → create a key. Tick these scopes: posts:read, posts:write, account:read, assets:read, assets:write. |

Then do a test run: **Actions → Daily posts → Run workflow** (leave "Preview only" ticked). Nothing is posted in preview mode. When it finishes, switch this repository to the **previews** branch: its page shows the slides and captions of the next 2 days (the run page also has a **preview** download with full-size files).

Every run updates the **previews** branch, so it always shows the posts that were scheduled last.

After that it runs by itself every day at 05:23 UTC. Scheduled runs always post (preview only applies to manual runs).

Without `BUFFER_API_KEY` it only makes previews. Without `PIXABAY_KEY` it uses Openverse only.

## Settings you may want to change (`config.json`)

| Setting | Meaning |
|---|---|
| `phase` | `audience` now (last slide says "follow"). Change to `shop` when the shop opens (last slide says "link in bio"). |
| `startDate` | No post before this date. |
| `postTimeUTC` | Posting time. 18:00 UTC = 19:00 Germany (winter), 18:00 UK, 13:00 New York. |
| `daysAhead` | Days kept scheduled. Buffer Free allows 10 scheduled posts per channel, so keep it at 9 or less. |
| `weekdayThemes` | Theme for each weekday: hope, sabr, dua, names, dhikr, tawakkul, jumuah, fajr. |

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

## Local commands

```
npm ci
npm run dry      # preview images into out/ (no posting)
npm test         # offline test with made-up photos and a fake Buffer server
```

Chrome must be installed (set `CHROME_PATH` if it is not found).
