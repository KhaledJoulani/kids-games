import { createRequire } from 'module';
import path from 'path';
import http from 'http';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

const require = createRequire(import.meta.url);
const playwrightRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
const { chromium } = require(path.join(playwrightRoot, 'playwright'));

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8765;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.mpeg': 'audio/mpeg',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
      if (!filePath.startsWith(ROOT)) {
        res.writeHead(403); res.end(); return;
      }
      fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error('FAIL: ' + msg);
  console.log('  ✓ ' + msg);
}

(async () => {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const failures = [];

  // Silence speech / autoplay noise
  await page.addInitScript(() => {
    window.speechSynthesis = { speak(){}, cancel(){}, getVoices(){ return []; } };
  });

  try {
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });

    // ---- Asset maps ----
    console.log('\n[assets]');
    const maps = await page.evaluate(() => ({
      animals: ANIMALS.map(a => a.id),
      sounds: SOUND_FILES,
      images: IMAGE_FILES,
      pets: PETS.map(p => p.id),
      families: FAMILIES.map(f => f.id),
    }));

    assert(!maps.animals.includes('goat'), 'Game 1 animals exclude goat');
    assert(!maps.pets.includes('goat'), 'Wheel animals exclude goat');
    for (const bad of ['fish', 'parrot', 'rabbit']) {
      assert(!maps.pets.includes(bad), `Wheel excludes ${bad}`);
      assert(!maps.animals.includes(bad), `Game 1 excludes ${bad}`);
    }
    assert(maps.animals.length === 7, `Game 1 has 7 animals (got ${maps.animals.length})`);
    assert(JSON.stringify(maps.animals) === JSON.stringify(maps.pets), 'Wheel uses same farm animals as Game 1');

    for (const id of maps.animals) {
      assert(!!maps.sounds[id], `Sound file mapped for ${id}`);
      assert(!!maps.images[id], `Image file mapped for ${id}`);
    }
    for (const id of maps.families) {
      assert(!!maps.images[id], `Parent image for family ${id}`);
      assert(!!maps.images[id + '_baby'], `Baby image for family ${id}`);
    }

    // Verify files actually load (200)
    for (const id of maps.animals) {
      const soundRes = await page.request.get(`http://127.0.0.1:${PORT}/${maps.sounds[id]}`);
      assert(soundRes.ok(), `Sound HTTP 200: ${maps.sounds[id]}`);
      const imgRes = await page.request.get(`http://127.0.0.1:${PORT}/${maps.images[id]}`);
      assert(imgRes.ok(), `Image HTTP 200: ${maps.images[id]}`);
    }

    // ---- Game 1: finish after one pass ----
    console.log('\n[game1]');
    await page.click('.game-card.g1');
    await page.waitForSelector('#screen-game1.active');

    const scoreText = await page.textContent('#g1-score');
    assert(scoreText.includes('0 / 7') || /0\s*\/\s*7/.test(scoreText), `Score shows 0 / 7 LTR (got "${scoreText}")`);

    // Confirm no goat option ever appears across a full run
    let seenIds = new Set();
    for (let round = 0; round < 7; round++) {
      await page.waitForSelector('#g1-options .option-card');
      const optionIds = await page.$$eval('#g1-options .option-card', els => els.map(e => e.dataset.animalId));
      assert(!optionIds.includes('goat'), `Round ${round + 1}: no goat option`);
      assert(optionIds.length === 3, `Round ${round + 1}: 3 options`);

      // No broken HTML leak next to images
      const leak = await page.$$eval('#g1-options .option-card', els =>
        els.some(e => /</.test(e.textContent || '') || (e.textContent || '').includes('"'))
      );
      assert(!leak, `Round ${round + 1}: no broken HTML text in options`);

      const imgsOnly = await page.$$eval('#g1-options .option-card', els =>
        els.every(e => e.querySelectorAll('img.creature-img').length === 1 && e.querySelectorAll('.creature-emoji').length === 0)
      );
      assert(imgsOnly, `Round ${round + 1}: each option is a single image (no emoji duplicate)`);

      const bigEnough = await page.$$eval('#g1-options .option-card .creature-img', els =>
        els.every(img => img.getBoundingClientRect().width >= 200)
      );
      assert(bigEnough, `Round ${round + 1}: option images are large (>=200px)`);

      const correctId = await page.evaluate(() => g1Current.id);
      seenIds.add(correctId);
      await page.click(`#g1-options .option-card[data-animal-id="${correctId}"]`);
      // wait for next round or win
      await page.waitForTimeout(1800);
    }

    assert(seenIds.size === 7, `Played all 7 unique animals once (got ${seenIds.size}: ${[...seenIds]})`);
    await page.waitForSelector('#g1-win.show', { timeout: 3000 });
    assert(await page.isVisible('#g1-win'), 'Game 1 win screen shown after all animals');
    assert(!(await page.isVisible('#g1-play')), 'Game 1 play area hidden on win');

    // Images rendered as <img>
    await page.click('#g1-win .again-btn');
    await page.waitForSelector('#g1-options img');
    const imgCount = await page.$$eval('#g1-options img', els => els.length);
    assert(imgCount === 3, `Game 1 options use real images (got ${imgCount})`);

    // ---- Game 2: wheel pointer matches result ----
    console.log('\n[game2]');
    await page.click('#screen-game1 .back-btn');
    await page.waitForSelector('#screen-home.active');
    await page.click('.game-card.g2');
    await page.waitForSelector('#screen-game2.active');

    const wheelSegIds = await page.$$eval('#wheel .wheel-seg', els => els.map(e => e.dataset.animalId));
    assert(wheelSegIds.length === 7, `Wheel has 7 segments (got ${wheelSegIds.length})`);
    for (const bad of ['fish', 'parrot', 'rabbit', 'goat']) {
      assert(!wheelSegIds.includes(bad), `Wheel DOM excludes ${bad}`);
    }

    // Force deterministic spins via evaluate and verify getWheelIndex
    const indexChecks = await page.evaluate(() => {
      const results = [];
      for (let i = 0; i < PETS.length; i++) {
        const seg = 360 / PETS.length;
        const center = i * seg + seg / 2;
        // rotation that puts center under pointer
        const rotation = (360 - center + 360) % 360;
        const idx = getWheelIndex(rotation);
        results.push({ expected: i, got: idx, id: PETS[i].id, matched: idx === i });
      }
      // also check mid-segment offsets
      for (let i = 0; i < PETS.length; i++) {
        const seg = 360 / PETS.length;
        const nearEdge = i * seg + 2; // 2deg into segment
        const rotation = (360 - nearEdge + 360) % 360;
        const idx = getWheelIndex(rotation);
        results.push({ expected: i, got: idx, id: PETS[i].id, matched: idx === i, nearEdge: true });
      }
      return results;
    });
    for (const r of indexChecks) {
      assert(r.matched, `getWheelIndex for ${r.id}${r.nearEdge ? ' (near edge)' : ''}: expected ${r.expected} got ${r.got}`);
    }

    // Live spin: override Math.random so targetIdx is known, then check result card
    for (const targetIdx of [0, 3, 6]) {
      await page.evaluate((idx) => {
        // Make spinWheel pick this index: Math.random used for targetIdx and spins
        // targetIdx = floor(random * n)  → return idx/n + epsilon
        // spins = 5 + floor(random * 3) → return 0 so spins=5
        let call = 0;
        Math.random = () => {
          call++;
          if (call === 1) return (idx + 0.1) / PETS.length; // targetIdx
          return 0.1; // spins offset
        };
      }, targetIdx);

      await page.click('#spin-btn');
      await page.waitForSelector('#wheel-result.show', { timeout: 5000 });
      const resultId = await page.getAttribute('#wheel-result', 'data-animal-id');
      const expectedId = await page.evaluate((i) => PETS[i].id, targetIdx);
      const computedIdx = await page.evaluate(() => getWheelIndex(wheelRotation));
      assert(computedIdx === targetIdx, `Spin target ${targetIdx}: computed index ${computedIdx}`);
      assert(resultId === expectedId, `Spin target ${targetIdx}: result card shows ${expectedId} (got ${resultId})`);
      await page.waitForTimeout(200);
    }

    // ---- Game 3: families with images ----
    console.log('\n[game3]');
    await page.click('#screen-game2 .back-btn');
    await page.waitForSelector('#screen-home.active');
    await page.click('.game-card.g3');
    await page.waitForSelector('#screen-game3.active');

    const parentIds = await page.$$eval('.parent-slot', els => els.map(e => e.dataset.id));
    const babyIds = await page.$$eval('.baby-item', els => els.map(e => e.dataset.id));
    assert(parentIds.length === 4, `4 parent slots (got ${parentIds.length})`);
    assert(babyIds.length === 4, `4 babies (got ${babyIds.length})`);
    for (const bad of ['cat', 'dog', 'fish', 'parrot', 'rabbit', 'goat']) {
      assert(!parentIds.includes(bad), `Matching excludes parent ${bad}`);
    }
    const parentImgs = await page.$$eval('.parent-slot img', els => els.length);
    const babyImgs = await page.$$eval('.baby-item img', els => els.length);
    assert(parentImgs === 4, `Parents use images (${parentImgs})`);
    assert(babyImgs === 4, `Babies use images (${babyImgs})`);

    const g3Leak = await page.$$eval('.parent-slot, .baby-item', els =>
      els.some(e => {
        const t = (e.textContent || '').replace(/[\u0600-\u06FF\s✅⭐]/g, '');
        return /[<>"]/.test(t);
      })
    );
    assert(!g3Leak, 'Game 3 has no broken HTML text in cards');

    const g3Score = await page.textContent('#g3-score');
    assert(/0\s*\/\s*4/.test(g3Score), `Game 3 score is 0 / 4 LTR (got "${g3Score}")`);

    const noEmojiDup = await page.$$eval('.parent-slot .p-emoji, .baby-item .b-emoji', els =>
      els.every(e => e.querySelectorAll('img').length === 1 && !/[🐱🐶🐄🦆🐴🐓🐤🐥]/.test(e.textContent || ''))
    );
    assert(noEmojiDup, 'Game 3 cards show image only (no emoji duplicate)');

    // Drag each baby onto matching parent
    for (const id of parentIds) {
      const baby = page.locator(`.baby-item[data-id="${id}"]:not(.placed)`);
      const parent = page.locator(`.parent-slot[data-id="${id}"]`);
      await baby.dragTo(parent);
      await page.waitForTimeout(400);
    }
    await page.waitForSelector('#g3-win.show', { timeout: 3000 });
    assert(await page.isVisible('#g3-win'), 'Game 3 win after all matches');

    // Visual screenshots for manual inspection
    console.log('\n[screenshots]');
    await page.click('#screen-game3 .back-btn');
    await page.waitForSelector('#screen-home.active');
    await page.click('.game-card.g1');
    await page.waitForSelector('#g1-options img');
    await page.screenshot({ path: path.join(ROOT, 'shot-game1.png'), fullPage: true });
    console.log('  ✓ shot-game1.png');
    await page.click('#screen-game1 .back-btn');
    await page.click('.game-card.g2');
    await page.waitForSelector('#wheel .creature-img');
    // Side-by-side layout: wheel and result share one row
    const layout = await page.evaluate(() => {
      const stage = document.querySelector('.wheel-stage');
      const wheel = document.querySelector('.wheel-wrap');
      const result = document.getElementById('wheel-result');
      const cs = getComputedStyle(stage);
      const wr = wheel.getBoundingClientRect();
      const rr = result.getBoundingClientRect();
      return {
        display: cs.display,
        flexDirection: cs.flexDirection,
        sideBySide: Math.abs(wr.x - rr.x) > 100 && !(wr.bottom < rr.top || rr.bottom < wr.top),
        resultVisible: getComputedStyle(result).display !== 'none',
      };
    });
    assert(layout.display === 'flex', 'Wheel stage is flex row');
    assert(layout.sideBySide, 'Wheel and result are side by side');
    assert(layout.resultVisible, 'Result panel always visible beside wheel');

    await page.evaluate(() => {
      const pet = PETS[0];
      const result = document.getElementById('wheel-result');
      mountCreature(document.getElementById('wheel-result-emoji'), pet.id, pet.emoji, 200);
      document.getElementById('wheel-result-name').textContent = pet.name;
      document.getElementById('wheel-result-desc').textContent = pet.desc;
      result.classList.remove('waiting');
      result.classList.add('show');
    });
    await page.screenshot({ path: path.join(ROOT, 'shot-game2.png'), fullPage: true });
    console.log('  ✓ shot-game2.png');
    await page.click('#screen-game2 .back-btn');
    await page.click('.game-card.g3');
    await page.waitForSelector('.parent-slot img');
    await page.screenshot({ path: path.join(ROOT, 'shot-game3.png'), fullPage: true });
    console.log('  ✓ shot-game3.png');

    console.log('\nAll tests passed.');
  } catch (e) {
    failures.push(e);
    console.error('\n' + e.stack);
  } finally {
    await browser.close();
    server.close();
  }

  if (failures.length) process.exit(1);
})();
