// inject.js: runs in Steam's UI JavaScript context (SharedJSContext), injected by q1qamd through Steam's CEF debug port.
// Adds an "Oculus Quest" tab to the quick menu shown in VR (docs/steam-quick-menu.md, sections 3 and 4). Nothing of
// Valve's is modified on disk: the component that builds the tab list is wrapped in memory, found by the text of its
// source (the minified names change with each Steam update, the strings do not). Every step is in a try/catch: if a
// finder fails, the menu stays as Valve made it and the reason is the script's result (q1qamd logs it).
// window.__q1qamConfig = {port, token, icon} is put before this script by q1qamd (the icon is a data URI or "").
// The mechanism (patch the tab list of the quick menu) is the one of Decky Loader's frontend, rewritten here.
(async () => {
  'use strict';
  const CFG = window.__q1qamConfig || {};
  const VERSION = 2;
  const KEY = 100; // not in Steam's tab enum (0..8)
  try { window.__q1qam && window.__q1qam.deinit && window.__q1qam.deinit(); } catch (e) { /* the old one is gone */ }
  const S = { v: VERSION, arrays: new Set(), memos: [], notes: [] };
  window.__q1qam = S;
  const note = (...a) => { S.notes.push(a.join(' ')); };

  // ---- 1-2 (webpack): Steam's UI up to the client of 2026-12-16 beta: one webpack bundle (sp.js) whose module
  // registry gives the quick menu's module, its component and memos, and Steam's own components by their modules ----
  const findWebpack = () => {
    let req;
    window.webpackChunksteamui.push([[Symbol('q1qam')], {}, (r) => { req = r; }]);
    let modId = null, src = '';
    for (const id of Object.keys(req.m)) {
      let s;
      try { s = req.m[id].toString(); } catch (e) { continue; }
      if (s.includes('QuickAccess-Menu') && s.includes('QuickAccessMenuBrowserView')) { modId = id; src = s; break; }
    }
    if (!modId) return 'found QAM: no (module)';
    const ex = req(modId);
    const vals = Object.values(ex);
    const Ye = vals.find((v) => typeof v === 'function' && v.toString().includes('QuickAccess-Menu'));
    const memos = vals.filter((v) => v && v.$$typeof && typeof v.type === 'function' &&
      /QuickAccessMenu(BrowserView|Embedded)/.test(v.type.toString()));
    if (!Ye || !memos.length) return 'found QAM: no (component ' + !!Ye + ', memos ' + memos.length + ')';
    const idOf = (v) => { const m = src.match(new RegExp('(?:^|[^\\w$])' + v.replace(/\$/g, '\\$') + '=t\\((\\d+)\\)')); return m && m[1]; };
    const comp = (m, i, j) => { const id = idOf(m[i]); if (!id) throw new Error('no module for ' + m[i]); return req(id)[m[j]]; };
    const mF = src.match(/\(0,([\w$]+)\.jsxs\)\(([\w$]+)\.([\w$]+),\{id:"QuickAccess-Menu"/);
    const mS = src.match(/\(0,[\w$]+\.jsxs\)\(([\w$]+)\.([\w$]+),\{title:[\w$]+,children:\[\(0,[\w$]+\.jsx\)\(\1\.([\w$]+),\{children/);
    const mB = src.match(/\(([\w$]+)\.([\w$]+),\{onActivate:\(\)=>[\w$]+\.Settings\("System"\),bottomSeparator/);
    const mR = src.match(/([\w$]+)\.useRef\(/);
    if (!mF || !mS || !mR) return 'found QAM: yes, finders: Focusable ' + !!mF + ' Section ' + !!mS + ' React ' + !!mR;
    const jsxRt = req(idOf(mF[1]));
    const inModule = (marker, re) => {
      for (const id of Object.keys(req.m)) {
        let s;
        try { s = req.m[id].toString(); } catch (e) { continue; }
        if (!s.includes(marker)) continue;
        const m = s.match(re);
        if (!m) continue;
        const v = m[1].replace(/\$/g, '\\$');
        const mid = s.match(new RegExp('(?:^|[^\\w$])' + v + '=t\\((\\d+)\\)'));
        return mid ? req(mid[1])[m[2]] : null;
      }
      return null;
    };
    let Toggle = null, Slider = null, DialogButton = null;
    try {
      const mT = src.match(/\(([\w$]+)\.([\w$]+),\{checked:[\w$]+,onChange:/);
      Toggle = mT ? comp(mT, 1, 2) : null;
      Slider = inModule('#QuickAccess_Tab_Perf_LimitFrameRate"', /\(0,[\w$]+\.jsx\)\(([\w$]+)\.([\w$]+),\{className:[\w$]+,label:\(0,[\w$]+\.we\)\("#QuickAccess_Tab_Perf_LimitFrameRate"/);
    } catch (e) { note('led components:', e.message); }
    try {
      for (const id of Object.keys(req.m)) {
        let s2;
        try { s2 = req.m[id].toString(); } catch (e) { continue; }
        if (!s2.includes('"DialogButton"') || !s2.includes('"_DialogLayout"') || !s2.includes('"Secondary"')) continue;
        DialogButton = Object.values(req(id)).find((v) => v && v.render && /DialogButton[^]*Secondary/.test(v.render.toString()));
        if (DialogButton) break;
      }
    } catch (e) { note('button:', e.message); }
    return { how: 'webpack', React: req(idOf(mR[1])), jsx: jsxRt.jsx, jsxs: jsxRt.jsxs, Focusable: comp(mF, 2, 3),
      Section: comp(mS, 1, 2), Row: comp(mS, 1, 3), Button: mB ? comp(mB, 1, 2) : null, Toggle, Slider, DialogButton, Ye, memos };
  };

  // ---- 1-2 (modules): since the client of 2026-12-16 (beta), Steam's UI is native ES modules (library.js and
  // chunk~*.js files that import each other; no webpack, no sp.js; issue #113). The quick menu's module is the loaded
  // chunk whose text has its strings. Its own components (the menu, its memos) are not exported: the menu is found
  // when it is rendered (isYe below). Steam's components it uses are imported, so a name it uses is followed to the
  // chunk and the export it comes from, and that chunk imported again: a module already loaded is the same instance.
  // React and the JSX runtime are CommonJS modules bundled as functions that return their exports (X=interop(req())).
  // Section and Row may be local to the module: Section a div with its class, Row a component a factory makes from a
  // class (2026-12-18: `function rC(e){...className:r_t` and `iC=due(o_t)`).
  const findModules = async () => {
    const urls = [...new Set(performance.getEntriesByType('resource').map((e) => e.name)
      .filter((u) => /^https:\/\/steamloopback\.host\/(chunk~[0-9a-f]+|library)\.js(\?|$)/.test(u)))];
    // The first scan reads tens of MB. Remember just the two module paths.
    // Treat them as hints into this session's loaded resources, never as URLs to fetch.
    const hintKey = 'q1qam.modules.v1';
    const paths = urls.map(u => new URL(u).pathname);
    let hints = [];
    try {
      const saved = JSON.parse(window.localStorage.getItem(hintKey));
      if (Array.isArray(saved) && saved.length === 2) hints = saved.map(p => paths.indexOf(p));
    } catch { /* storage unavailable */ }
    const read = u => fetch(u).then(r => r.text()).catch(() => '');
    const isMenu = t => t.includes('QuickAccessMenuBrowserView') && t.includes('QuickAccess-Menu');
    // Check the dialog module through its loaded exports. Only the menu needs source text.
    const findButton = async k => {
      const ns = await import(urls[k]);
      return Object.values(ns).find(v => {
        try { return v && v.render && /DialogButton[^]*Secondary/.test(v.render.toString()); } catch { return false; }
      }) || null;
    };
    let [at, dialog] = hints;
    let menu, DialogButton = null;
    if (at >= 0 && dialog >= 0) {
      menu = await read(urls[at]);
      if (isMenu(menu)) {
        try { DialogButton = await findButton(dialog); } catch { /* fall back to scanning */ }
      }
    }
    let texts;
    if (!DialogButton) {
      texts = await Promise.all(urls.map((u, k) => k === at && menu ? menu : read(u)));
      at = texts.findIndex(isMenu);
      menu = texts[at];
    }
    if (at < 0) return 'found QAM: no (module, ' + urls.length + ' chunks)';
    const url = urls[at], src = menu;
    const imports = new Map(); // a name the module uses -> [the chunk it comes from, its export there]
    for (const m of src.matchAll(/import\{([^}]*)\}from"([^"]+)"/g)) {
      const file = new URL(m[2], url).href;
      for (const part of m[1].split(',')) {
        const [a, b] = part.split(' as ');
        if (a && a.trim()) imports.set((b || a).trim(), [file, a.trim()]);
      }
    }
    const esc = (v) => v.replace(/\$/g, '\\$');
    const get = async (l) => { const e = imports.get(l); return e ? (await import(e[0]))[e[1]] : undefined; };
    const I = '[\\w$]+', Q = '[`"]';
    const str = (v) => { const m = src.match(new RegExp('[,;\\s]' + esc(v) + '=' + Q + '([^`"]+)' + Q)); return m && m[1]; };
    const cjs = async (v) => {
      const m = src.match(new RegExp('(?:^|[^\\w$.])' + esc(v) + '=(?:' + I + '\\()?(' + I + ')\\(\\)'));
      const f = m && await get(m[1]);
      return typeof f === 'function' ? f() : undefined;
    };
    const mF = src.match(new RegExp('\\(0,(' + I + ')\\.jsxs\\)\\((' + I + '),\\{id:' + Q + 'QuickAccess-Menu' + Q));
    const mS = src.match(new RegExp('\\(0,' + I + '\\.jsxs\\)\\((' + I + '),\\{title:' + I + ',children:\\[\\(0,' + I + '\\.jsx\\)\\((' + I + '),\\{children'));
    const mR = src.match(new RegExp('[=,;\\s(](' + I + ')\\.memo\\(function\\(' + I + '\\)\\{[^]{0,300}QuickAccessMenuBrowserView'));
    if (!mF || !mS || !mR) return 'found QAM: yes, finders: Focusable ' + !!mF + ' Section ' + !!mS + ' React ' + !!mR;
    const React = await cjs(mR[1]), jsxRt = await cjs(mF[1]);
    if (!React || !React.useState || !jsxRt || !jsxRt.jsx) return 'found QAM: yes, React ' + !!(React && React.useState) + ', jsx ' + !!(jsxRt && jsxRt.jsx);
    const jsx = jsxRt.jsx;
    let Section = await get(mS[1]);
    if (!Section) {
      const m = src.match(new RegExp('function ' + esc(mS[1]) + '\\(' + I + '\\)\\{[^]{0,200}?className:(' + I + ')'));
      const c = m && str(m[1]);
      if (c) Section = (p) => jsx('div', { className: c, children: p.children });
    }
    let Row = await get(mS[2]);
    if (!Row) {
      const m = src.match(new RegExp('(?:^|[^\\w$.])' + esc(mS[2]) + '=(' + I + ')\\((' + I + ')\\)'));
      const make = m && await get(m[1]), c = m && str(m[2]);
      if (typeof make === 'function' && c) Row = make(c);
    }
    const mB = src.match(new RegExp('\\((' + I + '),\\{onActivate:\\(\\)=>' + I + '\\.Settings\\(' + Q + 'System' + Q + '\\),bottomSeparator'));
    let Toggle = null, Slider = null;
    try {
      const mT = src.match(new RegExp('\\((' + I + '),\\{checked:' + I + ',onChange:'));
      Toggle = mT ? await get(mT[1]) : null;
      const mSl = src.match(new RegExp('\\(0,' + I + '\\.jsx\\)\\((' + I + '),\\{className:' + I + ',label:(?:\\(0,' + I + '\\.' + I + '\\)|' + I + ')\\(' + Q + '#QuickAccess_Tab_Perf_LimitFrameRate' + Q));
      Slider = mSl ? await get(mSl[1]) : null;
    } catch (e) { note('led components:', e.message); }
    if (!DialogButton) {
      for (let k = 0; k < urls.length; k++) {
        if (!texts[k].includes('DialogButton') || !texts[k].includes('Secondary')) continue;
        try { DialogButton = await findButton(k); } catch (e) { note('button:', e.message); }
        if (DialogButton) {
          try { window.localStorage.setItem(hintKey, JSON.stringify([paths[at], paths[k]])); } catch { /* optional */ }
          break;
        }
      }
    }
    return { how: 'modules', React, jsx, jsxs: jsxRt.jsxs, Focusable: await get(mF[2]), Section, Row,
      Button: mB ? await get(mB[1]) : null, Toggle, Slider, DialogButton, Ye: null, memos: [] };
  };

  try {
    const found = window.webpackChunksteamui ? findWebpack() : await findModules();
    if (typeof found === 'string') return found;
    const { React, jsx, jsxs, Focusable, Section, Row, Button, Toggle, Slider, DialogButton, memos } = found;
    let Ye = found.Ye; // the menu's component: known here (webpack), or when first seen rendered (modules)
    if (!React || !jsx || !Focusable || !Section || !Row) {
      return 'found QAM: yes (' + found.how + '), components missing: React ' + !!React + ', jsx ' + !!jsx + ', Focusable ' +
        !!Focusable + ', Section ' + !!Section + ', Row ' + !!Row;
    }
    const haveLed = !!(Toggle && Slider);

    // ---- 3. the local service ----
    const api = (method, path, body) => fetch('http://127.0.0.1:' + CFG.port + path, {
      method, headers: { 'X-Q1QAM-Auth': CFG.token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }).then((r) => r.json().then((j) => ({ ok: r.ok, j })));

    // ---- 4. our tab ----
    class Boundary extends React.Component {
      constructor(p) { super(p); this.state = { bad: false }; }
      static getDerivedStateFromError() { return { bad: true }; }
      componentDidCatch(e) { note('error in our UI' + (this.props.name ? ' (' + this.props.name + ')' : '') + ':', e && e.message); }
      render() { return this.state.bad ? null : this.props.children; }
    }
    // Hands and controllers: one Steam button, only when hand tracking is on and the automatic switch is off.
    const Panel = () => {
      const [st, setSt] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const last = React.useRef('');
      // a state is set only when it changed: no repaint of the menu while nothing happens
      const refresh = React.useCallback(() => api('GET', '/state').then((r) => {
        const j = r.ok ? r.j : null;
        const k = JSON.stringify(j);
        if (k !== last.current) { last.current = k; setSt(j); }
      }).catch(() => {}), []);
      React.useEffect(() => {
        refresh();
        const t = setInterval(refresh, 2000); // the popup's contents exist only while the menu is open
        return () => clearInterval(t);
      }, [refresh]);
      if (!st || !st.handTracking || st.handAutoSwitch) return null;
      const hands = st.mode === 'hands';
      // busy until the driver reports the new mode (or 4 s): with one look 700 ms later, a switch that took longer
      // still showed the old label and asked for a second press
      const toggle = () => {
        if (busy) return;
        setBusy(true);
        const want = hands ? 'controllers' : 'hands';
        const t0 = Date.now();
        const wait = () => api('GET', '/state').then((r) => {
          if ((r.ok && r.j.mode === want) || Date.now() - t0 > 4000) { refresh(); setBusy(false); }
          else setTimeout(wait, 250);
        }).catch(() => setBusy(false));
        api('POST', '/hands', { mode: want }).then(() => setTimeout(wait, 250)).catch(() => setBusy(false));
      };
      const label = hands ? 'Switch to Controllers' : 'Switch to Hand Tracking';
      const btn = DialogButton
        ? jsx(DialogButton, { onClick: toggle, disabled: busy, children: label })
        : jsx(Focusable, { focusable: true, onActivate: toggle, style: { padding: '8px 12px' }, children: label });
      return jsx(Section, { children: jsx(Row, { children: btn }) });
    };
    // The power LED (docs/power-led.md): the toggle, and the effect with the settings it has, from what q1qamd lists.
    const PRESETS = [['Red', 'ff0000'], ['Orange', 'ff4600'], ['Yellow', 'ffc800'], ['Green', '00ff00'], ['Cyan', '00ffff'],
      ['Blue', '0000ff'], ['Purple', '8000ff'], ['Magenta', 'ff00ff'], ['Pink', 'ff3070'], ['Warm white', 'ff8030'], ['White', 'ffffff']];
    const DEFAULT_COLORS = ['ff0000', '00ff00', '0000ff'];
        const sl = (key, props) => jsx(Boundary, { name: 'slider ' + key, children: jsx(Slider, props) }, key);
    const LedPanel = () => {
      const [led, setLed] = React.useState(null);
      const pend = React.useRef({});
      const tm = React.useRef(null);
      React.useEffect(() => {
        api('GET', '/led').then((r) => setLed(r.ok && !r.j.err ? r.j : null)).catch(() => setLed(null));
        return () => clearTimeout(tm.current);
      }, []);
      // sliders send a value per step: one request 300 ms after the last change
      const send = (patch, now) => {
        setLed((l) => ({ ...l, ...patch }));
        Object.assign(pend.current, patch);
        clearTimeout(tm.current);
        const go = () => { const p = pend.current; pend.current = {}; api('POST', '/led', p).catch(() => {}); };
        if (now) go(); else tm.current = setTimeout(go, 300);
      };
      // the LED's colour now, 4 times a second while this section is shown; the dot is repainted only when it changes
      const [dot, setDot] = React.useState('000000');
      const lastDot = React.useRef('');
      React.useEffect(() => {
        const t = setInterval(() => api('GET', '/led/color').then((r) => {
          if (r.ok && r.j.color !== lastDot.current) { lastDot.current = r.j.color; setDot(r.j.color); }
        }).catch(() => {}), 250);
        return () => clearInterval(t);
      }, []);
      if (!led) return null;
      const fx = led.effects.find((e) => e.name === led.effect) || {};
      const rows = [jsx(Row, { children: jsx(Boundary, { name: 'toggle', children: jsx(Toggle, { label: 'Override Power LED', checked: led.override,
        description: 'Off: the LED shows the battery. On: the effect below.', bottomSeparator: 'none',
        onChange: (v) => send({ override: v ? 1 : 0 }, true) }) }) }, 'ov')];
      rows.splice(1, 0, jsx(Row, { children: jsxs('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' }, children: [
        jsx('div', { style: { width: '14px', height: '14px', borderRadius: '7px', background: '#' + dot, border: '1px solid #8a8a8a' } }),
        jsx('div', { style: { fontSize: '13px', opacity: 0.8 }, children: 'Power LED now' })] }) }, 'dot'));
      // choices are Steam's slider with the option names as its value text (its dropdown needs a context of its own)
      const pick = (key, label, opts, cur, onPick) => {
        const i = Math.max(0, opts.findIndex((o) => o.data === cur));
        return sl(key, { label, value: i, min: 0, max: opts.length - 1, step: 1, showValue: true, renderValue: (v) => (opts[v] || opts[i]).label,
          layout: 'below', bottomSeparator: 'none', onChange: (v) => { if (opts[v] && opts[v].data !== cur) onPick(opts[v].data); } });
      };
      if (led.override) {
        rows.push(pick('fx', 'Effect', led.effects.map((e) => ({ data: e.name, label: e.name.replace(/_/g, ' ') })), led.effect, (d) => send({ effect: d })));
        for (let i = 0; i < (fx.colors || 0); i++) {
          const cur = led.colors[i] || '';
          const opts = PRESETS.map(([n, h]) => ({ data: h, label: n }));
          if (cur && !PRESETS.some(([, h]) => h === cur)) opts.push({ data: cur, label: '#' + cur });
          if (!cur) opts.unshift({ data: '', label: 'Effect default' });
          rows.push(pick('c' + i, fx.colors > 1 ? 'Colour ' + (i + 1) : 'Colour', opts, cur,
            (d) => { if (d) send({ colors: Array.from({ length: fx.colors }, (_, j) => (j === i ? d : led.colors[j] || DEFAULT_COLORS[j])) }); }));
        }
        if (fx.source) rows.push(pick('src', 'Load of', [{ data: 'gpu', label: 'GPU' }, { data: 'cpu', label: 'CPU' }], led.source, (d) => send({ source: d })));
        if (fx.speed) rows.push(sl('sp', { label: 'Speed', value: led.speed, min: 0.25, max: 4, step: 0.25, showValue: true, valueSuffix: 'x',
          layout: 'below', bottomSeparator: 'none', onChange: (v) => send({ speed: v }) }));
        if (fx.floor) rows.push(sl('fl', { label: 'Dimmest level', value: Math.round(led.floor * 100), min: 0, max: 100, step: 5, showValue: true, valueSuffix: '%',
          layout: 'below', bottomSeparator: 'none', onChange: (v) => send({ floor: v / 100 }) }));
        if (led.effect !== 'off') rows.push(sl('br', { label: 'Brightness', value: Math.round(led.brightness * 100), min: 1, max: 100, step: 1, showValue: true, valueSuffix: '%',
          layout: 'below', bottomSeparator: 'none', onChange: (v) => send({ brightness: v / 100 }) }));
      }
      return jsxs(Section, { children: rows });
    };
    const icon = CFG.icon
      ? jsx('div', { style: { width: '30px', height: '24px', margin: '12px 10px', background: 'currentColor', // same 24 px band and margins as Steam's SVG tab icons (centred in the 48 px button)
         WebkitMaskImage: 'url(' + CFG.icon + ')',
        WebkitMaskSize: 'contain', WebkitMaskRepeat: 'no-repeat', WebkitMaskPosition: 'center' } })
      : jsx('svg', { width: 30, height: 24, viewBox: '0 0 30 24', style: { display: 'block', margin: '12px 10px' }, // no icon given: a plain ring logo in the same box
        children: jsx('rect', { x: 2, y: 4, width: 26, height: 16, rx: 8, fill: 'none', stroke: 'currentColor', strokeWidth: 4 }) });
    const entry = {
      key: KEY, strTitle: 'Oculus Quest', title: jsx('div', { children: 'Oculus Quest' }),
      tab: jsx(Boundary, { children: icon }), panel: jsx(Boundary, { children: jsxs(React.Fragment, { children: [jsx(Panel, {}, 'hands'),
        haveLed ? jsx(Boundary, { children: jsx(LedPanel, {}) }, 'led') : null] }) }),
      vrPopupSize: 'fit-content', vrLocation: 'quick-access-menu',
    };

    // ---- 5. the patch: our component replaces the menu's, calls it, and adds the tab to the tree it returns ----
    // In VR the menu is `jsx(Ye, {vr:true,...})`, built as the popupContents prop of the dashboard bar's quick menu
    // button (a component local to its module, with the strings "VRDashboard_QuickAccessMenu" and "popupContents").
    // Nothing exports that button, and the module's export of Ye is a read-only getter, so the types are swapped on
    // React's fibers (what Decky does for its patch of an already rendered tree): the button's function by a wrapper
    // that retypes the Ye element it returns, and Ye itself on a menu already open. A re-scan (q1qamd calls rescan()
    // every 10 s) catches a button mounted later, e.g. after SteamVR restarted.
    const findTabProps = (n, d) => {
      if (!n || typeof n !== 'object' || d > 14) return null;
      if (Array.isArray(n)) { for (const c of n) { const r = findTabProps(c, d + 1); if (r) return r; } return null; }
      if (n.props) {
        if (Array.isArray(n.props.tabs)) return n.props;
        return findTabProps(n.props.children, d + 1);
      }
      if (n.children) return findTabProps(n.children, d + 1); // a portal
      return null;
    };
    // The menu's component: Ye when known; else the first function rendered whose source makes the menu's root element
    // (the quick menu module's own, not exported since Steam's UI is ES modules), which becomes Ye.
    const yeKind = new Map();
    const isYe = (f) => {
      if (typeof f !== 'function') return false;
      if (Ye) return f === Ye;
      if (f.__q1qamOrig || f.__q1qamMenu) return false;
      let k = yeKind.get(f);
      if (k === undefined) {
        k = false;
        try { k = /id:[`"]QuickAccess-Menu[`"]/.test(Function.prototype.toString.call(f)); } catch (e) { /* native */ }
        yeKind.set(f, k);
      }
      if (k) Ye = f;
      return k;
    };
    const removeEntry = tabs => {
      S.arrays.delete(tabs);
      const i = tabs.indexOf(entry);
      if (i >= 0) tabs.splice(i, 1);
    };
    const W = function Q1QAMMenu(props) {
      const [retried, retry] = React.useState(false);
      const ret = Ye(props);
      let tabs, needsRetry = false;
      try {
        const menu = findTabProps(ret, 0);
        tabs = menu?.tabs;
        if (tabs && !tabs.some(t => t && t.key === KEY)) {
          // Steam reads the active tab before we add ours. A valid built-in tab is already ready.
          needsRetry = !tabs.some(t => t && t.key === menu.activeTab);
          const own = tabs.find(t => t?.title?.props?.locId);
          if (own && !entry.titled) { entry.title = jsx(own.title.type, { locId: 'Oculus Quest' }); entry.titled = true; }
          tabs.push(entry);
        }
        if (!tabs) note('no tab list in the menu');
      } catch (e) { note('tab list:', e.message); }
      // Each popup mounts its own array of React elements. Only keep live ones for deinit.
      React.useEffect(() => {
        if (!tabs?.includes(entry)) return;
        S.arrays.add(tabs);
        if (needsRetry && !retried) retry(true);
        return () => removeEntry(tabs);
      }, [tabs]);
      return ret;
    };
    W.__q1qamMenu = true;
    const retype = (n, d) => {
      if (!n || typeof n !== 'object' || d > 14) return;
      if (Array.isArray(n)) { n.forEach((c) => retype(c, d + 1)); return; }
      if (isYe(n.type)) { n.type = W; return; }
      if (n.props) {
        if (n.props.popupContents) retype(n.props.popupContents, d + 1);
        retype(n.props.children, d + 1);
      } else if (n.children) retype(n.children, d + 1);
    };
    const wrapper = (orig) => {
      const w = function () { const ret = orig.apply(this, arguments); try { retype(ret, 0); } catch (e) { note('retype:', e.message); } return ret; };
      w.__q1qamOrig = orig;
      return w;
    };
    const wrappers = new Map(); // original function -> our wrapper, for the button and the memo components
    for (const m of memos) {
      const orig = m.type;
      m.type = wrapper(orig);
      wrappers.set(orig, m.type);
      S.memos.push([m, orig]);
    }
    const kinds = new Map(); // function -> is it the VR quick menu button
    const isButton = (f) => {
      let k = kinds.get(f);
      if (k === undefined) {
        k = false;
        if (!f.__q1qamOrig && !f.__q1qamMenu && f !== Ye) {
          try { const s = Function.prototype.toString.call(f); k = s.includes('VRDashboard_QuickAccessMenu') && s.includes('popupContents'); } catch (e) { /* native */ }
        }
        kinds.set(f, k);
      }
      return k;
    };
    const memoSeen = new Set(memos);
    S.swapped = [];
    // Use Steam's static focus outline from the first paint. The animated one
    // starts transparent and keeps redrawing the whole VR page after the pointer stops.
    // On Quest, even a 1 ms transition kept Chromium capturing intermediate
    // frames. Apply the final styles immediately on known Library and Home
    // elements. Leave the rest of the window's transitions alone.
    const instant = ' { transition-duration: 0s !important; }';
    let focusDoc, focusStyle, tileCSS, titleCSS, tile, badge, glowCSS;
    let seenSheets, barCSS, barStyle, pageCSS, bannerCSS;
    const watchBar = doc => {
      if (barStyle?.isConnected && barStyle.ownerDocument === doc && barStyle.textContent === barCSS) return;
      barStyle?.remove();
      barStyle = undefined;
      if (!barCSS || !doc?.head) return;
      barStyle = doc.createElement('style');
      barStyle.textContent = barCSS;
      doc.head.append(barStyle);
    };
    const watchFocus = doc => {
      if (focusDoc !== doc) {
        focusStyle?.remove();
        focusStyle = undefined;
        tileCSS = titleCSS = tile = badge = glowCSS = barCSS = pageCSS = bannerCSS = '';
        focusDoc = doc;
        seenSheets = new WeakSet();
      }
      if (!doc || (tileCSS && titleCSS && badge && glowCSS && barCSS && pageCSS && bannerCSS &&
          focusStyle?.isConnected)) return;
      for (const sheet of doc.styleSheets || []) {
        if (seenSheets.has(sheet)) continue;
        let rules;
        try { rules = sheet.cssRules; } catch { continue; }
        if (!rules.length) continue;
        seenSheets.add(sheet);
        // Steam normally puts the paired states next to one another.
        // Fall back to a search if a client update reorders the sheet.
        const paired = (i, match) => rules[i] && match(rules[i]) ? rules[i] : Array.prototype.find.call(rules, match);
        for (let i = 0; i < rules.length; i++) {
          const rule = rules[i];
          const sel = rule.selectorText;
          if (!sel || sel[0] !== '.') continue;
          if (sel.includes(' ') && !sel.endsWith('::before') && !sel.endsWith('.Focusable:focus')) continue;
          const s = rule.style;
          // Crossing the wide Home banner repaints the entire VR page for
          // a 2% zoom. Require the corresponding hover rule before changing it.
          if (!bannerCSS && /^\.[\w-]+$/.test(sel) && s.height === '215px' && s.width === '100%' &&
              s.position === 'relative' && s.display === 'none' && s.overflow === 'hidden' &&
              s.transform === 'scale(1)' && s.transitionProperty === 'transform' &&
              s.transitionDuration === '0.15s' && s.transitionTimingFunction === 'ease-in-out' &&
              paired(i + 2, r => r.selectorText === sel + ':hover' && r.style.transform === 'scale(1.02)'))
            bannerCSS = '.BasicUI ' + sel + instant;
          // The incoming page waits for a 200 ms exit, then fades in for
          // 600 ms. Keep transition events for Steam's page lifecycle.
          if (!pageCSS && /^\.[\w-]+\.[\w-]+$/.test(sel) && s.opacity === '1' &&
              s.transform === 'scale(1)' && s.transitionProperty === 'opacity, transform' &&
              s.transitionDuration === '0.6s, 0.6s' && s.transitionDelay === '0.2s, 0.2s') {
            const prefix = sel.slice(0, sel.lastIndexOf('.') + 1);
            const exit = paired(i + 2, r => r.selectorText?.startsWith(prefix) &&
              /^[\w-]+$/.test(r.selectorText.slice(prefix.length)) && r.style.opacity === '0' &&
              r.style.pointerEvents === 'none' && r.style.transform === 'scale(0.95)' &&
              r.style.transitionProperty === s.transitionProperty && r.style.transitionDuration === '0.2s');
            // Home's children can override their parent's pointer-events:
            // none and intercept input until Steam unmounts the invisible page.
            if (exit)
              pageCSS = '.BasicUI ' + sel + ', .BasicUI ' + exit.selectorText +
                ' { transition-delay: 0s !important; transition-duration: 1ms !important; }' +
                '.BasicUI ' + exit.selectorText + ' * { pointer-events: none !important; }';
          }
          // The bar uses the same stylesheet, but has a separate document.
          // Match its button and highlight together here to avoid scanning a
          // second copy of 23k rules. Only the VR bar receives this override.
          if (!barCSS && sel.endsWith('::before') && /^\.[\w-]+ \.[\w-]+::before$/.test(sel) &&
              s.position === 'absolute' && s.borderRadius === '9001px' && s.opacity === '0' &&
              s.transitionProperty === 'opacity, background-color, transform' &&
              s.transitionDuration === '0.15s, 0.15s, 0.15s') {
            const button = sel.slice(0, -'::before'.length);
            const b = paired(i - 1, r => r.selectorText === button)?.style;
            if (b?.position === 'relative' && b.borderRadius === s.borderRadius && b.height === '2em' &&
                b.transitionProperty === 'color' && b.transitionDuration === '0.15s')
              barCSS = button + ', ' + sel + instant;
          }
          // A tile's badge and its row's glow keep the entire VR texture updating
          // for 600 and 400 ms respectively after the tile itself has settled.
          if (!badge && /^\.[\w-]+$/.test(sel) && s.borderRadius === '20px' && s.display === 'flex' &&
              s.backgroundColor === 'rgba(0, 0, 0, 0.7)' && s.backdropFilter === 'blur(100px)')
            badge = sel;
          if (!glowCSS && /^\.[\w-]+$/.test(sel) && s.transitionProperty === 'opacity' &&
              s.transitionDuration === '0.4s' && s.transitionTimingFunction === 'ease-in-out' &&
              s.position === 'absolute' && s.zIndex === '-1' && s.width === '10px' && s.height === '30px' &&
              s.opacity === '0') {
            const prefix = '.gpfocuswithin ~ ' + sel + ', :hover ~ ' + sel + ', ' + sel + '.';
            if (paired(i + 1, r => r.selectorText?.startsWith(prefix) && r.style.opacity === '0.5'))
              glowCSS = '.BasicUI ' + sel + instant;
          }
          // The title under a Library row starts moving 140 ms after hover.
          // Require both its hidden style and Steam's matching reveal selector.
          if (!titleCSS && /^\.[\w-]+$/.test(sel) && s.height === '52px' && s.paddingTop === '14px' &&
              s.pointerEvents === 'none' && s.opacity === '0' && s.visibility === 'hidden' &&
              s.transform === 'translateY(4px)' && s.transitionProperty === 'transform, opacity' &&
              s.transitionDuration === '0.5s') {
            const prefix = '.gpfocuswithin > ' + sel + ', :hover ~ ' + sel + ', ' + sel + '.';
            const reveal = paired(i + 1, r => r.selectorText?.startsWith(prefix));
            if (reveal?.style.transitionDelay === '0.14s' && reveal.style.opacity === '1' &&
                reveal.style.visibility === 'visible' && reveal.style.transform === 'translateY(-4px)')
              titleCSS = '.BasicUI ' + sel + ' { transition-delay: 0s !important; transition-duration: 0s !important; }';
          }
          if (tileCSS || !/^\.BasicUI \.[\w-]+\.Focusable:focus$/.test(sel)) continue;
          if (s.outlineStyle !== 'solid' || s.outlineWidth !== '2px' ||
              s.animationIterationCount !== '1, 1, 20' || s.animationDuration !== '0.4s, 0.4s, 1.2s' ||
              s.animationDelay !== '0s, 0s, 0.4s') continue;
          // The pointer removes .Focusable, so target the tile in both directions.
          tile = sel.slice(0, -'.Focusable:focus'.length);
          tileCSS = sel + ' { animation: none !important; }' +
            tile + instant;
          // Gamepad focus also pulses a separate layer for a second after
          // navigation. Keep Steam's final opacity and the focus outline.
          const pulse = tile + '.gpfocus::after';
          const layer = paired(i - 3, r => r.selectorText === pulse)?.style;
          if (layer?.animationDuration === '1s' && layer.animationIterationCount === '1' &&
              layer.opacity === '0.8' && layer.transitionProperty === 'opacity' &&
              layer.transitionDuration === '0.3s')
            tileCSS += tile + '::after { animation: none !important; transition-duration: 0s !important; }';
        }
      }
      const badgeCSS = tile && badge ? tile + ' ' + badge + instant : '';
      const css = tileCSS + titleCSS + badgeCSS + glowCSS + pageCSS + bannerCSS;
      if (!css || (focusStyle?.isConnected && focusStyle.textContent === css)) return;
      if (!focusStyle) focusStyle = doc.createElement('style');
      focusStyle.textContent = css;
      if (!focusStyle.isConnected) doc.head.append(focusStyle);
    };
    // On Quest the 500 ms colour pulse on a focused tab uploads the whole
    // 450x1536 overlay repeatedly. Finish it before the first captured frame.
    // The popup document can outlive a menu open and change on a VR restart.
    const tabStyles = new Map();
    const watchTabs = popups => {
      const live = new Set();
      for (const popup of popups || []) {
        if (!popup.m_rgParams?.strVROverlayKey?.startsWith('valve.steam.gamepadui.barpopup.')) continue;
        const doc = popup.window?.document;
        if (!doc?.head) continue;
        live.add(doc);
        if (tabStyles.get(doc)?.isConnected) continue;
        const style = doc.createElement('style');
        style.textContent = '#QuickAccess-Menu [role=tablist] > [role=tab] { animation-duration: 1ms !important; }';
        doc.head.append(style);
        tabStyles.set(doc, style);
      }
      for (const [doc, style] of tabStyles) {
        if (live.has(doc)) continue;
        style.remove();
        tabStyles.delete(doc);
      }
    };
    // Home asks its virtualized Recent Games row for 19 extra cards in
    // either direction. Build four ahead and retain every card already
    // reached. Dropping the focused card makes Steam scroll back to it.
    let rowDoc, restoreRow;
    const recentRow = p => p?.rowCount === 1 && p.columnCount === 20 && p.overscanColumnCount === 19 &&
      p.width === 1280 && p.height === 368 && p.rowHeight === 310 && p.containerRole === 'list' &&
      typeof p.columnWidth === 'function' && typeof p.overscanIndicesGetter === 'function';
    const watchRow = doc => {
      if (rowDoc !== doc) {
        restoreRow?.();
        restoreRow = undefined;
        rowDoc = doc;
      }
      if (restoreRow || !doc || window.location?.pathname !== '/routes/library/home') return;
      const el = doc.querySelector?.('.ReactVirtualized__Grid');
      if (!el) return;
      const key = Object.keys(el).find(k => k.startsWith('__reactFiber'));
      const grid = key && el[key]?.return?.stateNode;
      if (grid?._scrollingContainer !== el || !recentRow(grid.props)) return;
      const proto = Object.getPrototypeOf(grid), original = proto._calculateChildrenToRender;
      if (typeof original !== 'function' || !Object.hasOwn(proto, '_calculateChildrenToRender')) return;
      const rowClass = grid.props.className;
      const last = new WeakMap();
      last.set(grid, 19); // Never shrink the row used for discovery.
      const inMain = instance => {
        // Several Steam windows share the grid class. Check the nearest
        // React portal even on the first render, before the DOM ref exists.
        for (let f = instance._reactInternals; f; f = f.return)
          if (f.tag === 4) return f.stateNode?.containerInfo?.ownerDocument === doc;
        return false;
      };
      const calculate = function (props, ...rest) {
        if (!recentRow(props) || props.className !== rowClass || last.get(this) === 19 || !inMain(this))
          return original.apply(this, arguments);
        const columns = this.state?.instanceProps?.columnSizeAndPositionManager;
        if (typeof columns?.getSizeAndPositionOfCell !== 'function') return original.apply(this, arguments);
        // Unmeasured cards default to 100 px, shortening the scroll range.
        // Compute sizes through the grid's normal cache without mounting them.
        try { columns.getSizeAndPositionOfCell(19); } catch { return original.apply(this, arguments); }
        const overscanIndicesGetter = range => {
          const indices = props.overscanIndicesGetter(range);
          if (range.cellCount !== 20 || !Number.isInteger(range.stopIndex) ||
              indices.overscanStartIndex !== 0 || indices.overscanStopIndex !== 19)
            return indices;
          const end = Math.min(19, Math.max(last.get(this) ?? 0, range.stopIndex + 4, props.scrollToColumn ?? 0));
          last.set(this, end);
          return { ...indices, overscanStopIndex: end };
        };
        return original.call(this, { ...props, overscanIndicesGetter }, ...rest);
      };
      proto._calculateChildrenToRender = calculate;
      restoreRow = () => {
        if (proto._calculateChildrenToRender === calculate) proto._calculateChildrenToRender = original;
      };
    };
    S.rescan = () => {
      try { watchTabs(window.g_PopupManager?.GetPopups?.()); } catch { /* popup closing */ }
      try { scanPan(); } catch (e) { restorePan(); }
      try { watchRow(focusDoc); } catch (e) { note('recent row:', e.message); }
      let n = 0;
      try {
        const rootEl = document.getElementById('root');
        const rk = rootEl && Object.keys(rootEl).find((k) => k.startsWith('__reactContainer'));
        if (!rk) return 0;
        let f = rootEl[rk];
        while (f.return) f = f.return;
        const st = [f];
        while (st.length) {
          const x = st.pop();
          if (x.sibling) st.push(x.sibling);
          if (x.child) st.push(x.child);
          for (const fb of [x, x.alternate]) {
            if (!fb) continue;
            // the quick menu's memo components, not exported since Steam's UI is ES modules: found on their fibers
            const et = fb.elementType;
            if (et && et.$$typeof && typeof et.type === 'function' && !memoSeen.has(et)) {
              memoSeen.add(et);
              let src = '';
              try { src = Function.prototype.toString.call(et.type); } catch (e) { /* native */ }
              if (/QuickAccessMenu(BrowserView|Embedded)/.test(src)) {
                const orig = et.type;
                et.type = wrapper(orig);
                wrappers.set(orig, et.type);
                S.memos.push([et, orig]);
              }
            }
            const t = fb.type;
            if (typeof t === 'function') {
              let w = wrappers.get(t);
              if (!w && isButton(t)) { w = wrapper(t); wrappers.set(t, w); }
              if (w && t !== w && !t.__q1qamOrig) { S.swapped.push([fb, t]); fb.type = w; n++; }
              else if (isYe(t)) { S.swapped.push([fb, t]); fb.type = W; fb.elementType = W; n++; }
            }
            // an element already built with the old type (the popup's contents, not mounted yet)
            for (const p of [fb.memoizedProps, fb.pendingProps]) {
              if (p && p.popupContents && isYe(p.popupContents.type)) { p.popupContents.type = W; n++; }
            }
          }
        }
      } catch (e) { note('rescan:', e.message); }
      S.swappedTotal = (S.swappedTotal || 0) + n;
      return n;
    };
    let pan;
    const isBackground = (w, anim) => {
      if (anim === pan?.a && pan.effect && anim.effect === pan.effect) return anim.playState === 'running';
      const e = anim.effect, el = e?.target;
      if (!(anim instanceof w.CSSAnimation) || anim.playState !== 'running' || el?.tagName !== 'SECTION' ||
          el.clientWidth !== w.innerWidth || el.clientHeight !== w.innerHeight || e.pseudoElement) return false;
      const t = e.getTiming(), keys = e.getKeyframes();
      return t.duration === 60000 && t.iterations === Infinity && keys.length >= 2 &&
        keys.every(k => 'backgroundPositionX' in k && 'backgroundPositionY' in k && Object.keys(k).every(p =>
          ['offset', 'computedOffset', 'easing', 'composite', 'backgroundPositionX', 'backgroundPositionY'].includes(p)));
    };
    // 2026-12-20: repainting the sign-in background each frame takes over half a core
    // (docs/performance.md). Move the same image on its own layer. Keep the CSSAnimation
    // so the reverse trip, current time and off-head pause all follow Steam's clock.
    const restorePan = () => {
      if (!pan) return;
      const { a, original, effect, style, image } = pan;
      pan = null;
      image.onload = null;
      if (!style) return;
      style.remove();
      original.target.removeAttribute('data-q1pan');
      if (a.effect === effect) a.effect = original;
    };
    const scanPan = () => {
      const w = window.g_PopupManager?.GetPopupForVROverlayKey?.('valve.steam.gamepadui.main')?.window;
      watchFocus(w?.document);
      watchBar(window.g_PopupManager?.GetPopupForVROverlayKey?.('valve.steam.gamepadui.bar')?.window?.document);
      const list = w?.document.getAnimations() || [];
      if (pan && list.includes(pan.a) && pan.a.effect === (pan.effect || pan.original) &&
          pan.original.target.clientWidth === 1280 && pan.original.target.clientHeight === 720 &&
          w.getComputedStyle(pan.original.target).backgroundImage === pan.bg) return;
      restorePan();
      if (w?.innerWidth !== 1280 || w.innerHeight !== 720) return;
      const a = list.find(anim => isBackground(w, anim));
      if (!a) return;
      const original = a.effect, el = original.target, t = original.getTiming(), keys = original.getKeyframes();
      if (keys.length !== 2 || t.direction !== 'alternate' || t.easing !== 'linear' ||
          !keys.every(k => k.easing === 'linear') || keys[0].backgroundPositionX !== '0px' ||
          keys[0].backgroundPositionY !== '100%' || keys[1].backgroundPositionX !== '100%' ||
          keys[1].backgroundPositionY !== '0px') return;
      const cs = w.getComputedStyle(el), url = /^url\("([^"]+)"\)$/.exec(cs.backgroundImage);
      if (!url || cs.position !== 'absolute' || cs.backgroundSize !== '160%' ||
          w.getComputedStyle(el, '::before').content !== 'none') return;
      const image = new w.Image();
      pan = { a, original, image, bg: cs.backgroundImage };
      image.onload = () => {
        if (pan?.image !== image || a.effect !== original || image.naturalWidth !== 1920 ||
            image.naturalHeight !== 1080 || w.getComputedStyle(el).backgroundImage !== pan.bg) return;
        try {
          // A 160% background over a 16:9 window travels 60/160 of its own size.
          const style = pan.style = w.document.createElement('style');
          style.textContent = `
            section[data-q1pan] { background-size: 0 0 !important; isolation: isolate; overflow: clip; }
            section[data-q1pan]::before { content: ""; position: absolute; inset: 0 auto auto 0;
              width: 160%; height: 160%; pointer-events: none; z-index: -1;
              background-image: inherit; background-size: 100% 100%; }`;
          w.document.head.append(style);
          el.setAttribute('data-q1pan', '');
          if (w.getComputedStyle(el, '::before').width !== '2048px') return restorePan();
          pan.effect = new w.KeyframeEffect(el, [
            { transform: 'translate(0, -37.5%)' }, { transform: 'translate(-37.5%, 0)' },
          ], { ...t, pseudoElement: '::before' });
          a.effect = pan.effect;
        } catch (e) { restorePan(); }
      };
      image.src = url[1];
    };
    // 2026-12-20: Steam's full-page background kept repainting off-head (1.86 cores of
    // steamwebhelper CPU, 0.21 at rate zero). CSS names change with each Steam update.
    // Setup uses several translating layers. Restrict the match to the network step.
    const isSetupLayer = (w, a) => {
      if (window.location?.pathname !== '/routes/oobe/1/network' || !(a instanceof w.CSSAnimation) ||
          a.playState !== 'running' || a.effect?.getTiming().iterations !== Infinity) return false;
      const keys = a.effect.getKeyframes();
      return keys.some(k => k.transform === 'translate(0%)') && keys.every(k =>
        k.transform?.startsWith('translate(') && Object.keys(k).every(p =>
          ['offset', 'computedOffset', 'easing', 'composite', 'transform'].includes(p)));
    };
    const held = new Set();
    let resumeTimer;
    const release = a => {
      held.delete(a);
      if (a.playbackRate === 0) a.playbackRate = 1;
    };
    const resumeBackground = () => {
      clearTimeout(resumeTimer);
      held.forEach(release);
    };
    S.idleBackground = (idle) => {
      try {
        const w = idle && window.g_PopupManager?.GetPopupForVROverlayKey?.('valve.steam.gamepadui.main')?.window;
        const matches = new Set(w ? w.document.getAnimations().filter(a => isBackground(w, a) || isSetupLayer(w, a)) : []);
        for (const a of held) {
          if (!matches.has(a) || a.playbackRate !== 0) release(a);
        }
        for (const a of matches) {
          if (a.playbackRate !== 1) continue;
          held.add(a);
          a.playbackRate = 0;
        }
        if (!held.size) {
          clearTimeout(resumeTimer);
          return false;
        }
        // q1qamd renews every 2 s. A disconnect must also leave the animation running.
        clearTimeout(resumeTimer);
        resumeTimer = setTimeout(resumeBackground, 5000);
        return true;
      } catch (e) {
        resumeBackground();
        return false;
      }
    };
    S.deinit = () => {
      watchTabs(undefined);
      watchRow(undefined);
      watchFocus(undefined);
      watchBar(undefined);
      restorePan();
      resumeBackground();
      for (const [m, orig] of S.memos) m.type = orig;
      for (const [fb, t] of S.swapped) { fb.type = t; if (fb.elementType === W) fb.elementType = t; }
      S.arrays.forEach(removeEntry);
    };
    const fibers = S.rescan();
    return 'found QAM: yes (' + found.how + '), memos ' + S.memos.length + ', menu ' + !!Ye + ', button ' + !!Button + ', led ui ' + haveLed + ', dialog button ' + !!DialogButton + ', swapped ' + fibers + (S.notes.length ? ', ' + S.notes.join('; ') : '');
  } catch (e) {
    try { S.deinit && S.deinit(); } catch (e2) { /* nothing */ }
    return 'failed: ' + (e && e.message);
  }
})()
