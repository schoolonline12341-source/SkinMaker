/**
 * i18n — tiny runtime translation table (en / it + user overrides).
 * `t('key')` resolves the current language; unknown keys fall back to the key.
 */

const STRINGS = {
  en: {
    ready: 'Ready.',
    'menu.file': 'File', 'menu.edit': 'Edit', 'menu.texture': 'Texture',
    'menu.view': 'View', 'menu.window': 'Window', 'menu.help': 'Help',
    'panel.outliner': 'Outliner', 'panel.palette': 'Palette',
    'panel.properties': 'Properties', 'panel.texture': 'Texture',
    'panel.ai': 'AI', 'panel.plugins': 'Plugins', 'panel.settings': 'Settings',
    'mode.edit': 'Edit', 'mode.paint': 'Paint', 'mode.animate': 'Pose',
    'ai.ready': 'agent ready',
    'engine.js': 'engine: js', 'engine.rust': 'engine: rust',
    'toast.saved': 'Project saved.', 'toast.exported': 'Exported.',
    'toast.undone': 'Undone.', 'toast.redone': 'Redone.',
    'start.quick': 'Quick Setup', 'start.new': 'New',
  },
  it: {
    ready: 'Pronto.',
    'menu.file': 'File', 'menu.edit': 'Modifica', 'menu.texture': 'Texture',
    'menu.view': 'Visualizza', 'menu.window': 'Finestra', 'menu.help': 'Aiuto',
    'panel.outliner': 'Struttura', 'panel.palette': 'Tavolozza',
    'panel.properties': 'Proprietà', 'panel.texture': 'Texture',
    'panel.ai': 'IA', 'panel.plugins': 'Plugin', 'panel.settings': 'Impostazioni',
    'mode.edit': 'Modifica', 'mode.paint': 'Pittura', 'mode.animate': 'Posa',
    'ai.ready': 'agente pronto',
    'engine.js': 'motore: js', 'engine.rust': 'motore: rust',
    'toast.saved': 'Progetto salvato.', 'toast.exported': 'Esportato.',
    'toast.undone': 'Annullato.', 'toast.redone': 'Ripristinato.',
    'start.quick': 'Configurazione rapida', 'start.new': 'Nuovo',
  },
};

export class I18n {
  constructor(bus) {
    this.bus = bus;
    this.lang = localStorage.getItem('skinmaker.lang') || 'en';
    this.overrides = JSON.parse(localStorage.getItem('skinmaker.strings') || '{}');
  }

  t(key) {
    return this.overrides[this.lang]?.[key] ?? STRINGS[this.lang]?.[key] ?? STRINGS.en[key] ?? key;
  }

  setLanguage(lang) {
    this.lang = lang;
    localStorage.setItem('skinmaker.lang', lang);
    this.bus.emit('lang:changed', lang);
    this.applyDom();
  }

  /** translate elements with data-i18n attribute */
  applyDom() {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = this.t(el.dataset.i18n);
    });
  }

  override(lang, key, value) {
    if (!this.overrides[lang]) this.overrides[lang] = {};
    this.overrides[lang][key] = value;
    localStorage.setItem('skinmaker.strings', JSON.stringify(this.overrides));
    this.applyDom();
  }
}
