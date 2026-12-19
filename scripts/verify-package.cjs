// Verifies a built .zab: every resolution target, chip package, device source list and
// expected artwork set. Run with a .zab path, or without arguments to check source assets.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const zip = require('jszip');
const manifest = require('../app.json');
const catalogue = require('./device-catalogue.cjs');

const COLOURS = 20, BACKGROUNDS = 21;
const expected = ['classic-aod-markers.png', 'classic-ticks.png', 'icon.png', 'marker.png', 'preview.png', 'weather-degree-small.png', 'weather-minus-small.png',
  'weather-tap.png', 'weather-wide-tap.png', 'Infocal-font-license.txt', 'edit/classic-mask.png', 'edit/foreground.png', 'edit/tip.png',
  'homage/degree.png', 'homage/minus.png', 'weather-dot-frames/000.png', 'weather-dot-frames/100.png'];
const rowCounts = [12, 12, 12, 12, 12, 12, COLOURS, COLOURS, BACKGROUNDS, 2, 2, 2, 3];
for (let slot = 0; slot < rowCounts.length; slot++) {
  for (let n = 0; n < rowCounts[slot]; n++) expected.push(`edit/classic-row-${slot}-${n}.png`);
  expected.push(`edit/classic-select-${slot}.png`, `edit/classic-unselect-${slot}.png`);
}
for (let i = 0; i < 41; i++) expected.push(`glyph/${i}.png`);
for (let i = 0; i < 10; i++) expected.push(`homage/small/${i}.png`, `infocal/hour/${i}.png`, `infocal/aod-minute/${i}.png`, `weather-number-small/${i}.png`);
for (let n = 0; n < 29; n++) expected.push(`homage/weather/${n}.png`, `weather-app/${n}.png`);
for (let c = 0; c < COLOURS; c++) {
  expected.push(`theme/contours-${c}.png`, `theme/edges-${c}.png`, `theme/dividers-${c}.png`, `theme/pulse-${c}.png`,
    `weather-zero/contours-${c}.png`, ...Array.from({ length: 10 }, (_, d) => `infocal/minute-${c}/${d}.png`));
  for (let a = 0; a < COLOURS; a++) expected.push(`theme/rail-${c}-${a}.png`, `weather-zero/rail-${c}-${a}.png`);
}
for (let b = 0; b < BACKGROUNDS; b++) expected.push(`weather-zero/bg-${b}.png`);

async function verify(bytes, label = 'package') {
  const pkg = await zip.loadAsync(bytes, { checkCRC32: true });
  if (!pkg.file('device.zip') && !pkg.file('app.json')) {
    const entries = pkg.file(/\.zpk$/);
    assert.ok(entries.length, 'no packages found');
    const report = [];
    for (const entry of entries) report.push(await verify(await entry.async('nodebuffer'), label + '/' + entry.name));
    const widths = report.sort((a, b) => a.designWidth - b.designWidth);
    assert.deepEqual(widths.map(r => r.designWidth), [454, 466, 480, 480]);
    const allSources = new Set(widths.flatMap(r => r.sources));
    for (const source of catalogue.allSources()) assert.ok(allSources.has(source), `missing deviceSource ${source}`);
    return report;
  }
  const device = pkg.file('app.json') ? pkg : await zip.loadAsync(await pkg.file('device.zip').async('nodebuffer'), { checkCRC32: true });
  const config = JSON.parse(await device.file('app.json').async('string'));
  assert.equal(config.app.appId, 1137729);
  assert.deepEqual(config.app.version, manifest.app.version);
  const files = Object.keys(device.files);
  assert.ok(files.some(n => n.includes('watchface/index')));
  for (const asset of expected) assert.ok(files.some(f => f.endsWith('/' + asset) || f === asset), asset + ' missing ' + label);
  const sample = await device.file(files.find(f => f.endsWith('theme/contours-0.png'))).async('nodebuffer');
  assert.equal(sample.readUInt32LE(22), config.designWidth, 'native artwork width must match designWidth');
  const sources = config.platforms.map(p => Number(p.deviceSource));
  const targetKey = Object.keys(catalogue.TARGETS).find(k => catalogue.TARGETS[k].designWidth === config.designWidth);
  assert.ok(targetKey, 'package designWidth does not match a target');
  const allowed = new Set(catalogue.platformsFor(targetKey).map(p => p.deviceSource));
  assert.ok(sources.every(s => allowed.has(s)), 'package device sources do not belong to ' + targetKey);
  console.log(`${label.split('/').pop().slice(0, 8)}: ${config.app.appName} v${config.app.version.name} ${config.designWidth}px, ${sources.length} devices, ${files.length} files`);
  return { designWidth: config.designWidth, sources };
}

if (require.main === module) {
  (async () => {
    for (const [name, target] of Object.entries(catalogue.TARGETS)) {
      assert.equal(manifest.targets[name].designWidth, target.designWidth);
      assert.deepEqual(manifest.targets[name].platforms.map(p => p.deviceSource), catalogue.platformsFor(name).map(p => p.deviceSource));
      const missing = expected.filter(f => !fs.existsSync(`assets/${name}/${f}`));
      assert.deepEqual(missing, [], `missing in assets/${name}: ` + missing.slice(0, 5).join(', '));
    }
    if (process.argv[2]) await verify(fs.readFileSync(process.argv[2]));
    else console.log('Verified source assets and device lists for r480, r466 and r454');
  })().catch(e => { console.error(e); process.exitCode = 1; });
}
module.exports = verify;
