// Test of inject.js's finders on a made-up Steam UI of ES modules (issue #113): node test_inject.js
// The chunks below are written for this test in the shapes Steam's minified UI had on 2026-12-18 (template literals,
// local identifiers, `X=interop(req())`, a Section local to the module and a Row made by a factory); nothing of
// Valve's. The script runs in a vm context with fetch, performance and the dynamic import mocked (`import(` is renamed
// to a function of the context: the vm cannot load a module from a URL).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const BASE = 'https://steamloopback.host/';
const QAM = 'chunk~00000000a1.js?contenthash=A1';
const LIB = 'chunk~00000000b2.js?contenthash=B2';
const DLG = 'chunk~00000000c3.js?contenthash=C3';

const qamSrc = [
  'import{F as B,T as ps,L as gs,D as due,R as kee,J as $me,P as n}from"./' + LIB + '";',
  'var q=n(kee()),Y=$me(),r_t=`sec-class`,o_t=`row-class`;',
  'function rC(e){let{title:t,children:n}=e;return(0,Y.jsxs)(`div`,{className:r_t,children:[t,n]})}var iC=due(o_t);',
  'function Menu(e){return(0,Y.jsxs)(B,{id:`QuickAccess-Menu`,children:[]})}',
  'var JPi=q.memo(function(e){let{active:t}=e;R6(t,`QuickAccessMenuBrowserView`);return null});',
  'function St(){return(0,Y.jsxs)(rC,{title:x,children:[(0,Y.jsx)(iC,{children:(0,Y.jsx)(ps,{checked:a,onChange:b})})]})}',
  'function Pf(){return(0,Y.jsx)(gs,{className:c,label:A(`#QuickAccess_Tab_Perf_LimitFrameRate`)})}',
].join('\n');

const React = {
  Component: class {}, Fragment: 'Fragment', memo: (f) => ({ $$typeof: 'memo', type: f }),
  useState: (v) => [v, () => {}], useRef: (v) => ({ current: v }), useEffect: () => {}, useCallback: (f) => f,
  createElement: (type, props) => ({ type, props }),
};
const jsxRt = { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }), Fragment: 'Fragment' };
const libNs = {
  F: function Focusable() {}, T: function Toggle() {}, L: function Slider() {},
  D: (cls) => { const Row = function Row() {}; Row.cls = cls; return Row; },
  R: () => React, J: () => jsxRt, P: (x) => x,
};
const dlgNs = { En: { $$typeof: 'fwd', render: function () { return 'DialogButton _DialogLayout Secondary'; } } };

function run(chunks, namespaces, extra = {}) {
  const ctx = {
    window: { __q1qamConfig: { port: 1, token: 't', icon: '' } },
    performance: { getEntriesByType: () => Object.keys(chunks).map((u) => ({ name: BASE + u }))
      .concat([{ name: BASE + 'css/chunk~00000000a1.css?contenthash=X' }]) },
    fetch: (u) => Promise.resolve({ text: () => Promise.resolve(chunks[u.replace(BASE, '')] || '') }),
    __imp: (u) => {
      const ns = namespaces[u.replace(BASE, '')];
      return ns ? Promise.resolve(ns) : Promise.reject(new Error('no module ' + u));
    },
    document: { getElementById: () => null },
    URL, Promise, Map, Set, Object, Array, JSON, RegExp, Function, Date, Math, setTimeout, clearTimeout,
    setInterval, clearInterval, ...extra,
  };
  ctx.window.window = ctx.window;
  const src = fs.readFileSync(path.join(__dirname, 'inject.js'), 'utf8').replace(/\bimport\(/g, '__imp(');
  const script = new vm.Script('window.__q1qamConfig;' + src);
  vm.createContext(ctx);
  // the script reads window.* and bare globals: give it both
  Object.assign(ctx, { __q1qamConfig: ctx.window.__q1qamConfig });
  return script.runInContext(ctx);
}

let fails = 0;
const check = (ok, what) => { if (!ok) { console.error('FAILED: ' + what); fails++; } };

(async () => {
  // the quick menu found, with every component Steam's tab needs
  const all = { [QAM]: qamSrc, [LIB]: 'export{}', [DLG]: 'DialogButton Secondary' };
  const out = String(await run(all, { [QAM]: {}, [LIB]: libNs, [DLG]: dlgNs }));
  check(out.startsWith('found QAM: yes (modules)'), 'modules found: ' + out);
  check(out.includes('led ui true'), 'toggle and slider: ' + out);
  check(out.includes('dialog button true'), 'dialog button: ' + out);
  check(out.includes('menu false'), 'the menu is found only when rendered: ' + out);

  // Reloads should only read the menu source. Never fetch a URL supplied by storage.
  let hint;
  const storage = { getItem: () => hint, setItem: (_, v) => { hint = v; } };
  const reload = async (expected, localStorage = storage) => {
    const reads = [];
    const result = await run(all, { [QAM]: {}, [LIB]: libNs, [DLG]: dlgNs }, {
      window: { localStorage },
      fetch: async u => { reads.push(u); return { text: async () => all[u.slice(BASE.length)] }; },
    });
    check(result.includes('dialog button true'), 'found dialog on reload');
    check(reads.length === expected.length && expected.every(f => reads.includes(BASE + f)), 'scan: ' + reads);
  };
  await reload([QAM, LIB, DLG]);
  await reload([QAM]);
  hint = JSON.stringify(['/library.js', 'https://invalid.example/']);
  await reload([QAM, LIB, DLG]);
  hint = JSON.stringify(['/' + LIB.split('?')[0], '/' + DLG.split('?')[0]]);
  await reload([QAM, LIB, DLG]);
  await reload([QAM]);
  hint = JSON.stringify(['/' + QAM.split('?')[0], '/' + LIB.split('?')[0]]);
  await reload([QAM, LIB, DLG]);
  await reload([QAM, LIB, DLG], { getItem() { throw Error(); }, setItem() { throw Error(); } });

  // Render the wrapped component through a synthetic popup fiber. Simulate React's
  // state update, effect cleanup and a fresh tab array at every mount.
  let effect, retries = 0, retried = false;
  const menuReact = { ...React, useState: () => [retried, value => { retried = value; retries++; }],
    useEffect: fn => { effect = fn; } };
  const menuWindow = {};
  function QuickMenu({ tabs, activeTab }) {
    return { props: { id:"QuickAccess-Menu", children: [{ props: { tabs, activeTab } }] } };
  }
  const popupContents = { type: QuickMenu };
  const fiber = { memoizedProps: { popupContents } };
  await run(all, { [QAM]: {}, [LIB]: { ...libNs, R: () => menuReact }, [DLG]: dlgNs },
    { window: menuWindow, document: { getElementById: () => ({ __reactContainerTest: fiber }) } });
  const styles = new Set();
  const popup = key => ({
    m_rgParams: { strVROverlayKey: 'valve.steam.gamepadui.' + key },
    window: { document: {
      createElement: () => ({ remove() { styles.delete(this); this.isConnected = false; } }),
      head: { append(style) { styles.add(style); style.isConnected = true; } },
    } },
  });
  const bar = popup('bar');
  let quick = popup('barpopup.1');
  menuWindow.g_PopupManager = { GetPopups: () => [bar, quick] };
  menuWindow.__q1qam.rescan();
  const first = [...styles][0];
  menuWindow.__q1qam.rescan();
  check(styles.size === 1 && styles.has(first) &&
    first.textContent === '#QuickAccess-Menu [role=tablist] > [role=tab] { animation-duration: 1ms !important; }',
    'one rule for quick menu tabs only, retained across rescans');
  quick = popup('barpopup.2');
  menuWindow.__q1qam.rescan();
  check(styles.size === 1 && !styles.has(first), 'replace a closed popup document on VR restart');
  const live = menuWindow.__q1qam.arrays;
  const mount = (activeTab, tabs = [{ key: 0 }, { key: 4 }]) => {
    effect = undefined;
    popupContents.type({ tabs, activeTab });
    const close = effect();
    return { tabs, close };
  };
  for (let i = 0; i < 30; i++) {
    const { tabs, close } = mount(i % 2 ? 4 : 0);
    check(tabs.length === 3 && tabs[2].key === 100 && live.size === 1, 'one Quest entry while mounted');
    close();
    check(!live.size && tabs.length === 2, 'closed popup releases its tab list');
  }
  check(retries === 0, 'no second render on built-in tabs');
  const saved = mount(100);
  check(retries === 1, 'retry the saved Quest tab');
  saved.close();
  const again = mount(undefined);
  check(retries === 1, 'a regenerated list cannot cause a render loop');
  menuWindow.__q1qam.deinit();
  check(!styles.size, 'remove the tab style on teardown');
  check(!live.size && again.tabs.length === 2, 'teardown removes the live tab');
  again.close();
  const foreign = [{ key: 100 }];
  mount(100, foreign);
  check(!live.size && foreign.length === 1, 'leave an unrelated entry alone');

  // The main VR window has its own CSSAnimation class. Only its full-page background should stop.
  const frames = [{ offset: 0, backgroundPositionX: '0%', backgroundPositionY: '0%' },
    { offset: 1, backgroundPositionX: '100%', backgroundPositionY: '100%' }];
  class CSSAnimation {
    constructor(keys = frames, iterations = Infinity) {
      this.playState = 'running';
      this.playbackRate = 1;
      this.effect = { target: { tagName: 'SECTION', clientWidth: 1280, clientHeight: 720 },
        getTiming: () => ({ iterations, duration: 60000 }), getKeyframes: () => keys };
    }
  }
  const bg = new CSSAnimation(), small = new CSSAnimation(), stopped = new CSSAnimation();
  small.effect.target.clientWidth = 80;
  stopped.playState = 'paused';
  const others = [small, stopped, new CSSAnimation(frames, 1), new CSSAnimation([{ transform: 'rotate(1turn)' }]),
    new CSSAnimation([frames[0], { ...frames[1], opacity: 0 }])];
  const view = { CSSAnimation, innerWidth: 1280, innerHeight: 720, document: { getAnimations: () => [...others, bg] } };
  const window = { g_PopupManager: { GetPopupForVROverlayKey: k => k === 'valve.steam.gamepadui.main' && { window: view } } };
  let expire;
  await run(all, { [QAM]: {}, [LIB]: libNs, [DLG]: dlgNs },
    { window, setTimeout: f => { expire = f; return 1; }, clearTimeout: () => { expire = null; } });
  const q = window.__q1qam;
  let injected;
  const tileRule = { selectorText: '.BasicUI .tile-1.Focusable:focus', style: {
    outlineStyle: 'solid', outlineWidth: '2px', animationIterationCount: '1, 1, 20',
    animationDuration: '0.4s, 0.4s, 1.2s', animationDelay: '0s, 0s, 0.4s' } };
  view.document.createElement = () => ({ remove() { injected = null; } });
  view.document.head = { append(el) { injected = el; el.isConnected = true; } };
  view.document.styleSheets = [{ cssRules: [{ ...tileRule, selectorText: '.other:focus' },
    { ...tileRule, style: { ...tileRule.style, animationIterationCount: '1, 1, 2' } }] }];
  q.rescan();
  check(!injected, 'leave unrelated animations alone');
  view.document.styleSheets.push({ cssRules: [tileRule] });
  q.rescan();
  check(injected?.textContent === tileRule.selectorText + ' { animation: none !important; }' +
    '.BasicUI .tile-1 { transition-duration: 0s !important; }',
    'static focus outline and immediate pointer feedback on the same tile only');
  const tileOnly = injected.textContent;
  const title = { selectorText: '.row-name', style: { height: '52px', paddingTop: '14px', pointerEvents: 'none',
    opacity: '0', visibility: 'hidden', transform: 'translateY(4px)', transitionProperty: 'transform, opacity',
    transitionDuration: '0.5s' } };
  const reveal = { selectorText: '.gpfocuswithin > .row-name, :hover ~ .row-name, .row-name.active',
    style: { transitionDelay: '0.14s', opacity: '1', visibility: 'visible', transform: 'translateY(-4px)' } };
  view.document.styleSheets.push({ cssRules: [title, { ...reveal, selectorText: '.other' }] });
  q.rescan();
  check(injected.textContent === tileOnly, 'a similar hidden element without the matching reveal rule is untouched');
  view.document.styleSheets.push({ cssRules: [reveal, title] });
  q.rescan();
  check(injected.textContent === tileOnly +
    '.BasicUI .row-name { transition-delay: 0s !important; transition-duration: 0s !important; }',
    'discover the title even when its stylesheet loads after the tile');
  const baseCSS = injected.textContent;
  const badge = { selectorText: '.badge', style: { borderRadius: '20px', display: 'flex',
    backgroundColor: 'rgba(0, 0, 0, 0.7)', backdropFilter: 'blur(100px)' } };
  const glow = { selectorText: '.glow', style: { transitionProperty: 'opacity', transitionDuration: '0.4s',
    transitionTimingFunction: 'ease-in-out', position: 'absolute', zIndex: '-1', width: '10px', height: '30px',
    opacity: '0' } };
  const showGlow = { selectorText: '.gpfocuswithin ~ .glow, :hover ~ .glow, .glow.active', style: { opacity: '0.5' } };
  view.document.styleSheets.push({ cssRules: [glow, { ...showGlow, style: { opacity: '1' } },
    { ...badge, style: { ...badge.style, backdropFilter: 'none' } }] });
  q.rescan();
  check(injected.textContent === baseCSS, 'leave unrelated backgrounds and opacity transitions alone');
  view.document.styleSheets.push({ cssRules: [badge, showGlow, glow] });
  q.rescan();
  check(injected.textContent === baseCSS +
    '.BasicUI .tile-1 .badge { transition-duration: 0s !important; }' +
    '.BasicUI .glow { transition-duration: 0s !important; }', 'skip only the matching tile badge and row glow fades');
  const beforePages = injected.textContent;
  const enter = { selectorText: '.page-1.enter', style: { opacity: '1', transform: 'scale(1)',
    transitionProperty: 'opacity, transform', transitionDuration: '0.6s, 0.6s', transitionDelay: '0.2s, 0.2s' } };
  const exit = { selectorText: '.page-1.exit', style: { opacity: '0', transform: 'scale(0.95)',
    pointerEvents: 'none', transitionProperty: 'opacity, transform', transitionDuration: '0.2s' } };
  view.document.styleSheets.push({ cssRules: [enter, { ...exit, selectorText: '.other.exit' },
    { ...exit, style: { ...exit.style, pointerEvents: 'auto' } }, { ...exit, selectorText: '.page-1.exit.child' }] });
  q.rescan();
  check(injected.textContent === beforePages, 'ignore mismatched page transitions');
  view.document.styleSheets.push({ cssRules: [exit, enter] });
  q.rescan();
  const pageCSS = injected.textContent;
  check(pageCSS === beforePages + '.BasicUI .page-1.enter, .BasicUI .page-1.exit' +
    ' { transition-delay: 0s !important; transition-duration: 1ms !important; }' +
    '.BasicUI .page-1.exit * { pointer-events: none !important; }',
    'keep page transition events and suppress hits only within the exiting page');
  const banner = { selectorText: '.home-banner', style: { width: '100%', height: '215px',
    display: 'none', position: 'relative', overflow: 'hidden', transform: 'scale(1)',
    transitionProperty: 'transform', transitionDuration: '0.15s', transitionTimingFunction: 'ease-in-out' } };
  const zoom = { selectorText: '.home-banner:hover', style: { transform: 'scale(1.02)' } };
  view.document.styleSheets.push({ cssRules: [banner, { ...zoom, selectorText: '.other:hover' },
    { ...zoom, style: { transform: 'scale(1.2)' } }] });
  q.rescan();
  check(injected.textContent === pageCSS, 'leave similar transitions without the exact banner hover state alone');
  view.document.styleSheets.push({ cssRules: [zoom, banner] });
  q.rescan();
  const libraryCSS = injected.textContent;
  check(libraryCSS === pageCSS + '.BasicUI .home-banner { transition-duration: 0s !important; }',
    'make the Home banner zoom immediate in both directions without changing its transform');
  const barStyles = new Set();
  const makeBar = () => ({
    createElement() { return { ownerDocument: this, remove() { barStyles.delete(this); this.isConnected = false; } }; },
    head: { append(style) { style.isConnected = true; barStyles.add(style); } },
  });
  let barDoc = makeBar();
  window.g_PopupManager.GetPopupForVROverlayKey = k => k === 'valve.steam.gamepadui.bar'
    ? { window: { document: barDoc } } : { window: view };
  const barButton = { selectorText: '.bar-1 .icon', style: { position: 'relative', height: '2em',
    borderRadius: '9001px', transitionDuration: '0.15s', transitionProperty: 'color' } };
  const highlight = { selectorText: '.bar-1 .icon::before', style: { position: 'absolute', borderRadius: '9001px',
    opacity: '0', transitionDuration: '0.15s, 0.15s, 0.15s', transitionProperty: 'opacity, background-color, transform' } };
  view.document.styleSheets.push({ cssRules: [highlight, { ...barButton, selectorText: '.other .icon' }] });
  q.rescan();
  check(!barStyles.size, 'a similar highlight without the matching button is untouched');
  view.document.styleSheets.push({ cssRules: [highlight, barButton] });
  q.rescan();
  const barStyle = [...barStyles][0];
  q.rescan();
  check(barStyles.size === 1 && barStyles.has(barStyle) && injected.textContent === libraryCSS &&
    barStyle.textContent === '.bar-1 .icon, .bar-1 .icon::before { transition-duration: 0s !important; }',
    'reuse the highlight override only in the dashboard bar');
  barDoc = makeBar();
  q.rescan();
  check(barStyles.size === 1 && !barStyles.has(barStyle), 'follow a replaced dashboard bar');
  const pulse = { selectorText: '.BasicUI .tile-1.gpfocus::after', style: { animationDuration: '1s',
    animationIterationCount: '1', opacity: '0.8', transitionProperty: 'opacity', transitionDuration: '0.3s' } };
  const mainDoc = view.document;
  view.document = { ...mainDoc, styleSheets: [{ cssRules: [tileRule, { ...pulse, selectorText: '.other.gpfocus::after' },
    { ...pulse, style: { ...pulse.style, animationIterationCount: 'infinite' } }] }] };
  q.rescan();
  check(injected.textContent === tileOnly, 'ignore unrelated or repeating highlights');
  view.document = { ...mainDoc, styleSheets: [{ cssRules: [pulse, tileRule, barButton, highlight] }] };
  q.rescan();
  check(injected.textContent === tileOnly +
    '.BasicUI .tile-1::after { animation: none !important; transition-duration: 0s !important; }',
    'stop only the known focus pulse on the matched tile');
  view.document = mainDoc;
  // The same virtualized grid class also serves the desktop and other rows.
  const recentProps = Object.freeze({ width: 1280, height: 368, rowHeight: 310,
    columnWidth: i => i === 0 ? 564 : i === 19 ? 219 : 184,
    rowCount: 1, columnCount: 20, overscanColumnCount: 19, scrollToColumn: 0, containerRole: 'list',
    className: 'grid', overscanIndicesGetter: r => ({ overscanStartIndex: 0, overscanStopIndex: r.cellCount - 1 }) });
  class Grid {
    constructor(doc) {
      this.props = recentProps;
      this._reactInternals = { return: { tag: 4, stateNode: { containerInfo: { ownerDocument: doc } } } };
      this.measured = -1;
      this.width = 20 * 100;
      this.state = { instanceProps: { columnSizeAndPositionManager: {
        getSizeAndPositionOfCell: i => {
          while (this.measured < i) this.width += this.props.columnWidth(++this.measured) - 100;
        },
      } } };
    }
    _calculateChildrenToRender(p, stopIndex) {
      const range = p.overscanIndicesGetter({ cellCount: p.columnCount, stopIndex });
      return [range.overscanStartIndex, range.overscanStopIndex, p.overscanIndicesGetter({ cellCount: 1 }).overscanStopIndex].join(',');
    }
    range(stop, props = this.props) { return this._calculateChildrenToRender(props, stop); }
  }
  const originalGrid = Grid.prototype._calculateChildrenToRender;
  const mounted = new Grid(mainDoc);
  mounted._scrollingContainer = { __reactFiberTest: { return: { stateNode: mounted } } };
  mainDoc.querySelector = selector => selector === '.ReactVirtualized__Grid' && mounted._scrollingContainer;
  window.location = { pathname: '/routes/library/home' };
  q.rescan();
  q.rescan();
  const row = new Grid(mainDoc);
  check(mounted.range(4) === '0,19,0', 'never unmount cards on discovery');
  check(row.range(4) === '0,8,0' && row.width === 4095, 'size the whole row but mount only four extra cards');
  check(row.range(11) === '0,15,0' && row.range(4) === '0,15,0', 'retain earlier focus targets while scrolling');
  check(row.range(4, { ...recentProps, scrollToColumn: 18 }) === '0,18,0', 'include a distant requested focus target');
  check(row.range(17) === '0,19,0' && row.range(4) === '0,19,0', 'retain the last card after scrolling back');
  check(new Grid({}).range(4) === '0,19,0' &&
    new Grid(mainDoc).range(4, { ...recentProps, className: 'other' }) === '0,19,0' &&
    new Grid(mainDoc).range(4, { ...recentProps, height: 152 }) === '0,19,0', 'leave other grids alone');
  const changedGrid = new Grid(mainDoc);
  changedGrid.state.instanceProps.columnSizeAndPositionManager.getSizeAndPositionOfCell = () => { throw Error('size'); };
  check(changedGrid.range(4) === '0,19,0', 'leave rendering to Steam on measurement failure');
  changedGrid.state = {};
  check(changedGrid.range(4) === '0,19,0', 'fall back if Steam changes grid sizing');
  q.deinit();
  check(Grid.prototype._calculateChildrenToRender === originalGrid, 'restore the grid on deinit');
  check(!barStyles.size, 'remove the dashboard bar override on teardown');
  check(!injected, 'remove the focus rule on reinjection');
  delete view.document.styleSheets;
  const allAnimations = view.document.getAnimations;
  view.document.getAnimations = () => others;
  check(!q.idleBackground(true) && !expire, 'no matching animation');
  view.document.getAnimations = allAnimations;
  check(q.idleBackground(true) && bg.playbackRate === 0, 'panels off');
  check(others.every(a => a.playbackRate === 1), 'finite, other, small and already paused animations untouched');
  check(q.idleBackground(true) && bg.playbackRate === 0, 'renew without restarting');
  q.idleBackground(false);
  check(bg.playbackRate === 1 && !expire, 'put on again');
  q.idleBackground(true);
  expire();
  check(bg.playbackRate === 1, 'daemon lost');
  bg.playbackRate = 0;
  check(!q.idleBackground(true), 'leave an existing rate of zero alone');
  q.idleBackground(false);
  check(bg.playbackRate === 0, 'only resume our own change');
  bg.playbackRate = 1;
  q.idleBackground(true);
  bg.playbackRate = 2;
  check(!q.idleBackground(true), 'stop holding after the page changes the rate');
  q.idleBackground(false);
  check(bg.playbackRate === 2, 'leave a rate set by the page alone');
  bg.playbackRate = 1;
  q.idleBackground(true);
  q.deinit();
  check(bg.playbackRate === 1 && !expire, 'reinjection');
  const slide = [{ transform: 'translate(0%)' }, { transform: 'translate(-50%)' }];
  const layers = Array.from({ length: 4 }, () => new CSSAnimation(slide));
  const finite = new CSSAnimation(slide, 1), mixed = new CSSAnimation([slide[0], { ...slide[1], opacity: 0 }]);
  view.document.getAnimations = () => [...layers, finite, mixed];
  window.location = { pathname: '/routes/library/home' };
  check(!q.idleBackground(true), 'ignore translations elsewhere');
  window.location.pathname = '/routes/oobe/1/network';
  check(q.idleBackground(true) && layers.every(a => a.playbackRate === 0), 'hold all four network layers');
  check(finite.playbackRate === 1 && mixed.playbackRate === 1, 'ignore finite and mixed effects');
  const removed = layers.pop();
  layers[0].playbackRate = 2;
  check(q.idleBackground(true) && removed.playbackRate === 1, 'release detached layer');
  expire();
  check(layers[0].playbackRate === 2 && layers.slice(1).every(a => a.playbackRate === 1), 'recover after timeout');
  view.document.getAnimations = allAnimations;
  // Keep Steam's clock (including the reverse trip) and the off-head hold on the same animation.
  const pan = new CSSAnimation([{ backgroundPositionX: '0px', backgroundPositionY: '100%', easing: 'linear' },
    { backgroundPositionX: '100%', backgroundPositionY: '0px', easing: 'linear' }]);
  const original = pan.effect, section = original.target;
  original.getTiming = () => ({ duration: 60000, iterations: Infinity, direction: 'alternate', easing: 'linear' });
  let marked = false, styled = false;
  section.setAttribute = () => { marked = true; };
  section.removeAttribute = () => { marked = false; };
  view.document.getAnimations = () => [pan];
  view.document.createElement = () => ({ remove: () => { styled = false; } });
  view.document.head = { append: () => { styled = true; } };
  view.getComputedStyle = () => ({ backgroundSize: '160%', backgroundImage: 'url("a.jpg")',
    position: 'absolute', content: 'none', width: '2048px' });
  view.KeyframeEffect = class {
    constructor(target, frames, timing) { Object.assign(this, { target, frames, ...timing }); }
  };
  const image = { naturalWidth: 1920, naturalHeight: 1200 };
  view.Image = class { constructor() { return image; } };
  q.rescan();
  image.onload?.();
  check(!marked && !styled && pan.effect === original, 'different image aspect ratio');
  view.document.getAnimations = () => [];
  q.rescan();
  view.document.getAnimations = () => [pan];
  image.naturalHeight = 1080;
  q.rescan();
  image.onload?.();
  check(marked && styled && pan.effect.pseudoElement === '::before', 'pan on its own layer');
  check(pan.effect.direction === 'alternate' && pan.effect.frames[1].transform === 'translate(-37.5%, 0)',
    'same endpoints and direction');
  const translated = pan.effect;
  q.rescan();
  check(pan.effect === translated, 'rescan does not restart the pan');
  check(q.idleBackground(true) && pan.playbackRate === 0, 'pause transformed background');
  q.deinit();
  check(!styled && !marked && pan.effect === original && pan.playbackRate === 1, 'restore CSS on reinjection');
  q.rescan();
  const late = image.onload;
  view.document.getAnimations = () => [];
  q.rescan();
  late();
  check(!marked && !styled && pan.effect === original, 'ignore a load after leaving the page');
  delete window.g_PopupManager;
  check(!q.idleBackground(true), 'absent popup manager');

  // Section local to the module, Row from a factory: they must resolve, or the script says which is missing
  const noRow = qamSrc.replace('var iC=due(o_t);', 'var iC=zz;');
  const out2 = String(await run({ [QAM]: noRow, [LIB]: '', [DLG]: '' }, { [QAM]: {}, [LIB]: libNs, [DLG]: dlgNs }));
  check(out2.includes('components missing') && out2.includes('Row false') && out2.includes('Section true'), 'row missing: ' + out2);

  // no quick menu module at all: said so, nothing patched
  const out3 = String(await run({ [LIB]: 'export{}' }, { [LIB]: libNs }));
  check(out3.startsWith('found QAM: no (module'), 'no module: ' + out3);

  if (fails) { console.error('q1qam inject: ' + fails + ' checks failed'); process.exit(1); }
  console.log('q1qam inject: all checks passed');
})().catch((e) => { console.error('FAILED: ' + (e && e.stack)); process.exit(1); });
