# Our own tab in Steam's quick menu

Can the headset get its own tab (toggles, sliders, buttons, text) in Steam's Quick Access menu, the "quick menu" of the
gamepad UI that SteamVR shows in VR? Research of 2026-12-02: read-only on the headset (sp.js, the CEF targets, a few
read-only expressions), and Decky Loader's public source. Nothing was injected or changed on the headset yet. Tags: [H]
seen in a file or in a live read, [I] inferred, [W] from Decky's public source (GitHub, read 2026-12-02).

**Verdict: feasible, with no change to any Valve file.** The recipe is Decky Loader's: Steam already opens a CEF
remote debugging port; a small service of ours connects to it, runs a script in the Steam UI's JavaScript context, and
that script makes the quick menu's React component add one more tab to its tab list. Decky already does it on desktop
and (partly) on the Steam Frame. What is new here is the VR variant of the tab list, whose code differs from the desktop
one (section 3). The thing to prove first is how to reach the component (section 4, step 1).

## 1. What the quick menu is made of

- [H] Steam client of 2026-11 (arm64, packages 1794536281), Chrome/126.0.6478.183, V8 12.6. `steamwebhelper` runs with
  `--remote-debugging-port=8080 --remote-debugging-address=127.0.0.1 --remote-allow-origins=*`. The port opens because of
  the empty file `<Steam>/.cef-enable-remote-debugging` (Steam's own switch; it exists on the development headset, dated
  2026-11-08, left from the tests of docs/performance.md, and no `device/` script creates it: see the todo item). It listens on `127.0.0.1` only (`ss`).
- [H] The CEF targets (`curl 127.0.0.1:8080/json`): `SharedJSContext` (url `https://steamloopback.host/routes/library/home`),
  `SteamVR` (the VR main page, `vrOverlayKey=valve.steam.gamepadui.main`), and one `SteamVR - valve.steam.gamepadui.<x>`
  page per VR overlay: `bar`, `barpopup`, `tooltip`, `volumelevel`, `floatingfooter`, `frame.menu`, `keyboard`,
  `notifications`; plus empty `about:blank` / `data:text/html` pages (Decky lists them as the only closeable ones).
- [H] The React code is **not** run in the overlay pages. `window.webpackChunksteamui` and `g_PopupManager` exist only in
  `SharedJSContext`; the overlay pages only have `opener` and `SteamClient`. `g_PopupManager` lists the popups
  (`valve.steam.gamepadui.mainmenu..._uid0`, `VR_uid0`, `VRKeyboard_uid0`, `...bar...`, `...frame.menu...`,
  `VRNotificationToasts_uid0`). The QAM component renders into a popup's document through a portal
  (`createPortal(..., vr.GetRenderElement())` in the `QuickAccessMenuBrowserView` component, `vr=(0,L.Jo)({name:"QuickAccess"})`).
  So one script in `SharedJSContext` is enough, and it survives the overlays being created and destroyed.
- [H] `steamui/sp.js` (16 MB, minified; webpack runtime in `webpackChunksteamui`). Names below are the minified names of
  this build and **will change** with the next Steam update; the strings are what to search for.
  - The tab ids, an enum `qE` (also exported to other modules as `c.qE`): `Notifications=0, RemotePlayTogetherControls=1,
    VoiceChat=2, Friends=3, Settings=4, Perf=5, Help=6, Soundtrack=7, VRBatteries=8`. The state is the `MenuStore`
    (`m_eQuickAccessTab`, `SetQuickAccessTab`, `OpenQuickAccessMenu(tab, open)`).
  - Three components in one module (around byte 11,127,000 of sp.js):
    - `QuickAccessMenuBrowserView` (a `memo`; the string is the 2nd argument of a hook call inside it): the standalone
      popup, with `GetBrowserView()` and the portal. Used by the desktop gamepad UI and, [I], by the VR window.
    - `QuickAccessMenuEmbedded` (a `memo`, same string): the in-page version.
    - A plain function component (`Ye` in this build, the only one that contains `id:"QuickAccess-Menu"`): both memos
      render `jsx(Ye, {active, visible, expanded, showHeaderAndFooter, onFocusNavActivated, onFocusNavDeactivated, ...})`.
  - **The tab list is built inside `Ye`** by a hook (`ot("quick-access-menu")` in this build; it takes the VR location as an
    argument): a `useMemo` over `[cond && {key, tab, title, strTitle, panel, vrPopupSize, vrLocation, className?,
    allowInKioskMode?, eFeature?}, ...].filter(Boolean)`. Each entry: `key` = the enum, `tab` = the icon element,
    `title`/`strTitle` = localised title, `panel` = the content element, `vrLocation` and `vrPopupSize` for VR.
  - Conditions of the built-in tabs: Settings always (outside kiosk); **Perf only if `(!IsAnyVRWindow || IN_GAMESCOPE)`**
    (docs/frame-features.md: we spoof that); Notifications and Help outside kiosk; VRBatteries if `bAnyTrackedDeviceHasBattery`
    in VR; Soundtrack `vrLocation:"dashboard-bar"`. `IsAnyVRWindow` is `(0,Mt.$2)()?.IsAnyVRWindow()`.
  - **VR filtering:** in VR (`mt` true) the hook ends with `Ct.filter(t => t.vrLocation == arg)`, and `Ye` is called with
    `"quick-access-menu"`; the tab list component (`cr`) renders `rr` (one tab button), which returns `null` when
    `(0,p.Xk)()` (the "is VR" hook) is true and `tab.vrLocation != "quick-access-menu"`. **A tab we add must carry
    `vrLocation:"quick-access-menu"`**, or it shows on desktop but not in the headset.
  - `Ye` renders `cr({tabs, activeTab, vr})` (the tab buttons: `role=tablist`, ids `quickaccess_tab_<key>`) and `tt({tabs,
    activeTab, bMenuVisible})` (the panels, one visible). Both receive the same `tabs` array: adding to it in one place
    adds the button and the panel. The active tab falls back to the first tab if the saved key is not in the list.
  - Focus: Steam's own `Focusable` (`D.Z` in this build) and its field components (`N.k` row, `N.a` section, `K.y4` toggle,
    `K.Xg` ...) are what the built-in panels (e.g. the Settings tab: airplane mode toggle, "SIDELOADED STEAM" row) use;
    they give controller navigation and the Steam look. They are module exports, found by their code, not by name.

## 2. How Decky Loader does it [W]

Decky Loader (SteamDeckHomebrew/decky-loader, GPL-2.0; v3.3.1, last commit 2026-11-22) has a Python backend and a React
frontend. Its UI library `@decky/ui` (successor of `decky-frontend-lib`, LGPL-2.1; v5) holds the component and
webpack-finder helpers. We only use the **mechanism**; their code is GPL and is not copied (rewrite, credit in comments
if anything is taken, as for quest2-steamos).

1. **Injector** (`backend/decky_loader/injector.py`, itself from `steamdeck-ui-inject`). `GET http://localhost:8080/json`,
   retried while Steam starts (5 s on connection refused, 1 s on reset or timeout). The Steam UI tab is the one whose
   title is in `SHARED_CTX_NAMES = ["SharedJSContext", "Steam Shared Context presented by Valve(TM)", "Steam", "SP"]` and
   whose url contains `https://steamloopback.host/routes/` or `.../index.html` (`tab_is_gamepadui`). It opens that
   target's `webSocketDebuggerUrl` and sends `Runtime.evaluate` (`userGesture: true`, `awaitPromise`). The injected
   script is a few lines that load the frontend bundle from the loader's own HTTP server (`127.0.0.1:1337`, with an
   `X-Decky-Auth` token header; random token at each start; its static paths are the only unauthenticated ones).
2. **Surviving a UI reload** (`PluginManager.loader_reinjector` in `main.py`). It keeps the websocket open, enables the
   Page domain and listens: on `Page.domContentEventFired` it evaluates `window.deckyHasLoaded` and re-injects when it
   is missing; on `Inspector.detached` (the webhelper died or the target was replaced) it drops the socket and goes back
   to polling `/json`. A crash counter (more than 4 inside 60 s) turns the loader off, with a `fallback.js` after 3 so a
   broken injection cannot loop the Steam UI. If `deckyHasLoaded` is already set at startup (the loader restarted, the UI
   did not) it restarts Steam's web helper instead of injecting twice. (Not needed for us: our script guards itself with
   a global, `window.__q1qam?.deinit()`, the way Decky's hooks do with `__TABS_HOOK_INSTANCE`.)
3. **Reaching module-local code.** The component is not exported by its webpack module. Decky's injector reads the module
   *scope* through the debugger: `get_module_scope` walks the `[[Scopes]]` internal property of a function of the module
   (`window._deckyModuleResolverInternals.scopedObjects`) and stores the scope object, whose members are the module's
   local variables, among them the memo components. `findModuleScopeByVar(pred)` in `@decky/ui` finds the right module.
   (A plain `webpackChunksteamui.push([[id], {}, req => req.c])` gives the exports of every module, but not locals.)
4. **The tab hook** (`frontend/src/hooks/tabs.tsx`, "TabsHook for versions after the Desktop merge"):
   - `qamModule = findModuleScopeByVar(e => e?.type?.toString?.()?.includes('QuickAccessMenuBrowserView'))`, then
     `qamBrowserViewRenderer` and `qamEmbeddedRenderer` = the module's values whose `.type` source contains
     `QuickAccessMenuBrowserView` / `QuickAccessMenuEmbedded` (the two `memo` objects).
   - `afterPatch(renderer, 'type', createReactTreePatcher([tree => findInReactTree(tree, n => n?.props?.onFocusNavDeactivated)], (args, ret) => { const tabs = findInReactTree(ret, x => x?.props?.tabs); this.render(tabs.props.tabs, args[0].visible); return ret }))`:
     it wraps the memo's inner render function, looks in the returned element tree for the node with a `tabs` prop and
     **pushes entries into that array in place**.
   - `render(existingTabs, visible)`: counts entries with `decky: true`; if all are there it only updates their
     visibility; else it pushes `{key: id, title, tab: icon, decky: true, initialVisibility, panel}` where `panel` is
     `<ErrorBoundary><QuickAccessVisibleStateProvider tab={tab}>{content}</...></ErrorBoundary>`.
   - "Patch already rendered": it finds the fiber whose `elementType` is the renderer in the React root
     (`getReactRoot(document.getElementById('root'))`), and sets `fiber.type = fiber.elementType.type` (and the
     alternate's), because React had cached the unpatched function on the fiber; the next render then runs the patch.
   - Decky has **one** tab ("Decky", a plug icon, key `QuickAccessTab.Decky`) holding a list of plugins (panels made of
     `PanelSection`, `PanelSectionRow`, `ToggleField`, `SliderField`, `ButtonItem`, `DropdownItem`, `Focusable`, ...),
     not one tab per plugin. `definePlugin(() => ({name, titleView, content, icon, onDismount}))` is the plugin shape.
   - `hooks/vr-dashboard-bar.tsx` shows Decky already targets the Steam Frame's VR UI: it patches the VR bar
     (`findVar(e => e?.type?.toString()?.includes('vrLocation==`dashboard-bar`'))`) to add a button. Its own comment says
     patching an already rendered bar does not work there.
5. **Components** (`@decky/ui`): the Steam gamepad UI's own components found at load time by their source text or
   property names (`findModuleExport` / `findModuleChild` over the webpack cache), so a plugin looks native. No Steam file
   is touched; a Steam update that renames things breaks a finder until it is updated (the library's advice: after an
   update, `Object.entries(DFL)` shows which exports came out `undefined`).

Decky is **not** installed on the headset and would not work as is: the backend assumes SteamOS desktop paths,
systemd units and an x86 Steam, and its VR bar/QAM path is unproven on the Frame. Its value is the mechanism.

## 3. What differs on this build, and what that changes

- [H] In **this** sp.js the tab array is created inside the plain function `Ye` (hook `ot`), not in the two memo
  components. Decky's tabs.tsx looks for `props.tabs` in the **return value of the memo's render function**, which only
  holds `<Ye .../>` (props `active`, `visible`, `onFocusNavDeactivated`, ... no `tabs`). So Decky's hook as written
  [I] would find nothing here (its `findInReactTree(ret, x => x?.props?.tabs)` returns undefined and throws), unless Valve's
  desktop build differs from the arm64/Frame one. Valve moved the list into `Ye` + a hook at some point; to be checked
  on the headset with a read-only probe (section 4, step 1). `onFocusNavDeactivated` is in both, so their first finder
  would still match `Ye`'s element.
- Consequence for us: patch **`Ye`'s output**, not the memo's. Two ways, in order of preference:
  1. *Wrap the element's type.* Patch the memo's `.type` (reachable as above); in its output find the element whose
     `type` source contains `QuickAccess-Menu` (that is `Ye`) and replace `el.type` by our wrapper component
     `W(props) { const ret = Ye(props); /* find node with props.tabs in ret, push our tab */ return ret }`. `Ye` uses
     hooks, so `W` must call it as a component in render (it does: `W` is a component; `Ye(props)` inside is fine as long as
     hook order is stable, and it is, since `W` is always the same function). Safer: `jsx(Ye, props)` as a *child* does not
     work (the child's output is not reachable), so call it directly and patch its returned tree.
  2. *Patch from the fiber, no module scope.* Find the mounted fiber of `Ye` (from the DOM node `#QuickAccess-Menu` in the
     popup's document, `node[__reactFiber$...]`, then `.return` until `type.toString()` contains `QuickAccess-Menu`) and set
     `fiber.type` and `fiber.alternate.type` to the wrapper. Only affects that mounted instance (a remount goes back to the
     original), so re-apply on mount; works with no debugger-scope access, but only when the menu is rendered.
- [I] Because the list is a `useMemo` result, pushing into it in place changes the memoised array (it is the same object
  on later renders). Decky's `render` counts its own entries first, to not push twice; do the same, or build a new
  array in the wrapper (`ret.props.children...` is rebuilt per render anyway, so better: clone `tabs` in the wrapper and
  pass the clone to `cr` and `tt` through `props.tabs`).
- Tab entry for VR: `{key: 100 (a number that is not in the enum), tab: <icon element>, title: <div>Quest 1</div>,
  strTitle: "Quest 1", panel: <our panel>, vrPopupSize: "fit-content", vrLocation: "quick-access-menu"}`. Do not use a
  key of the enum: `OpenQuickAccessMenu(key)` and `m_eQuickAccessTab` take any number, so opening our tab from code works
  (`MenuStore.OpenQuickAccessMenu(100)`).
- The panel's content is React elements made of Steam's own components (found like Decky's, by source text), or plain
  elements with Steam's CSS classes (minified hashed names, move with each update: avoid). In VR, input is the laser
  pointer and the controller's focus navigation: components must be `Focusable` ones, so use Steam's.

## 4. Proposed approach for our tab

**Where our code lives.** Everything is ours and outside Steam's files:

- `src/q1qam/` (new): `inject.js` (the in-UI script: finds the component, patches, renders our panel), and
  `q1qamd` (a small Python or C service; Python is already on Holo and `/root/cdp.py` is its seed): the injector.
- `q1-qam.service` (user or system unit, ordered after `steam.service`, installed by a `device/holo-*.sh` script like
  `q1-perfhud.service`; restart-on-failure; nice 19).
- A **local HTTP service** for the elements to talk to the system: the injected script runs inside
  `https://steamloopback.host` and can `fetch('http://127.0.0.1:<port>/...')` ([I]: CORS and mixed-content rules to check:
  steamloopback is https, loopback http is "potentially trustworthy" in Chrome so mixed content passes; the service
  answers with `Access-Control-Allow-Origin: https://steamloopback.host` and requires a token, see risks). It can be the
  same process as the injector (one daemon, one port: `GET /state`, `POST /set {key,value}`, SSE or polling for live
  values). It then drives what already exists: files and flags in `/tmp` created as `steamos`, `q1-steamos-manager`
  on D-Bus (GPU clock), `quest1-frame`, brightness, the tracking settings. Alternatives: D-Bus from the injector only
  (script calls `fetch` to the daemon anyway, no D-Bus in a page), or `SteamClient` calls that already exist
  (`SteamClient.System`, `SteamClient.Settings`): free, but only for what Steam offers.

**How it survives.**
- Steam UI reload / Steam restart: the daemon follows Decky's loop (section 2.2): poll `/json`, pick the target by title
  and url, keep the websocket, `Page.enable`, re-inject on `Page.domContentEventFired` when `window.__q1qam` is
  missing, go back to polling on `Inspector.detached`. Never close or create targets (Decky: "really likes to crash
  Steam"). Use `Page.addScriptToEvaluateOnNewDocument` only if the late injection proves visible as a flash of a tab-less
  menu (it must run before the menu's first render for the "patch before mount" path).
- Overlay pages come and go but the code runs in SharedJSContext: nothing to redo per overlay.
- Steam update: the finders are by source text (`QuickAccess-Menu`, `QuickAccessMenuBrowserView`, `vrLocation`,
  `props.tabs`), not by minified names. The script verifies its finders at injection, logs which one failed and shows
  nothing rather than breaking the menu (wrap the patch in a try/catch and an error boundary; `afterPatch` returns the
  original `ret` on exception). A line in the service log per boot: "found QAM: yes/no, tab added: yes/no".
- Debug port stays Steam's own: our unit should not depend on `.cef-enable-remote-debugging` being left over from a
  test; `device/` should create it (as `steamos`) explicitly. Todo.

**Cost.** The injection is one `Runtime.evaluate` of a few KB at Steam start and a websocket that idles; the tab adds one
button and, only when selected, its panel. The VR UI is the GPU/CPU-sensitive part (docs/performance.md, steam-gpu.md):
keep the panel small, no animation, no polling faster than 1 Hz and only while our panel is visible (Decky passes a
`QuickAccessVisibleState` for this: set it from `props.visible`). Measure the VR menu's frame cost before and after.

**Risks.**
- Steam updates move the structure (section 3 shows it already moved once relative to Decky): the in-page finders are
  the maintenance cost; a regression test is "the tab shows" on the headset after each Steam update (checks list in
  AGENTS.md section 8: the layer's hooks are checked there too). A Decky release adapting to a Steam change is a free hint.
- The debug port gives full control of the Steam UI (and, through `SteamClient`, of Steam) to any process on the
  headset: it is 127.0.0.1 only and `--remote-allow-origins=*` is Steam's own default. Same-user processes were already
  trusted (Steam, root services); no new exposure unless our HTTP service listens on more than loopback: bind
  `127.0.0.1`, token in a file readable by `steamos`, passed to the page by the injector (Decky: `X-Decky-Auth`).
- Our service must never run elements that can hang the headset (AGENTS.md section 2: modem, `fw_init`, trace buffers,
  panels without anyone wearing it...). The panel offers only safe, reversible settings and the daemon whitelists keys.
- Valve's terms: nothing of Valve's is patched or redistributed; we read their JS in memory at runtime, like Decky. The
  repository holds only our script and the finders' search strings.
- A script error in the page must not blank the VR menu: error boundary around our panel; `try/catch` around the patch.

**Next concrete steps (prototype, by the main session).**
1. Read-only probe in `SharedJSContext` through `/root/cdp.py`: get the webpack require (`webpackChunksteamui.push(
   [[Symbol()], {}, r => { window.__q1req = r }])`, a standard, harmless call that Decky and every plugin makes), find the
   module whose source contains `QuickAccessMenuBrowserView`, list its exports; check with a React fiber walk from
   `#root`'s fiber (and from the popup `VR_uid0`'s document if the root is elsewhere) that the QAM fiber exists in VR and
   where (`elementType.type` toString contains `QuickAccessMenuBrowserView`), and with the menu open (one worn press, or
   `MenuStore.OpenQuickAccessMenu(4, true)` through CDP on the headset). Outcome: which route of section 3 works.
2. Throwaway injection of a tab "Q1" with a static text and one toggle, from a file under `/tmp`, panels at minimum
   brightness while nobody wears it (AGENTS.md section 2/6: `QUEST1_IGNORE_PROX=1` drop-in), snapshot to see the tab,
   click it with the controller (worn check) or by `OpenQuickAccessMenu(100)`. Check the tab survives closing and
   reopening the menu, `quest1-frame restart` (SteamVR only) and `systemctl restart steam`.
3. The daemon: `q1qamd` with the reinjection loop, one HTTP endpoint, a whitelist of two settings; a `device/` script
   installs script, unit and the debug-port file; test a Steam restart during the loop.
4. Panel components from Steam's own library (find by source text: `ToggleField`, `SliderField`, `ButtonItem`, `PanelSection`,
   `Focusable`), written once as a tiny local library (`src/q1qam/ui.js`) with the finders' failures reported.
5. Then the first real settings (candidates, then in docs/todo.md: brightness/panel tint, the stream's options, tracking and
   boundary toggles, memory and GPU clock shortcuts).

If step 1 shows the QAM is not reachable in VR (for example, the VR menu is built from a different bundle), the fallback is
our own SteamVR overlay with a UI of ours (the `q1perfhud` / `q1marker` pattern), without Steam's look.

## 5. First tab built, 2026-12-04 (src/q1qam, device/holo-qam.sh)

An "Oculus Quest" tab (Oculus logo icon; panel: one button "Hand tracking" / "Controllers" and a "Now: ..." line) is
injected by `q1qamd` (Python, user steamos, unit `q1-qam.service`) running `inject.js` in SharedJSContext. Tested on the
headset by hand (daemon started by hand, unit not enabled): the tab `quickaccess_tab_100` is in the DOM of the VR
quick menu popup, the panel renders, the button writes `/tmp/quest1-hands-request`, the "Now:" line follows
`/tmp/quest1-hands-mode`. What the probe found, which differs from section 3:
- [H] In VR the menu is not rendered by the two memos (`QuickAccessMenuBrowserView/Embedded`). It is
  `jsx(<module>.DT, {vr:true, active:true, visible:true, showHeaderAndFooter:false})`, the `popupContents` of the
  dashboard bar's quick menu button (a function local to the bar's module, strings `VRDashboard_QuickAccessMenu` and
  `popupContents`); `DT` is `Ye`, exported by a read-only webpack getter, so it cannot be replaced there. The popup's
  contents (and so `Ye`) exist only while the popup is open (it lives in the `barpopup` overlay's document).
  `MenuStore.OpenQuickAccessMenu` does nothing in VR (`OpenSideMenu` returns at once when `IsAnyVRWindow()`).
- Route used: swap `fiber.type` of the button (found by those two strings, on the React root of SharedJSContext,
  both alternates) for a wrapper that retypes the `Ye` element it returns to our `Q1QAMMenu`, which calls `Ye` and
  pushes the tab (key 100, `vrLocation:"quick-access-menu"`) into the `tabs` prop of the tree it returns. Works with
  no debugger scope. A re-scan every 10 s (q1qamd) catches a button mounted later (SteamVR restarted); a restarted
  q1qamd has a new token, which the check notices and re-injects.
- Steam's own components are found by how the built-in tabs use them (regexes on the module's source: Focusable
  `id:"QuickAccess-Menu"`, section/row `title:..,children:[..]`, button row `bottomSeparator` of "SIDELOADED STEAM"),
  module ids read from the `var X=t(id)` of that source.
- Icon: tab icons are 24 px boxes with 12 px vertical margins in a 48 px button; ours had no margin and sat at the top
  (user-reported). Fixed with `height:24px; margin:12px 10px`, checked by `getBoundingClientRect` (same y as the others).
- Worn check still needed: laser-pointer click on the tab and the button, the look of the panel.

## 6. Power LED section, tab icon fix (2026-12-04)

- The tab has a second section, "Override Power LED" (docs/power-led.md): a Steam toggle, and when on the effect, colours,
  speed, dimmest level, brightness, load source. Steam's dropdown (`rgOptions`/`onValueSelected`, module of the downloads
  page) throws `Cannot read properties of null (reading 'styles')` outside its own page, so the choices are Steam's
  slider (the Perf tab's frame-rate one, found by that string) with `renderValue` showing the option name. The toggle
  is found like the Settings tab's airplane-mode one. Each control sits in its own error boundary.
- Icon: a worn test showed the text "Q1" (the placeholder used when the daemon has no icon) and it was not centred.
  Now q1qamd makes the icon itself into its runtime directory (mkicon.py, from the user's SteamVR files) when
  `/usr/local/share/q1qam/icon.png` is missing; mkicon trims the empty margins; the placeholder is an SVG ring in the
  same 30x24 box. Geometry checked in the DOM against the neighbouring tabs: the 24 px band starts at the same y
  (987.3) for tabs 4, 5 and 100 and the box is centred horizontally in the 50 px button.

## 7. Worn feedback, 2026-12-04 (tab now: header, one hands button, LED preview)

- Header: Steam's tabs have a localised title component (`ve({locId})`, the class of "Quick Settings", "Performance"...). Our
  entry now reuses the type of another tab's `title` element with `locId: "Oculus Quest"` (the text shows as is), so it
  gets the same wrapper class (`_34nl5...` in this build) as the others (checked in the popup's DOM).
- Hands: the whole section is gone. The only control is Steam's `DialogButton` (secondary; found as the export of the
  module whose source has `"DialogButton"`, `"_DialogLayout"`, `"Secondary"`), "Switch to Hand Tracking" /
  "Switch to Controllers" from `/tmp/quest1-hands-mode`, drawn only when hand tracking is on and `handAutoSwitch` is off.
- LED: a 14 px dot with the power LED's colour (q1qamd `GET /led/color`: the 3 sysfs brightnesses scaled so the
  brightest channel is full). Polled at 4 Hz only while the LED section is mounted, state set only when the colour
  changes, no transition or shadow. The hands state is polled every 2 s while mounted and set only on change.
- Icon centring, measured with the logo present: tab 100's icon box y=987.34, h=23.996; tab 4's y=987.34, h=23.99.

## Steam's UI as ES modules: the finders without webpack (2026-12-18, issue #113)

The tab was gone (user, 2026-12-18). The Steam client installed at the restart of 2026-12-17 00:39 (a beta; updates are
installed at restart since #108) has a new UI build: no `sp.js` and no webpack. It is `library.js` and ~60 `chunk~*.js`
files, native ES modules that `import` each other (Vite: `__vite__mapDeps`, `import{a as B,...}from"./chunk~...js?contenthash=..."`).
`window.webpackChunksteamui` is undefined, so `inject.js` stopped at its first line. q1qamd kept connecting and
injecting, but the menu stayed as Valve made it.

What changed in the code, read on the headset:
- The quick menu's code is in one chunk (`chunk~5ad53110ba.js`, 9.5 MB). Its strings are the same, but written as
  template literals: `id:\`QuickAccess-Menu\``, `A(\`#QuickAccess_Tab_Perf_LimitFrameRate\`)`.
- Components are local identifiers, not `module.export` pairs. Most of them are imported from other chunks: the
  Focusable (`B`), the clickable row, the toggle, the slider, and the DialogButton (an export of another chunk).
- React and the JSX runtime are CommonJS modules bundled as functions: `q=n(kee())`, `Y=$me()`.
- The Section (`function rC(e){...className:r_t`) and the Row (`iC=due(o_t)`, a factory imported from elsewhere) are
  local to the module.
- The menu's component and its two memos are not exported: a dynamic `import()` of the chunk gives 149 exports, and
  none of them.

`inject.js` now has two finders behind one result, chosen by whether `window.webpackChunksteamui` exists. The old one
is kept for clients still on webpack. The new one (`findModules`):
1. Reads the loaded chunks' text (`performance` lists their URLs; they come from the cache) and takes the one with the
   menu's strings.
2. Parses that chunk's import statements into "local name -> chunk, export name".
3. Gets a component by importing that chunk again. A module already loaded is the same instance, so it is Steam's own
   component.
4. Gets React and the JSX runtime by calling their bundled `require` function.
5. Rebuilds the Section as a div with its class string, and the Row by calling the imported factory with its class
   string.
6. Finds the DialogButton among the exports of the chunks that have its class names.

The menu's component is found when it is first rendered: in the VR bar button's `popupContents` element, or on a fiber.
It is the function whose source makes `id:"QuickAccess-Menu"`. The memos are found on their fibers in the same way.
The patch itself was already made on React's fibers, so it did not change. The script now reads ~30 MB of chunks
before it injects, so q1qamd waits up to 30 s for it (15 before).

Checked on the headset: `found QAM: yes (modules), menu true, button true, led ui true, dialog button true, swapped 3`,
and the user saw the tab again with its controls. Test: `src/q1qam/test_inject.js` (run by
`tests/test_q1qam_inject.py`, needs Node.js). It runs the real `inject.js` in a vm against made-up chunks of the same
shapes, nothing of Valve's. It fails with the old script ("Cannot read properties of undefined (reading 'push')").

## 2026-12-21: pause setup backgrounds while idle

On the network step of first run, four translating layers kept Steam busy with the panels
off. Manually holding the layers reduced steamwebhelper CPU from about 205% to 45% in
one setup session. The existing idle check now holds multiple animations. It accepts
infinite CSS translations with a translate(0%) keyframe only on that step. Detached
animations, wake and the five-second watchdog release rates the injector set to zero.

The injector tests simulate the four layers, navigation and a change of playback rate.
The updated injector loaded in the headset's library view. The automatic match still
needs a fresh setup session on hardware.

## 2026-12-21: Library feedback and startup work

The injector now stores two Steam module pathnames in local storage under `q1qam.modules.v1`.
On a repeat load it looks for those paths among the current Steam UI resources, reads the
menu source and checks the dialog component's exports. Only the current page's resource URLs
are used. A missing or stale hint, a changed export or unavailable storage falls back to the
full scan. The existing webpack path is unchanged.

Timed the module finder separately on the headset. The full scan read 63 files in 1208 ms.
Reading both modules took 407 and 409 ms. Reusing the loaded dialog exports and reading just
the menu source took 350, 451 and 418 ms. All seven component checks passed in each run.
This work runs when attaching to a new UI context, not each time the menu opens.

The Library now uses Steam's static 2 px outline on focus. Pointer input removes the
`.Focusable` class, so that rule alone had little effect during pointer sweeps. For the tile
class identified by the same selector and timing checks, the injector also reduces the scale,
shadow and filter transitions to 80 ms in both directions. No descendant rule is added.
The injector removes the stylesheet on teardown. Verified 19 matching tiles on the Quest 1.

With the panels on at minimum brightness, a CDP mouse move between visible tiles started six
transitions on the old and new selection. In four sets of three moves (400, 80, 80, 400 ms
CSS duration), the median sum of event dispatch and waiting for the running transitions to
finish was 488 ms at 400 and 191 ms at 80. This measures browser animation completion. It
excludes the gap between the two CDP commands and the time from the last paint to scanout.

## 2026-12-21: popup lifetime and Library title timing

Each open of the VR quick settings menu builds a new array of tabs. The injector held
every array for teardown, including each tab's React elements. In a Quest 1 session the
count rose from 13 to 18 during five open/close cycles. `Q1QAMMenu` now registers the
array while mounted and removes its own entry and reference on cleanup. It only asks
React for a second render if the selected tab was missing before the insertion, as can
happen when restoring the Quest tab. At most one retry per mount.

On the headset the array count was one during each of five opens and zero after every
close. The five Steam tabs and the Quest tab were present on each open. Selected the
Quest tab via the popup's pointer input, closed and reopened the popup, verified that it
restored the Quest tab, then returned to the previous Steam tab. No setting was changed.
In the two sets of five trials the median from just before a synthetic click to the
second animation callback after the popup content appeared was 792 ms before and 796 ms
after a Steam web UI reload. The change fixes retention. Those timings show no clear
speedup in menu opening. The host test also exercises the built-in tab with key 0, a
regenerated array, teardown and an unrelated tab using the same key.

Pointer movement onto a Library tile also reveals the title below its row. This has its
own transform and opacity transition, 500 ms after a 140 ms delay. The main view's
stylesheet scanner now checks the hidden geometry and the paired focus/hover rule
before setting an 80 ms transition with no delay. Other rows and their children keep
Steam's own styles. The five matching rows on the Quest all had the new computed timings.

Tested with the panels on at minimum brightness, moving from outside the tiles onto one
of two visible tiles. Four pairs in order original, short, short, original. From the CDP
pointer command to the title opacity transitions finishing, the original took 848, 720,
748 and 719 ms, the shorter one 205, 164, 148 and 170 ms. In every case one title finished
fully opaque. These are browser timings, not scanout measurements. Shortening the title
did not consistently improve quick settings timing in a separate six-click check.

## 2026-12-21 — avoid uploading the quick menu for a tab colour pulse

A 500 ms background colour animation on a tab caused repeated captures of the 450×1536
popup. The injector applies a 1 ms animation duration to direct tab children of the
quick menu tab list in VR bar popup windows. The final highlight, tab selection and slider
transitions stay in Steam's control. The periodic rescan follows replacement documents and
removes the old style. Deinitialisation removes it too.

On the Quest 1 at minimum brightness, opened and closed quick settings six times on the
same boot, alternating in pairs. Moved the pointer over the button 550 ms before each
test. Timed the browser's GL uploads with the temporary upload probe, logging only
monotonic timestamps and rectangles. Counted 450×1536 uploads between button input
and the close command.

| Tab animation | Uploads per open | First upload start (ms) | Last upload start (ms) |
| --- | --- | --- | --- |
| Steam | 16, 5, 19 | 498, 647, 469 | 720, 749, 745 |
| 1 ms | 1, 1, 1 | 800, 426, 482 | 800, 426, 482 |

The change removes work after the first frame. The first upload varied too much to
claim a faster open. OpenVR reported the overlay visible before that upload in all six
trials. Neither the visible flag nor the upload measures when the panels show new pixels.

## 2026-12-21 — finish the Library badge and glow with the tile

Steam continues updating the VR Library after the 80 ms tile transition finishes.
The small badge inside the tile fades in over 600 ms and a glow in the row fades over
400 ms. The injector now shortens both opacity effects to 80 ms in the main VR window.
It finds the badge by its shape and backdrop and scopes it to the existing tile selector.
The glow needs both the hidden style and the matching hover and focus rule.

On the same Quest 1 at minimum brightness, sent four pointer moves to Library tiles
2, 3, 2 and 1 about 205 ms apart. Counted CEF OnPaint starts across Steam windows
through 1.4 s after the final move. The last paint time is relative to the return of
the final move command. The first tile was focused and animations had stopped at the
end of every trial.

| Rules | Paints per run | Last paint start (ms) |
| --- | --- | --- |
| Existing | 30, 29 | 882, 855 |
| Both fades shortened, tested before and after the existing pair | 17, 20 | 319, 430 |
| Installed, after web UI reload | 23, 18, 18, 18, 18, 20 | 1338, 318, 429, 380, 358, 390 |

After reload, all 19 badges and 19 glows had a computed 80 ms duration. The first
run after reload had a late paint. The trace includes other Steam views, so it cannot
identify the cause of that outlier or measure pointer-to-display latency.

## 2026-12-21 — apply final Library focus styles immediately

Even a 1 ms CSS transition produced 13 and 15 off-screen paints during the four
pointer moves above. A zero duration let Chromium apply the final style at once.
This replaces the 80 ms duration on the tile, its badge, row glow and title in
the main VR view. The static outline stays. No new selectors or input handlers.

Same boot, same page, minimum brightness. Two runs of the four-move test in
order 80/0/1/1/0/80 ms and 0/80/80/0/80/0 ms. Three 205 ms pauses in each sweep.
Medians for the five runs per setting, with elapsed time measured on the Quest.

| Transition | CEF paints | Renderer main CPU (ms) | Four moves including pauses (ms) |
| --- | ---: | ---: | ---: |
| 80 ms | 17 | 444 | 918 |
| 0 ms | 4 | 188 | 713 |

Checked tiles 2, 3, 1 after the pointer settled. The first pass after closing the
menu showed two badges on some moves. This cleared and remained clear when
restoring 80 ms. In a repeat pass at 80/0/80 ms, the hovered tile, opacity,
visibility, transforms, filters, shadows, outlines and pointer events matched at
every stop. One row title and one badge were visible. After installing and
reloading the UI, the four sweeps gave 7, 4, 4, 4 paints with final paint starts
349, 108, 111, 111 ms after the final move returned.

A separate test opened quick settings immediately after a sweep. The popup
document became visible at 608, 510, 603 ms with 80 ms transitions and at
888, 385, 394 ms with zero duration. This was a small, variable sample. It
does not establish a reliable gain in popup latency or measure scanout.
Five opens after installing the change gave 708, 476, 458, 399 and 636 ms to
document visibility. Each open populated the menu and each close returned to the Library.

## 2026-12-21 — immediate dashboard bar highlighting

Moving across the VR bar started 150 ms colour and opacity transitions on the
buttons. Even after the pointer left, the previous button kept painting. Use the
existing scan of the main view's shared stylesheets to find the button and its
highlight together. Only install the override in the VR bar document. The change
follows bar replacements and deinitialisation removes the override.

In the scanner, check adjacent rules for the button, row title and glow before
searching the full sheet. Skip selectors that cannot be candidates before reading
their styles. With the same five matches on the Quest, the old and new scans of
already loaded sheets took 218/246 ms and 91/100 ms respectively (old/new/new/old).
This times just the scan and insertion of the main style.

Six pointer moves across the bar before opening quick settings, panels at minimum
brightness. Waited 115 ms after each move. Counted CEF OnPaint starts across Steam
windows during the sweep. Three runs each, alternating in pairs. With the original
transitions the counts were 57, 45 and 49. With instant feedback they were 12, 20 and
18. Repeating with the full parent and button selector gave 16 and 16 versus 50 and
57. The final hover targets, text and background colours, opacity, transform, width
and pointer events matched at all four stops in a separate original/instant/original
test. No change to tooltip handling or clicks.

The time to open quick settings still varied. The app picker, streaming and quick
settings popups all spent time waiting for activation after the initial DOM change.
Temporarily raising the dashboard browser and renderer main threads from nice 15 to
0 or moving them to a separate CPU group did not give a consistent improvement.
Restored both settings.

After the UI reload all four bar buttons had zero transition duration on the
element and its highlight. Three sweeps produced 15, 18 and 18 paints. Quick
settings became visible to Chromium at 532, 358 and 348 ms. Verified the six
tabs, selected the Quest tab, reopened it and restored the initial tab.

### Home and Library page transitions (Quest 1, 2026-12-21)

In the main VR view Steam fades the previous page out over 200 ms. The
incoming page waits 200 ms and takes another 600 ms to reach full opacity
and scale. Match both states on the same page class, including the outgoing
page's disabled pointer events. Remove the delay and keep a 1 ms duration
so Chromium can still emit transition events. Leave other fades alone.

Measured with the panels at minimum brightness. Clicked Library from Home
and then Home from Library. These are milliseconds from arming the observer
just before the click to the last page opacity transitionend event. They
measure the browser's transition, not display latency or readiness for input.

| Temporary style in the main VR view | Library | Home |
| --- | ---: | ---: |
| Stock page transition | 1546 | 1804 |
| Short page transition and no tile highlight animation | 571 | 1343 |
| Short page transition alone | 744 | 2051 |
| Stock page transition | 1508 | 2304 |

Each route settled with one full-width page at opacity 1 with pointer events
enabled. The first DOM change on Home took 771–1433 ms, so a shorter transition
alone cannot guarantee a fast return. The trial applied the timing to the page
class. The patch limits it to the two active transition selectors. Checked the
generated rules against the running client's sheets using a detached document.
The dashboard hid before the last run of this trial. The following tests
cover the narrower override and the controller highlight separately.

### Page transitions and controller focus on the headset (2026-12-21)

Repeated navigation with controller focus active. The focused tile has a
second animation on its ::after layer. It takes a second to fade from opacity
1 to 0.8. Match the single iteration, duration, final opacity and transition
on the known focus tile. Keep Steam's final style. The main document still
has one static outline. In a page-only then page-plus-highlight trial the
number of CEF OnPaint starts across Steam windows fell from 23 to 16 on the
way to Library and 31 to 14 on the way back.

Reloaded the UI with the paired page rules and static highlight together.
The focus layer reported opacity 0.8, no animation and transition duration
0s. The dashboard buttons still had immediate feedback. One focused tile
and one full-width page remained on each route. Each transition delivered
its end event. Timings in ms from immediately before navigation, minimum
panel brightness. The centre hit test looks for an element belonging to
the incoming page at (640,360). It does not click a game or measure when
the pixels reached the headset.

| Route | Last opacity transitionend | Centre hit | CEF paints |
| --- | ---: | ---: | ---: |
| Library before | 1521 | 1534 | 27 |
| Library after | 935 / 710 | 1426 / 1249 | 14 / 17 |
| Home before | 1931 | 1944 | 34 |
| Home after | 1584 / 1480 | 1608 / 1509 | 17 / 13 |

The earlier transition end overstates how quickly Library can be used.
On both visits another half second passed before the centre hit the new
page. Home takes longer to build its first DOM but passes the hit test
almost as soon as the transition ends.

### Dashboard scheduling during menu opens (2026-12-21)

The main Steam VR windows, including the quick menu popup, belong to Steam's
SharedJSContext in steamwebhelper. Its GPU process ran with --use-angle=vulkan.
The separate SteamVR dashboard browser vrwebhelper had -forceOnPaint=cpu and
nice 15. The SteamUI CPU groups both had 4096 shares. The UI renderer main
thread was on CPU 7. Monado had a FIFO 99 thread and vrcompositor's RenderThread
used RR 50, despite the normal scheduling class of their process leaders.

During a six-second dashboard sample the load average was around 8 but
/proc/stat gave 27% CPU busy overall and 19% on CPU 7. Tracking used 84%
of one core. Xvfb, q1-handviz, q1-ptprovider, q1-camoverlay and q1-perfhud
together used about 1% of one core. Several hardware threads were in state
D, including the display and syncboss SPI waits. A high load average alone
does not diagnose starvation. During five quick settings opens, the Steam
UI thread ran for 393–512 ms and waited 28–122 ms. The dashboard renderer
waited 142–384 ms. These schedstat deltas overlap and include time until
the visibility poll returned, which can follow the actual visibility event.

Temporarily changed all normal-class vrwebhelper threads together between
nice 15 and 0. Six opens per setting per session, minimum brightness, in
pairs of inverse sequences. Medians in ms. Visibility is the Chromium event,
not headset presentation. Wait is the dashboard renderer's main thread.

| Session | Nice 15 visible | Nice 0 visible | Nice 15 wait | Nice 0 wait |
| --- | ---: | ---: | ---: | ---: |
| Before UI reload | 494 | 442 | 314 | 263 |
| After UI reload with new page and focus rules | 356 | 471 | 92 | 171 |

The difference changed sign, so keep nice 15. All changed threads were
restored. MDSS interrupts stayed at 71.5–72.1/s. This measures display
cadence only. The headset's logging was off, so there are no per-frame
warp or compositor drop figures for these trials. Verified all six tabs,
selected Quest, reopened to the same tab and restored the original selection.

### Prevent outgoing Home tiles from intercepting Library input (2026-12-21)

At 668 ms Library was fully opaque, yet the centre hit an element inside
Home. Home had opacity 0 and pointer-events none. Its descendants explicitly
set pointer-events auto and still won the hit test until 1163 ms. Applied
pointer-events none to descendants of the matched exiting page only. The
next navigation reached full opacity at 692 ms and passed the hit test at
704 ms. The return to Home still worked.

After deployment, checked a five by three grid on the first fully opaque
frame observed by requestAnimationFrame. On two trips to Library and back,
all 15 points belonged to the incoming page each time while the previous
page was still mounted in its exit state. The centre hit after the grid
check took 892 and 733 ms for Library, 1519 and 1369 ms for Home.

Repeated with the same grid, switching only the page, exit hit testing and
focus pulse overrides in the same session. With them enabled, Library took
767 ms (18 paints), Home 1337 ms (14 paints). Temporarily removing them
gave 1432 ms (30 paints) and 1881 ms (34 paints). Restored the eight main
style rules afterwards. These are DOM hit tests and aggregate CEF paint
counts, not controller-to-display measurements.

### Which browser paints the dashboard (Quest 1, 2026-12-21)

The installed SteamVR vrwebhelper checks the forceOnPaint option against
both cpu and gpu. Its normal command line has -forceOnPaint=cpu. This is
a different CEF instance from steamwebhelper, which owns the main, bar,
side menu and popup documents. The SteamVR browser process also loads
the Qualcomm Vulkan driver for the overlay path. Its presence in the
memory map alone does not establish how CEF painted its contents.

With the normal CPU setting, measured quick settings from the bar click
using a background OpenVR client polling the popup overlay and a
visibilitychange listener in Steam's popup document. In five opens the
overlay became visible in 270–347 ms, the DOM in 338–427 ms. In another
session the first visible overlay still reported a texture size of 0 by
0. Neither indication guarantees that the first updated frame is visible
on the headset.

**Failed experiment.** A temporary dashboard launcher selected GPU painting,
Vulkan ANGLE with the Steam launcher's extended dynamic state and blit
workarounds, zero raster MSAA and cached readback. SteamVR's CEF reported
software compositing and rasterization with Vulkan disabled, then failed
during startup. Three helper dumps had SIGSEGV at the same libcef.so file
offset (0x23ffb80), with neither the Adreno Vulkan driver nor libGLESv2
mapped. The browser then trapped in CEF. The GPU reset count did not change.
This does not identify the cause or prove that GPU mode cannot work.
No valid GPU timing resulted. The watchdog relaunched with CPU painting,
so clicks after recovery must not be counted as GPU samples. Left the
original launcher in place and verified the dashboard, bar and menu.

Restarting only the dashboard unit can cause vrserver to start vrdashboard
in its own service group. Inspect the actual helper's cgroup, scheduling
and command line. When Home and the side menu came back but the bottom bar
stayed hidden, closing and reopening the dashboard did not restore it.
Reloading Steam's UI re-registered all three surfaces.

### System button and Home pointer movement (Quest 1, 2026-12-21)

The active Quest Touch binding has double_press_delay 0.4 on both system
buttons. Double press toggles room view, and a pinch pair needs that time
(docs/hand-tracking.md). Kept both settings. With the dashboard initially
open, simulated left system presses through the driver's test input,
alternating close/open at each hold duration. A background OpenVR client
polled IsDashboardVisible and IsOverlayVisible for the main Steam overlay
every 8 ms. Steam's main document separately recorded visibilitychange
and two requestAnimationFrame callbacks. Times from the test press in ms,
including driver polling, with minimum panel brightness.

| Hold | Dashboard opens | Main overlay visible | Main document visible | Second frame callback |
| --- | ---: | ---: | ---: | ---: |
| 80 | 511 | 694 | 720 | 1292 |
| 200 | 453 | 602 | 663 | 732 |
| 110 | 552 | 690 | 717 | 825 |

This separates the wait for SteamVR to toggle the dashboard from the
following cost of showing Steam's windows. It does not measure photons
or isolate the time specifically due to the double press setting.

Six pointer moves through the side menu and then leaving it produced
eight CEF paints with or without transitions. Left that panel alone.
Moving across the search area, tiles and wide Home banner seven times
gave 25, 25 paints at 220 ms spacing and 26, 28 at 250 ms. All four
transition starts per sweep came from the banner zoom. Making just
that zoom instantaneous gave 7 paints in each of three runs, the same
as temporarily disabling every transition. Counted CEF OnPaint starts
across Steam windows during the moves and the following 900–920 ms.
Only the VR main window gets the new rule. Match the banner geometry,
hidden state, transition and corresponding 2% hover zoom together.

After deployment the same seven pointer moves gave 8 paints in each
of three runs. The banner still grew from 1208 by 215 to 1233 by 219
on hover, accepted the hit and returned to its original size. All four
bar buttons retained their instant feedback. Verified the six quick
menu tabs, reopening the Quest tab and restoring the previous tab.
At the end MDSS interrupts averaged 71.7/s over four seconds.

### Render Recent Games progressively on Home (Quest 1, 2026-12-21)

In the main VR document, Recent Games uses a single ReactVirtualized grid
row with 20 columns. Steam asks for 19 extra columns on either side of the
visible ones. Only five cards intersect the viewport at the start, yet
the row built all 20. Its list contained 655 descendants out of 872
elements on Home. CSS layout containment on the page did not reduce style
time consistently. The cost starts before the first change to the DOM.

The injector discovers the grid on Home and leaves that first instance
alone. On subsequent mounts it checks the grid class, geometry, list
role, count and original buffer, and requires a React portal in the main
VR document. Only adjust a request for the entire 20-column range. Keep
all cards up to the visible end plus four, including a more distant
requested focus target. Keep the highest reached index per grid in a weak
map until the grid is discarded. Restore the method on document change
or deinit. If Steam changes the grid or its sizing API, use its original
calculation.

Two problems found during testing:

- The grid estimates 100 px for an unmeasured column. Rendering three
  cards ahead without calculating all widths shortened the scroll area
  from 4167 to 3124 px. Use the grid's size cache to measure the columns
  through the last index. They total 4095 px, plus 72 px of spacing.
- Dropping cards behind the viewport also dropped the focused first
  card. On a scroll to 1620 px, Steam jumped back to 200 px. Retaining
  previous cards fixed the jump. In the prototype a sweep to the end
  and back reached all 20 positions. Separate arrow key tests stepped
  through focus indices 0–19 and back to 0 without activating a game.

Two pairs of Library to Home navigations on the same boot with the
progressive range applied temporarily, in opposite orders. Panels at
minimum brightness. Renderer main thread CPU over the navigation window,
and time to the centre hit after checking 15 points on the first fully
opaque page, in ms. All 15 points hit the incoming page each time.

| Home | Initial cards | DOM elements | Renderer CPU | Centre hit |
| --- | ---: | ---: | ---: | ---: |
| Original | 20 | 872 | 1454 / 1525 | 1475 / 1504 |
| Progressive | 9 | 568 | 1275 / 1231 | 1140 / 1199 |

These are repeat visits, not cold startup or a measurement of display
latency. After installing the guarded change and reloading Steam, the
discovery row still had all 20 cards. Returning from Library built nine
with the same scroll width, 568 DOM elements, 15 successful hit tests and
a centre hit at 1359 ms. The first load and the cost of traversing the
entire row still include building all 20 cards.

On the installed build an 11-stop scroll test mounted 9, 12, 15, 18 and
then 20 cells, kept all 20 on the way back, and returned to scrollLeft 0.
All visible cards passed pointer hit tests at each stop. The first card
kept focus, the last card began at 3876 px and the scroll width stayed
4167 px throughout.
