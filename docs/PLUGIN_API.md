# Plugin API (CDI)

Plugins are ES modules that call `definePlugin(...)` and get registered in the
`PluginRegistry` (see `app/js/plugins.js`). A plugin receives a **child CDI
container** in `activate(ctx)` — application services are injectable, and the
plugin lives in its own view scope it can destroy cleanly.

## Minimal plugin

```js
// app/js/plugins/my-plugin.js
import { definePlugin } from '../cdi.js';

export default definePlugin({
  id: 'my-plugin', name: 'My Plugin', version: '1.0.0',
  description: 'What it does.',
  provides: ['action:my-thing'],

  activate(ctx) {
    // inject services by name
    const { bus, state, agent } = ctx.inject({ $inject: ['bus', 'state', 'agent'] });

    // add an agent tool (callable from the AI panel AND POST /api/tools/)
    agent.localTools.my_area_do_thing = async (args) => {
      state.snapshot('my thing');
      /* mutate state / texture / elements … */
      bus.emit('texture:changed', state.texture);
      return { ok: true, args };
    };

    // or just listen
    ctx.unsub = bus.on('export:begin', () => console.log('exporting!'));
  },

  deactivate(ctx) {
    ctx.unsub?.();                      // clean up listeners
    delete ctx.get('agent').localTools.my_area_do_thing;
  },
});
```

Then register it in `app/js/main.js`:

```js
import myPlugin from './plugins/my-plugin.js';
plugins.register(myPlugin);
```

## Injectable services

| name | what it is |
|---|---|
| `bus` | event bus (`on`, `off`, `emit`) — topics like `texture:changed`, `elements:changed`, `selection:changed`, `export:begin`, `paint:end` |
| `state` | project store: `project`, `texture` (RGBA), `selection`, `snapshot()`, `undo()`, `addElement()`, `setPixel()` … |
| `agent` | toolbox executor + journal (`agent.call(id, args)`, `agent.localTools`, `agent.log`) |
| `textureEditor` | paint pipeline (`applyPaint`, `renderPalette`, `exportPNG`) |
| `viewport` | Three.js scene (`rebuildModel`, `screenshot`, `setWireframe` …) |
| `theme` | theme manager (`apply`, `setToken`, `exportTheme`) |
| `keymap` | shortcut bindings (`setPreset`, `rebind`, `list`) |
| `i18n` | translations (`t`, `setLanguage`, `override`) |

## Naming rules for tools

Follow craft-anything's scheme — `<area>_<object>_<action>`:
`texture_hue_shift_run`, `geometry_tidy_run`, `skin_lint_deep` … Letters,
digits and underscores only. Keep the same id in `agent.localTools` and in any
docs, because that id is the contract external agents see.

## Scopes & lifecycle

`ctx` is a `Container` with scope `view`: services you register on it exist as
long as the plugin is active. `ctx.destroy()` (called by `deactivate`) invokes
every `onDestroy` and clears instances. Prefer `ctx.inject({ $inject: [...] })`
over reaching into singletons — it keeps plugins testable and swappable.
