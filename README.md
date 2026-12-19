# Infocal Classic

Version **1.1.0**, app ID **1137729**. Round-screen Amazfit watch face: 480×480 (Balance 2 family, Balance 3, Balance, Active Max, Cheetah Pro, T-Rex 3 family and others), 466×466 (Active 3 Premium, Cheetah 2 Pro, T-Rex 3 Pro 44 mm, T-Rex Dual Solar) and 454×454 (T-Rex 2, Cheetah Round, T-Rex Ultra). Each target ships native-resolution artwork under `assets/r480`, `assets/r466` and `assets/r454`; widget geometry is written in a 480-pixel reference space and scaled at runtime from the device width.

## 1.1.0

- **Time type / Font setting removed.** The face always uses the **Infocal font** (white filled hours, coloured outline minutes). The Neo three-line font assets and editor row are gone; the editor has 13 rows.
- **Balance Timer countdown.** Any edge slot set to **World time** shows the first world clock normally (`EST.` label with New York/Washington DST-aware fallback) and switches to `TMR MM:SS` / `TMR H:MM:SS` while Balance Timer (app ID 1139772) runs. Tapping that slot opens Balance Timer when installed.
- **Health Overview shortcut.** Tapping the heart-rate area opens Health Overview (app ID 1139582) when installed. Launches are checked with `getAppIdByName`, so nothing happens when a companion app is absent.
- **Modern API runtime.** The committed runtime now uses the API 2.0 bridge in `modern-adapter.txt` (hmUI/hmSensor/hmSetting/hmApp/hmFS/timer mapped from `@zos/*`, guarded `@zos/share-storage`). API 2.0 keeps T-Rex 2 (API 2.1) compatibility; on firmware without share-storage the World time slot shows world time only. Only an active countdown gets a one-second interval, stopped in AOD/pause/destroy and when the timer ends.
- **Three native resolutions** with runtime scaling and the full 56-source device catalogue from `scripts/device-catalogue.cjs`.

## Editor settings

Thirteen compact native rows (long-press the face, open the pencil/edit screen):

- **Top, Top right, Bottom right, Bottom, Bottom left, Top left** — six edge fields, each opening a native full-screen list: Date, World time, Distance, Battery, Steps, Next sunrise / sunset, Calories, Heart rate, Temperature, Sunrise, Sunset, Empty. Defaults: Date, World time, Distance, Battery, Steps, Next sunrise / sunset.
- **Main** (default Teal), **Accent** (default Orange), **Background** (default Black) — 20 Neo colours (Background also includes Black).
- **Height lines** — Off / On (default On, normal face contours only).
- **Weather** — Classic / Neo.
- **Heart** — Classic / Neo.
- **Markers** — Edge lines (default) / Ticks / None.
- **AOD** — the selected time font continues in grey outline on black with no height lines or ticks. Normal listeners detach in AOD; the minute path reads only hour/minute and updates changed digits.

Default normal face keeps the Homage design: six curved edge fields, teal inner field lines, orange dividers, outline weather icon, six-zone heart meter, topographic contours and black background. Weather keeps its native app shortcut; heart display uses the 50–130 bpm passive `HEART.last` scale. Main/accent/background and style choices use pre-generated theme variants. Field lists keep 36/34px list text; rows use 24px height and 23px overview labels.

## Build

```powershell
npm install
npm test
npm run build
npm run verify
npm run preview
```

`watchface/index.js` is generated from the modern adapter and the frozen renderer logic; the committed `assets/` are the current output. `npm run artwork` regenerates the 13-row editor artwork (`scripts/editor-assets.cjs`) and rescales `assets/r466`/`assets/r454` (`scripts/build-resolution-assets.cjs`); the original `classic-assets.cjs` depends on Neo face sources in the Amazfit_Dev workspace and is not included here. `npm run build` builds every declared target; `npm run verify [zab]` checks packaged assets, device sources and editor rows. `npm run preview` uploads a Balance 2 developer preview and regenerates the QR files.

`tests/runtime.test.cjs` covers the manifest/targets, packaged assets, editor rows, edge slot configuration, Balance Timer countdown in any World time slot, Health Overview tap and installed-app guards, colour/theme updates, 466/454 scaling and AOD behaviour.

## History

- 1.0.1–1.0.32: original Infocal Classic development (native settings, Neo weather, scaled Infocal digits, minute outlines, battery/refresh optimisations, three-line font option, latest-firmware Balance 2 device sources). Earlier 1.0.x notes are preserved in git history.
- **1.1.0**: removed Font/Time type setting (Infocal font only), added Balance Timer countdown and Health Overview shortcut, migrated to the modern API 2.0 bridge, added native 466/454 artwork and the full round-screen device catalogue.

Infocal digit source: https://github.com/RyanDam/Infocal/tree/master/resources-round-390x390/fonts — bigdigigarmin.png and bigdigigarmin.fntc. MIT license, Copyright (c) 2020 Dam Vu Duy. Original notice is retained in source-fonts/LICENSE-Infocal.txt and packaged as Infocal-font-license.txt.

## License

MIT. See [LICENSE](LICENSE).
