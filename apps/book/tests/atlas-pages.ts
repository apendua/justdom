/** The rivers of pages 7 to 40: a name, a length in km, and where it ends. */
const RIVERS: readonly (readonly [string, number, string])[] = [
  ["Amazon", 6400, "the Atlantic Ocean"],
  ["Yangtze", 6300, "the East China Sea"],
  ["Mississippi", 3770, "the Gulf of Mexico"],
  ["Yenisei", 3490, "the Kara Sea"],
  ["Yellow River", 5460, "the Bohai Sea"],
  ["Ob", 3650, "the Kara Sea"],
  ["Congo", 4700, "the Atlantic Ocean"],
  ["Amur", 2820, "the Strait of Tartary"],
  ["Lena", 4290, "the Laptev Sea"],
  ["Mekong", 4350, "the South China Sea"],
  ["Mackenzie", 1740, "the Beaufort Sea"],
  ["Niger", 4180, "the Gulf of Guinea"],
  ["Murray", 2510, "the Southern Ocean"],
  ["Volga", 3530, "the Caspian Sea"],
  ["Yukon", 3190, "the Bering Sea"],
  ["Indus", 3180, "the Arabian Sea"],
  ["Rio Grande", 3050, "the Gulf of Mexico"],
  ["Brahmaputra", 2900, "the Ganges Delta"],
  ["Zambezi", 2570, "the Indian Ocean"],
  ["Ganges", 2530, "the Bay of Bengal"],
  ["Ural", 2430, "the Caspian Sea"],
  ["Colorado", 2330, "the Gulf of California"],
  ["Dnieper", 2200, "the Black Sea"],
  ["Orange", 2200, "the Atlantic Ocean"],
  ["Irrawaddy", 2170, "the Andaman Sea"],
  ["Columbia", 2000, "the Pacific Ocean"],
  ["Don", 1870, "the Sea of Azov"],
  ["Rhine", 1230, "the North Sea"],
  ["Elbe", 1090, "the North Sea"],
  ["Tagus", 1010, "the Atlantic Ocean"],
  ["Loire", 1010, "the Bay of Biscay"],
  ["Oder", 850, "the Szczecin Lagoon"],
  ["Rhône", 810, "the Mediterranean"],
  ["Seine", 780, "the English Channel"],
];

const COLORS = ["blue", "sand", "green"];

/** The number of the first river's page: the ones before it are in the markup. */
const FIRST = 7;

/** The page of a river that the markup leaves out. */
export const pageOf = (river: string): number =>
  FIRST + RIVERS.findIndex(([name]) => name === river);

/** Write one of the pages that the markup leaves out, before its end. */
export function writePage(atlas: HTMLElement, number: number): void {
  const i = number - FIRST;
  const [name, length, mouth] = RIVERS[i];
  const page = document.createElement("section");
  page.dataset.bookPage = String(number);
  page.innerHTML = `<h2>${name}</h2><div class="picture ${COLORS[i % COLORS.length]}"></div>
    <p>About ${length.toLocaleString("en")} km long. It ends in ${mouth}.</p>`;
  atlas.insertBefore(page, atlas.querySelector("[data-book='back-cover']"));
}

/** Write all of them. */
export function fillAtlas(atlas: HTMLElement): void {
  RIVERS.forEach((_, i) => writePage(atlas, FIRST + i));
}
