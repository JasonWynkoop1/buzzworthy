# Buzzworthy

A party trivia game. The board runs on a TV and everyone buzzes in from their phone.

| Folder | What it is | How it ships |
| --- | --- | --- |
| `web/` | The website: TV page (`index.html`) and phone page (`play.html`). Live at https://buzzworthy-one.vercel.app | Vercel deploys `main` automatically (see `vercel.json`). Other branches get preview links. |
| `tvos/` | Native Apple TV app. Runs the same game engine as the website. | GitHub Actions builds it, runs a simulator game, and uploads to TestFlight on pushes to `main`. |
| `offline/` | Backup version that runs on a PC on home Wi-Fi with `node server.js` (or `Start Buzzworthy.bat`). | Copy the folder to the PC. |

## Questions

- House packs are JSON files in `web/questions/` (listed in `index.json`). The Apple TV app downloads them from the website at the start of each room.
- `web/archive.js` loads real TV quiz-show boards for each new room from a fan-made public clue archive (one random season per room) and splits them into topic packs. The clues are fetched at play time and are not stored in this repo.

## Game engine

`web/engine/` (`game.js`, `rules.js`, `judge.js`) and `web/archive.js` are shared. The Apple TV app has copies in `tvos/BuzzworthyTV/Engine/`, so change both when you change one.

## Apple TV builds

- `.github/workflows/tvos.yml`: build check, phone protocol test, and a simulator game with screenshots (download them from the run's Artifacts). Use **Run workflow** to run it on demand.
- `.github/workflows/testflight.yml`: signs and uploads to TestFlight. Needs the `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY_P8` repo secrets. It also runs by itself every two months so the TestFlight build never expires (they last 90 days). Bumping `tvos/refresh.txt` or using **Run workflow** forces a new build any time.

See `tvos/README.md` for more.

## Studio Series presentation

The TV, hosted and player-phone screens share a navy/gold studio system, with
aqua for live controls and accessible score lettering. The browser version uses
locally shipped variable WOFF2 fonts, SVG lighting, CSS gradients and
compositor-friendly motion. It does not need a GPU scene or additional
framework. Both browser and Apple TV presentations respect reduced motion.

## Game regression checks

Run the shared game, question-pack and offline server suites with Node.js 20+:

```sh
node --test tests/game.test.cjs tests/question-packs.test.js
(cd offline && npm test)
```

For the TV board + mobile browser smoke test, install Playwright as a local
test-only dependency (`npm install --no-save --package-lock=false playwright`),
install Chromium (`npx playwright install chromium`), and run
`node tests/browser.cjs`. It uses a local test double instead of calling the
live Supabase service and a separate real localhost offline server. Set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use an already-installed compatible Chromium.

The JavaScript bridge test does not replace a signed Apple TV build, a tvOS
simulator game, or a real TV/iPhone multiplayer check. Run the Apple TV build
and simulator workflow before releasing tvOS changes; TestFlight is a
separate release step.

## Ball Drop Blitz

Open [Ball Drop Blitz](https://buzzworthy-one.vercel.app/blitz) in a browser on the shared screen. Choose Individuals or Teams before scanning. Each player or team uses one phone. For paper answers, select Play without phones, enter names and tap each correct entry after the reveal. Tap again to undo.

The host advances the game on the shared screen. Each of 12 questions stays open for up to 20 seconds. The first nine are worth 100 points each and the last three are worth 200. Start the ball drop triggers a 10-second celebration at any time of day. Play again keeps the roster and draws fresh questions for five games total.

This browser game uses a separate Realtime room. Keep the host tab open. The first answer in each entry of `web/midnight/questions.json` is correct. The game shuffles choices before showing them.

### Apple TV

In the Apple TV app, select Ball Drop Blitz at launch. The first button switches between individuals and teams. The timer switches between 20 and 40 seconds. Scan the TV code with one phone per entry or choose TV only for numbered seats and paper answers. Up to 12 entries can play. Press Play/Pause to start, reveal early or advance. Press Back during a match to return to the lobby with confirmation. The 10-second ball drop starts on command after the last reveal.

The native host uses the bundled copy of the questions in `tvos/BuzzworthyTV/blitz.json`. Update both copies together.

Each phone has a single star per match. Tap the star before choosing an answer to double that question's value. The star is spent when you submit, even if the answer is wrong. In the last three questions it makes a correct guess worth 400 points. TV-only paper games keep the normal 100/200 scoring.

The two transparent TV stage renders can be rebuilt with Blender 5.3 from the repository root. Run `blender -b -P art/blitz.py -- ball` and `blender -b -P art/blitz.py -- city`. The app draws the firework trails at runtime and respects Reduce Motion.

The native finale plays a 10-second Blender sequence with an original instrumental cue. The app overlays the authoritative game clock. Reduce Motion uses a still crystal and the same live clock. To render the source frames, set BLITZ_FRAMES to a writable directory and run `blender -b -P art/blitz.py -- drop`. Encode frame0001.jpg through frame0240.jpg at 24 fps with H.264 and stereo AAC. The music is included in BlitzDrop.mp4.
