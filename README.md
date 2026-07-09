# عالم الحيوانات الصغير 🐾

Arabic farm-animal games for kids (desktop): listen & match sounds, spin the wheel and mimic, match babies to parents.

## Games

1. **الحيوان وصوته** — hear a sound, pick the animal (one pass through all animals)
2. **عجلة الحظ** — spin for a random animal and mimic its sound
3. **حيوان وابنه** — drag each baby to the matching parent

## Animals

Cat, dog, cow, duck, sheep, horse, rooster — with local PNG images and MP3 sounds in this folder.

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

## Tests

Playwright is used for smoke tests (global install):

```bash
node test-games.mjs
```
