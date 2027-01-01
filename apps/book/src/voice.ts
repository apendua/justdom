import type { Language } from "./language";

/** Where the recordings in `voice/` are served from, by path. */
const RECORDINGS = import.meta.glob<string>("./voice/*.mp3", {
  eager: true,
  query: "?url",
  import: "default",
});

/** What the button is called to a screen reader, while it is silent and while it speaks. */
const NAMES: Record<Language, { play: string; stop: string }> = {
  en: { play: "Read aloud", stop: "Stop reading" },
  pl: { play: "Czytaj na głos", stop: "Przestań czytać" },
};

/** A triangle and a square. The stylesheet shows the one that is called for. */
const ICONS =
  '<svg class="play" width="16" height="16" viewBox="0 0 16 16"><path d="M3 1 L15 8 L3 15 Z"/></svg>' +
  '<svg class="stop" width="16" height="16" viewBox="0 0 16 16"><path d="M2 2 H14 V14 H2 Z"/></svg>';

/** The voice that reads the book. */
export interface Voice {
  /** Be silent, and read in this language from now on. */
  speak(language: Language): void;
  /**
   * For as long as a session has the book up, fall silent once it lies open
   * somewhere else. A leaf that is pulled and falls back interrupts nothing.
   *
   * @returns Ends it, and the reading with it.
   */
  followTurns(): () => void;
}

/**
 * Put a button in every row that reads the page it is on aloud. A second press
 * stops it. One reading ends where another begins.
 *
 * @param rows The rows, with the number of the page each is on.
 */
export function addVoice(book: HTMLElement, rows: Map<HTMLElement, number>): Voice {
  let language: Language = "en";
  /** The button whose page is being read. */
  let reading: HTMLButtonElement | null = null;
  /** The button whose page was read last, which the system may resume. */
  let latest: HTMLButtonElement | null = null;
  const audio = new Audio();

  const buttons = [...rows].map(([row, page]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "voice";
    button.innerHTML = ICONS;
    button.addEventListener("click", () => {
      if (reading === button) {
        stop();
      } else {
        read(button, page);
      }
    });
    row.append(button);
    return button;
  });

  const show = (button: HTMLButtonElement | null) => {
    reading = button;
    for (const each of buttons) {
      each.toggleAttribute("data-reading", each === button);
      each.lang = language;
      each.ariaLabel = NAMES[language][each === button ? "stop" : "play"];
    }
  };
  const stop = () => {
    audio.pause();
    show(null);
  };
  /** Stop, and leave the system nothing to resume. */
  const forget = () => {
    stop();
    latest = null;
    audio.removeAttribute("src");
    audio.load();
  };
  const read = (button: HTMLButtonElement, page: number) => {
    const path = `./voice/${language}-${page}.mp3`;
    audio.src = RECORDINGS[path]!;
    latest = button;
    show(button);
    audio.play().catch((error: DOMException) => {
      // Cut short by a stop or by another reading, which has shown itself.
      if (error.name !== "AbortError") {
        console.error(`Could not play ${path}:`, error);
        stop();
      }
    });
  };
  // The voice also stops at its end, and the system can pause and resume it: a
  // phone call does, or the lock screen. These events come late, when another
  // press may have changed it again.
  audio.addEventListener("pause", () => audio.paused && show(null));
  audio.addEventListener("play", () => audio.paused || show(latest));
  audio.addEventListener("error", stop);
  // Safari lets a sound start only from a press on the page itself, and a
  // press in a session is not one. Loading it in one, such as the press that
  // starts the session, lifts that from then on.
  const unlock = (event: MouseEvent) => {
    // A press in a session arrives as a click too, and lifts nothing.
    if (event.isTrusted) {
      window.removeEventListener("click", unlock, true);
      if (audio.paused) {
        audio.load();
      }
    }
  };
  window.addEventListener("click", unlock, true);

  show(null);
  return {
    speak(next) {
      language = next;
      forget();
    },
    followTurns() {
      const end = () => {
        // The open pages are marked by pictures.ts.
        if (latest && !latest.closest("[data-open]")) {
          forget();
        }
      };
      forget();
      book.addEventListener("bookturnend", end);
      return () => {
        book.removeEventListener("bookturnend", end);
        forget();
      };
    },
  };
}
