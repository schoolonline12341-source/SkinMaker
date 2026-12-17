/**
 * Texture editor — pixel painting on the 2D canvas AND the same pipeline for
 * 3D direct paint. Tools: pencil, eraser, flood fill, eyedropper; brush size;
 * mirror-X painting; palette; PNG import/export.
 */

import * as core from '../../shared/core.mjs';
import { isValidSkinSize } from '../../shared/security.mjs';

export class TextureEditor {
  constructor(state, bus) {
    this.state = state;
    this.bus = bus;
    this.canvas = document.getElementById('texture-canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.paintTool = 'pencil';
    this.drawing = false;
    this.last = null;

    bus.on('texture:changed', () => this.redraw());

    this.bindCanvas();
    this.redraw();
  }

  /* ---------------- painting core (2D + 3D share this) ---------------- */

  applyPaint(x, y) {
    const s = this.state;
    const size = s.brushSize;
    const half = Math.floor((size - 1) / 2);
    const rgba = this.paintTool === 'eraser' ? [0, 0, 0, 0] : core.hexToRgb(s.paintColor);

    if (this.paintTool === 'fill') {
      core.floodFill(s.texture, s.texW, s.texH, x, y, rgba, 0);
    } else if (this.paintTool === 'picker') {
      const px = s.getPixel(x, y);
      if (px[3] > 0) {
        s.paintColor = core.rgbToHex(px[0], px[1], px[2]);
        this.bus.emit('paint:color', s.paintColor);
      }
      return;
    } else {
      for (let dy = 0; dy < size; dy++) {
        for (let dx = 0; dx < size; dx++) {
          const px = x - half + dx, py = y - half + dy;
          s.setPixel(px, py, rgba);
          if (s.mirrorPaint) s.setPixel(s.texW - 1 - px, py, rgba);
        }
      }
    }
    this.bus.emit('texture:changed', s.texture);
  }

  /** 3D paint entry (wired from viewport.onPaint) with stroke undo. */
  paint3d(x, y) {
    if (this.paintTool === 'picker') {
      this.applyPaint(x, y); // picking mutates nothing — no undo entry
      return;
    }
    if (!this.strokeOpen) {
      this.state.snapshot('paint');
      this.strokeOpen = true;
    }
    this.applyPaint(x, y);
    clearTimeout(this.strokeTimer);
    this.strokeTimer = setTimeout(() => { this.strokeOpen = false; }, 900);
  }

  /* ---------------- 2D canvas ---------------- */

  bindCanvas() {
    const c = this.canvas;

    const toPixel = (e) => {
      const r = c.getBoundingClientRect();
      return [
        Math.floor(((e.clientX - r.left) / r.width) * this.state.texW),
        Math.floor(((e.clientY - r.top) / r.height) * this.state.texH),
      ];
    };

    c.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      c.setPointerCapture(e.pointerId);
      if (this.paintTool !== 'picker') this.state.snapshot('paint'); // pickers don't mutate
      this.drawing = true;
      const [x, y] = toPixel(e);
      this.last = [x, y];
      this.applyPaint(x, y);
    });

    c.addEventListener('pointermove', (e) => {
      const [x, y] = toPixel(e);
      this.bus.emit('texture:cursor', { x, y });
      if (!this.drawing) return;
      // line interpolation so fast strokes stay continuous
      if (this.last) {
        const [x0, y0] = this.last;
        const steps = Math.max(Math.abs(x - x0), Math.abs(y - y0), 1);
        for (let i = 1; i <= steps; i++) {
          this.applyPaint(Math.round(x0 + ((x - x0) * i) / steps), Math.round(y0 + ((y - y0) * i) / steps));
        }
      } else {
        this.applyPaint(x, y);
      }
      this.last = [x, y];
    });

    const end = () => {
      if (this.drawing) this.bus.emit('paint:end');
      this.drawing = false;
      this.last = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', end);
  }

  redraw() {
    const { texW: w, texH: h, texture } = this.state;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const img = this.ctx.createImageData(w, h);
    img.data.set(texture);
    this.ctx.putImageData(img, 0, 0);
    const info = document.getElementById('texture-info');
    if (info) info.textContent = `${w} × ${h} · RGBA · mirror ${this.state.mirrorPaint ? 'on' : 'off'}`;
  }

  setTool(tool) {
    this.paintTool = tool;
    this.bus.emit('paint:tool', tool);
  }

  /* ---------------- palette ---------------- */

  renderPalette(colors = null) {
    const row = document.getElementById('palette-row');
    if (!row) return;
    const pal = colors || core.autoPalette(this.state.texture, 16);
    row.innerHTML = '';
    for (const c of pal) {
      const hex = core.rgbToHex(c[0], c[1], c[2]);
      const sw = document.createElement('div');
      sw.className = 'swatch' + (hex === this.state.paintColor ? ' active' : '');
      sw.style.background = hex;
      sw.title = hex;
      sw.addEventListener('click', () => {
        this.state.paintColor = hex;
        const input = document.getElementById('paint-color');
        if (input) input.value = hex;
        this.renderPalette(pal);
      });
      row.appendChild(sw);
    }
    this._palette = pal;
  }

  /* ---------------- PNG import/export ---------------- */

  importPNG(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (!isValidSkinSize(img.width, img.height)) {
          URL.revokeObjectURL(img.src);
          reject(new Error(`unsupported texture size ${img.width}×${img.height} (use 64×64, 64×32, 32×32 or 128×128)`));
          return;
        }
        const off = document.createElement('canvas');
        off.width = img.width; off.height = img.height;
        const octx = off.getContext('2d');
        octx.drawImage(img, 0, 0);
        const data = octx.getImageData(0, 0, img.width, img.height);
        const oldW = this.state.texW;
        this.state.snapshot('import png');
        this.state.project.texture.width = img.width;
        this.state.project.texture.height = img.height;
        this.state.texture = new Uint8ClampedArray(data.data);
        if (oldW && img.width !== oldW) {
          const factor = img.width / oldW;
          for (const el of this.state.project.elements) el.uv = core.scaleUVRects(el.uv, factor);
          this.bus.emit('elements:changed', this.state.project.elements);
        }
        this.bus.emit('texture:changed', this.state.texture);
        URL.revokeObjectURL(img.src);
        resolve({ width: img.width, height: img.height });
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  exportPNG() {
    const { texW: w, texH: h } = this.state;
    const off = document.createElement('canvas');
    off.width = w; off.height = h;
    const octx = off.getContext('2d');
    const img = octx.createImageData(w, h);
    img.data.set(this.state.texture);
    octx.putImageData(img, 0, 0);
    off.toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (this.state.project?.name || 'skin') + '.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/png');
  }
}
