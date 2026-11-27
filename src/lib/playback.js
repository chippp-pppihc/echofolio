export function createTextTimeline(sentences) {
  const lengths = sentences.map((sentence) =>
    Math.max(1, String(sentence.english || "").length)
  );
  const offsets = [];
  let total = 0;
  for (const length of lengths) {
    offsets.push(total);
    total += length;
  }
  return { lengths, offsets, total: Math.max(1, total) };
}

export function playbackProgress(timeline, sentenceIndex, charIndex = 0) {
  if (!timeline.lengths.length) return 0;
  const index = clamp(sentenceIndex, 0, timeline.lengths.length - 1);
  const character = clamp(charIndex, 0, timeline.lengths[index]);
  return clamp((timeline.offsets[index] + character) / timeline.total, 0, 1);
}

export function playbackPosition(timeline, progress) {
  if (!timeline.lengths.length) {
    return { sentenceIndex: 0, charIndex: 0 };
  }
  const target = clamp(Number(progress) || 0, 0, 1) * timeline.total;
  let sentenceIndex = timeline.lengths.length - 1;
  for (let index = 0; index < timeline.lengths.length; index += 1) {
    if (target < timeline.offsets[index] + timeline.lengths[index]) {
      sentenceIndex = index;
      break;
    }
  }
  return {
    sentenceIndex,
    charIndex: clamp(
      Math.floor(target - timeline.offsets[sentenceIndex]),
      0,
      timeline.lengths[sentenceIndex]
    )
  };
}

export function resumeSlice(text, charIndex = 0) {
  const source = String(text || "");
  let start = clamp(charIndex, 0, source.length);
  while (
    start > 0 &&
    start < source.length &&
    isWordCharacter(source[start - 1]) &&
    isWordCharacter(source[start])
  ) {
    start -= 1;
  }
  const leadingWhitespace = source.slice(start).match(/^\s*/)?.[0].length || 0;
  start += leadingWhitespace;
  return {
    text: source.slice(start),
    charIndex: start
  };
}

function isWordCharacter(character) {
  return /[A-Za-z'-]/.test(character || "");
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}
