/**
 * @typedef {unknown[]} RecursiveCacheKey
 */

/**
 * @template T
 * @typedef {object} RecursiveCache
 * @property {(key: RecursiveCacheKey) => T | undefined} get
 * @property {(key: RecursiveCacheKey, value: T) => void} set
 * @property {(key: RecursiveCacheKey) => boolean} has
 * @property {(key: RecursiveCacheKey) => void} delete
 * @property {() => void} clear
 * @property {() => number} size
 */

/**
 * A level of the cache: the value stored at the key that ends here, and the
 * levels for every element that can come next.
 *
 * @template T
 * @typedef {object} Level
 * @property {boolean} filled Whether a value is stored here.
 * @property {T | undefined} value
 * @property {Map<unknown, Level<T>> | null} next
 * @property {number} count How many values are stored here and below.
 */

/**
 * @template T
 * @returns {Level<T>}
 */
function createLevel() {
  return { filled: false, value: undefined, next: null, count: 0 };
}

/**
 * A cache keyed by a list of values, compared one by one with `Map`'s
 * equality. Walking a key allocates nothing: memoized functions look up
 * every call, many of them on every frame. Only a level a new key needs is
 * made, and a level that no key reaches any more is dropped.
 *
 * @template T
 * @returns {RecursiveCache<T>}
 */
export function createRecursiveCache() {
  /** @type {Level<T>} */
  const root = createLevel();

  /**
   * The level a key ends at, or null where it has none.
   *
   * @param {RecursiveCacheKey} key
   * @returns {Level<T> | null}
   */
  const find = (key) => {
    /** @type {Level<T> | undefined} */
    let level = root;
    for (let i = 0; i < key.length; i++) {
      level = level.next?.get(key[i]);
      if (!level) {
        return null;
      }
    }
    return level;
  };

  return {
    get(key) {
      return find(key)?.value;
    },
    set(key, value) {
      const filled = find(key)?.filled ?? false;
      let level = root;
      for (let i = 0; i <= key.length; i++) {
        if (!filled) {
          level.count += 1;
        }
        if (i === key.length) {
          break;
        }
        if (!level.next) {
          level.next = new Map();
        }
        let below = level.next.get(key[i]);
        if (!below) {
          below = createLevel();
          level.next.set(key[i], below);
        }
        level = below;
      }
      level.filled = true;
      level.value = value;
    },
    has(key) {
      return find(key)?.filled ?? false;
    },
    delete(key) {
      if (!find(key)?.filled) {
        return;
      }
      let level = root;
      for (let i = 0; i < key.length; i++) {
        level.count -= 1;
        const next = /** @type {Map<unknown, Level<T>>} */ (level.next);
        const below = /** @type {Level<T>} */ (next.get(key[i]));
        if (below.count === 1) {
          // The key is the only one through here: everything below goes.
          next.delete(key[i]);
          return;
        }
        level = below;
      }
      level.count -= 1;
      level.filled = false;
      level.value = undefined;
    },
    clear() {
      root.filled = false;
      root.value = undefined;
      root.next = null;
      root.count = 0;
    },
    size() {
      return root.count;
    },
  };
}
