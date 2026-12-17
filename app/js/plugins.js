/**
 * Plugin registry + built-in plugins.
 *
 * Plugins are CDI citizens: `activate(ctx)` receives a view-scope container
 * with injected services (state, bus, agent, textureEditor, viewport, theme,
 * keymap, i18n). They can register tools on the agent, listen on the bus and
 * add panel UI. Enable/disable is persisted across sessions.
 */

import { definePlugin } from './cdi.js';
import * as core from '../../shared/core.mjs';

export class PluginRegistry {
  constructor(bus, container) {
    this.bus = bus;
    this.container = container;
    this.plugins = new Map();
    this.enabled = JSON.parse(localStorage.getItem('skinmaker.plugins') || '{}');
    this.contexts = new Map();
  }

  register(plugin) {
    this.plugins.set(plugin.id, plugin);
    if (this.enabled[plugin.id] !== false) this.activate(plugin.id);
    return plugin;
  }

  activate(id) {
    const plugin = this.plugins.get(id);
    if (!plugin || this.contexts.has(id)) return;
    const ctx = this.container.child();
    ctx.inject({}); // warm
    try {
      plugin.activate?.(ctx);
      this.contexts.set(id, ctx);
      this.enabled[id] = true;
      this.persist();
      this.bus.emit('plugins:changed', this.list());
    } catch (err) {
      console.error('[plugins] activate failed', id, err);
    }
  }

  deactivate(id) {
    const plugin = this.plugins.get(id);
    const ctx = this.contexts.get(id);
    if (!plugin || !ctx) return;
    try { plugin.deactivate?.(ctx); } catch (err) { console.error('[plugins] deactivate failed', id, err); }
    ctx.destroy();
    this.contexts.delete(id);
    this.enabled[id] = false;
    this.persist();
    this.bus.emit('plugins:changed', this.list());
  }

  toggle(id) {
    if (this.contexts.has(id)) this.deactivate(id);
    else this.activate(id);
  }

  persist() {
    localStorage.setItem('skinmaker.plugins', JSON.stringify(this.enabled));
  }

  list() {
    return [...this.plugins.values()].map((p) => ({
      id: p.id, name: p.name, version: p.version,
      description: p.description, provides: p.provides,
      active: this.contexts.has(p.id),
    }));
  }
}

/* ------------------------------------------------------------------ */
/* Built-in plugins                                                    */
/* ------------------------------------------------------------------ */

export const skinLinter = definePlugin({
  id: 'skin-linter', name: 'Skin Linter', version: '1.1.0',
  description: 'Validates the project continuously and warns about broken UVs, empty textures and non-manifold sizes.',
  provides: ['tool:skin_lint_deep', 'hooks:save'],
  activate(ctx) {
    const { bus, state } = ctx.inject({ $inject: ['bus', 'state'] });
    ctx.unsub = bus.on('project:loaded', () => {
      const v = core.validateProject(state.project);
      if (!v.ok) console.warn('[linter]', v.errors);
      bus.emit('lint:result', v);
    });
  },
  deactivate(ctx) { ctx.unsub?.(); },
});

export const tidyGrid = definePlugin({
  id: 'tidy-grid', name: 'Tidy Grid', version: '1.0.2',
  description: 'Snaps all element bounds to whole model pixels — clean geometry like a good rig deserves.',
  provides: ['action:tidy'],
  activate(ctx) {
    const { bus, state, agent } = ctx.inject({ $inject: ['bus', 'state', 'agent'] });
    agent.localTools.geometry_tidy_run = async () => {
      state.snapshot('tidy');
      for (const el of state.project.elements) {
        el.from = el.from.map((v) => Math.round(v));
        el.to = el.to.map((v) => Math.round(v));
      }
      bus.emit('elements:changed', state.project.elements);
      return { tidied: state.project.elements.length };
    };
  },
  deactivate(ctx) {
    const agent = ctx.get('agent');
    delete agent.localTools.geometry_tidy_run;
  },
});

export const surprisePalette = definePlugin({
  id: 'surprise-palette', name: 'Surprise Palette', version: '0.9.0',
  description: 'Shifts the whole texture through the HSV wheel — a one-click mood transplant.',
  provides: ['action:hue-shift'],
  activate(ctx) {
    const { bus, state, agent } = ctx.inject({ $inject: ['bus', 'state', 'agent'] });
    agent.localTools.texture_hue_shift_run = async (a) => {
      state.snapshot('hue shift');
      const deg = a?.degrees ?? (Math.random() * 240 - 120);
      for (let i = 0; i < state.texture.length; i += 4) {
        if (state.texture[i + 3] < 128) continue;
        const [h, s, v] = core.rgbToHsv(state.texture[i], state.texture[i + 1], state.texture[i + 2]);
        const [r, g, b] = core.hsvToRgb((h + deg + 360) % 360, s, v);
        state.texture[i] = r; state.texture[i + 1] = g; state.texture[i + 2] = b;
      }
      bus.emit('texture:changed', state.texture);
      return { degrees: Math.round(deg) };
    };
  },
  deactivate(ctx) {
    const agent = ctx.get('agent');
    delete agent.localTools.texture_hue_shift_run;
  },
});

export const exportGuardian = definePlugin({
  id: 'export-guardian', name: 'Export Guardian', version: '1.0.0',
  description: 'Runs a lint pass before every export and asks the journal for a witness (evidence-style).',
  provides: ['hooks:export'],
  activate(ctx) {
    const { bus, agent } = ctx.inject({ $inject: ['bus', 'agent'] });
    ctx.unsub = bus.on('export:begin', async () => {
      agent.log('ai', 'guardian: pre-export lint');
      const v = await agent.call('skin_lint', {});
      if (!v.ok) agent.log('warn', `guardian: ${v.errors.length} issue(s) — exporting anyway`);
      else agent.log('ok', 'guardian: clean export');
    });
  },
  deactivate(ctx) { ctx.unsub?.(); },
});

export const BUILTIN_PLUGINS = [skinLinter, tidyGrid, surprisePalette, exportGuardian];
