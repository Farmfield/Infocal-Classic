const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
const runtime = fs.readFileSync(path.join(root, 'watchface/index.js'), 'utf8');
const catalogue = require('../scripts/device-catalogue.cjs');
const ledger = require('../source/editor-options.json');

function sandbox({ width = 480, settings = {}, shared = true, installed = [], initialScreen = 1, fileStore = { timer: '', 'timer-state.json': '' } } = {}) {
  let now = 100000, tick = null, launched = [];
  const widgets = [], sensors = {}, ids = new Proxy({}, { get: (_, key) => key });
  class Sensor {
    getHours() { return 10 } getMinutes() { return 9 } getTime() { return now }
    getDay() { return 5 } getDate() { return 27 } getMonth() { return 11 }
    getCurrent() { return this.value ?? 78 } getLast() { return this.bpm ?? 56 }
    getCount() { return 1 } getInfo() { return { hour: 4, minute: 9 } }
    getForecastWeather() { return { forecastData: { data: [{ index: 0, low: 19, high: 26 }] }, tideData: { data: [{ sunrise: { hour: 7, minute: 12 }, sunset: { hour: 15, minute: 42 } }] } } }
    onChange(fn) { this.change = fn } onLastChange(fn) { this.last = fn } onPerMinute(fn) { this.minute = fn }
    offChange() {} offLastChange() {}
  }
  let scene = initialScreen;
  const modules = {
    '@zos/ui': {
      widget: ids, show_level: ids, prop: ids, align: ids, event: ids, data_type: ids,
      createWidget(type, props) {
        const w = {
          widgetType: type, ...props,
          setProperty(key, v) {
            if (key === 'MORE') Object.assign(this, v); else if (key === 'COLOR') this.color = v; else this[key] = v;
          },
          getProperty(k) {
            if (k === 'TEXT') return this.text === '--' || !this.font_array ? '' : this.text;
            if (k === 'MORE') return { text: '21' };
            if (k === 'CURRENT_TYPE') return settings[this.edit_id] !== undefined ? settings[this.edit_id] : this.default_type;
            return undefined;
          },
          addEventListener(_, fn) { this.tap = fn }
        };
        widgets.push(w);
        return w;
      }
    },
    '@zos/app': { getScene: () => scene, SCENE_WATCHFACE: 1, SCENE_AOD: 2 },
    '@zos/router': {
      launchApp: p => { launched.push(p.appId); return true },
      getAppIdByName: name => installed.includes(name) ? (name === 'Health Overview' ? 1139582 : 1139772) : 0
    },
    '@zos/device': { getDeviceInfo: () => ({ width, height: width, screenShape: 1 }) },
    '@zos/sensor': new Proxy({}, { get: (_, n) => class extends Sensor { constructor() { super(); sensors[n] = this } } }),
  };
  if (shared) modules['@zos/share-storage'] = {
    TypedStorage: class { getString(k) { return fileStore[k] || '' } },
    FileSystem: class { readFileSync(o) { return fileStore[o.path] || '' } }
  };
  let face;
  vm.runInNewContext(runtime, {
    __$$R$$__: n => { if (!(n in modules)) throw Error('no module ' + n); return modules[n] },
    WatchFace: w => { face = w }, Date: class extends Date { static now() { return now } },
    setInterval(fn) { tick = fn; return 1 }, clearInterval() { tick = null }, console
  });
  face.build();
  const delegate = widgets.find(w => w.resume_call);
  // Reads the rim field text of a slot from the latest visible glyph widgets around its arc.
  const slotText = slot => {
    const all = widgets.filter(w => w.src && w.src.startsWith('glyph/') && w.show_level === 'ONLY_NORMAL');
    const byAngle = new Map();
    for (const w of all) {
      const a = Math.atan2(w.x + w.w / 2 - 240, -(w.y + w.h / 2 - 240)) * 180 / Math.PI;
      if (Math.abs(((a - slot * 60 + 540) % 360) - 180) >= 32) continue;
      const key = Math.round(a * 5);
      if (!byAngle.has(key)) byAngle.set(key, []);
      byAngle.get(key).push({ w, a });
    }
    return [...byAngle.values()].filter(list => list[list.length - 1].w.VISIBLE !== false)
      .map(list => list[list.length - 1])
      .sort((p, q) => slot === 2 || slot === 4 ? q.a - p.a : p.a - q.a)
      .map(o => ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ.:%-'[parseInt(path.basename(o.w.src))]).join('');
  };
  return {
    widgets, sensors, delegate, settings, launched, slotText,
    setTimerState(state) { fileStore['timer-state.json'] = state; fileStore.timer = state },
    get tick() { return tick }, setScene(v) { scene = v }, advance(ms) { now += ms }
  };
}

test('manifest keeps the registered identity with three native-resolution targets', () => {
  assert.equal(manifest.app.appType, 'watchface');
  assert.equal(manifest.app.appId, 1137729);
  assert.deepEqual(manifest.app.version, { code: 34, name: '1.1.0' });
  assert.equal(manifest.app.version.name, require('../package.json').version);
  assert.ok(Number(manifest.runtime.apiVersion.minVersion.split('.')[0]) <= 2, 'API 2.0 runtime keeps T-Rex 2 (API 2.1) compatibility');
  for (const permission of ['data:os.device.info', 'data:user.hd.heart_rate', 'data:user.hd.step', 'data:user.hd.distance', 'data:user.hd.calorie']) {
    assert.ok(manifest.permissions.includes(permission), 'missing permission ' + permission);
  }
  assert.deepEqual(Object.keys(manifest.targets), ['r480', 'r466', 'r454']);
  for (const [name, target] of Object.entries(catalogue.TARGETS)) {
    assert.equal(manifest.targets[name].designWidth, target.designWidth);
    assert.deepEqual(manifest.targets[name].platforms, catalogue.platformsFor(name));
  }
  const sources = Object.values(manifest.targets).flatMap(t => t.platforms.map(p => p.deviceSource));
  for (const required of [9568512, 9572611, 8519936, 11141376, 11145472, 418, 8192256, 10944768, 10948867, 10813697, 8126720, 8126727]) {
    assert.ok(sources.includes(required), 'missing deviceSource ' + required);
  }
  assert.equal(new Set(sources).size, sources.length);
});

test('runtime keeps Infocal features and drops the three-line font setting', () => {
  assert.match(runtime, /contours-0\.png/);
  assert.match(runtime, /mainColour/);
  assert.match(runtime, /weather-zero/);
  assert.match(runtime, /heightLines/);
  assert.match(runtime, /infocal\/aod-minute\//);
  assert.match(runtime, /getDeviceInfo/);
  assert.match(runtime, /Balance Timer/);
  assert.match(runtime, /Health Overview/);
  assert.match(runtime, /readSharedTimer/);
  assert.match(runtime, /TIMER_ZONE_BOXES/);
  assert.doesNotMatch(runtime, /fontStyle/);
  assert.doesNotMatch(runtime, /'neo\/|neoWidths|aod\/'\+|'hour\/'\+|'minute\/'\+/, 'three-line clock code must be gone');
  assert.equal(/i<14/.test(runtime), false);
});

test('committed assets include layered themes, 13 editor rows and native 466/454 copies', () => {
  assert.ok(fs.existsSync(path.join(root, 'assets/r480/theme/contours-0.png')));
  assert.ok(fs.existsSync(path.join(root, 'source-fonts/infocal-120')));
  for (const name of ['r480', 'r466', 'r454']) {
    const dir = path.join(root, 'assets', name);
    assert.equal(fs.readdirSync(path.join(dir, 'edit')).filter(f => /^classic-row-/.test(f)).length, 142, name + ' editor rows');
    assert.equal(fs.readdirSync(path.join(dir, 'edit')).filter(f => /^classic-select-/.test(f)).length, 13, name + ' select frames');
    assert.equal(fs.readdirSync(path.join(dir, 'infocal')).length, 22, name + ' infocal digits');
    for (const f of ['classic-ticks.png', 'classic-aod-markers.png', 'theme/contours-19.png', 'theme/rail-19-19.png', 'weather-zero/bg-20.png',
      'homage/weather/28.png', 'weather-app/28.png', 'weather-dot-frames/100.png', 'weather-number-small/9.png', 'infocal/minute-19/9.png',
      'edit/classic-mask.png', 'edit/classic-row-12-2.png']) {
      assert.ok(fs.existsSync(path.join(dir, f)), name + '/' + f);
    }
    // Removed three-line font artwork must not be packaged.
    for (const gone of ['hour', 'minute', 'aod', 'theme/minute-0']) assert.equal(fs.existsSync(path.join(dir, gone)), false, name + '/' + gone);
  }
  assert.equal(ledger.editWidths.length, 13);
});

test('normal face renders Infocal digits, rim fields, heart meter and shortcuts', () => {
  const s = sandbox({ installed: ['Health Overview', 'Balance Timer'] });
  assert.equal(s.widgets.filter(w => w.widgetType === 'WATCHFACE_EDIT_GROUP').length, 13);
  const groups = s.widgets.filter(w => w.widgetType === 'WATCHFACE_EDIT_GROUP');
  assert.deepEqual(groups.map(g => g.edit_id), [201, 202, 203, 204, 205, 206, 307, 308, 309, 310, 311, 312, 314]);
  const digits = s.widgets.filter(w => (w.src || '').startsWith('infocal/'));
  assert.equal(digits.length, 8, 'four normal + four AOD digits');
  assert.ok(digits.some(w => w.src.startsWith('infocal/hour/') && w.VISIBLE !== false));
  assert.ok(digits.some(w => w.src.startsWith('infocal/minute-7/') && w.VISIBLE !== false), 'default accent 7 (Orange)');
  assert.equal(s.widgets.some(w => w.font_array && w.font_array[0] === 'homage/small/0.png'), true);
  assert.ok(s.widgets.some(w => (w.src || '').startsWith('homage/weather/')));
  assert.equal(s.widgets.filter(w => w.widgetType === 'ARC').length >= 31, true);
  assert.match(s.slotText(0), /FRI 27 NOV/);
  assert.match(s.slotText(1), /EST\. 04:09/);
  assert.equal(s.widgets.filter(w => w.widgetType === 'IMG_CLICK').length, 1);
  // Timer tap zone for slot 1 (default World time) and Health Overview tap are transparent IMGs.
  const zones = s.widgets.filter(w => w.src === 'weather-tap.png' && w.widgetType === 'IMG');
  assert.equal(zones.length, 7, 'six rim zones + one health zone');
  s.widgets.find(w => w.src === 'weather-tap.png' && w.w === Math.round(104 * 480 / 480) && w.x === 376).tap();
  s.widgets.find(w => w.src === 'weather-tap.png' && w.y === 300).tap();
  assert.deepEqual(s.launched, [1139772, 1139582]);
  const offline = sandbox({ installed: [] });
  offline.widgets.find(w => w.src === 'weather-tap.png' && w.x === 376).tap();
  offline.widgets.find(w => w.src === 'weather-tap.png' && w.y === 300).tap();
  assert.deepEqual(offline.launched, []);
});

test('Balance Timer countdown replaces the World time field while running', () => {
  const s = sandbox({ installed: ['Balance Timer'] });
  assert.match(s.slotText(1), /^EST\. 04:09/);
  s.setTimerState(JSON.stringify({ version: 1, state: 'running', durationSeconds: 300, endMs: 100000 + 65000, token: 'abc' }));
  s.delegate.resume_call();
  assert.match(s.slotText(1), /^TMR 01:05/);
  assert.ok(s.tick, 'one-second interval armed while running');
  s.advance(1000); s.tick();
  assert.match(s.slotText(1), /^TMR 01:04/);
  s.advance(64000); s.tick();
  assert.match(s.slotText(1), /^EST\. 04:09/);
  assert.equal(s.tick, null);
  // Older firmware without share-storage still renders world time.
  const legacy = sandbox({ shared: false });
  assert.ok(legacy.widgets.some(w => w.widgetType === 'WATCHFACE_EDIT_GROUP'));
});

test('settings recolour themes, hide height lines, switch markers and fields', () => {
  const settings = {};
  const s = sandbox({ settings });
  const find = prefix => s.widgets.find(w => (w.src || '').startsWith(prefix));
  assert.ok(find('theme/contours-0.png'));
  assert.ok(find('theme/dividers-7.png'));
  // Main -> Orange (7 = 100707), Accent -> Teal (1 = 100721), Background -> 5, Height lines off (500000), Markers Ticks (100777), Field 0 -> Heart rate
  settings[307] = 100707; settings[308] = 100721; settings[309] = 100745; settings[310] = 500000; settings[314] = 100777; settings[201] = 100107;
  s.delegate.resume_call();
  assert.ok(find('theme/contours-7.png'));
  assert.equal(find('theme/contours-7.png').VISIBLE, false);
  assert.ok(find('theme/dividers-1.png'));
  assert.ok(find('theme/edges-7.png'));
  assert.equal(find('theme/edges-7.png').VISIBLE, false);
  assert.equal(find('classic-ticks.png').VISIBLE, true);
  assert.ok(find('theme/rail-7-1.png'));
  assert.equal(find('theme/rail-7-1.png').VISIBLE, false, 'Classic weather keeps the rail hidden');
  const bg = s.widgets.find(w => w.widgetType === 'FILL_RECT' && w.color !== 0);
  assert.ok(bg && typeof bg.color === 'number');
  assert.ok(s.widgets.some(w => (w.src || '').startsWith('infocal/minute-1/')));
  // Heart rate now fills slot 0, which no longer shows the date glyphs.
  assert.equal(s.slotText(0), 'HR 56');
  // Restore defaults: markers Edge lines + height lines on.
  settings[307] = 100700; settings[308] = 100727; settings[309] = 100740; settings[310] = 500001; settings[314] = 100776; settings[201] = 100100;
  s.delegate.resume_call();
  assert.equal(find('theme/contours-0.png').VISIBLE, true);
  assert.equal(find('theme/edges-0.png').VISIBLE, true);
  assert.equal(find('classic-ticks.png').VISIBLE, false);
});

test('466 and 454 screens scale widget geometry to native pixels', () => {
  for (const width of [466, 454]) {
    const s = sandbox({ width });
    const tap = s.widgets.find(w => w.widgetType === 'IMG_CLICK');
    assert.equal(tap.x, Math.round(105 * width / 480));
    assert.equal(tap.w, Math.round(270 * width / 480));
    const rect = s.widgets.find(w => w.widgetType === 'FILL_RECT');
    assert.equal(rect.w, width);
    const health = s.widgets.find(w => w.src === 'weather-tap.png' && w.y === Math.round(300 * width / 480));
    assert.ok(health);
    assert.equal(health.x, Math.round(158 * width / 480));
    const glyph = s.widgets.find(w => (w.src || '').startsWith('glyph/') && w.VISIBLE !== false);
    assert.equal(glyph.w, Math.round(32 * width / 480));
    const digit = s.widgets.find(w => (w.src || '').startsWith('infocal/hour/') && w.VISIBLE !== false);
    const widths = { 0: 79, 1: 50, 2: 75, 3: 78, 4: 91, 5: 78, 6: 79, 7: 73, 8: 80, 9: 79 };
    assert.equal(digit.w, Math.round(widths[parseInt(path.basename(digit.src))] * width / 480));
    assert.equal(digit.h, Math.round(114 * width / 480));
    const group = s.widgets.find(w => w.widgetType === 'WATCHFACE_EDIT_GROUP');
    assert.equal(group.y, Math.round(82 * width / 480));
    assert.equal(group.h, Math.round(24 * width / 480));
    assert.equal(group.tips_y, Math.round((38 - 82) * width / 480));
  }
});

test('AOD uses the Infocal grey outline digits only', () => {
  const s = sandbox();
  s.setScene(2); s.delegate.resume_call();
  const aodDigits = s.widgets.filter(w => w.widgetType === 'IMG' && (w.src || '').startsWith('infocal/aod-minute/') && w.VISIBLE !== false);
  assert.ok(aodDigits.length >= 4);
  assert.ok(aodDigits.every(w => w.show_level === 'ONLY_AOD'));
  assert.equal(s.tick, null);
});
