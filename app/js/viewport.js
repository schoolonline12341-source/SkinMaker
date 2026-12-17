/**
 * Viewport — the 3D canvas. Custom orbit/pan/zoom controls (no addon deps),
 * Minecraft-style flat shading (vertex colors, fake AO), per-face UV mapping,
 * raycast selection + direct painting on the model, grid, screenshots and a
 * pose-mode idle animation.
 */

import * as THREE from '../vendor/three.module.js';
import * as core from '../../shared/core.mjs';
import { buildBoxGeometry } from './box-geometry.js';

export class Viewport {
  constructor(canvas, state, bus) {
    this.canvas = canvas;
    this.state = state;
    this.bus = bus;
    this.meshes = new Map();       // element id → { mesh, edges }
    this.showGrid = true;
    this.wireframe = false;
    this.outlines = true;
    this.hovered = null;
    this.onPaint = null;           // (x, y, buttons) set by texture tools
    this.onHoverPixel = null;
    this.onSelect = null;          // (id, additive)
    this.mode = 'edit';
    this.tool = 'select';

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#14171b');

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
    this.target = new THREE.Vector3(0, 12, 0);
    this.spherical = { theta: Math.PI / 4, phi: Math.PI / 3.1, radius: 46 };

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();

    this.buildGrid();
    this.bindInput();

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement);
    this.resize();

    bus.on('elements:changed', () => this.rebuildModel());
    bus.on('texture:changed', () => { this.textureDirty = true; });
    bus.on('selection:changed', (ids) => this.highlightSelection(ids));

    this.clock = new THREE.Clock();
    this.frames = 0;
    this.fps = 0;
    this.lastFpsAt = performance.now();
    this.textureDirty = true;
    this.animate();
  }

  /* ---------------- scene furniture ---------------- */

  buildGrid() {
    const grid = new THREE.GridHelper(64, 32, 0x30333d, 0x24272e);
    grid.position.y = 0;
    this.grid = grid;
    this.scene.add(grid);

    const axes = new THREE.AxesHelper(10);
    axes.position.set(-12, 0.01, -12);
    this.scene.add(axes);

    this.modelGroup = new THREE.Group();
    this.scene.add(this.modelGroup);
  }

  resize() {
    const wrap = this.canvas.parentElement;
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.onResize) this.onResize();
  }

  updateCamera() {
    const { theta, phi, radius } = this.spherical;
    this.camera.position.set(
      this.target.x + radius * Math.sin(phi) * Math.sin(theta),
      this.target.y + radius * Math.cos(phi),
      this.target.z + radius * Math.sin(phi) * Math.cos(theta),
    );
    this.camera.lookAt(this.target);
    this.bus.emit('camera:changed', { zoom: radius });
  }

  resetCamera() {
    this.target.set(0, 12, 0);
    this.spherical = { theta: Math.PI / 4, phi: Math.PI / 3.1, radius: 46 };
    this.updateCamera();
  }

  focusSelected() {
    const el = this.state.selected;
    if (!el) return this.resetCamera();
    const cx = (el.from[0] + el.to[0]) / 2;
    const cy = (el.from[1] + el.to[1]) / 2;
    const cz = (el.from[2] + el.to[2]) / 2;
    this.target.set(cx, cy, cz);
    this.updateCamera();
  }

  /* ---------------- model building ---------------- */

  ensureTexture() {
    if (this.texCanvas) return this.texCanvas;
    this.texCanvas = document.createElement('canvas');
    this.texCanvas.width = this.state.texW;
    this.texCanvas.height = this.state.texH;
    this.texCtx = this.texCanvas.getContext('2d');
    this.threeTexture = new THREE.CanvasTexture(this.texCanvas);
    this.threeTexture.magFilter = THREE.NearestFilter;
    this.threeTexture.minFilter = THREE.NearestFilter;
    this.threeTexture.colorSpace = THREE.SRGBColorSpace;
    return this.texCanvas;
  }

  syncTexture() {
    if (!this.textureDirty) return;
    this.ensureTexture();
    const { texW: w, texH: h } = this.state;
    if (this.texCanvas.width !== w || this.texCanvas.height !== h) {
      this.texCanvas.width = w; this.texCanvas.height = h;
    }
    const img = this.texCtx.createImageData(w, h);
    img.data.set(this.state.texture);
    this.texCtx.putImageData(img, 0, 0);
    this.threeTexture.needsUpdate = true;
    this.textureDirty = false;
  }

  rebuildModel() {
    for (const { mesh, edges } of this.meshes.values()) {
      this.modelGroup.remove(mesh);
      mesh.geometry.dispose();
      edges.geometry.dispose();
      mesh.material.dispose();
      edges.material.dispose();
    }
    this.meshes.clear();
    const els = this.state.project?.elements || [];
    for (const el of els) {
      const { geometry, pivot } = buildBoxGeometry(el, this.state.texW, this.state.texH);
      const mat = new THREE.MeshBasicMaterial({
        map: this.ensureTextureTexture(),
        vertexColors: true,
        transparent: true,
        alphaTest: 0.05,
        side: THREE.FrontSide,
        wireframe: this.wireframe,
      });
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.set(pivot[0], pivot[1], pivot[2]);
      mesh.userData.elementId = el.id;

      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry),
        new THREE.LineBasicMaterial({ color: 0x576f82, transparent: true, opacity: 0.35 }),
      );
      edges.visible = this.outlines;
      mesh.add(edges); // inherit pivot position + rotation

      this.modelGroup.add(mesh);
      this.meshes.set(el.id, { mesh, edges });
    }
    this.highlightSelection(this.state.selection);
    this.textureDirty = true;
  }

  ensureTextureTexture() {
    this.ensureTexture();
    return this.threeTexture;
  }

  highlightSelection(ids) {
    for (const [id, { mesh, edges }] of this.meshes) {
      const selected = ids.includes(id);
      edges.material.color.set(selected ? 0x3e90ff : 0x576f82);
      edges.material.opacity = selected ? 0.95 : 0.35;
      mesh.material.opacity = this.state.project?.elements.find((e) => e.id === id)?.hidden ? 0.12 : 1;
    }
  }

  /* ---------------- input ---------------- */

  bindInput() {
    const c = this.canvas;
    let dragging = null;
    let last = { x: 0, y: 0 };
    let moved = false;

    const setPointer = (e) => {
      const r = c.getBoundingClientRect();
      this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };

    c.addEventListener('contextmenu', (e) => e.preventDefault());

    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      last = { x: e.clientX, y: e.clientY };
      moved = false;
      const paintMode = (this.tool === 'paint' || this.tool === 'fill' || this.tool === 'eyedropper') ||
        (this.mode === 'paint' && e.button === 0);
      if (paintMode && e.button === 0) {
        dragging = 'paint';
        this.paintAt(e);
      } else if (e.button === 2 || this.tool === 'pan') {
        dragging = 'pan';
      } else if (e.button === 0 && this.tool === 'move') {
        dragging = 'move';
        this._dragCapture = this.state.capture(); // pre-drag state for undo
      } else {
        dragging = 'orbit';
      }
      c.classList.add('orbiting');
    });

    c.addEventListener('pointermove', (e) => {
      setPointer(e);
      const dx = e.clientX - last.x, dy = e.clientY - last.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;

      if (dragging === 'orbit') {
        this.spherical.theta -= dx * 0.0075;
        this.spherical.phi = Math.max(0.12, Math.min(Math.PI - 0.12, this.spherical.phi - dy * 0.0075));
        this.updateCamera();
      } else if (dragging === 'pan') {
        const scale = this.spherical.radius * 0.0016;
        const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
        this.target.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale);
        this.updateCamera();
      } else if (dragging === 'paint') {
        this.paintAt(e);
      } else if (dragging === 'move' && moved) {
        // drag element along camera-facing plane
        const el = this.state.selected;
        if (el) {
          const scale = this.spherical.radius * 0.0022;
          const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
          const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
          const mx = -dx * scale, my = dy * scale;
          const r = [right.x * mx + up.x * my, right.y * mx + up.y * my, right.z * mx + up.z * my];
          el.from = el.from.map((v, i) => v + r[i]);
          el.to = el.to.map((v, i) => v + r[i]);
          el.origin = (el.origin || [0, 0, 0]).map((v, i) => v + r[i]);
          this.bus.emit('elements:changed', this.state.project.elements);
        }
      } else {
        this.hover(e);
      }
      last = { x: e.clientX, y: e.clientY };
    });

    const end = (e) => {
      if (dragging === 'paint') this.bus.emit('paint:end');
      if (dragging === 'move' && moved && this._dragCapture) {
        this.state.commitCapture(this._dragCapture, 'move cube');
        this._dragCapture = null;
      }
      if (dragging === 'orbit' && !moved && (this.tool === 'select' || this.tool === 'move')) {
        const hit = this.pickSolid();
        if (hit?.object?.userData?.elementId) this.onSelect?.(hit.object.userData.elementId, e?.shiftKey);
      }
      dragging = null;
      c.classList.remove('orbiting');
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);

    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.spherical.radius = Math.max(8, Math.min(160, this.spherical.radius * (1 + Math.sign(e.deltaY) * 0.09)));
      this.updateCamera();
      this.bus.emit('viewport:zoom', this.spherical.radius);
    }, { passive: false });
  }

  pickFace() {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const meshes = [...this.meshes.values()].map((m) => m.mesh);
    const hits = this.raycaster.intersectObjects(meshes, false);
    return hits[0] || null;
  }

  /**
   * Pick that looks *through* transparent overlay shells (double layers):
   * a hit on a nearly-empty overlay texel passes to whatever is beneath,
   * so painting on an empty jacket paints the body below it.
   */
  pickSolid() {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const meshes = [...this.meshes.values()].map((m) => m.mesh);
    const hits = this.raycaster.intersectObjects(meshes, false);
    for (const hit of hits) {
      const el = this.state.project?.elements.find((e) => e.id === hit.object.userData.elementId);
      if (el?.overlay && hit.uv) {
        const x = Math.floor(hit.uv.x * this.state.texW);
        const y = Math.floor((1 - hit.uv.y) * this.state.texH);
        if (this.state.getPixel(x, y)[3] < 128) continue;
      }
      return hit;
    }
    return hits[0] || null;
  }

  hover(e) {
    const hit = this.pickSolid();
    const cursor = document.getElementById('paint-cursor');
    if (hit && hit.uv) {
      const x = Math.floor(hit.uv.x * this.state.texW);
      const y = Math.floor((1 - hit.uv.y) * this.state.texH);
      this.onHoverPixel?.(x, y);
      if (cursor && (this.tool === 'paint' || this.mode === 'paint')) {
        const r = this.canvas.getBoundingClientRect();
        cursor.style.display = 'block';
        cursor.style.width = cursor.style.height = (this.state.brushSize * 6 + 8) + 'px';
        cursor.style.left = (e.clientX - r.left) + 'px';
        cursor.style.top = (e.clientY - r.top) + 'px';
      }
    } else if (cursor) {
      cursor.style.display = 'none';
    }
  }

  paintAt(e) {
    setPointerFromEvent(this, e);
    const hit = this.pickSolid();
    if (!hit) return;
    if (this.tool === 'select' && !hit.face) return;

    if (hit.object?.userData?.elementId && this.tool !== 'paint') {
      this.onSelect?.(hit.object.userData.elementId, e.shiftKey);
    }
    if (hit.uv && (this.tool === 'paint' || this.tool === 'fill' || this.tool === 'eyedropper' || this.mode === 'paint')) {
      const x = Math.floor(hit.uv.x * this.state.texW);
      const y = Math.floor((1 - hit.uv.y) * this.state.texH);
      this.onPaint?.(x, y);
    }
  }

  /* ---------------- render loop ---------------- */

  animate() {
    requestAnimationFrame(() => this.animate());
    const t = this.clock.getElapsedTime();

    if (this.state.mode === 'animate') {
      // gentle idle: bob + limb swing on standard parts
      this.modelGroup.position.y = Math.sin(t * 1.6) * 0.25;
      for (const el of this.state.project?.elements || []) {
        const entry = this.meshes.get(el.id);
        if (!entry) continue;
        const swing = Math.sin(t * 1.8) * 0.16;
        if (el.part === 'rightArm') entry.mesh.rotation.x = swing;
        if (el.part === 'leftArm') entry.mesh.rotation.x = -swing;
        if (el.part === 'rightLeg') entry.mesh.rotation.x = -swing * 0.8;
        if (el.part === 'leftLeg') entry.mesh.rotation.x = swing * 0.8;
      }
    } else if (this.modelGroup.position.y !== 0) {
      this.modelGroup.position.y = 0;
      for (const { mesh, edges } of this.meshes.values()) {
        mesh.rotation.set(0, 0, 0);
        edges.rotation.set(0, 0, 0);
      }
    }

    this.syncTexture();
    this.renderer.render(this.scene, this.camera);

    this.frames++;
    const now = performance.now();
    if (now - this.lastFpsAt > 500) {
      this.fps = Math.round((this.frames * 1000) / (now - this.lastFpsAt));
      this.frames = 0;
      this.lastFpsAt = now;
      this.bus.emit('viewport:fps', this.fps);
    }
  }

  /* ---------------- view toggles ---------------- */

  setWireframe(on) {
    this.wireframe = on;
    for (const { mesh } of this.meshes.values()) mesh.material.wireframe = on;
  }

  setGrid(on) {
    this.showGrid = on;
    this.grid.visible = on;
  }

  setOutlines(on) {
    this.outlines = on;
    for (const { edges } of this.meshes.values()) edges.visible = on;
  }

  setBackground(hex) {
    this.scene.background = new THREE.Color(hex);
  }

  screenshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }
}

function setPointerFromEvent(vp, e) {
  const r = vp.canvas.getBoundingClientRect();
  vp.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
}
