const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
const runtime = fs.readFileSync(path.join(root, 'watchface/index.js'), 'utf8');

test('manifest keeps the registered face identity', () => {
  assert.equal(manifest.app.appType, 'watchface');
  assert.equal(manifest.app.appId, 1137729);
  assert.equal(manifest.app.version.name, '1.0.32');
});

test('runtime keeps the editable classic features', () => {
  assert.match(runtime, /contours-0\.png/);
  assert.match(runtime, /mainColour/);
  assert.match(runtime, /weather-zero/);
  assert.match(runtime, /heightLines/);
});

test('committed assets include the contour backgrounds', () => {
  assert.ok(fs.existsSync(path.join(root, 'assets/active-max/theme/contours-0.png')));
  assert.ok(fs.existsSync(path.join(root, 'source-fonts/infocal-120')));
});
