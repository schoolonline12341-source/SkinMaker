/**
 * Agent — a sandboxed co-pilot with a toolbox of named tools
 * (`<area>_<object>_<action>` ids, craft-anything convention).
 *
 * • deterministic skill planner (works offline, no API keys)
 * • pluggable: call `agent.setPlanner(fn)` to drive it with any LLM
 * • every step is journaled as evidence (finding → tool call → result)
 * • the SAME tools are exposed externally via POST /api/tools/:id
 */

import * as core from '../../shared/core.mjs';
import { listTools, decodeB64, encodeB64 } from '../../shared/tools.mjs';

export class Agent {
  constructor(state, bus, textureEditor, viewport) {
    this.state = state;
    this.bus = bus;
    this.textureEditor = textureEditor;
    this.viewport = viewport;
    this.journalEl = document.getElementById('ai-journal');
    this.history = [];
    this.planner = null; // optional LLM hook: async (task, tools) => [{tool, args}]
    this.registerLocalTools();
  }

  /* ---------------- journal ---------------- */

  log(kind, text) {
    const time = new Date().toLocaleTimeString();
    this.history.push({ time, kind, text });
    if (this.journalEl) {
      const line = document.createElement('div');
      line.innerHTML = `<span class="t">${time}</span> <span class="${kind}">${escapeHtml(text)}</span>`;
      this.journalEl.appendChild(line);
      this.journalEl.scrollTop = this.journalEl.scrollHeight;
    }
    this.bus.emit('agent:journal', { kind, text });
  }

  /* ---------------- local (client) tools ---------------- */

  registerLocalTools() {
    this.localTools = {
      viewport_capture: async () => ({ png: this.viewport.screenshot().slice(0, 32) + '…' }),
      theme_set: async (a) => {
        this.bus.emit('theme:set', a.name);
        return { theme: a.name };
      },
      selection_set: async (a) => {
        this.state.select(a.ids);
        return { selected: this.state.selection };
      },
      element_add: async (a) => {
        const el = this.state.addElement(a);
        return { id: el.id };
      },
      element_update: async (a) => {
        this.state.updateSelected(a.patch, a.label || 'agent edit');
        return { ok: true };
      },
      texture_paint_pixel: async (a) => {
        this.state.snapshot('agent paint');
        this.state.setPixel(a.x, a.y, core.hexToRgb(a.color));
        this.bus.emit('texture:changed', this.state.texture);
        return { x: a.x, y: a.y };
      },
      texture_generate: async (a) => {
        this.state.snapshot('agent generate');
        const buf = core.generatePresetTexture(a.preset, a.seed ?? Math.floor(Math.random() * 1e6), this.state.texW, this.state.texH, { arms: a.arms === 'slim' ? 'slim' : 'wide' });
        this.state.texture = buf;
        this.bus.emit('texture:changed', buf);
        this.textureEditor.renderPalette();
        return { preset: a.preset, seed: a.seed };
      },
      skin_rig_set_arms: async (a) => {
        const s = this.state;
        const arms = a.arms === 'slim' ? 'slim' : 'wide';
        s.snapshot('set arms');
        s.project.arms = arms;
        core.applyArmVariant(s.project.elements, arms, s.texW / 64);
        this.bus.emit('elements:changed', s.project.elements);
        return { arms };
      },
      texture_mirror_apply: async (a) => {
        this.state.snapshot('agent mirror');
        if (a.axis === 'y') core.mirrorY(this.state.texture, this.state.texW, this.state.texH);
        else core.mirrorX(this.state.texture, this.state.texW, this.state.texH);
        this.bus.emit('texture:changed', this.state.texture);
        return { axis: a.axis || 'x' };
      },
      texture_palette_auto: async () => ({ palette: core.autoPalette(this.state.texture, 12) }),
      skin_symmetry_fix: async () => {
        this.state.snapshot('symmetry fix');
        core.mirrorX(this.state.texture, this.state.texW, this.state.texH);
        this.bus.emit('texture:changed', this.state.texture);
        return { ok: true };
      },
      skin_lint: async () => {
        const v = core.validateProject(this.state.project);
        const opaque = this.state.texture.filter((_, i) => i % 4 === 3 && _ > 0).length;
        return { ...v, opaque_pixels: opaque, elements: this.state.project.elements.length };
      },
      ai_task_run: async (a) => this.run(a.task),
    };
  }

  /** unified tool call surface: client tools first, then server API */
  async call(id, args = {}) {
    const t0 = performance.now();
    this.log('ai', `→ ${id}(${shortArgs(args)})`);
    let result;
    try {
      if (this.localTools[id]) {
        result = await this.localTools[id](args);
      } else {
        const res = await fetch('/api/tools/' + id, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ args }),
        });
        const body = await res.json();
        if (!body.ok) throw new Error(body.error || 'tool failed');
        result = body.result;
      }
      this.log('ok', `✓ ${id} ${Math.round(performance.now() - t0)}ms`);
      this.history.push({ tool: id, args, result: summarize(result) });
      return result;
    } catch (err) {
      this.log('warn', `✗ ${id}: ${err.message}`);
      throw err;
    }
  }

  /* ---------------- planner ---------------- */

  setPlanner(fn) {
    this.planner = fn;
    this.log('ai', 'external planner attached');
  }

  /** deterministic skill-based planner (default) */
  planTask(task) {
    const t = task.toLowerCase().trim();
    const steps = [];
    const wantsSlim = /\b(slim|alex)\b/.test(t);
    const wantsWide = /\bwide\b/.test(t);

    const gen = t.match(/(?:generate|create|make|craft)\s+(?:a\s+|an\s+)?([a-z-]+)\s*(?:skin|character)?(?:\s+seed\s*(\d+))?/);
    if (gen && (core.PRESETS.includes(gen[1]) || gen[1] === 'random')) {
      const preset = gen[1] === 'random'
        ? core.PRESETS[Math.floor(Math.random() * core.PRESETS.length)]
        : gen[1];
      steps.push({
        tool: 'texture_generate',
        args: {
          preset,
          seed: gen[2] ? Number(gen[2]) : Math.floor(Math.random() * 99999),
          arms: wantsSlim ? 'slim' : 'wide',
        },
      });
      steps.push({ tool: 'skin_lint', args: {} });
      return { intent: `generate ${preset} (${wantsSlim ? 'slim' : 'wide'} arms)`, steps };
    }
    if (wantsSlim) {
      steps.push({ tool: 'skin_rig_set_arms', args: { arms: 'slim' } });
      return { intent: 'switch to slim (Alex) arms', steps };
    }
    if (wantsWide) {
      steps.push({ tool: 'skin_rig_set_arms', args: { arms: 'wide' } });
      return { intent: 'switch to wide (Steve) arms', steps };
    }
    if (/fix symmetry/.test(t)) {
      steps.push({ tool: 'skin_symmetry_fix', args: {} });
      return { intent: 'fix symmetry', steps };
    }
    if (/(mirror|symmetr)/.test(t)) {
      steps.push({ tool: 'texture_mirror_apply', args: { axis: 'x' } });
      return { intent: 'mirror texture', steps };
    }
    if (/palette/.test(t)) {
      steps.push({ tool: 'texture_palette_auto', args: {} });
      return { intent: 'extract palette', steps };
    }
    if (/lint|check|validate|review/.test(t)) {
      steps.push({ tool: 'skin_lint', args: {} });
      return { intent: 'lint skin', steps };
    }
    if (/screenshot|capture/.test(t)) {
      steps.push({ tool: 'viewport_capture', args: {} });
      return { intent: 'capture viewport', steps };
    }
    // unknown → ask lint as a safe default
    steps.push({ tool: 'skin_lint', args: {} });
    return { intent: 'unknown task → lint', steps, unknown: true };
  }

  /** run a natural-language task end to end */
  async run(task) {
    this.log('ai', `task: "${task}"`);
    let steps;
    if (this.planner) {
      steps = await this.planner(task, listTools());
      this.log('ai', `planner returned ${steps.length} step(s)`);
    } else {
      const plan = this.planTask(task);
      this.log('ai', `plan: ${plan.intent} — ${plan.steps.length} step(s)`);
      if (plan.unknown) this.log('warn', 'no skill matched; running safe fallback (lint)');
      steps = plan.steps;
    }
    const results = [];
    for (const step of steps) {
      results.push(await this.call(step.tool, step.args));
    }
    this.log('ok', `task complete: "${task}"`);
    this.bus.emit('agent:task-done', { task, results });
    return results;
  }
}

function shortArgs(args) {
  const s = JSON.stringify(args);
  return s.length > 60 ? s.slice(0, 57) + '…' : s;
}

function summarize(result) {
  const s = JSON.stringify(result);
  return s && s.length > 120 ? s.slice(0, 117) + '…' : s;
}

function escapeHtml(s) {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}
