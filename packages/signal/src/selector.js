import { Derived } from "./Derived.js";
import { NoValueError } from "./core.js";
import { isPlainObject } from "./util.js";
import { memoize } from "./memoize.js";

/**
 * @template T
 * @param {T[]} a
 * @param {T[]} b
 * @returns {boolean}
 */
function arrayEqual(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  return a.every((item, index) => item === b[index]);
}

/**
 * @param {unknown} value
 * @returns {"object" | "array" | "primitive"}
 */
function typeOf(value) {
  if (isPlainObject(value)) {
    return "object";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  return "primitive";
}

/** The key is in the source, own or inherited (`Reflect.has`). */
const HAS = 1;
/** The key is the source's own. */
const OWN = 2;
/** The own property's descriptor says `configurable`. */
const CONFIGURABLE = 4;
/** The own property's descriptor says `enumerable`. */
const ENUMERABLE = 8;
/** The own property's descriptor says `writable`. */
const WRITABLE = 16;
/** The value at the key is a plain object. */
const OBJECT = 32;
/** The value at the key is an array. */
const ARRAY = 64;
/** The descriptor bits, as they index `DESCRIPTORS`. */
const DESCRIPTOR_BITS = CONFIGURABLE | ENUMERABLE | WRITABLE;

/**
 * One descriptor for each mix of the three flags, so that reporting an own
 * key allocates nothing. A proxy's caller gets a copy of the record, never
 * the object itself.
 *
 * @type {PropertyDescriptor[]}
 */
const DESCRIPTORS = [];
for (let bits = 0; bits <= DESCRIPTOR_BITS; bits += CONFIGURABLE) {
  DESCRIPTORS[bits] = Object.freeze({
    configurable: (bits & CONFIGURABLE) !== 0,
    enumerable: (bits & ENUMERABLE) !== 0,
    writable: (bits & WRITABLE) !== 0,
  });
}

/**
 * Everything a proxy asks about a key short of its value, as one number of
 * the flags above: whether the source has it, how its own descriptor reads
 * and what kind of value it holds.
 *
 * @param {object} source
 * @param {PropertyKey} key
 * @returns {number}
 */
function describeKey(source, key) {
  if (!Reflect.has(source, key)) {
    return 0;
  }
  let flags = HAS;
  const descriptor = Reflect.getOwnPropertyDescriptor(source, key);
  if (descriptor) {
    flags |= OWN;
    if (descriptor.configurable) flags |= CONFIGURABLE;
    if (descriptor.enumerable) flags |= ENUMERABLE;
    if (descriptor.writable) flags |= WRITABLE;
  }
  const type = typeOf(/** @type {Record<PropertyKey, unknown>} */ (source)[key]);
  if (type === "object") flags |= OBJECT;
  if (type === "array") flags |= ARRAY;
  return flags;
}

/**
 * @template {object} T
 * @overload
 * @param {Derived<T>} source
 * @returns {ProxyHandler<T>}
 *//**
 * @param {Derived<Record<PropertyKey, unknown>>} source
 * @returns {ProxyHandler<object>}
 */
function createProxyHandler(source) {
  // One node a key answers `has`, `getOwnPropertyDescriptor` and the kind
  // of value for `get`, and changes only when one of those does. A number,
  // so a recompute that finds the same answer allocates nothing. Shared,
  // a reader that only asks `in` also wakes when the key's value changes
  // kind or its descriptor changes, though its answer stays the same: a
  // node fewer a key is worth that to a spread, which reads every value.
  const flagsOf = memoize((/** @type {PropertyKey} */ key) => describeKey(source.get(), key));

  const get = memoize((/** @type {PropertyKey} */ key) => {
    const flags = flagsOf(key);
    if (flags & OBJECT) {
      return selector(() => {
        const value = source.get()[key];
        if (!isPlainObject(value)) {
          throw new NoValueError(`Value at key "${String(key)}" is not a plain object`);
        }
        return value;
      });
    }
    if (flags & ARRAY) {
      return arraySelector(() => {
        const value = source.get()[key];
        if (!Array.isArray(value)) {
          throw new NoValueError(`Value at key "${String(key)}" is not an array`);
        }
        return value;
      });
    }
    return source.get()[key];
  });

  const ownKeys = new Derived(() => Reflect.ownKeys(source.get()), {
    isEqual: arrayEqual,
  });

  const getPrototypeOf = memoize(() => {
    return Object.getPrototypeOf(source.get());
  });

  return {
    get(_, key) {
      return get(key);
    },
    ownKeys() {
      return ownKeys.get();
    },
    has(_, key) {
      return (flagsOf(key) & HAS) !== 0;
    },
    getOwnPropertyDescriptor(_, key) {
      const flags = flagsOf(key);
      return flags & OWN ? DESCRIPTORS[flags & DESCRIPTOR_BITS] : undefined;
    },
    getPrototypeOf() {
      return getPrototypeOf();
    },
  };
}

/**
 * @template {unknown[]} T
 * @overload
 * @param {() => T} getter
 * @return {Readonly<T>}
 *//**
 * @param {() => unknown[]} getter
 * @return {unknown[]}
 */
export function arraySelector(getter) {
  const source = new Derived(getter);
  return new Proxy([], createProxyHandler(source));
}

/**
 * @template T1
 * @overload
 * @param {() => T1[]} getter
 * @return {Readonly<T1[]>}
 *//**
 * @template {object} T2
 * @overload
 * @param {() => T2} getter
 * @return {Readonly<T2>}
 *//**
 * @param {() => Record<PropertyKey, unknown>} getter
 * @return {Record<PropertyKey, unknown>}
 */
function selector(getter) {
  const source = new Derived(getter);
  return new Proxy({}, createProxyHandler(source));
}

export default selector;
