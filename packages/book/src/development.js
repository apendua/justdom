/**
 * Whether the page runs in development: what Vite says as
 * `import.meta.env.DEV` where Vite served or built it, and `NODE_ENV` under
 * Node. The same test as in `justdom-three`, which does not export it.
 *
 * @returns {boolean}
 */
export function isDevelopment() {
  // Written out whole, since Vite gives a module its `env` only where it
  // reads `import.meta.env`, and a build replaces only that.
  const env = /** @type {{ env?: { DEV?: boolean } }} */ (/** @type {unknown} */ (import.meta)).env;
  if (env) {
    return env.DEV === true;
  }
  const { process } = /** @type {{ process?: { env?: Record<string, string | undefined> } }} */ (
    /** @type {unknown} */ (globalThis)
  );
  return process?.env?.NODE_ENV === "development";
}

/** What `warnOnce` has said of an element. @type {WeakMap<HTMLElement, Set<string>>} */
const said = new WeakMap();

/**
 * In development, warn about an element. The markup is read again with every
 * change, so the same words are said of it only once.
 *
 * @param {HTMLElement} element
 * @param {string} message
 * @returns {void}
 */
export function warnOnce(element, message) {
  if (!isDevelopment()) {
    return;
  }
  const messages = said.get(element) ?? new Set();
  if (!messages.has(message)) {
    said.set(element, messages.add(message));
    console.warn(message, element);
  }
}
