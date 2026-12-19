// Regenerates the native Infocal Classic editor artwork for the 13 settings rows
// (six fields, main/accent/background colours, height lines, weather, heart, markers).
// The Font (time type) row is intentionally removed: Infocal Classic always uses its own font.
// Requires sharp. Writes assets/r480/edit; run scripts/build-resolution-assets.cjs afterwards.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const project = path.resolve(__dirname, '..');
const out = path.join(project, 'assets/r480');
const editDir = path.join(out, 'edit');
const STANDARD = [
  ['Teal', '217785'], ['Turquoise', '2cbfae'], ['Mint', '5acb99'], ['Green', '50b65b'],
  ['Lime', '96bd3f'], ['Yellow', 'e5cc43'], ['Gold', 'e5a43c'], ['Orange', 'ff6b2c'],
  ['Coral', 'ef6351'], ['Red', 'e84444'], ['Crimson', 'cb3b60'], ['Rose', 'df548d'],
  ['Pink', 'e375bb'], ['Magenta', 'cb4cc7'], ['Purple', '9d60d7'], ['Violet', '785ed7'],
  ['Indigo', '5b6dd6'], ['Blue', '438edb'], ['Sky', '4fb7df'], ['Cyan', '39c7d4']
];
// Classic's Teal keeps its slightly darker contour-matched #217785; backgrounds add Black first.
const COLOURS = STANDARD.slice();
const BACKGROUNDS = [['Black', '000000']].concat(STANDARD);
const FIELDS = ['Date', 'World time', 'Distance', 'Battery', 'Steps', 'Next sunrise / sunset', 'Calories', 'Heart rate', 'Temperature', 'Sunrise', 'Sunset', 'Empty'];
const PREFIX = ['Top', 'Top right', 'Bottom right', 'Bottom', 'Bottom left', 'Top left'];
const ROWS = [
  ...PREFIX.map(p => ({ label: p, items: FIELDS, kind: 'field' })),
  { label: 'Main', items: COLOURS, kind: 'colour' },
  { label: 'Accent', items: COLOURS, kind: 'colour' },
  { label: 'Background', items: BACKGROUNDS, kind: 'colour' },
  { label: 'Height lines', items: ['Off', 'On'], kind: 'check' },
  { label: 'Weather', items: ['Classic', 'Neo'], kind: 'text' },
  { label: 'Heart', items: ['Classic', 'Neo'], kind: 'text' },
  { label: 'Markers', items: ['Edge lines', 'Ticks', 'None'], kind: 'text' }
];
const EDIT_TOP = 82, ROW_HEIGHT = 24;

async function png(name, w, h, body) {
  const dest = path.join(editDir, name);
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`), { density: 288 }).resize(w, h).png().toFile(dest);
}

async function main() {
  fs.mkdirSync(editDir, { recursive: true });
  const foregroundFile = path.join(editDir, 'foreground.png');
  const foreground = fs.existsSync(foregroundFile) ? fs.readFileSync(foregroundFile) : null;
  for (const entry of fs.readdirSync(editDir)) fs.unlinkSync(path.join(editDir, entry));
  if (foreground) fs.writeFileSync(foregroundFile, foreground);
  const widths = [];
  for (let slot = 0; slot < ROWS.length; slot++) {
    const row = ROWS[slot], y = EDIT_TOP + slot * ROW_HEIGHT;
    const dy = Math.max(Math.abs(y - 240), Math.abs(y + ROW_HEIGHT - 240));
    const w = Math.min(360, Math.floor(2 * Math.sqrt(240 * 240 - dy * dy)) - 12);
    widths.push(w);
    for (let n = 0; n < row.items.length; n++) {
      const item = row.items[n];
      const name = row.kind === 'field' ? (n === 5 ? 'Next sun event' : item) : (row.kind === 'colour' ? item[0] : item);
      const label = `${row.label}: ${name}`;
      const swatch = row.kind === 'colour' ? `<circle cx="${w - 19}" cy="14" r="8" fill="#${item[1]}"/>`
        : row.kind === 'check' ? `<rect x="${w - 29}" y="5" width="18" height="18" rx="2" fill="none" stroke="#f4f6f5" stroke-width="1.5"/>${n ? `<path d="M${w - 26} 14l4 4 7-9" fill="none" stroke="#71bfca" stroke-width="2"/>` : ''}`
        : '';
      await png(`classic-row-${slot}-${n}.png`, w, ROW_HEIGHT, `<rect width="${w}" height="${ROW_HEIGHT}" rx="6" fill="#10191b"/><text x="10" y="19" font-family="Arial" font-size="21" fill="#f4f6f5">${label}</text>${swatch}`);
    }
    await png(`classic-select-${slot}.png`, w, ROW_HEIGHT, `<rect x="1.5" y="1.5" width="${w - 3}" height="21" rx="6" fill="none" stroke="#71bfca" stroke-width="2"/>`);
    await png(`classic-unselect-${slot}.png`, w, ROW_HEIGHT, `<rect x="1" y="1" width="${w - 2}" height="22" rx="6" fill="none" stroke="#29464b" stroke-width="1"/>`);
  }
  await png('classic-mask.png', 480, 480, '<rect width="480" height="480" fill="black"/><text x="240" y="37" text-anchor="middle" font-family="Arial" font-size="25" fill="#f4f6f5">Infocal Classic</text><text x="240" y="452" text-anchor="middle" font-family="Arial" font-size="17" fill="#93a6aa">Tap a row to change</text>');
  await png('tip.png', 360, 32, '<rect width="360" height="32" fill="#000000"/>');
  if (!foreground) await png('foreground.png', 480, 480, '');
  fs.mkdirSync(path.join(project, 'source'), { recursive: true });
  fs.writeFileSync(path.join(project, 'source/editor-options.json'), JSON.stringify({ editWidths: widths, editTop: EDIT_TOP, editRowHeight: ROW_HEIGHT }, null, 2) + '\n');
  console.log('Infocal Classic editor artwork generated:', ROWS.length, 'rows, widths', widths.join(','));
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { ROWS, COLOURS, BACKGROUNDS, FIELDS };
