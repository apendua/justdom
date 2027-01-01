import { Signal } from "justdom-signal";
import { facesAtRest, facesInTurn, facesOf, pagesOf, sharePanel, spreadOf } from "./pages.js";

/**
 * @import { Face, Leaf, PageKey } from "./pages.js";
 */

/** How far a hand moves before its press is a pull, as a share of a turn. */
const PULL_THRESHOLD = 0.06;
/** How long a held leaf takes to close half its distance to the hand, in ms. */
const HOLD_HALF_LIFE = 18;
/** The shortest and the longest run, in turns of one leaf. */
const SHORTEST_RUN = 0.35;
const LONGEST_RUN = 3;

/** @param {number} u */
const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) ** 2);

/**
 * A hand's press on the edge of one side.
 *
 * @typedef {object} Press
 * @property {1 | -1} way 1 on the right, which turns forward, -1 on the left.
 * @property {number} from Where the hand was, NaN until that is known.
 * @property {boolean} pulled Whether it has passed the threshold. It is then
 *   a pull until it is let go, also when it holds nothing.
 */

/**
 * @typedef {object} TurningOptions
 * @property {readonly Leaf[]} leaves
 * @property {ReadonlyMap<PageKey, HTMLElement>} pages The pages that are in
 *   the document.
 * @property {Signal<number>} opening Read once, and then written with every
 *   change of the goal. Whoever watches it for an app's writes passes them to
 *   `open`.
 * @property {number} turnTime How long one leaf takes to turn, in seconds.
 * @property {(opening: number) => void} [onStart] Called when the book leaves
 *   rest, with the opening it leaves.
 * @property {(opening: number) => void} [onEnd] Called when it comes to rest,
 *   with the opening it reaches.
 * @property {(page: number) => void} [onNeeded] Called with the number of a
 *   page that is not in the document, once each time it becomes wanted.
 */

/**
 * Where a book's leaves are and where they are going, and which of its faces
 * are mounted. It draws nothing.
 *
 * The book is at rest, running to its goal, or held by a hand. What an app or
 * a hand does takes effect at once, and `tick` moves the leaves on.
 */
export class Turning {
  /**
   * How many leaves have turned, the share of the one in the air included:
   * leaf `i` has turned by `turned - i`, held between 0 and 1.
   */
  turned = 0;
  /** The opening the book is at or going to, a whole number. */
  goal = 0;
  /**
   * The faces to draw. A face is the same object for as long as nothing about
   * it changes. An element whose panel has to be built again, since it is on
   * another side of a leaf now, is taken out of the list before it is put back.
   *
   * @type {Signal<Face[]>}
   */
  faces = Signal.of(/** @type {Face[]} */ ([]));

  #options;
  /** @type {readonly Leaf[]} */
  #leaves;
  #pages;
  /** Every face that has an element. @type {Face[]} */
  #known;
  /** Which of the mounted elements have loaded. @type {Set<HTMLElement>} */
  #loaded = new Set();
  /** The missing pages that are wanted and were asked for. @type {Set<number>} */
  #asked = new Set();
  /** The direction of the last turn. */
  #direction = 1;
  /** The spreads that the turn under way needs. */
  #needed = { first: 0, last: 0 };
  /** `start` is NaN until the first tick. @type {{ from: number, to: number, start: number, time: number } | null} */
  #run = null;
  /** `at` is where the hand is, NaN when unknown. @type {{ hand: unknown, leaf: number, at: number } | null} */
  #hold = null;
  /** @type {Map<unknown, Press>} */
  #presses = new Map();
  /** The time of the last tick. */
  #now = NaN;

  /** @param {TurningOptions} options */
  constructor(options) {
    this.#options = options;
    this.#leaves = options.leaves;
    this.#pages = options.pages;
    this.#known = facesOf(options.leaves, options.pages);
    this.goal = this.#correct(options.opening.peek());
    this.turned = this.goal;
    this.#mount();
    options.opening.set(this.goal);
    this.#ask();
  }

  /** How many leaves the book has, the covers included. */
  get leafCount() {
    return this.#leaves.length;
  }

  /** @returns {"rest" | "running" | "held"} */
  get phase() {
    return this.#hold ? "held" : this.#run ? "running" : "rest";
  }

  /**
   * Whether the side has a leaf that a press could turn, once the turn under
   * way is over.
   *
   * @param {1 | -1} way 1 for the right side, -1 for the left.
   * @returns {boolean}
   */
  canTurn(way) {
    return way > 0 ? this.goal < this.#leaves.length : this.goal > 0;
  }

  /**
   * The opening at which something in a page is seen.
   *
   * @param {Node} node
   * @returns {number | null} Null when it is in none of the book's pages.
   */
  openingOf(node) {
    const face = this.#known.find(({ element }) => element.contains(node));
    return face ? spreadOf(face) : null;
  }

  /**
   * Take a value an app wrote to `opening`. One that is not an opening of this
   * book is corrected and written back.
   *
   * @param {number} to
   * @returns {void}
   */
  open(to) {
    // The goal itself is this object's own write coming back.
    if (to === this.goal) {
      return;
    }
    const goal = this.#correct(to);
    if (goal === this.goal && !this.#hold) {
      this.#options.opening.set(goal);
      return;
    }
    this.#need(goal, goal);
    this.#go(goal);
  }

  /**
   * A hand presses the edge of a side.
   *
   * @param {unknown} hand Whatever tells the hands apart.
   * @param {1 | -1} way 1 on the right side, -1 on the left.
   * @param {number | null} at How far a leaf under the hand would have turned,
   *   from 0 to 1, or null when that is not known.
   * @returns {void}
   */
  press(hand, way, at) {
    // A press that was never let go was lost.
    this.lose(hand);
    if (this.canTurn(way)) {
      this.#presses.set(hand, { way, from: at ?? NaN, pulled: false });
    }
  }

  /**
   * A hand is somewhere else.
   *
   * @param {unknown} hand
   * @param {number | null} at As in `press`. The leaf stays where it is while
   *   this is null.
   * @returns {void}
   */
  move(hand, at) {
    const press = this.#presses.get(hand);
    if (!press) {
      return;
    }
    const hold = this.#hold;
    if (hold && hold.hand === hand) {
      hold.at = at ?? NaN;
      return;
    }
    if (at === null || press.pulled) {
      return;
    }
    if (Number.isNaN(press.from)) {
      press.from = at;
    }
    if (Math.abs(at - press.from) > PULL_THRESHOLD) {
      press.pulled = true;
      this.#pull(hand, press.way, at);
    }
  }

  /**
   * A hand lets go. A press that never became a pull turns a leaf.
   *
   * @param {unknown} hand
   * @returns {void}
   */
  release(hand) {
    const press = this.#presses.get(hand);
    this.#presses.delete(hand);
    if (!press) {
      return;
    }
    if (this.#hold?.hand === hand) {
      this.#letGo(press.way);
    } else if (!press.pulled && !this.#hold && this.canTurn(press.way)) {
      const goal = this.goal + press.way;
      this.#need(goal, goal);
      this.#go(goal);
    }
  }

  /**
   * A hand went away without letting go. What it held falls as if it had, and
   * a press that is not a pull turns nothing.
   *
   * @param {unknown} hand
   * @returns {void}
   */
  lose(hand) {
    if (this.#hold?.hand === hand) {
      this.release(hand);
    } else {
      this.#presses.delete(hand);
    }
  }

  /**
   * The session ended, and its hands with it. The book is at its goal at once.
   *
   * @returns {void}
   */
  endSession() {
    if (this.#hold) {
      this.release(this.#hold.hand);
    }
    this.#presses.clear();
    if (this.#run) {
      this.#run = null;
      this.turned = this.goal;
      this.#mount();
      this.#options.onEnd?.(this.goal);
      this.#ask();
    }
  }

  /**
   * An element that is mounted has loaded. One that is not is ignored.
   *
   * @param {HTMLElement} element
   * @returns {void}
   */
  load(element) {
    this.#loaded.add(element);
    // This forgets it again if it is not mounted after all.
    this.#mount();
  }

  /**
   * The book has other leaves or pages than before.
   *
   * @param {readonly Leaf[]} leaves
   * @param {ReadonlyMap<PageKey, HTMLElement>} pages
   * @returns {void}
   */
  update(leaves, pages) {
    const resting = this.#isResting();
    const added = leaves.length - this.#leaves.length;
    this.#leaves = leaves;
    this.#pages = pages;
    this.#known = facesOf(leaves, pages);
    if (added < 0) {
      this.#cut(leaves.length);
    } else if (added > 0) {
      this.#extend(leaves.length, added);
    }
    this.#mount();
    this.#options.opening.set(this.goal);
    if (!resting && this.#isResting()) {
      this.#options.onEnd?.(this.goal);
    }
    this.#ask();
  }

  /**
   * Move the leaves to where they are at `now`. Called every frame, and
   * allocates nothing while a leaf is in the air.
   *
   * A run starts with the first tick after it was asked for, so that a page
   * that stalled just before does not swallow it.
   *
   * @param {number} now The frame's clock, in ms.
   * @returns {void}
   */
  tick(now) {
    const passed = now - this.#now;
    this.#now = now;
    const hold = this.#hold;
    const run = this.#run;
    if (hold) {
      if (passed > 0 && !Number.isNaN(hold.at)) {
        const target = hold.leaf + Math.min(1, Math.max(0, hold.at));
        this.turned = target + (this.turned - target) * 0.5 ** (passed / HOLD_HALF_LIFE);
      }
    } else if (run) {
      if (Number.isNaN(run.start)) {
        run.start = now;
      }
      const u = Math.max(0, (now - run.start) / run.time);
      if (u < 1) {
        // A run back over leaves that were removed has nothing to turn until
        // it is past them.
        this.turned = Math.min(this.#leaves.length, run.from + (run.to - run.from) * ease(u));
      } else {
        this.turned = this.goal;
        this.#run = null;
        this.#mount();
        this.#options.onEnd?.(this.goal);
        this.#ask();
      }
    }
  }

  #isResting() {
    return !this.#hold && !this.#run;
  }

  /**
   * The opening nearest to `to`, or the goal when `to` is no number.
   *
   * @param {number} to
   * @returns {number}
   */
  #correct(to) {
    const whole = Math.min(this.#leaves.length, Math.max(0, Math.round(to)));
    return Number.isNaN(whole) ? this.goal : whole;
  }

  /**
   * @param {number} first
   * @param {number} last
   */
  #need(first, last) {
    this.#needed.first = first;
    this.#needed.last = last;
  }

  /** Run to the goal from where the leaves are, or rest if they are there. */
  #start() {
    const count = Math.abs(this.goal - this.turned);
    this.#run =
      count === 0
        ? null
        : {
            from: this.turned,
            to: this.goal,
            start: NaN,
            time:
              1000 *
              this.#options.turnTime *
              Math.min(LONGEST_RUN, Math.max(SHORTEST_RUN, Math.sqrt(count))),
          };
  }

  /**
   * End a hold and run to `goal`, which starts the run afresh.
   *
   * @param {number} goal
   */
  #go(goal) {
    const { opening, onStart, onEnd } = this.#options;
    const resting = this.#isResting();
    const left = this.goal;
    if (goal !== left) {
      this.#direction = Math.sign(goal - this.turned) || Math.sign(goal - left);
    }
    this.goal = goal;
    this.#hold = null;
    this.#start();
    this.#mount();
    opening.set(goal);
    if (resting) {
      onStart?.(left);
    } else if (!this.#run) {
      onEnd?.(goal);
    }
    this.#ask();
  }

  /**
   * A press became a pull: hold the leaf that it takes, if there is one.
   *
   * @param {unknown} hand
   * @param {1 | -1} way
   * @param {number} at
   */
  #pull(hand, way, at) {
    if (this.#hold || !this.canTurn(way)) {
      return;
    }
    const run = this.#run;
    if (run && Math.abs(this.goal - this.turned) > 1) {
      return;
    }
    // At rest it is the leaf on that side. A run with at most a leaf to go has
    // that one in the air, on the side of the goal it comes from.
    const isAfterGoal = run ? run.from > this.goal : way > 0;
    const leaf = isAfterGoal ? this.goal : this.goal - 1;
    this.#run = null;
    this.#hold = { hand, leaf, at };
    this.#need(leaf, leaf + 1);
    this.#mount();
    if (!run) {
      this.#options.onStart?.(this.goal);
    }
    this.#ask();
  }

  /**
   * The held leaf runs to the side it is nearer to. The spreads on both sides
   * of it stay needed, since both are in view until it lands.
   *
   * @param {1 | -1} way The direction of the pull, which decides at half.
   */
  #letGo(way) {
    if (this.#hold) {
      const { leaf } = this.#hold;
      const over = this.turned - leaf - 0.5;
      this.#go((over || way) > 0 ? leaf + 1 : leaf);
    }
  }

  /**
   * Leaves were removed.
   *
   * @param {number} count How many are left.
   */
  #cut(count) {
    if (this.#hold && this.#hold.leaf < count) {
      return;
    }
    this.#hold = null;
    this.turned = Math.min(this.turned, count);
    if (this.goal > count) {
      this.goal = count;
      this.#need(count, count);
      if (this.#run) {
        this.#start();
      }
    }
  }

  /**
   * Leaves were added, before the back cover, which is always the last.
   *
   * @param {number} count How many there are now.
   * @param {number} added
   */
  #extend(count, added) {
    const cover = count - added - 1;
    const hold = this.#hold;
    const run = this.#run;
    if (hold) {
      if (hold.leaf === cover) {
        hold.leaf += added;
        this.#shift(added);
      }
    } else if (this.goal === cover + 1) {
      if (run && this.turned <= cover) {
        this.goal = count;
        this.#need(count, count);
        this.#start();
      } else {
        this.#shift(added);
        if (run) {
          run.from += added;
          run.to += added;
        }
      }
    } else if (run && this.turned > cover) {
      // The cover is falling open, or is about to. It stays on top, and the
      // added leaves are on the way to the goal.
      this.turned += added;
      this.#start();
    }
  }

  /**
   * The back cover has a new number, and the book stays where it is around it.
   *
   * @param {number} added
   */
  #shift(added) {
    this.turned += added;
    this.goal += added;
    this.#need(this.#needed.first + added, this.#needed.last + added);
  }

  /**
   * The spreads whose pages are wanted: at rest the open one and then its
   * neighbours, and in a turn those that the turn needs.
   *
   * @returns {number[]}
   */
  #wantedSpreads() {
    if (this.#isResting()) {
      return [this.goal, this.goal + this.#direction, this.goal - this.#direction];
    }
    return [this.#needed.first, this.#needed.last];
  }

  /**
   * Ask for the missing pages that have become wanted. One that was asked for
   * before a turn stays asked for until the turn is over, so that it is not
   * asked for again when it is still wanted then.
   *
   * Always the last thing done, since whoever is asked may turn the book. So
   * after each page it looks afresh at what is wanted.
   */
  #ask() {
    const { onNeeded } = this.#options;
    /** @type {number | undefined} */
    let next;
    do {
      const missing = this.#wantedSpreads()
        .flatMap((spread) => pagesOf(this.#leaves, spread))
        .filter((page) => !this.#pages.has(page));
      for (const page of this.#asked) {
        const isInBook = this.#leaves.some(({ front, back }) => front === page || back === page);
        const isWanted = missing.includes(page) || !this.#isResting();
        if (this.#pages.has(page) || !isInBook || !isWanted) {
          this.#asked.delete(page);
        }
      }
      next = missing.find((page) => !this.#asked.has(page));
      if (next !== undefined) {
        this.#asked.add(next);
        onNeeded?.(next);
      }
    } while (next !== undefined);
  }

  /** Bring `faces` in line with everything else. */
  #mount() {
    const before = this.faces.peek();
    // A page that needs another panel counts as one that is not mounted.
    const staying = before.filter((face) => this.#known.some((now) => sharePanel(face, now)));
    const mounted = new Set(staying.map(({ element }) => element));
    for (const { element } of before) {
      if (!mounted.has(element)) {
        this.#loaded.delete(element);
      }
    }
    const next = this.#isResting()
      ? facesAtRest(this.#known, mounted, this.#loaded, this.goal, this.#direction)
      : facesInTurn(this.#known, mounted, this.#needed, this.turned, this.goal);
    const faces = next.map(
      (face) =>
        before.find(
          ({ leaf, side, page, element }) =>
            element === face.element &&
            leaf === face.leaf &&
            side === face.side &&
            page === face.page,
        ) ?? face,
    );
    const elements = new Set(faces.map(({ element }) => element));
    for (const element of this.#loaded) {
      if (!elements.has(element)) {
        this.#loaded.delete(element);
      }
    }
    if (faces.length !== before.length || faces.some((face, i) => face !== before[i])) {
      if (
        faces.some(
          ({ element }) => before.some((face) => face.element === element) && !mounted.has(element),
        )
      ) {
        // The old panel has to let go of the element before the new one can
        // have it.
        this.faces.set(staying);
      }
      this.faces.set(faces);
    }
  }
}
