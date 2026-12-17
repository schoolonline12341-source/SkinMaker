/**
 * UI — wires the DOM: menus, outliner, property fields, dialogs, toasts,
 * status bar, start screen. Talks to the world exclusively through the bus
 * and injected services (CDI).
 */

import * as core from '../../shared/core.mjs';
import { sanitizeJson } from '../../shared/security.mjs';

export class UI {
  constructor(ctx) {
    this.ctx = ctx;
    this.state = ctx.get('state');
    this.bus = ctx.get('bus');
    this.theme = ctx.get('theme');
    this.keymap = ctx.get('keymap');
    this.i18n = ctx.get('i18n');
    this.agent = ctx.get('agent');
    this.textureEditor = ctx.get('textureEditor');
    this.viewport = ctx.get('viewport');
    this.plugins = ctx.get('plugins');

    this.bindMenus();
    this.bindTabs();
    this.bindToolrail();
    this.bindProperties();
    this.bindPalette();
    this.bindAI();
    this.bindSettings();
    this.bindStartScreen();
    this.bindBus();
    this.renderOutliner();
    this.renderPlugins();
    this.textureEditor.renderPalette();
  }

  /* ---------------- menus ---------------- */

  bindMenus() {
    document.querySelectorAll('.menu').forEach((menu) => {
      menu.querySelector('button').addEventListener('click', (e) => {
        e.stopPropagation();
        const wasOpen = menu.classList.contains('open');
        document.querySelectorAll('.menu').forEach((m) => m.classList.remove('open'));
        if (!wasOpen) menu.classList.add('open');
      });
    });
    document.addEventListener('click', () => {
      document.querySelectorAll('.menu').forEach((m) => m.classList.remove('open'));
    });

    document.body.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (el) {
        e.preventDefault();
        this.dispatch(el.dataset.action);
      }
      const toolBtn = e.target.closest('[data-tool]');
      if (toolBtn) this.setTool(toolBtn.dataset.tool);
      const paintTool = e.target.closest('[data-paint-tool]');
      if (paintTool) {
        document.querySelectorAll('[data-paint-tool]').forEach((b) => b.classList.remove('active'));
        paintTool.classList.add('active');
        this.textureEditor.setTool(paintTool.dataset.paintTool);
      }
    });

    document.querySelectorAll('#mode-switch button').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#mode-switch button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.state.mode = btn.dataset.mode;
        document.getElementById('hud-mode').textContent = btn.textContent;
        this.toast(`Mode: ${btn.textContent}`);
      });
    });
  }

  bindToolrail() {
    this.bus.on('tool:set', (tool) => this.setTool(tool));
    this.bus.on('action:undo', () => this.dispatch('undo'));
    this.bus.on('action:redo', () => this.dispatch('redo'));
    for (const a of ['new-project', 'open-project', 'save-project', 'export-png', 'add-cube',
      'duplicate-cube', 'delete-cube', 'toggle-grid', 'toggle-wireframe', 'reset-camera',
      'focus-selected', 'fullscreen']) {
      this.bus.on('action:' + a, () => this.dispatch(a));
    }
  }

  setTool(tool) {
    this.state.tool = tool;
    document.querySelectorAll('#toolrail [data-tool]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === tool);
    });
    document.getElementById('hud-tool').textContent = tool;
    const hint = { select: 'select', move: 'drag cube', paint: 'paint on model', fill: 'fill face', eyedropper: 'pick color', orbit: 'orbit', pan: 'pan' };
    document.getElementById('hud-hint').textContent = hint[tool] || tool;
    if (tool === 'paint' || tool === 'fill' || tool === 'eyedropper') {
      this.textureEditor.setTool(tool === 'paint' ? 'pencil' : tool === 'fill' ? 'fill' : 'picker');
    }
  }

  /* ---------------- tabs ---------------- */

  bindTabs() {
    document.querySelectorAll('#right-tabs button').forEach((btn) => {
      btn.addEventListener('click', () => this.showTab(btn.dataset.tab));
    });
    this.bus.on('panel:show', (tab) => this.showTab(tab));
  }

  showTab(tab) {
    document.querySelectorAll('#right-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.tab-page').forEach((p) => p.classList.toggle('hidden', p.dataset.page !== tab));
  }

  /* ---------------- outliner ---------------- */

  renderOutliner() {
    const list = document.getElementById('outliner-list');
    if (!list) return;
    list.innerHTML = '';
    for (const el of this.state.project?.elements || []) {
      const row = document.createElement('div');
      row.className = 'outliner-item' + (this.state.selection.includes(el.id) ? ' selected' : '');
      row.innerHTML = `
        <div class="cube-icon"></div>
        <span class="name">${escapeHtml(el.name)}${el.overlay ? ' ·overlay' : ''}</span>
        <button class="eye" title="toggle visibility">${el.hidden ? '🚫' : '👁'}</button>`;
      row.addEventListener('click', (e) => {
        if (e.target.closest('.eye')) {
          el.hidden = !el.hidden;
          this.bus.emit('elements:changed', this.state.project.elements);
          return;
        }
        this.state.select(el.id, e.shiftKey);
      });
      row.addEventListener('dblclick', async () => {
        const name = await this.prompt('Rename element', 'Name', el.name);
        if (name) {
          el.name = name;
          this.bus.emit('elements:changed', this.state.project.elements);
        }
      });
      list.appendChild(row);
    }
    this.syncProperties(); // refresh form values for current selection
  }

  /* ---------------- properties ---------------- */

  /** One-time input listeners (delegation-free but bound ONCE — never per selection). */
  bindProperties() {
    const commitGeom = () => {
      const el = this.state.selected;
      if (!el) return;
      const read = (id) => Number(document.getElementById(id)?.value || 0);
      this.state.snapshot('edit properties'); // pre-change state for undo
      el.name = document.getElementById('el-name').value || el.name;
      el.from = [read('el-from-x'), read('el-from-y'), read('el-from-z')];
      el.to = [read('el-to-x'), read('el-to-y'), read('el-to-z')];
      el.rotation = [read('el-rot-x'), read('el-rot-y'), read('el-rot-z')];
      this.bus.emit('elements:changed', this.state.project.elements);
    };
    ['el-name', 'el-from-x', 'el-from-y', 'el-from-z', 'el-to-x', 'el-to-y', 'el-to-z',
      'el-rot-x', 'el-rot-y', 'el-rot-z'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', commitGeom);
    });

    document.getElementById('el-visible')?.addEventListener('change', (e) => {
      const el = this.state.selected;
      if (el) {
        this.state.snapshot('toggle visibility');
        el.hidden = !e.target.checked;
        this.bus.emit('elements:changed', this.state.project.elements);
      }
    });

    const uvCommit = () => {
      const el = this.state.selected;
      if (!el) return;
      const face = document.getElementById('uv-face').value;
      const rect = el.uv[face];
      this.state.snapshot('edit uv'); // pre-change state for undo
      rect.x = Number(document.getElementById('uv-x').value);
      rect.y = Number(document.getElementById('uv-y').value);
      this.bus.emit('elements:changed', this.state.project.elements);
    };
    document.getElementById('uv-x')?.addEventListener('change', uvCommit);
    document.getElementById('uv-y')?.addEventListener('change', uvCommit);
    document.getElementById('uv-face')?.addEventListener('change', () => this.syncProperties());
  }

  /** Populate the form from the current selection (no listener rebinding). */
  syncProperties() {
    const s = this.state.selected;
    const empty = document.getElementById('props-empty');
    const form = document.getElementById('props-form');
    if (!empty || !form) return;
    empty.classList.toggle('hidden', !!s);
    form.classList.toggle('hidden', !s);
    if (!s) return;

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    set('el-name', s.name);
    s.from.forEach((v, i) => set('el-from-' + 'xyz'[i], v));
    s.to.forEach((v, i) => set('el-to-' + 'xyz'[i], v));
    (s.rotation || [0, 0, 0]).forEach((v, i) => set('el-rot-' + 'xyz'[i], v));
    const vis = document.getElementById('el-visible');
    if (vis) vis.checked = !s.hidden;

    const face = document.getElementById('uv-face')?.value || 'front';
    const rect = s.uv[face];
    if (rect) {
      set('uv-x', rect.x);
      set('uv-y', rect.y);
    }
  }

  /* ---------------- palette / brush ---------------- */

  bindPalette() {
    const color = document.getElementById('paint-color');
    color?.addEventListener('input', (e) => {
      this.state.paintColor = e.target.value;
      this.textureEditor.renderPalette(this.textureEditor._palette);
    });
    document.getElementById('brush-size')?.addEventListener('input', (e) => {
      this.state.brushSize = Number(e.target.value);
    });
    document.getElementById('mirror-paint')?.addEventListener('change', (e) => {
      this.state.mirrorPaint = e.target.checked;
      this.textureEditor.redraw();
    });
    document.getElementById('paint-3d')?.addEventListener('change', (e) => {
      this.state.paint3d = e.target.checked;
    });
    document.getElementById('texture-size')?.addEventListener('change', async (e) => {
      const size = Number(e.target.value);
      const s = this.state;
      if (size === s.texW) return;
      const ok = await this.confirm('Resize texture', `Resize the texture to ${size}×${size}? Artwork and UVs are rescaled to match (Bedrock-HD safe).`);
      if (!ok) return;
      s.snapshot('resize texture');
      const factor = size / s.texW;
      s.texture = core.scaleTexture(s.texture, s.texW, s.texH, size, size);
      for (const el of s.project.elements) el.uv = core.scaleUVRects(el.uv, factor);
      s.project.texture.width = size;
      s.project.texture.height = size;
      this.bus.emit('texture:changed', s.texture);
      this.bus.emit('elements:changed', s.project.elements);
      this.textureEditor.renderPalette();
      this.toast(`Texture is now ${size}×${size}.`);
    });
    this.bus.on('paint:color', (hex) => {
      const input = document.getElementById('paint-color');
      if (input) input.value = hex;
    });
    this.bus.on('texture:cursor', ({ x, y }) => {
      document.getElementById('status-cursor').textContent = `${x}, ${y}`;
    });
  }

  /* ---------------- AI panel ---------------- */

  bindAI() {
    document.querySelectorAll('#ai-chips .chip[data-task]').forEach((chip) => {
      chip.addEventListener('click', async () => {
        this.showTab('ai');
        try {
          await this.agent.run(chip.dataset.task);
        } catch (err) {
          this.toast('Task failed: ' + err.message);
        }
      });
    });
    document.getElementById('ai-task')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.dispatch('ai-run');
    });
  }

  /* ---------------- plugins panel ---------------- */

  renderPlugins() {
    const list = document.getElementById('plugin-list');
    if (!list || !this.plugins) return;
    list.innerHTML = '';
    for (const p of this.plugins.list()) {
      const card = document.createElement('div');
      card.className = 'plugin-card';
      card.innerHTML = `
        <h5>${escapeHtml(p.name)} <span class="badge ${p.active ? 'on' : ''}">${p.active ? 'active' : 'off'}</span>
          <span class="muted" style="margin-left:auto;font-size:10px">v${escapeHtml(p.version)}</span></h5>
        <p>${escapeHtml(p.description)}</p>
        <div class="tool-row mt8">
          <button class="btn small ${p.active ? '' : 'primary'}">${p.active ? 'Disable' : 'Enable'}</button>
          <span class="muted mono" style="font-size:10px">${escapeHtml((p.provides || []).join(' · '))}</span>
        </div>`;
      card.querySelector('button').addEventListener('click', () => this.plugins.toggle(p.id));
      list.appendChild(card);
    }
  }

  /* ---------------- settings ---------------- */

  bindSettings() {
    const armsSel = document.getElementById('set-arms');
    if (armsSel) {
      armsSel.value = this.state.project?.arms || 'wide';
      armsSel.addEventListener('change', (e) => {
        const s = this.state;
        s.snapshot('set arms');
        s.project.arms = e.target.value;
        core.applyArmVariant(s.project.elements, e.target.value, s.texW / 64);
        this.bus.emit('elements:changed', s.project.elements);
        this.toast(`Arms: ${e.target.value === 'slim' ? 'Slim (Alex, 3px)' : 'Wide (Steve, 4px)'}`);
      });
    }
    const themeSel = document.getElementById('set-theme');
    if (themeSel) {
      themeSel.value = this.theme.current === 'custom' ? 'dark' : this.theme.current;
      themeSel.addEventListener('change', (e) => this.theme.apply(e.target.value));
    }
    document.getElementById('set-accent')?.addEventListener('input', (e) => this.theme.setAccent(e.target.value));
    document.getElementById('set-bg')?.addEventListener('input', (e) => this.viewport.setBackground(e.target.value));

    const keymapSel = document.getElementById('set-keymap');
    if (keymapSel) {
      keymapSel.value = this.keymap.preset;
      keymapSel.addEventListener('change', (e) => {
        this.keymap.setPreset(e.target.value);
        document.getElementById('setup-keymap').value = e.target.value;
      });
    }
    const langSel = document.getElementById('set-language');
    if (langSel) {
      langSel.value = this.i18n.lang;
      langSel.addEventListener('change', (e) => {
        this.i18n.setLanguage(e.target.value);
        document.getElementById('setup-language').value = e.target.value;
      });
    }
    this.bus.on('theme:changed', (name) => {
      if (themeSel && name !== 'custom') themeSel.value = name;
      document.querySelectorAll('.theme-swatch').forEach((s) => s.classList.toggle('active', s.dataset.t === name));
    });
  }

  /* ---------------- start screen ---------------- */

  bindStartScreen() {
    document.querySelectorAll('.theme-swatch').forEach((sw) => {
      sw.addEventListener('click', () => {
        document.querySelectorAll('.theme-swatch').forEach((s) => s.classList.remove('active'));
        sw.classList.add('active');
        this.theme.apply(sw.dataset.t);
        const sel = document.getElementById('set-theme');
        if (sel) sel.value = sw.dataset.t;
      });
    });

    document.getElementById('setup-keymap')?.addEventListener('change', (e) => {
      this.keymap.setPreset(e.target.value);
      const sel = document.getElementById('set-keymap');
      if (sel) sel.value = e.target.value;
    });
    document.getElementById('setup-language')?.addEventListener('change', (e) => this.i18n.setLanguage(e.target.value));
    document.getElementById('setup-more')?.addEventListener('click', () => {
      this.hideStart();
      this.showTab('settings');
    });

    document.querySelectorAll('.new-card[data-new]').forEach((card) => {
      card.addEventListener('click', () => {
        const kind = card.dataset.new;
        if (kind === 'preset') {
          this.hideStart();
          this.dispatch('generate-preset');
          return;
        }
        const slim = kind === 'minecraft_skin_slim';
        this.state.newProject(kind === 'generic_model' ? 'generic_model' : 'minecraft_skin', slim ? { arms: 'slim' } : {});
        if (kind === 'generic_model') {
          this.state.texture = core.createTexture(64, 64, [0, 0, 0, 0]);
          this.state.project.elements = [{
            id: 'cube_1', name: 'Cube', part: null, origin: [0, 12, 0],
            from: [-6, 6, -6], to: [6, 18, 6], rotation: [0, 0, 0],
            uv: core.unwrapBox(0, 0, 12, 12, 12), overlay: false, hidden: false,
          }];
          this.state.emitAll();
        }
        this.hideStart();
      });
    });

    document.querySelector('[data-action="open-project"]')?.addEventListener('click', () => this.hideStart());
    document.querySelector('.start-column [data-action="import-png"]')?.addEventListener('click', () => this.hideStart());
  }

  hideStart() {
    document.getElementById('start-screen').classList.add('hidden');
    setTimeout(() => this.viewport.resize(), 260);
  }

  /* ---------------- bus reactions ---------------- */

  bindBus() {
    this.bus.on('elements:changed', () => this.renderOutliner());
    this.bus.on('selection:changed', () => {
      this.renderOutliner();
      this.syncProperties();
    });
    this.bus.on('plugins:changed', () => this.renderPlugins());
    this.bus.on('project:loaded', () => {
      const armsSel = document.getElementById('set-arms');
      if (armsSel) armsSel.value = this.state.project?.arms || 'wide';
    });
    this.bus.on('viewport:fps', (fps) => {
      document.getElementById('status-fps').textContent = fps;
    });
    this.bus.on('camera:changed', ({ zoom }) => {
      document.getElementById('status-zoom').textContent = Math.round((46 / zoom) * 100) + '%';
    });
    this.bus.on('lint:result', (v) => {
      this.status(v.ok ? 'Lint: clean.' : `Lint: ${v.errors.length} issue(s)`);
    });
    this.bus.on('agent:journal', ({ text }) => this.status(text));
  }

  status(msg) {
    const el = document.getElementById('status-msg');
    if (el) el.textContent = msg;
  }

  /* ---------------- actions ---------------- */

  async dispatch(action) {
    const s = this.state;
    switch (action) {
      case 'new-project':
        s.newProject('minecraft_skin');
        this.hideStart();
        this.toast('New skin created.');
        break;
      case 'open-project': {
        const projects = await fetch('/api/projects').then((r) => r.json()).catch(() => ({ projects: [] }));
        const listHtml = projects.projects.length
          ? projects.projects.map((p) => `<div class="new-card" data-pid="${p.id}"><div class="ic">📦</div><div><b>${escapeHtml(p.name)}</b><small>${p.format} · ${(p.size / 1024).toFixed(1)} KB</small></div></div>`).join('')
          : '<p class="muted">No saved projects yet — use File → Save to Server.</p>';
        const box = await this.dialog(`<h3>Open project</h3>${listHtml}<div class="actions"><button class="btn" data-close>Cancel</button></div>`);
        box.querySelectorAll('[data-pid]').forEach((el) => el.addEventListener('click', async () => {
          const proj = await fetch('/api/projects/' + el.dataset.pid).then((r) => r.json());
          this.loadProjectJson(proj);
          this.closeDialog();
          this.hideStart();
        }));
        break;
      }
      case 'save-project': {
        const id = await this.prompt('Save to server', 'Project id (letters, digits, - or _)', (s.project.name || 'skin').toLowerCase().replace(/\s+/g, '-'));
        if (!id) break;
        const payload = { ...s.project, texture: { width: s.texW, height: s.texH, data: null }, textureData: b64(s.texture) };
        const res = await fetch('/api/projects/' + encodeURIComponent(id), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ project: payload }),
        }).then((r) => r.json());
        if (res.error) this.toast('Save failed: ' + res.error);
        else { this.toast('Saved "' + id + '" to server.'); this.bus.emit('export:begin'); }
        break;
      }
      case 'export-png':
        this.bus.emit('export:begin');
        this.textureEditor.exportPNG();
        this.toast('Skin PNG exported.');
        break;
      case 'export-json': {
        const payload = { ...s.project, texture: { width: s.texW, height: s.texH, data: null }, textureData: b64(s.texture) };
        downloadText(JSON.stringify(payload, null, 2), (s.project.name || 'project') + '.skinmaker.json', 'application/json');
        this.toast('Project JSON exported.');
        break;
      }
      case 'import-json': {
        const file = await pickFile('.json');
        if (!file) break;
        try {
          const text = await file.text();
          this.loadProjectJson(sanitizeJson(JSON.parse(text)));
          this.toast('Project imported.');
        } catch (err) {
          this.toast('Import failed: ' + err.message);
        }
        break;
      }
      case 'import-png': {
        const file = await pickFile('image/png,image/*');
        if (!file) break;
        try {
          const info = await this.textureEditor.importPNG(file);
          this.toast(`Texture imported (${info.width}×${info.height}).`);
          this.hideStart();
        } catch (err) {
          this.toast('Import failed: ' + err.message);
        }
        break;
      }
      case 'screenshot': {
        const url = this.viewport.screenshot();
        const a = document.createElement('a');
        a.href = url;
        a.download = 'viewport.png';
        a.click();
        this.toast('Screenshot saved.');
        break;
      }
      case 'undo': {
        const label = s.undo();
        if (label) { this.toast('Undo: ' + label); }
        break;
      }
      case 'redo': {
        const label = s.redo();
        if (label) this.toast('Redo: ' + label);
        break;
      }
      case 'add-cube':
        s.addElement({});
        this.toast('Cube added.');
        break;
      case 'duplicate-cube':
        s.duplicateSelected();
        break;
      case 'delete-cube':
        s.deleteSelected();
        break;
      case 'mirror-x':
        s.snapshot('mirror x');
        core.mirrorX(s.texture, s.texW, s.texH);
        this.bus.emit('texture:changed', s.texture);
        this.textureEditor.renderPalette();
        this.toast('Mirrored left → right.');
        break;
      case 'mirror-y':
        s.snapshot('mirror y');
        core.mirrorY(s.texture, s.texW, s.texH);
        this.bus.emit('texture:changed', s.texture);
        this.toast('Mirrored top → bottom.');
        break;
      case 'auto-palette':
        this.textureEditor.renderPalette();
        this.toast('Palette extracted.');
        break;
      case 'quantize': {
        s.snapshot('quantize');
        const pal = this.textureEditor._palette || core.autoPalette(s.texture, 12);
        core.quantize(s.texture, pal);
        this.bus.emit('texture:changed', s.texture);
        this.toast('Quantized to palette.');
        break;
      }
      case 'generate-preset': {
        const box = await this.dialog(`
          <h3>Generate preset skin</h3>
          <div class="field-row"><label>Preset</label>
            <select id="dlg-preset">${core.PRESETS.map((p) => `<option>${p}</option>`).join('')}</select>
          </div>
          <div class="field-row"><label>Seed</label><input id="dlg-seed" type="number" value="${Math.floor(Math.random() * 99999)}" /></div>
          <div class="actions">
            <button class="btn" data-close>Cancel</button>
            <button class="btn primary" id="dlg-go">Generate</button>
          </div>`);
        box.querySelector('#dlg-go').addEventListener('click', () => {
          const preset = box.querySelector('#dlg-preset').value;
          const seed = Number(box.querySelector('#dlg-seed').value);
          this.state.snapshot('generate preset');
          this.state.texture = core.generatePresetTexture(preset, seed, s.texW, s.texH);
          this.bus.emit('texture:changed', this.state.texture);
          this.textureEditor.renderPalette();
          this.closeDialog();
          this.hideStart();
          this.toast(`Generated "${preset}" (seed ${seed}).`);
        });
        break;
      }
      case 'clear-texture':
        if (await this.confirm('Clear texture', 'Erase the whole texture?')) {
          s.snapshot('clear');
          s.texture = core.createTexture(s.texW, s.texH, [0, 0, 0, 0]);
          this.bus.emit('texture:changed', s.texture);
        }
        break;
      case 'toggle-grid':
        this.viewport.setGrid(!this.viewport.showGrid);
        break;
      case 'toggle-wireframe':
        this.viewport.setWireframe(!this.viewport.wireframe);
        break;
      case 'toggle-outlines':
        this.viewport.setOutlines(!this.viewport.outlines);
        break;
      case 'reset-camera':
        this.viewport.resetCamera();
        break;
      case 'focus-selected':
        this.viewport.focusSelected();
        break;
      case 'fullscreen':
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
        else document.exitFullscreen?.();
        break;
      case 'panel-outliner': this.toast('Outliner is always visible.'); break;
      case 'panel-properties': this.showTab('properties'); break;
      case 'panel-texture': this.showTab('texture'); break;
      case 'panel-ai': this.showTab('ai'); break;
      case 'panel-plugins': this.showTab('plugins'); break;
      case 'panel-settings': this.showTab('settings'); break;
      case 'shortcuts':
        this.showShortcuts();
        break;
      case 'about':
        await this.dialog(`
          <h3>About SkinMaker</h3>
          <p style="line-height:1.7">A clean-room, Blockbench-skinned 3D Minecraft skin studio.<br/>
          <b>Engines:</b> Rust (<span class="mono">rust/skincore</span>) with JS parity (<span class="mono">shared/core.mjs</span>).<br/>
          <b>Extensible:</b> CDI plugin container · agent toolbox · themes · keymaps.</p>
          <p class="muted mt8">Built with an evidence-first workflow inspired by
          <b>REA</b> (morluto/rea) and <b>Craft Anything</b> (storytold/craft-anything).
          Not affiliated with or endorsed by Blockbench or Mojang.</p>
          <div class="actions"><button class="btn primary" data-close>Close</button></div>`);
        break;
      case 'inspect-self': {
        const info = await fetch('/api/inspect/self').then((r) => r.json());
        await this.dialog(`<h3>Agent introspection</h3>
          <textarea readonly style="width:100%;height:320px;background:var(--color-dark);border:1px solid var(--color-border);border-radius:6px;padding:10px;font-family:var(--font-mono);font-size:10.5px">${escapeHtml(JSON.stringify(info, null, 2))}</textarea>
          <div class="actions"><button class="btn primary" data-close>Close</button></div>`);
        break;
      }
      case 'theme-export': {
        const theme = this.theme.exportTheme();
        downloadText(JSON.stringify(theme, null, 2), 'skinmaker.sktheme', 'application/json');
        this.toast('Theme exported.');
        break;
      }
      case 'theme-import': {
        const file = await pickFile('.json');
        if (!file) break;
        try {
          const n = this.theme.importTheme(JSON.parse(await file.text()));
          this.toast(`Theme imported (${n} tokens).`);
        } catch (err) {
          this.toast('Import failed: ' + err.message);
        }
        break;
      }
      case 'engine-refresh': {
        const info = await fetch('/api/engine/refresh', { method: 'POST' }).then((r) => r.json());
        this.setEngineBadge(info.engine);
        this.toast(info.hint);
        break;
      }
      case 'ai-run': {
        const task = document.getElementById('ai-task').value.trim();
        if (!task) { this.toast('Type a task first.'); break; }
        this.showTab('ai');
        try {
          await this.agent.run(task);
        } catch (err) {
          this.toast('Task failed: ' + err.message);
        }
        break;
      }
      case 'ai-fix-symmetry':
        this.showTab('ai');
        await this.agent.run('fix symmetry').catch((err) => this.toast('Task failed: ' + err.message));
        break;
      case 'ai-lint':
        this.showTab('ai');
        await this.agent.run('lint skin').catch((err) => this.toast('Task failed: ' + err.message));
        break;
      case 'uv-autoplace': {
        const boxes = s.project.elements
          .filter((e) => !e.part)
          .map((e) => ({ id: e.id, size: [Math.abs(e.to[0] - e.from[0]), Math.abs(e.to[1] - e.from[1]), Math.abs(e.to[2] - e.from[2])] }));
        const occupancy = new Array(s.texW * s.texH).fill(false);
        core.markLayoutUsed(occupancy, s.texW);
        const r = core.autoPlaceUV(boxes, s.texW, s.texH, occupancy);
        s.snapshot('auto uv');
        for (const el of s.project.elements) {
          if (r.placed[el.id]) el.uv = r.placed[el.id].uv;
        }
        this.bus.emit('elements:changed', s.project.elements);
        this.toast(r.full ? 'Texture full — some boxes unplaced.' : 'UVs auto-placed.');
        break;
      }
      case 'uv-from-box': {
        const el = s.selected;
        if (!el) { this.toast('Select a cube first.'); break; }
        s.snapshot('reset uv');
        const w = Math.round(Math.abs(el.to[0] - el.from[0]));
        const h = Math.round(Math.abs(el.to[1] - el.from[1]));
        const d = Math.round(Math.abs(el.to[2] - el.from[2]));
        el.uv = core.unwrapBox(el.uv.front.x - d, el.uv.front.y - d, w, h, d);
        this.bus.emit('elements:changed', s.project.elements);
        this.toast('UV reset from box size.');
        break;
      }
      default:
        if (action.startsWith('tool:')) this.setTool(action.slice(5));
    }
  }

  loadProjectJson(proj) {
    let texture = core.createTexture(proj.texture?.width || 64, proj.texture?.height || 64, [0, 0, 0, 0]);
    if (proj.textureData) texture = fromB64(proj.textureData);
    const { textureData, ...rest } = proj;
    this.state.loadProject(rest, texture);
    this.textureEditor.renderPalette();
    this.toast(`Loaded "${proj.name || proj.id || 'project'}".`);
  }

  setEngineBadge(engine) {
    const badge = document.getElementById('engine-badge');
    if (!badge) return;
    badge.textContent = 'engine: ' + engine;
    badge.className = 'engine-badge ' + engine;
    document.getElementById('set-engine').textContent = engine;
  }

  /* ---------------- widgets ---------------- */

  toast(msg) {
    const root = document.getElementById('toast-root');
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    root.appendChild(t);
    setTimeout(() => t.remove(), 3400);
  }

  dialog(html) {
    return new Promise((resolve) => {
      const root = document.getElementById('dialog-root');
      const box = document.getElementById('dialog-box');
      box.innerHTML = html;
      root.classList.add('open');
      box.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => this.closeDialog()));
      root.querySelector('.dialog-backdrop').onclick = () => this.closeDialog();
      this._dialogResolve = resolve;
      resolve(box);
    });
  }

  closeDialog() {
    document.getElementById('dialog-root').classList.remove('open');
  }

  confirm(title, text) {
    return new Promise((resolve) => {
      this.dialog(`<h3>${escapeHtml(title)}</h3><p class="muted">${escapeHtml(text)}</p>
        <div class="actions">
          <button class="btn" id="dlg-no">Cancel</button>
          <button class="btn primary" id="dlg-yes">OK</button>
        </div>`).then((box) => {
        box.querySelector('#dlg-yes').onclick = () => { this.closeDialog(); resolve(true); };
        box.querySelector('#dlg-no').onclick = () => { this.closeDialog(); resolve(false); };
      });
    });
  }

  prompt(title, label, value = '') {
    return new Promise((resolve) => {
      this.dialog(`<h3>${escapeHtml(title)}</h3>
        <div class="field-row"><label>${escapeHtml(label)}</label><input id="dlg-input" value="${escapeHtml(value)}" /></div>
        <div class="actions">
          <button class="btn" id="dlg-no">Cancel</button>
          <button class="btn primary" id="dlg-yes">OK</button>
        </div>`).then((box) => {
        const input = box.querySelector('#dlg-input');
        input.focus();
        input.select();
        const done = (v) => { this.closeDialog(); resolve(v); };
        box.querySelector('#dlg-yes').onclick = () => done(input.value.trim() || null);
        box.querySelector('#dlg-no').onclick = () => done(null);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(input.value.trim() || null); });
      });
    });
  }

  async showShortcuts() {
    const rows = this.keymap.list()
      .map((r) => `<tr><td>${r.action}</td><td><kbd>${escapeHtml(r.binding)}</kbd></td></tr>`)
      .join('');
    await this.dialog(`<h3>Keyboard shortcuts</h3>
      <p class="muted mb8">Preset: <b>${this.keymap.preset}</b> — change or rebind in Settings.</p>
      <table class="kv">${rows}</table>
      <div class="actions"><button class="btn primary" data-close>Close</button></div>`);
  }
}

/* ---------------- helpers ---------------- */

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function downloadText(text, name, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files[0] || null);
    input.click();
  });
}

function b64(buf) {
  const bytes = new Uint8Array(buf.buffer ?? buf, buf.byteOffset ?? 0, buf.length);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(b64str) {
  const bin = atob(b64str);
  const out = new Uint8ClampedArray(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
