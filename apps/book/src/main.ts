import { installEmulator } from "justdom-xr/offer";
import "./index.css";

const atlas = document.querySelector<HTMLElement>("#atlas")!;
const count = document.querySelector<HTMLButtonElement>("#count")!;
let presses = 0;
count.addEventListener("click", () => {
  presses += 1;
  count.textContent = `Pressed ${presses} times`;
});

// Pages 7 to 40 are written when the book asks for them, half a second later.
const asked = new Set<number>();
atlas.addEventListener("bookpageneeded", (event) => {
  const { page } = (event as CustomEvent<{ page: number }>).detail;
  if (asked.has(page)) return;
  asked.add(page);
  setTimeout(() => {
    const section = document.createElement("section");
    section.dataset.bookPage = String(page);
    if (page === 7) section.id = "late";
    section.innerHTML = `<h2>Page ${page}</h2><p>Loaded when the book asked for it.</p>`;
    atlas.append(section);
  }, 500);
});

installEmulator({ touch: {} })
  .then(() => import("./xr"))
  .then((xr) => xr.start(atlas))
  .catch((err) => console.error("Could not start the book:", err));
