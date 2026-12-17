/**
 * Theme manager — built-in skins (dark/light/contrast), live custom token
 * editing, accent/background pickers and .sktheme export/import.
 * Token names match the Blockbench theme contract (see css/tokens.css).
 */

export const THEME_TOKENS = [
  '--color-ui', '--color-back', '--color-dark', '--color-border', '--color-selected',
  '--color-elevated', '--color-button', '--color-accent', '--color-frame', '--color-text',
  '--color-subtle_text', '--color-grid', '--color-wireframe', '--color-checkerboard',
];

export class ThemeManager {
  constructor(bus) {
    this.bus = bus;
    this.current = localStorage.getItem('skinmaker.theme') || 'dark';
    this.custom = JSON.parse(localStorage.getItem('skinmaker.themeCustom') || '{}');
    this.apply(this.current);
  }

  apply(name) {
    this.current = name;
    document.documentElement.dataset.theme = name;
    localStorage.setItem('skinmaker.theme', name);
    if (name === 'custom') {
      for (const [k, v] of Object.entries(this.custom)) {
        document.documentElement.style.setProperty(k, v);
      }
    } else {
      for (const k of THEME_TOKENS) document.documentElement.style.removeProperty(k);
    }
    this.bus.emit('theme:changed', name);
  }

  setToken(token, value) {
    this.custom[token] = value;
    localStorage.setItem('skinmaker.themeCustom', JSON.stringify(this.custom));
    document.documentElement.style.setProperty(token, value);
    if (this.current !== 'custom') this.apply('custom');
  }

  setAccent(hex) { this.setToken('--color-accent', hex); }

  exportTheme() {
    const styles = getComputedStyle(document.documentElement);
    const values = {};
    for (const t of THEME_TOKENS) values[t] = styles.getPropertyValue(t).trim();
    return { format: 'sktheme', version: 1, name: this.current, tokens: values };
  }

  importTheme(json) {
    if (json.format !== 'sktheme') throw new Error('not a .sktheme file');
    this.custom = { ...json.tokens };
    localStorage.setItem('skinmaker.themeCustom', JSON.stringify(this.custom));
    this.apply('custom');
    return Object.keys(json.tokens).length;
  }
}
