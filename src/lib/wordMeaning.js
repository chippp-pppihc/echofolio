const partOfSpeechPattern =
  /\b(adj|adv|nvt|vt|vi|n|v|prep|conj|pron|num|art|aux|modal|interj|det|a)\./gi;
const leadingPartOfSpeechPattern =
  /^(?:(?:adj|adv|nvt|vt|vi|n|v|prep|conj|pron|num|art|aux|modal|interj|det|a)\.\s*(?:·\s*)?)+/i;

export function getWordPartOfSpeech(dictionary) {
  if (dictionary?.partOfSpeech) return dictionary.partOfSpeech;
  const source = [
    ...(dictionary?.definitions || []),
    dictionary?.englishDefinition || ""
  ].join(" ");
  const matches = [...source.matchAll(partOfSpeechPattern)].map(
    (match) => `${match[1].toLowerCase()}.`
  );
  return [...new Set(matches)].join(" · ");
}

export function getWordMeaning(word, fallback = "No definition") {
  const meaning =
    word?.contextMeaning || word?.dictionary?.definitions?.[0] || fallback;
  return String(meaning).replace(leadingPartOfSpeechPattern, "");
}
