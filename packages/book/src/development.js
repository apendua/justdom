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
