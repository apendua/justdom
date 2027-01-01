export type Language = "en" | "pl";

/** The other language than the text's, and what it is called in it. */
const OTHER: Record<Language, { language: Language; name: string }> = {
  en: { language: "pl", name: "Polski" },
  pl: { language: "en", name: "English" },
};

/**
 * Put a button in every row, which switches the whole book between English and
 * Polish. The markup holds the text in both, and from here
 * on only the one that is shown stays in the document: a page is drawn sooner
 * without the other, though it is hidden.
 *
 * @param onSwitch Is told the language that the book is in from now on.
 */
export function addLanguageButtons(
  book: HTMLElement,
  rows: Iterable<HTMLElement>,
  onSwitch: (language: Language) => void,
): void {
  const texts = [...book.querySelectorAll('div[lang="en"]')].map((en) => ({
    en,
    pl: en.parentElement!.querySelector('div[lang="pl"]')!,
  }));
  const buttons = [...rows].map((row) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "language";
    row.prepend(button);
    return button;
  });

  let shown: Language = "en";
  const label = () => {
    const { language, name } = OTHER[shown];
    book.dataset.language = shown;
    for (const button of buttons) {
      button.textContent = name;
      button.lang = language;
    }
  };
  const turnTo = (language: Language) => {
    for (const text of texts) {
      text[shown].replaceWith(text[language]);
    }
    shown = language;
    label();
    onSwitch(language);
  };

  for (const { pl } of texts) {
    pl.remove();
  }
  label();
  for (const button of buttons) {
    button.addEventListener("click", () => turnTo(OTHER[shown].language));
  }
}
