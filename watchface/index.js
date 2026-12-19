// Infocal Classic: modern API bridge (API 2.0+), native 480/466/454 scaling, Infocal font only,
// Balance Timer countdown in the World-time field and Health Overview shortcut on the heart-rate area.
// Modern API bridge (API 2.0+): maps @zos modules onto the hmUI/hmSensor/hmSetting/hmApp/hmFS/timer
// globals used by the renderer. Optional modules (share-storage, fs, world clock, device info)
// degrade gracefully on older firmware; app shortcuts only launch when the target app is installed.
function __zosModule(name) { try { return __$$R$$__(name) } catch (_) { return null } }
const modernUI = __zosModule('@zos/ui')
const modernSensors = __zosModule('@zos/sensor') || {}
const modernApp = __zosModule('@zos/app') || {}
const modernRouter = __zosModule('@zos/router') || {}
const modernFS = __zosModule('@zos/fs') || {}
const modernDevice = __zosModule('@zos/device') || {}
const sharedAPI = __zosModule('@zos/share-storage')
const hmUI = modernUI || {}
const SCENE_WATCHFACE = modernApp.SCENE_WATCHFACE !== undefined ? modernApp.SCENE_WATCHFACE : 1
const SCENE_AOD = modernApp.SCENE_AOD !== undefined ? modernApp.SCENE_AOD : 2
const hmSetting = {
  getScreenType: () => { try { return modernApp.getScene() } catch (_) { return SCENE_WATCHFACE } },
  screen_type: { WATCHFACE: SCENE_WATCHFACE, AOD: SCENE_AOD },
  getDeviceInfo: () => { try { const i = modernDevice.getDeviceInfo(); return i && i.width > 0 ? i : { width: 480, height: 480, screenShape: 1 } } catch (_) { return { width: 480, height: 480, screenShape: 1 } } }
}
const hmApp = {
  startApp: function (p) {
    try {
      if (p.name) {
        if (typeof modernRouter.getAppIdByName !== 'function') return false
        if (modernRouter.getAppIdByName(p.name) !== p.appid) return false
      }
      modernRouter.launchApp({ appId: p.appid, url: p.url, native: false })
      return true
    } catch (_) { return false }
  }
}
const hmFS = {
  O_RDONLY: modernFS.O_RDONLY, O_WRONLY: modernFS.O_WRONLY, O_CREAT: modernFS.O_CREAT, O_TRUNC: modernFS.O_TRUNC,
  open: (path, flag) => modernFS.openSync({ path, flag }), close: fd => modernFS.closeSync({ fd }),
  read: (fd, buffer, offset, length) => modernFS.readSync({ fd, buffer, options: { offset, length } }),
  write: (fd, buffer, offset, length) => modernFS.writeSync({ fd, buffer, options: { offset, length } })
}
const hmSensor = {
  id: { TIME: 'TIME', BATTERY: 'BATTERY', STEP: 'STEP', DISTANCE: 'DISTANCE', HEART: 'HEART', WEATHER: 'WEATHER', WORLD_CLOCK: 'WORLD_CLOCK', CALORIE: 'CALORIE' },
  event: { CHANGE: 'CHANGE', LAST: 'LAST', MINUTEEND: 'MINUTE' },
  createSensor(name) {
    const types = { TIME: 'Time', BATTERY: 'Battery', STEP: 'Step', DISTANCE: 'Distance', HEART: 'HeartRate', WEATHER: 'Weather', WORLD_CLOCK: 'WorldClock', CALORIE: 'Calorie' }
    let native
    try { native = new modernSensors[types[name]]() } catch (error) {
      // WorldClock and some sensors are unavailable on older firmware; renderers carry fallbacks.
      if (name === 'WORLD_CLOCK') return { init() {}, uninit() {}, event: { CHANGE: 'CHANGE', LAST: 'LAST', MINUTEEND: 'MINUTE' }, getWorldClockCountInfo() { return 0 }, getWorldClockInfo() { return null } }
      throw error
    }
    let minuteCallback = null, minuteRegistered = false
    const sensor = {
      event: { CHANGE: 'CHANGE', LAST: 'LAST', MINUTEEND: 'MINUTE' },
      addEventListener(event, callback) {
        if (event === 'MINUTE') {
          minuteCallback = callback
          if (!minuteRegistered && typeof native.onPerMinute === 'function') { native.onPerMinute(() => { if (minuteCallback) minuteCallback() }); minuteRegistered = true }
        } else {
          const method = event === 'LAST' ? 'onLastChange' : 'onChange'
          if (typeof native[method] === 'function') native[method](callback)
        }
      },
      removeEventListener(event, callback) {
        if (event === 'MINUTE') minuteCallback = null
        else {
          const method = event === 'LAST' ? 'offLastChange' : 'offChange'
          if (typeof native[method] === 'function') native[method](callback)
        }
      }
    }
    if (name === 'TIME') {
      const getters = { hour: 'getHours', minute: 'getMinutes', week: 'getDay', day: 'getDate', month: 'getMonth', utc: 'getTime' }
      Object.keys(getters).forEach(key => Object.defineProperty(sensor, key, { get: () => native[getters[key]]() }))
    } else if (name === 'HEART') Object.defineProperty(sensor, 'last', { get: () => native.getLast() })
    else if (name === 'WEATHER') sensor.getForecastWeather = () => typeof native.getForecastWeather === 'function' ? native.getForecastWeather() : native.getForecast()
    else if (name === 'WORLD_CLOCK') { sensor.init = () => {}; sensor.uninit = () => {}; sensor.getWorldClockCountInfo = () => typeof native.getCount === 'function' ? native.getCount() : 1; sensor.getWorldClockInfo = i => native.getInfo(i) }
    else Object.defineProperty(sensor, 'current', { get: () => native.getCurrent() })
    return sensor
  }
}
const timer = { createTimer: (_, repeat, callback) => setInterval(callback, repeat), stopTimer: id => clearInterval(id) }

// Companion app IDs. Balance Timer publishes its countdown in shared storage scope 'balance21-timer'
// and in timer-state.json (API 3.0+ share-storage; unavailable firmware shows the world clock only).
const TIMER_APP_ID = 1139772
const HEALTH_APP_ID = 1139582
let timerStorage = null, timerFiles = null
if (sharedAPI) try { timerStorage = new sharedAPI.TypedStorage(TIMER_APP_ID, 'balance21-timer'); timerFiles = new sharedAPI.FileSystem(TIMER_APP_ID) } catch (_) {}
let lastTimerRaw = '', lastTimerState = null
function readSharedTimer(fromFile = false) {
  // The app can only change its state while it is open. Capture its durable
  // state on entry/normal refresh; countdown ticks only need the cached deadline.
  if (!fromFile) return lastTimerState
  let raw = ''
  // A shared-storage reader may still hold the previous running value after
  // Stop/Done. The JSON file written by the app is authoritative on resume.
  try { if (timerFiles) raw = timerFiles.readFileSync({ path: 'timer-state.json', options: { encoding: 'utf8' } }) } catch (_) {}
  if (!raw) try { if (timerStorage) raw = timerStorage.getString('timer', '') } catch (_) {}
  if (raw !== lastTimerRaw) {
    lastTimerRaw = raw; lastTimerState = null
    try { const s = JSON.parse(raw); if (s.version === 1 && s.state === 'running' && Number.isFinite(s.endMs) && Number.isInteger(s.durationSeconds) && s.durationSeconds > 0 && s.durationSeconds <= 86399 && typeof s.token === 'string') lastTimerState = s } catch (_) {}
  }
  return lastTimerState
}
function timerRemaining(state) { return state ? Math.max(0, Math.ceil((state.endMs - Date.now()) / 1000)) : 0 }



// Native-resolution scaling: artwork exists for 480, 466 and 454 px screens.
// All widget geometry below is written in the 480-pixel reference space.
let SCREEN_WIDTH = 480
function refreshScreenWidth() { try { const i = hmSetting.getDeviceInfo(); if (i && i.width > 0) SCREEN_WIDTH = i.width } catch (_) {} }
const S = v => Math.round(v * SCREEN_WIDTH / 480)
const SCALE_KEYS = {x:1,y:1,w:1,h:1,radius:1,line_width:1,text_size:1,h_space:1,pos_x:1,pos_y:1,center_x:1,center_y:1,tips_x:1,tips_y:1,tips_width:1,tips_margin:1,title_font_size:1,list_item_vspace:1,list_tips_text_font_size:1}
function scaleProps(props) {
  if (!props || typeof props !== 'object') return props
  const out = {}
  for (const k in props) {
    const v = props[k]
    if (SCALE_KEYS[k] && typeof v === 'number') out[k] = S(v)
    else if (k === 'select_list' && v && typeof v === 'object') {
      const list = {}
      for (const q in v) list[q] = SCALE_KEYS[q] && typeof v[q] === 'number' ? S(v[q]) : v[q]
      out[k] = list
    } else out[k] = v
  }
  return out
}
const wrapWidget = w => w && ({
  setProperty(p, v) { return w.setProperty(p, p === hmUI.prop.MORE ? scaleProps(v) : v) },
  getProperty(p, d) { return w.getProperty(p, d) },
  addEventListener(e, cb) { return w.addEventListener(e, cb) }
})
const createWidget = (type, props) => { if (type === undefined || type === null) return { setProperty() {}, getProperty() { return undefined }, addEventListener() {} }; return wrapWidget(hmUI.createWidget(type, scaleProps(props))) }
function getTextLayout(text, opts) { try { return hmUI.getTextLayout(text, scaleProps(opts)) } catch (_) { return null } }
// Transparent tap zones over the six rim slots (480-space boxes aligned to each field arc).
const TIMER_ZONE_BOXES = [[160,0,160,64],[376,60,104,150],[360,270,120,150],[150,404,180,76],[0,270,120,150],[0,60,104,150]]

// Classic watch-face API intentionally uses runtime 1.0.0.
const WHITE = 0xf4f6f5
const ORANGE = 0xff6b2c
const NEO_OPTIONS = {"colours":[{"name":"Teal","hex":"217785"},{"name":"Turquoise","hex":"2cbfae"},{"name":"Mint","hex":"5acb99"},{"name":"Green","hex":"50b65b"},{"name":"Lime","hex":"96bd3f"},{"name":"Yellow","hex":"e5cc43"},{"name":"Gold","hex":"e5a43c"},{"name":"Orange","hex":"ff6b2c"},{"name":"Coral","hex":"ef6351"},{"name":"Red","hex":"e84444"},{"name":"Crimson","hex":"cb3b60"},{"name":"Rose","hex":"df548d"},{"name":"Pink","hex":"e375bb"},{"name":"Magenta","hex":"cb4cc7"},{"name":"Purple","hex":"9d60d7"},{"name":"Violet","hex":"785ed7"},{"name":"Indigo","hex":"5b6dd6"},{"name":"Blue","hex":"438edb"},{"name":"Sky","hex":"4fb7df"},{"name":"Cyan","hex":"39c7d4"}],"fields":[{"name":"Date","key":"date"},{"name":"World time","key":"world"},{"name":"Distance","key":"distance"},{"name":"Battery","key":"battery"},{"name":"Steps","key":"steps"},{"name":"Next sunrise / sunset","key":"sun"},{"name":"Calories","key":"calories"},{"name":"Heart rate","key":"heart"},{"name":"Temperature","key":"temperature"},{"name":"Sunrise","key":"sunrise"},{"name":"Sunset","key":"sunset"},{"name":"Empty","key":"empty"}],"backgrounds":[{"name":"Black","hex":"000000"},{"name":"Teal","hex":"217785"},{"name":"Turquoise","hex":"2cbfae"},{"name":"Mint","hex":"5acb99"},{"name":"Green","hex":"50b65b"},{"name":"Lime","hex":"96bd3f"},{"name":"Yellow","hex":"e5cc43"},{"name":"Gold","hex":"e5a43c"},{"name":"Orange","hex":"ff6b2c"},{"name":"Coral","hex":"ef6351"},{"name":"Red","hex":"e84444"},{"name":"Crimson","hex":"cb3b60"},{"name":"Rose","hex":"df548d"},{"name":"Pink","hex":"e375bb"},{"name":"Magenta","hex":"cb4cc7"},{"name":"Purple","hex":"9d60d7"},{"name":"Violet","hex":"785ed7"},{"name":"Indigo","hex":"5b6dd6"},{"name":"Blue","hex":"438edb"},{"name":"Sky","hex":"4fb7df"},{"name":"Cyan","hex":"39c7d4"}],"infocalWidths":[79,50,75,78,91,78,79,73,80,79],"timeHeights":[114],"timeYs":[179],"timeGaps":[4,7,4],"editWidths":[349,360,360,360,360,360,360,360,360,360,360,360,356],"editTop":82,"editRowHeight":24} // GENERATED_OPTIONS
const colourValue = i => parseInt(NEO_OPTIONS.colours[i].hex, 16)
function mixColour(a,b,t) {
  let value=0
  ;[16,8,0].forEach(shift=>{value|=Math.round(((a>>shift)&255)*(1-t)+((b>>shift)&255)*t)<<shift})
  return value
}
const chars = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ.:%-'
const pad = n => ('0' + n).slice(-2)
const font = prefix => Array.from({length: 10}, (_, i) => prefix + i + '.png')
const polar = (r, a) => ({x: 240 + r * Math.sin(a * Math.PI / 180), y: 240 - r * Math.cos(a * Math.PI / 180)})
function formatDailyDistance(metres) {
  if (typeof metres !== 'number' || !isFinite(metres) || metres < 0) return 'DST -- KM'
  return 'DST ' + (metres / 1000).toFixed(1) + ' KM'
}
// Personal display scale: 24 equal meter segments spanning 50–130 bpm.
// Readings outside that range stay on the nearest end segment.
function heartZone(hr) {
  return Math.max(0, Math.min(23, Math.floor((hr - 50) * 24 / 80)))
}

function temperatureValue(value) {
  if (typeof value === 'number') return isFinite(value) && value >= -100 && value <= 150 ? value : null
  if (typeof value !== 'string' || !/^\s*-?\d{1,3}(?:[°uCF])?\s*$/.test(value)) return null
  return temperatureValue(parseInt(value, 10))
}
function readNativeTemperature(widget) {
  try {
    const value = temperatureValue(widget.getProperty(hmUI.prop.TEXT))
    if (value !== null) return value
  } catch (_) {}
  // Some firmware only exposes a widget's text through its complete properties.
  try {
    const properties = widget.getProperty(hmUI.prop.MORE, {})
    if (properties && typeof properties === 'object') return temperatureValue(properties.text)
  } catch (_) {}
  return null
}

// Current US Eastern rules: second Sunday in March / first Sunday in November.
// Used only when firmware does not expose the configured world-clock entry.
function washingtonTime(utc) {
  if (!(utc > 0) || !isFinite(utc)) return null
  const year = new Date(utc).getUTCFullYear()
  const marchSunday = 1 + (7 - new Date(Date.UTC(year, 2, 1)).getUTCDay()) % 7 + 7
  const novemberSunday = 1 + (7 - new Date(Date.UTC(year, 10, 1)).getUTCDay()) % 7
  const dst = utc >= Date.UTC(year, 2, marchSunday, 7) && utc < Date.UTC(year, 10, novemberSunday, 6)
  const local = new Date(utc + (dst ? -4 : -5) * 3600000)
  return {hour: local.getUTCHours(), minute: local.getUTCMinutes()}
}
function readWorldClock(world, utc) {
  const methods = ['getWorldClockCountInfo', 'getWorldClockInfo']
  for (let i = 0; i < methods.length; i++) {
    try {
      if (typeof world[methods[i]] !== 'function') continue
      const clock = world[methods[i]](0)
      if (clock && typeof clock.hour === 'number' && typeof clock.minute === 'number' && clock.hour >= 0 && clock.hour < 24 && clock.minute >= 0 && clock.minute < 60) return clock
    } catch (_) {}
  }
  return washingtonTime(utc)
}

WatchFace({
  build() {
    refreshScreenWidth()
    this.listeners = []
    this.sensors = {}
    const sensor = name => this.sensors[name] = hmSensor.createSensor(hmSensor.id[name])
    const time = sensor('TIME'), battery = sensor('BATTERY'), step = sensor('STEP')
    const distance = sensor('DISTANCE'), heart = sensor('HEART'), weather = sensor('WEATHER')
    const world = sensor('WORLD_CLOCK')
    let mainColour=0, accentColour=7, selectedFields=[0,1,2,3,4,5], themeKey=''
    let weatherStyle=0,heartStyle=0,backgroundColour=0,heightLines=1,markerStyle=0
    let pulseSrc='theme/pulse-7.png',timerZones=[]
    const editors=[]
    const propertyCache = new Map()
    let forceNormal = false, lastHeartKey = '', lastWeatherKey = ''
    const set = (widget, property, value) => {
      let state = propertyCache.get(widget)
      if (!state) { state = new Map(); propertyCache.set(widget,state) }
      const key = JSON.stringify(value)
      if (!forceNormal && state.get(property) === key) return
      widget.setProperty(property,value)
      state.set(property,key)
    }
    let paused = false
    const screen = () => hmSetting.getScreenType()
    const normalVisible = () => !paused && screen() === hmSetting.screen_type.WATCHFACE
    const background=createWidget(hmUI.widget.FILL_RECT,{x:0,y:0,w:480,h:480,color:0,show_level:hmUI.show_level.ONLY_NORMAL})
    const contours=createWidget(hmUI.widget.IMG,{x:0,y:0,src:'theme/contours-0.png',show_level:hmUI.show_level.ONLY_NORMAL})
    const edgeLines=createWidget(hmUI.widget.IMG,{x:0,y:0,src:'theme/edges-0.png',show_level:hmUI.show_level.ONLY_NORMAL})
    const dividers=createWidget(hmUI.widget.IMG,{x:0,y:0,src:'theme/dividers-7.png',show_level:hmUI.show_level.ONLY_NORMAL})
    const ticks=createWidget(hmUI.widget.IMG,{x:0,y:0,src:'classic-ticks.png',show_level:hmUI.show_level.ONLY_NORMAL})
    // AOD adds one static grey inner/outer tick image behind the clock.
    createWidget(hmUI.widget.FILL_RECT,{x:0,y:0,w:480,h:480,color:0,show_level:hmUI.show_level.ONLY_AOD})
    createWidget(hmUI.widget.IMG,{x:0,y:0,src:'classic-aod-markers.png',show_level:hmUI.show_level.ONLY_AOD})
    const zoneProps = (zone,width) => ({x:89,y:89,w:302,h:302,radius:151,start_angle:237.5-zone*5-90-1.8,end_angle:237.5-zone*5-90+1.8,line_width:width,color:mixColour(colourValue(mainColour),colourValue(accentColour),zone/23),show_level:hmUI.show_level.ONLY_NORMAL})
    const heartBars=Array.from({length:24},(_,i)=>createWidget(hmUI.widget.ARC,zoneProps(i,7)))
    const classicZoneProps=(zone,width)=>({x:89,y:89,w:302,h:302,radius:151,start_angle:230-zone*20-90-8,end_angle:230-zone*20-90+8,line_width:width,color:width===7?colourValue(mainColour):colourValue(accentColour),show_level:hmUI.show_level.ONLY_NORMAL})
    const classicBars=Array.from({length:6},(_,i)=>createWidget(hmUI.widget.ARC,classicZoneProps(i,7)))
    const makeText = (x, y, w, h, size, color, align = hmUI.align.CENTER_H) => createWidget(hmUI.widget.TEXT, {x, y, w, h, text: '--', text_size: size, color, align_h: align, align_v: hmUI.align.CENTER_V, show_level: hmUI.show_level.ONLY_NORMAL})
    // Each glyph is rotated around the dial centre so the data follows the rim.
    const rim = (centre, bottom) => {
      const widgets = [], states = []
      let previous = ''
      return value => {
        const text = value.slice(0, 13)
        if (text === previous) return
        for (let i = 0; i < Math.max(widgets.length, text.length); i++) {
          if (i >= text.length) {
            if (states[i].visible) { widgets[i].setProperty(hmUI.prop.VISIBLE,false); states[i].visible=false }
            continue
          }
          const angle = centre + (i - (text.length - 1) / 2) * (bottom ? -4.8 : 4.8)
          const p = polar(211, angle), c = Math.max(0, chars.indexOf(text[i]))
          const props = {x:Math.round(p.x-16),y:Math.round(p.y-16),w:32,h:32,center_x:16,center_y:16,angle:bottom?angle-180:angle,src:'glyph/'+c+'.png'}
          const key = JSON.stringify(props)
          if (!widgets[i]) {
            widgets[i]=createWidget(hmUI.widget.IMG,Object.assign({show_level:hmUI.show_level.ONLY_NORMAL},props))
            states[i]={key,visible:true}
          } else {
            if (states[i].key!==key) { widgets[i].setProperty(hmUI.prop.MORE,props); states[i].key=key }
            if (!states[i].visible) { widgets[i].setProperty(hmUI.prop.VISIBLE,true); states[i].visible=true }
          }
        }
        previous=text
      }
    }
    const fields = [rim(0, false), rim(60, false), rim(120, true), rim(180, true), rim(240, true), rim(300, false)]
    // Proportional, explicitly positioned digits avoid firmware IMG_TIME spacing.
    const digits = [0,1,2,3].map(i => createWidget(hmUI.widget.IMG, {x:0,y:176,src:(i<2?'hour/':'minute/')+'0.png',show_level:hmUI.show_level.ONLY_NORMAL}))
    const aodDigits = [0,1,2,3].map(() => createWidget(hmUI.widget.IMG, {x:0,y:176,src:'infocal/aod-minute/0.png',show_level:hmUI.show_level.ONLY_AOD}))
    const clockCache = [[], []]
    const updateTime = (aod, force = false) => {
      const value = pad(time.hour) + pad(time.minute)
      const widths = value.split('').map(c => NEO_OPTIONS.infocalWidths[Number(c)])
      const gaps = NEO_OPTIONS.timeGaps
      let x = Math.round((480 - widths.reduce((a,b)=>a+b,0) - gaps.reduce((a,b)=>a+b,0))/2)
      const cache = clockCache[aod ? 1 : 0]
      ;(aod ? aodDigits : digits).forEach((widget,i) => {
        const src = (aod ? 'infocal/aod-minute/' : i<2 ? 'infocal/hour/' : 'infocal/minute-'+accentColour+'/') + value[i] + '.png'
        const digitX=x,digitY=NEO_OPTIONS.timeYs[0],digitHeight=NEO_OPTIONS.timeHeights[0]
        const key = digitX + ':' + digitY + ':' + src
        if (force || cache[i] !== key) {
          widget.setProperty(hmUI.prop.MORE,{x:digitX,y:digitY,w:widths[i],h:digitHeight,src})
          cache[i] = key
        }
        x += widths[i] + (gaps[i] || 0)
      })
    }
    // Every overlay is transparent: the original contours continue behind it.
    // Enlarged weather group, optically centred between the date and time.
    const neoTemperatureProps = {x:259,y:99,w:117,h:41,font_array:font('weather-number-small/'),type:hmUI.data_type.WEATHER_CURRENT,negative_image:'weather-minus-small.png',unit_en:'weather-degree-small.png',unit_sc:'weather-degree-small.png',unit_tc:'weather-degree-small.png',h_space:1,align_h:hmUI.align.LEFT,show_level:hmUI.show_level.ONLY_NORMAL}
    // Half the 15px unit advance offsets the group so the numeric part,
    // regardless of digit count/sign, is centred on the icon's x=240 centre.
    const classicTemperatureProps={x:195,y:145,w:106,h:30,font_array:font('homage/small/'),type:hmUI.data_type.WEATHER_CURRENT,negative_image:'homage/minus.png',unit_en:'homage/degree.png',unit_sc:'homage/degree.png',unit_tc:'homage/degree.png',h_space:0,align_h:hmUI.align.CENTER_H,show_level:hmUI.show_level.ONLY_NORMAL}
    const temperature = createWidget(hmUI.widget.TEXT_IMG, classicTemperatureProps)
    // Create this image last, above the native temperature widget. Switching
    // styles must also replace its bounds, not retain the small Classic box.
    let icon,weatherIconIndex=25
    const weatherRail=createWidget(hmUI.widget.IMG, {x: 175, y: 153, src: 'theme/rail-0-7.png', show_level: hmUI.show_level.ONLY_NORMAL})
    const lowText = makeText(118, 138, 64, 37, 25, WHITE)
    const highText = makeText(299, 138, 64, 37, 25, WHITE)
    // Static endpoint survives native zero-progress suppression. At positive
    // progress, native layers restore the underlying background, contours and
    // rail before the moving dot is drawn. All dot frames share one straight y.
    const weatherZero=createWidget(hmUI.widget.IMG,{x:168,y:150,src:'weather-dot-frames/000.png',show_level:hmUI.show_level.ONLY_NORMAL})
    const patchProps=src=>({x:170,y:152,w:10,h:10,image_array:Array.from({length:101},()=>src),image_length:101,type:hmUI.data_type.WEATHER_CURRENT,show_level:hmUI.show_level.ONLY_NORMAL})
    const zeroBackground=createWidget(hmUI.widget.IMG_LEVEL,patchProps('weather-zero/bg-0.png'))
    const zeroContours=createWidget(hmUI.widget.IMG_LEVEL,patchProps('weather-zero/contours-0.png'))
    const zeroRail=createWidget(hmUI.widget.IMG_LEVEL,patchProps('weather-zero/rail-0-7.png'))
    const weatherMarker=createWidget(hmUI.widget.IMG_LEVEL,{x:168,y:150,w:144,h:14,image_array:Array.from({length:101},(_,i)=>'weather-dot-frames/'+('00'+i).slice(-3)+'.png'),image_length:101,type:hmUI.data_type.WEATHER_CURRENT,show_level:hmUI.show_level.ONLY_NORMAL})
    const markerVisibility=visible=>{
      ;[weatherZero,zeroBackground,zeroRail,weatherMarker].forEach(w=>set(w,hmUI.prop.VISIBLE,visible))
      set(zeroContours,hmUI.prop.VISIBLE,visible&&heightLines===1)
    }
    const updateWeatherRange = (today, current) => {
      const low = temperatureValue(today && today.low), high = temperatureValue(today && today.high)
      const key=[weatherIconIndex,current,low,high,weatherStyle,mainColour,accentColour,backgroundColour,heightLines].join(':')
      if (!forceNormal && lastWeatherKey===key) return
      set(lowText,hmUI.prop.TEXT, low === null ? '--' : low + '°')
      set(highText,hmUI.prop.TEXT, high === null ? '--' : high + '°')
      // Readback is optional and used for text centring. The marker is
      // independently driven by the native weather binding, never an estimate.
      set(weatherRail,hmUI.prop.VISIBLE,weatherStyle===1)
      set(lowText,hmUI.prop.VISIBLE,weatherStyle===1)
      set(highText,hmUI.prop.VISIBLE,weatherStyle===1)
      if(weatherStyle===0){
        set(temperature,hmUI.prop.MORE,classicTemperatureProps)
        markerVisibility(false)
        set(icon,hmUI.prop.MORE,{x:211,y:85,w:58,h:60,src:'homage/weather/'+weatherIconIndex+'.png'})
        lastWeatherKey=key
        return
      }
      // Left-align the native value so an oversized box cannot insert a gap.
      // If available, use its live digit count to centre negative/double values.
      const reading = current === null ? '4' : String(Math.round(current))
      const numberWidth = reading.length * 24 + (reading[0] === '-' ? 13 - 24 : 0) + reading.length + 9
      const start = Math.round(240 - (64 + 3 + numberWidth) / 2)
      // TEXT_IMG can rebuild from MORE rather than merge its configuration.
      // Retain the native weather binding, font and units when repositioning.
      set(temperature,hmUI.prop.MORE, Object.assign({}, neoTemperatureProps, {x: start + 64 + 3, y: 99}))
      // A missing/degenerate forecast cannot label a meaningful range.
      markerVisibility(low !== null && high !== null && high > low)
      set(icon,hmUI.prop.MORE,{x:start,y:88,w:64,h:65,src:'weather-app/'+weatherIconIndex+'.png'})
      lastWeatherKey=key
    }
    const pulse = createWidget(hmUI.widget.IMG, {x: 169, y: 315, src: 'theme/pulse-7.png', show_level: hmUI.show_level.ONLY_NORMAL})
    const hrText = makeText(223, 309, 130, 38, 29, WHITE, hmUI.align.LEFT)
    const activeZone = createWidget(hmUI.widget.ARC, zoneProps(0,9))
    const marker = createWidget(hmUI.widget.IMG, {x: 0, y: 0, w: 480, h: 480, pos_x: 234, pos_y: 371, center_x: 240, center_y: 240, angle: 50, src: 'marker.png', show_level: hmUI.show_level.ONLY_NORMAL})
    const updateHeart = reading => {
      if (!normalVisible()) return
      // CURRENT can be a stale continuous-measurement cache. LAST is the
      // newest successful measurement, including normal automatic monitoring.
      const measured = reading === undefined ? Number(heart.last) : reading
      const hr = isFinite(measured) && measured > 0 ? measured : 0
      const key=[hr,heartStyle,mainColour,accentColour].join(':')
      if (!forceNormal && lastHeartKey===key) return
      const label = 'HR ' + (hr > 0 ? hr : '--')
      set(pulse,hmUI.prop.VISIBLE,heartStyle===1)
      let labelWidth = label.length * 16
      try {
        const layout = heartStyle===1 && getTextLayout(label, {text_size: 29, text_width: 0, wrapped: 0})
        if (layout && layout.width > 0) labelWidth = layout.width
      } catch (_) {}
      const start = Math.round(240 - (48 + 6 + labelWidth) / 2)
      set(pulse,hmUI.prop.MORE, {x: start, y: 315, src: pulseSrc})
      set(hrText,hmUI.prop.MORE,heartStyle===1?{x:start+54,y:309,w:Math.ceil(labelWidth)+2,h:38,text_size:29,align_h:hmUI.align.LEFT}:{x:170,y:313,w:140,h:32,text_size:24,align_h:hmUI.align.CENTER_H})
      set(hrText,hmUI.prop.TEXT, label)
      set(marker,hmUI.prop.VISIBLE, hr > 0)
      const zone = heartStyle===1?heartZone(hr):Math.max(0,Math.min(5,Math.floor((hr-50)*6/80)))
      set(activeZone,hmUI.prop.VISIBLE, hr > 0)
      set(activeZone,hmUI.prop.MORE,heartStyle===1?zoneProps(zone,9):Object.assign({},classicZoneProps(zone,7),{color:colourValue(accentColour)}))
      set(marker,hmUI.prop.ANGLE,heartStyle===1?57.5-zone*5:50-zone*20)
      lastHeartKey=key
    }
    const hasField = choice => selectedFields.indexOf(choice)>=0
    const paintField = (choice,value) => selectedFields.forEach((selected,i)=>{if(selected===choice)fields[i](value)})
    const readHeart = () => { const hr=Number(heart.last); return isFinite(hr)&&hr>0?hr:0 }
    const heartLabel = hr => 'HR '+(hr>0?hr:'--')
    let countdownPoll=null
    function stopCountdownPoll(){
      if(countdownPoll!==null){const old=countdownPoll;countdownPoll=null;try{timer.stopTimer(old)}catch(_){}}
    }
    function worldClockLabel(){
      const clock=readWorldClock(world,time.utc)
      return 'EST. '+(clock?pad(clock.hour)+':'+pad(clock.minute):'--:--')
    }
    function updateWorldOrTimer(fromFile=false){
      if(!normalVisible()){stopCountdownPoll();return}
      const state=readSharedTimer(fromFile),seconds=timerRemaining(state)
      if(seconds>0){
        const value=(seconds>=3600?Math.floor(seconds/3600)+':':'')+pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60)
        if(hasField(1))paintField(1,'TMR '+value)
        if(countdownPoll===null)countdownPoll=timer.createTimer(1000,1000,()=>updateWorldOrTimer(),{})
      }else{
        if(hasField(1))paintField(1,worldClockLabel())
        stopCountdownPoll()
      }
    }
    function updateTimerZones(){
      if(!timerZones.length)return
      timerZones.forEach((zone,i)=>zone.setProperty(hmUI.prop.VISIBLE,normalVisible()&&selectedFields[i]===1))
    }
    const updateSensorField = choice => {
      if (!normalVisible() || !hasField(choice)) return
      let value
      if(choice===2)value=formatDailyDistance(distance.current)
      else if(choice===3)value='BATT '+battery.current+'%'
      else if(choice===4)value='STP '+step.current
      else if(choice===6){try{value='CAL '+this.sensors.CALORIE.current}catch(_){value='CAL --'}}
      paintField(choice,value)
    }
    const updateHeartFields = () => {
      if (!normalVisible()) return
      const hr=readHeart()
      updateHeart(hr)
      if(hasField(7))paintField(7,heartLabel(hr))
    }
    const updateNormal = (force = false) => {
      if (!normalVisible()) return
      updateTime(false, force)
      if(hasField(0))paintField(0,['MON','TUE','WED','THU','FRI','SAT','SUN'][time.week-1]+' '+pad(time.day)+' '+['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][time.month-1])
      updateWorldOrTimer(true)
      updateTimerZones()
      ;[2,3,4,6].forEach(updateSensorField)
      updateHeartFields()
      let data=null
      try { data=weather.getForecastWeather() } catch (_) {}
      const today=data&&data.forecastData&&data.forecastData.data[0]
      weatherIconIndex=today&&today.index>=0&&today.index<=28?today.index:25
      const current=weatherStyle===1||hasField(8)?readNativeTemperature(temperature):null
      updateWeatherRange(today,current)
      if(hasField(8))paintField(8,'TEMP '+(current===null?'--':current)+'C')
      if(hasField(5)||hasField(9)||hasField(10)){
        const tides=data&&data.tideData&&data.tideData.data
        const valid = v => v&&v.hour>=0&&v.hour<24&&v.minute>=0&&v.minute<60
        const sunLabel = (kind,v) => (kind==='sunrise'?'RISE ':'SET ')+(valid(v)?pad(v.hour)+':'+pad(v.minute):'--:--')
        if(hasField(9))paintField(9,sunLabel('sunrise',tides&&tides[0]&&tides[0].sunrise))
        if(hasField(10))paintField(10,sunLabel('sunset',tides&&tides[0]&&tides[0].sunset))
        if(hasField(5)){
          const now=time.hour*60+time.minute
          let next=null
          ;(tides||[]).slice(0,2).forEach((day,d)=>{
            ;['sunrise','sunset'].forEach(kind=>{const v=day[kind];if(valid(v)){const at=d*1440+v.hour*60+v.minute;if(at>now&&(!next||at<next.at))next={at,text:sunLabel(kind,v)}}})
          })
          paintField(5,next?next.text:'SUN --:--')
        }
      }
      if(hasField(11))paintField(11,'')
    }
    const listen = (s, event, cb) => { if (event !== undefined) { s.addEventListener(event, cb); this.listeners.push([s,event,cb]) } }
    const minuteEvent = time.event && time.event.MINUTEEND !== undefined ? time.event.MINUTEEND : hmSensor.event.MINUTEEND
    const lastEvent = heart.event && heart.event.LAST !== undefined ? heart.event.LAST : hmSensor.event.LAST
    const normalListeners = []
    let normalListening = false, worldReady = false
    const stopNormal = () => {
      stopCountdownPoll()
      normalListeners.splice(0).forEach(item => item[0].removeEventListener(item[1], item[2]))
      normalListening = false
      if (worldReady) { world.uninit(); worldReady = false }
    }
    const syncListeners = () => {
      if (!normalVisible()) { stopNormal(); return }
      if (normalListening) return
      normalListening = true
      if(selectedFields.indexOf(1)>=0)try { world.init(); worldReady = true } catch (_) {}
      const specs = [
        [battery, battery.event && battery.event.CHANGE !== undefined ? battery.event.CHANGE : hmSensor.event.CHANGE, () => updateSensorField(3)],
        [step, step.event && step.event.CHANGE !== undefined ? step.event.CHANGE : hmSensor.event.CHANGE, () => updateSensorField(4)],
        [distance, distance.event && distance.event.CHANGE !== undefined ? distance.event.CHANGE : hmSensor.event.CHANGE, () => updateSensorField(2)],
        [heart, lastEvent, updateHeartFields]
      ]
      if(selectedFields.indexOf(6)>=0){try{const calorie=this.sensors.CALORIE||sensor('CALORIE');specs.push([calorie,calorie.event&&calorie.event.CHANGE!==undefined?calorie.event.CHANGE:hmSensor.event.CHANGE,()=>updateSensorField(6)])}catch(_){}}
      specs.forEach(item => {
        if(item[0]===battery&&selectedFields.indexOf(3)<0)return
        if(item[0]===step&&selectedFields.indexOf(4)<0)return
        if(item[0]===distance&&selectedFields.indexOf(2)<0)return
        if (item[1] !== undefined) { item[0].addEventListener(item[1], item[2]); normalListeners.push(item) }
      })
    }
    const readChoice=(i,base,count,fallback)=>{try{const v=editors[i].getProperty(hmUI.prop.CURRENT_TYPE)-base;return v>=0&&v<count&&v===Math.floor(v)?v:fallback}catch(_){return fallback}}
    const refresh = (force = false) => {
      forceNormal=force && normalVisible()
      if(forceNormal){
        const choices=selectedFields.map((_,i)=>readChoice(i,100100+i*100,NEO_OPTIONS.fields.length,i))
        if(choices.join(',')!==selectedFields.join(',')){stopNormal();selectedFields=choices}
        mainColour=readChoice(6,100700,20,0);accentColour=readChoice(7,100720,20,7)
        backgroundColour=readChoice(8,100740,21,0);heightLines=readChoice(9,500000,2,1)
        weatherStyle=readChoice(10,100770,2,0);heartStyle=readChoice(11,100772,2,0)
        markerStyle=readChoice(12,100776,3,0)
        const key=[mainColour,accentColour,heartStyle,backgroundColour,heightLines,markerStyle].join(':')
        if(themeKey!==key){
          pulseSrc='theme/pulse-'+accentColour+'.png'
          set(background,hmUI.prop.MORE,{x:0,y:0,w:480,h:480,color:parseInt(NEO_OPTIONS.backgrounds[backgroundColour].hex,16)})
          set(contours,hmUI.prop.MORE,{x:0,y:0,src:'theme/contours-'+mainColour+'.png'})
          set(contours,hmUI.prop.VISIBLE,heightLines===1)
          set(edgeLines,hmUI.prop.MORE,{x:0,y:0,src:'theme/edges-'+mainColour+'.png'})
          set(dividers,hmUI.prop.MORE,{x:0,y:0,src:'theme/dividers-'+accentColour+'.png'})
          set(edgeLines,hmUI.prop.VISIBLE,markerStyle===0)
          set(dividers,hmUI.prop.VISIBLE,true)
          set(ticks,hmUI.prop.VISIBLE,markerStyle===1)
          set(weatherRail,hmUI.prop.MORE,{x:175,y:153,src:'theme/rail-'+mainColour+'-'+accentColour+'.png'})
          set(zeroBackground,hmUI.prop.MORE,patchProps('weather-zero/bg-'+backgroundColour+'.png'))
          set(zeroContours,hmUI.prop.MORE,patchProps('weather-zero/contours-'+mainColour+'.png'))
          set(zeroRail,hmUI.prop.MORE,patchProps('weather-zero/rail-'+mainColour+'-'+accentColour+'.png'))
          heartBars.forEach((bar,i)=>{bar.setProperty(hmUI.prop.MORE,zoneProps(i,7));bar.setProperty(hmUI.prop.VISIBLE,heartStyle===1)})
          classicBars.forEach((bar,i)=>{bar.setProperty(hmUI.prop.MORE,classicZoneProps(i,7));bar.setProperty(hmUI.prop.VISIBLE,heartStyle===0)})
          themeKey=key
        }
      }
      syncListeners()
      if (screen() === hmSetting.screen_type.AOD) {
        // The entire AOD minute path: read hour/minute and update changed
        // visible clock sprites only. No normal-mode reads or widget writes.
        updateTime(true, force)
      } else if (normalVisible()) {
        try { updateNormal(force) } finally { forceNormal=false }
      }
    }
    this.stopNormalRefresh = stopNormal
    // Native edit groups persist each independent selection on the watch.
    createWidget(hmUI.widget.WATCHFACE_EDIT_MASK,{x:0,y:0,w:480,h:480,src:'edit/classic-mask.png',show_level:hmUI.show_level.ONLY_EDIT})
    for(let i=0;i<13;i++){
      const base=i<6?100100+i*100:i===6?100700:i===7?100720:i===8?100740:i===9?500000:i===10?100770:i===11?100772:100776
      const items=i===8?NEO_OPTIONS.backgrounds:i===9?[{name:'Off'},{name:'On'}]:i===10||i===11?[{name:'Classic'},{name:'Neo'}]:i===12?[{name:'Edge lines'},{name:'Ticks'},{name:'None'}]:i>=6?NEO_OPTIONS.colours:NEO_OPTIONS.fields
      const initial=i===9?1:i===7?7:i>=6?0:i,order=[initial].concat(items.map((_,n)=>n).filter(n=>n!==initial))
      const w=NEO_OPTIONS.editWidths[i],x=Math.round((480-w)/2),y=NEO_OPTIONS.editTop+i*NEO_OPTIONS.editRowHeight
      const editProps={
        edit_id:i<6?201+i:i<=11?301+i:314,x,y,w,h:NEO_OPTIONS.editRowHeight,select_image:'edit/classic-select-'+i+'.png',un_select_image:'edit/classic-unselect-'+i+'.png',
        default_type:base+initial,
        optional_types:order.map(n=>{const title=i<6&&n===5?'Next sun event':items[n].name;return{type:base+n,preview:'edit/classic-row-'+i+'-'+n+'.png',title,title_en:title,title_sc:title,title_tc:title}}),count:items.length,
        tips_BG:'edit/tip.png',tips_x:0,tips_y:38-y,tips_width:w,tips_margin:4
      }
      // Same native interaction as Neo 1.0.11: fields open lists; colours
      // and simple toggles/styles cycle in-place, with no custom buttons.
      if(i<6)editProps.select_list={title_font_size:36,title_align_h:hmUI.align.CENTER_H,list_item_vspace:12,list_tips_text_font_size:34,list_tips_text_align_h:hmUI.align.LEFT}
      editors[i]=createWidget(hmUI.widget.WATCHFACE_EDIT_GROUP,editProps)
    }
    if(hmUI.widget.WATCHFACE_EDIT_FG_MASK)createWidget(hmUI.widget.WATCHFACE_EDIT_FG_MASK,{x:0,y:0,w:480,h:480,src:'edit/foreground.png',show_level:hmUI.show_level.ONLY_EDIT})
    icon=createWidget(hmUI.widget.IMG,{x:211,y:85,w:58,h:60,src:'homage/weather/25.png',show_level:hmUI.show_level.ONLY_NORMAL})
    listen(time, minuteEvent, () => refresh())
    refresh(true)
    // Last-created transparent hit target sits above the weather widgets.
    // Native data-type navigation opens the watch's built-in Weather app.
    createWidget(hmUI.widget.IMG_CLICK, {
      x: 105, y: 66, w: 270, h: 106,
      src: 'weather-wide-tap.png',
      type: hmUI.data_type.WEATHER_CURRENT,
      show_level: hmUI.show_level.ONLY_NORMAL
    })
    // Transparent hit zones: World-time rim slot opens Balance Timer, heart-rate area opens Health Overview.
    timerZones=TIMER_ZONE_BOXES.map(box=>{
      const zone=createWidget(hmUI.widget.IMG,{x:box[0],y:box[1],w:box[2],h:box[3],src:'weather-tap.png',show_level:hmUI.show_level.ONLY_NORMAL})
      zone.addEventListener(hmUI.event.CLICK_UP,()=>{if(normalVisible())hmApp.startApp({appid:TIMER_APP_ID,url:'page/index',name:'Balance Timer'})})
      return zone
    })
    updateTimerZones()
    const healthTap=createWidget(hmUI.widget.IMG,{x:158,y:300,w:164,h:54,src:'weather-tap.png',show_level:hmUI.show_level.ONLY_NORMAL})
    healthTap.addEventListener(hmUI.event.CLICK_UP,()=>{if(normalVisible())hmApp.startApp({appid:HEALTH_APP_ID,url:'page/index',name:'Health Overview'})})
    // Returning from AOD or another app must not depend on having received a
    // minute callback while this screen was inactive. Re-read and repaint now.
    createWidget(hmUI.widget.WIDGET_DELEGATE, {
      resume_call: () => { paused = false; refresh(true) },
      pause_call: () => { paused = true; stopNormal() }
    })
  },
  onDestroy() {
    if (this.stopNormalRefresh) this.stopNormalRefresh()
    ;(this.listeners || []).forEach(item => item[0].removeEventListener(item[1], item[2]))
  }
})
