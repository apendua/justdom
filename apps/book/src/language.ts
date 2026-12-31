type Language = "en" | "pl";

/** The other language than the text's, and what it is called in it. */
const OTHER: Record<Language, { language: Language; name: string }> = {
  en: { language: "pl", name: "Polski" },
  pl: { language: "en", name: "English" },
};

/**
 * Put a button on every page that has text, which switches the whole book
 * between English and Polish. The markup holds the text in both, and from here
 * on only the one that is shown stays in the document: a page is drawn sooner
 * without the other, though it is hidden.
 */
export function addLanguageButtons(book: HTMLElement): void {
  const texts = [...book.querySelectorAll('div[lang="en"]')].map((en) => ({
    en,
    pl: en.parentElement!.querySelector('div[lang="pl"]')!,
  }));
  const buttons = [...book.querySelectorAll(".page:has(div[lang])")].map((page) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "language";
    page.append(button);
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
  };

  for (const { pl } of texts) {
    pl.remove();
  }
  label();
  for (const button of buttons) {
    button.addEventListener("click", () => turnTo(OTHER[shown].language));
  }
}
