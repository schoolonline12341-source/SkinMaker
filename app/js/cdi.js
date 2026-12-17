/**
 * CDI — Contexts & Dependency Injection for SkinMaker.
 *
 * A small DI container in the spirit of Jakarta CDI: named services with
 * scopes (application / session / view), qualifiers, lifecycle callbacks and
 * a typed event bus. Plugins and panels receive their collaborators by
 * injection instead of importing singletons — that is what makes the app
 * customizable: swap a service, and everything downstream follows.
 */

export class EventBus {
  constructor() { this.listeners = new Map(); }

  on(topic, fn) {
    if (!this.listeners.has(topic)) this.listeners.set(topic, new Set());
    this.listeners.get(topic).add(fn);
    return () => this.off(topic, fn);
  }

  off(topic, fn) { this.listeners.get(topic)?.delete(fn); }

  emit(topic, payload) {
    this.listeners.get(topic)?.forEach((fn) => {
      try { fn(payload); } catch (err) { console.error(`[bus] listener for ${topic} failed`, err); }
    });
    this.listeners.get('*')?.forEach((fn) => fn({ topic, payload }));
  }
}

export const Scope = {
  APPLICATION: 'application', // one instance for the whole app
  SESSION: 'session',         // one per project/session
  VIEW: 'view',               // one per panel instance
  TRANSIENT: 'transient',     // new instance every resolve
};

export class Container {
  constructor(parent = null) {
    this.parent = parent;
    this.definitions = new Map();
    this.instances = new Map();
    this.bus = new EventBus();
  }

  /** child container (a View context) that inherits application services */
  child() {
    const c = new Container(this);
    c.bus = this.bus;
    return c;
  }

  /**
   * register(name, factory, { scope, qualifiers, onCreate, onDestroy })
   * factory(ctx) → instance
   */
  register(name, factory, opts = {}) {
    this.definitions.set(name, {
      name,
      factory,
      scope: opts.scope || Scope.APPLICATION,
      qualifiers: opts.qualifiers || {},
      onCreate: opts.onCreate || null,
      onDestroy: opts.onDestroy || null,
    });
    return this;
  }

  registerValue(name, value, opts = {}) {
    return this.register(name, () => value, opts);
  }

  has(name) {
    return this.definitions.has(name) || (this.parent ? this.parent.has(name) : false);
  }

  get(name) {
    const def = this.definitions.get(name);
    if (!def) {
      if (this.parent) return this.parent.get(name);
      throw new Error(`CDI: no service named "${name}"`);
    }
    if (def.scope === Scope.TRANSIENT) {
      const inst = def.factory(this);
      def.onCreate?.(inst, this);
      return inst;
    }
    if (!this.instances.has(name)) {
      const inst = def.factory(this);
      def.onCreate?.(inst, this);
      this.instances.set(name, inst);
    }
    return this.instances.get(name);
  }

  /** resolve a declared dependency list: inject({ $inject: ['state','bus'] }) */
  inject(target) {
    for (const dep of target.$inject || []) {
      target[dep] = this.get(dep);
    }
    if (typeof target.onInjected === 'function') target.onInjected(this);
    return target;
  }

  /** destroy a view scope: call onDestroy in reverse registration order */
  destroy() {
    const entries = [...this.instances.entries()].reverse();
    for (const [name, inst] of entries) {
      const def = this.definitions.get(name);
      try { def?.onDestroy?.(inst); } catch (err) { console.error('[cdi] destroy failed', name, err); }
    }
    this.instances.clear();
  }
}

/** Convenience: declare a plugin with injected services. */
export function definePlugin({ id, name, version = '1.0.0', description = '', provides = [], activate, deactivate }) {
  return { id, name, version, description, provides, activate, deactivate };
}
