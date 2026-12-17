/**
 * Keymap — action → shortcut bindings, presets, runtime editing.
 * Actions are dispatched through the same `action:*` bus events the menus use.
 */

export const KEYMAPS = {
  default: {
    'new-project': 'Ctrl+N', 'open-project': 'Ctrl+O', 'save-project': 'Ctrl+S',
    'export-png': 'Ctrl+E', 'undo': 'Ctrl+Z', 'redo': 'Ctrl+Y',
    'add-cube': 'Ctrl+A', 'duplicate-cube': 'Ctrl+D', 'delete-cube': 'Delete',
    'toggle-grid': 'G', 'toggle-wireframe': 'W', 'reset-camera': 'Home',
    'focus-selected': 'F', 'fullscreen': 'F11',
    'tool-select': '1', 'tool-move': '2', 'tool-paint': '3', 'tool-fill': '4',
    'tool-picker': '5', 'tool-orbit': '6', 'tool-pan': '7',
  },
  blender: {
    'new-project': 'Ctrl+N', 'open-project': 'Ctrl+O', 'save-project': 'Ctrl+S',
    'export-png': 'Ctrl+E', 'undo': 'Ctrl+Z', 'redo': 'Ctrl+Shift+Z',
    'add-cube': 'Shift+A', 'duplicate-cube': 'Shift+D', 'delete-cube': 'X',
    'toggle-grid': 'G', 'toggle-wireframe': 'Z', 'reset-camera': 'Home',
    'focus-selected': 'Numpad.', 'fullscreen': 'F11',
    'tool-select': '1', 'tool-move': '2', 'tool-paint': '3', 'tool-fill': '4',
    'tool-picker': '5', 'tool-orbit': '6', 'tool-pan': '7',
  },
  minimal: {
    'undo': 'Ctrl+Z', 'redo': 'Ctrl+Y', 'export-png': 'Ctrl+E', 'save-project': 'Ctrl+S',
    'tool-paint': 'P',
  },
};

export function combo(e) {
  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.shiftKey) parts.push('Shift');
  if (e.altKey) parts.push('Alt');
  let key = e.key;
  if (key === ' ') key = 'Space';
  // normalize numpad keys ("NumpadDecimal" → "Numpad." etc.)
  if (key.startsWith('Numpad') && key.length > 6) {
    const suffix = { Decimal: '.', Add: '+', Subtract: '-', Multiply: '*', Divide: '/' }[key.slice(6)];
    if (suffix) key = 'Numpad' + suffix;
  }
  if (key.length === 1) key = key.toUpperCase();
  if (!['Control', 'Shift', 'Alt', 'Meta'].includes(key)) parts.push(key);
  return parts.join('+');
}

export class KeymapManager {
  constructor(bus) {
    this.bus = bus;
    this.preset = localStorage.getItem('skinmaker.keymap') || 'default';
    this.bindings = { ...KEYMAPS[this.preset] };
    this.customBindings = JSON.parse(localStorage.getItem('skinmaker.keymapCustom') || '{}');
    Object.assign(this.bindings, this.customBindings);

    window.addEventListener('keydown', (e) => {
      if (e.target.matches('input, textarea, select')) return;
      const c = combo(e);
      for (const [action, binding] of Object.entries(this.bindings)) {
        if (binding === c) {
          e.preventDefault();
          if (action.startsWith('tool-')) this.bus.emit('tool:set', action.slice(5));
          else this.bus.emit('action:' + action, true);
          return;
        }
      }
    });
  }

  setPreset(name) {
    this.preset = name;
    this.bindings = { ...KEYMAPS[name], ...this.customBindings };
    localStorage.setItem('skinmaker.keymap', name);
    this.bus.emit('keymap:changed', this.bindings);
  }

  rebind(action, binding) {
    this.customBindings[action] = binding;
    this.bindings[action] = binding;
    localStorage.setItem('skinmaker.keymapCustom', JSON.stringify(this.customBindings));
    this.bus.emit('keymap:changed', this.bindings);
  }

  list() {
    return Object.entries(this.bindings).map(([action, binding]) => ({ action, binding }));
  }
}
