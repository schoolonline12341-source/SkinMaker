/**
 * State store — project model, selection, mode, undo/redo.
 * Pure model + bus events; UI modules subscribe. Injected as `state`.
 */

import * as core from '../../shared/core.mjs';

export class State {
  constructor(bus) {
    this.bus = bus;
    this.project = null;
    this.texture = null;          // Uint8ClampedArray RGBA
    this.selection = [];          // element ids
    this.selectedFace = 'front';
    this.mode = 'edit';           // edit | paint | animate
    this.tool = 'select';         // select | move | paint | fill | eyedropper | orbit | pan
    this.paintColor = '#b4886b';
    this.brushSize = 1;
    this.mirrorPaint = true;
    this.paint3d = true;
    this.undoStack = [];
    this.redoStack = [];
    this.limit = 60;
  }

  /* ---------------- project lifecycle ---------------- */

  newProject(format = 'minecraft_skin', opts = {}) {
    this.project = core.makeProject({ format, ...opts });
    const w = this.project.texture.width, h = this.project.texture.height;
    this.texture = opts.texture || core.createTexture(w, h, [0, 0, 0, 0]);
    if (opts.texture) {
      this.project.texture.width = opts.width || 64;
      this.project.texture.height = opts.height || 64;
    }
    if (format === 'minecraft_skin') {
      // paint a starter Steve so the model is never blank
      this.texture = core.generatePresetTexture('steve', 1, this.project.texture.width, this.project.texture.height);
    }
    if (opts.elements) this.project.elements = opts.elements;
    this.selection = [];
    this.undoStack = [];
    this.redoStack = [];
    this.emitAll();
  }

  loadProject(project, texture) {
    this.project = project;
    this.texture = texture;
    this.selection = [];
    this.undoStack = [];
    this.redoStack = [];
    this.emitAll();
  }

  emitAll() {
    this.bus.emit('project:loaded', this.project);
    this.bus.emit('elements:changed', this.project?.elements || []);
    this.bus.emit('texture:changed', this.texture);
    this.bus.emit('selection:changed', this.selection);
  }

  /* ---------------- undo/redo ---------------- */

  /** Capture the current state up-front (e.g. before an interactive drag). */
  capture() {
    return {
      texture: this.texture.slice(),
      elements: JSON.parse(JSON.stringify(this.project.elements)),
      selection: [...this.selection],
    };
  }

  /** Push a previously captured pre-state onto the undo stack. */
  commitCapture(capture, label = '') {
    this.undoStack.push({ label, ...capture });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
    this.bus.emit('elements:changed', this.project.elements);
    this.bus.emit('texture:changed', this.texture);
  }

  snapshot(label = '') {
    this.undoStack.push({
      label,
      texture: this.texture.slice(),
      elements: JSON.parse(JSON.stringify(this.project.elements)),
      selection: [...this.selection],
    });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    const snap = this.undoStack.pop();
    if (!snap) return false;
    this.redoStack.push({
      label: snap.label,
      texture: this.texture.slice(),
      elements: JSON.parse(JSON.stringify(this.project.elements)),
      selection: [...this.selection],
    });
    this.texture = snap.texture;
    this.project.elements = snap.elements;
    this.selection = snap.selection;
    this.emitAll();
    return snap.label;
  }

  redo() {
    const snap = this.redoStack.pop();
    if (!snap) return false;
    this.undoStack.push({
      label: snap.label,
      texture: this.texture.slice(),
      elements: JSON.parse(JSON.stringify(this.project.elements)),
      selection: [...this.selection],
    });
    this.texture = snap.texture;
    this.project.elements = snap.elements;
    this.selection = snap.selection;
    this.emitAll();
    return snap.label;
  }

  /* ---------------- elements ---------------- */

  get selected() {
    return this.project?.elements.find((e) => this.selection.includes(e.id)) || null;
  }

  select(ids, additive = false) {
    if (!Array.isArray(ids)) ids = [ids];
    this.selection = additive
      ? [...new Set([...this.selection, ...ids])]
      : ids.filter(Boolean);
    this.bus.emit('selection:changed', this.selection);
  }

  addElement(partial = {}) {
    this.snapshot('add cube');
    const id = partial.id || ('cube_' + Math.random().toString(36).slice(2, 8));
    const el = {
      id,
      name: partial.name || 'Cube',
      part: partial.part || null,
      origin: partial.origin || [0, 12, 0],
      from: partial.from || [-4, 8, -4],
      to: partial.to || [4, 16, 4],
      rotation: partial.rotation || [0, 0, 0],
      uv: partial.uv || core.unwrapBox(0, 0, 8, 8, 8),
      overlay: !!partial.overlay,
      hidden: false,
    };
    this.project.elements.push(el);
    this.select(id);
    this.bus.emit('elements:changed', this.project.elements);
    return el;
  }

  deleteSelected() {
    if (!this.selection.length) return;
    this.snapshot('delete cube');
    this.project.elements = this.project.elements.filter((e) => !this.selection.includes(e.id));
    this.selection = [];
    this.bus.emit('elements:changed', this.project.elements);
    this.bus.emit('selection:changed', this.selection);
  }

  duplicateSelected() {
    const el = this.selected;
    if (!el) return;
    this.snapshot('duplicate cube');
    const copy = JSON.parse(JSON.stringify(el));
    copy.id = el.id + '_copy';
    copy.name = el.name + ' copy';
    copy.from = el.from.map((v) => v + 1);
    copy.to = el.to.map((v) => v + 1);
    this.project.elements.push(copy);
    this.select(copy.id);
    this.bus.emit('elements:changed', this.project.elements);
  }

  updateSelected(patch, label = 'edit cube') {
    const el = this.selected;
    if (!el) return;
    this.snapshot(label);
    Object.assign(el, patch);
    this.bus.emit('elements:changed', this.project.elements);
  }

  /* ---------------- texture ---------------- */

  get texW() { return this.project?.texture.width || 64; }
  get texH() { return this.project?.texture.height || 64; }

  setPixel(x, y, rgba) {
    if (x < 0 || y < 0 || x >= this.texW || y >= this.texH) return;
    core.setPixel(this.texture, this.texW, x, y, rgba);
    this.bus.emit('texture:pixel', { x, y, rgba });
    this.bus.emit('texture:changed', this.texture);
  }

  getPixel(x, y) {
    return core.getPixel(this.texture, this.texW, x, y);
  }
}
