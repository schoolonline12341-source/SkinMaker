/**
 * SkinMaker bootstrap — builds the CDI container, registers every service,
 * connects the viewport ↔ texture editor ↔ agent and exposes a console API
 * (`window.SkinMaker`) so any agent can drive the editor in the browser.
 */

import { Container, Scope } from './cdi.js';
import { State } from './state.js';
import { Viewport } from './viewport.js';
import { TextureEditor } from './texture-editor.js';
import { Agent } from './ai.js';
import { PluginRegistry, BUILTIN_PLUGINS } from './plugins.js';
import { ThemeManager } from './theme.js';
import { KeymapManager } from './keymap.js';
import { I18n } from './i18n.js';
import { UI } from './ui.js';

const container = new Container();
const bus = container.bus;

// --- core services (application scope) ---
container.registerValue('bus', bus);
container.register('state', () => new State(bus), { scope: Scope.APPLICATION });
container.register('theme', () => new ThemeManager(bus), { scope: Scope.APPLICATION });
container.register('keymap', () => new KeymapManager(bus), { scope: Scope.APPLICATION });
container.register('i18n', () => new I18n(bus), { scope: Scope.APPLICATION });

// --- view services ---
container.register('viewport', (c) => {
  const canvas = document.getElementById('viewport');
  return new Viewport(canvas, c.get('state'), c.get('bus'));
}, { scope: Scope.VIEW });

container.register('textureEditor', (c) => {
  return new TextureEditor(c.get('state'), c.get('bus'));
}, { scope: Scope.VIEW });

container.register('agent', (c) => {
  return new Agent(c.get('state'), c.get('bus'), c.get('textureEditor'), c.get('viewport'));
}, { scope: Scope.APPLICATION });

container.register('plugins', (c) => {
  return new PluginRegistry(c.get('bus'), c);
}, { scope: Scope.APPLICATION });

// --- boot ---
const state = container.get('state');
state.newProject('minecraft_skin');

const viewport = container.get('viewport');
const textureEditor = container.get('textureEditor');
const agent = container.get('agent');

// 3D direct painting: viewport → shared paint pipeline
viewport.onPaint = (x, y) => {
  if (!state.paint3d) return;
  textureEditor.paint3d(x, y);
};
viewport.onSelect = (id, additive) => state.select(id, additive);
viewport.rebuildModel();
viewport.resetCamera();

// plugins
const plugins = container.get('plugins');
BUILTIN_PLUGINS.forEach((p) => plugins.register(p));

// UI
const ui = new UI(container);

// engine badge + tool counts from the server
fetch('/api/health').then((r) => r.json()).then((h) => {
  ui.setEngineBadge(h.engine);
  document.getElementById('set-api').textContent = h.api;
  document.getElementById('set-tools').textContent = h.tools;
  ui.status(`Ready — engine ${h.engine}, ${h.tools} agent tools.`);
  agent.log('ai', `server online — engine ${h.engine}, api v${h.api}`);
  agent.log('t', 'try: "generate knight skin" or POST /api/tools/:id');
}).catch(() => ui.status('Offline mode — client tools only.'));

fetch('/api/tools').then((r) => r.json()).then((t) => {
  window.SkinMaker.TOOLS = t.tools;
});

// keyboard: Escape closes dialogs
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') ui.closeDialog();
});

// console / agent API surface
window.SkinMaker = {
  container,
  bus,
  state,
  viewport,
  textureEditor,
  agent,
  plugins,
  ui,
  TOOLS: [],
  /** run a tool by id — the same surface as POST /api/tools/:id */
  exec: (id, args) => agent.call(id, args),
  /** run a natural-language task on the built-in planner */
  task: (text) => agent.run(text),
  /** attach an external LLM planner: (task, tools) => [{tool, args}] */
  setPlanner: (fn) => agent.setPlanner(fn),
};

console.log('%cSkinMaker%c agent API ready — try SkinMaker.task("generate knight skin")',
  'background:#3e90ff;color:#fff;padding:2px 8px;border-radius:4px;font-weight:bold', 'color:#3e90ff');
