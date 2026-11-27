function normalizeRanges(ranges, textLength) {
  const limit = Math.max(0, Number(textLength) || 0);
  return (Array.isArray(ranges) ? ranges : [])
    .map((range) => ({
      start: Math.max(0, Math.min(limit, Number(range?.start))),
      end: Math.max(0, Math.min(limit, Number(range?.end)))
    }))
    .filter(
      (range) =>
        Number.isFinite(range.start) &&
        Number.isFinite(range.end) &&
        range.end > range.start
    )
    .sort((left, right) => left.start - right.start || left.end - right.end)
    .reduce((merged, range) => {
      const previous = merged.at(-1);
      if (previous && range.start <= previous.end) {
        previous.end = Math.max(previous.end, range.end);
      } else {
        merged.push({ ...range });
      }
      return merged;
    }, []);
}

function selectionOffsetsWithin(element, text) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }
  const range = selection.getRangeAt(0);
  if (!element.contains(range.commonAncestorContainer)) return null;

  const prefix = document.createRange();
  prefix.selectNodeContents(element);
  prefix.setEnd(range.startContainer, range.startOffset);
  let start = prefix.toString().length;
  let end = start + range.toString().length;

  while (start < end && /\s/.test(text[start])) start += 1;
  while (end > start && /\s/.test(text[end - 1])) end -= 1;
  if (end <= start) return null;
  return { start, end };
}

function toggleRange(ranges, selected, textLength) {
  const current = normalizeRanges(ranges, textLength);
  const overlaps = current.some(
    (range) => selected.start < range.end && selected.end > range.start
  );
  if (!overlaps) {
    return normalizeRanges([...current, selected], textLength);
  }

  return normalizeRanges(
    current.flatMap((range) => {
      if (selected.end <= range.start || selected.start >= range.end) {
        return [range];
      }
      const remaining = [];
      if (selected.start > range.start) {
        remaining.push({ start: range.start, end: selected.start });
      }
      if (selected.end < range.end) {
        remaining.push({ start: selected.end, end: range.end });
      }
      return remaining;
    }),
    textLength
  );
}

export default function MeaningHighlighter({
  text,
  ranges,
  legacyHighlighted = false,
  active = false,
  className = "",
  onChange
}) {
  const value = String(text || "");
  const savedRanges = normalizeRanges(ranges, value.length);
  const visibleRanges =
    savedRanges.length || !legacyHighlighted || !value.length
      ? savedRanges
      : [{ start: 0, end: value.length }];

  const handleMouseUp = (event) => {
    if (!active) return;
    const selected = selectionOffsetsWithin(event.currentTarget, value);
    if (!selected) return;
    const next = toggleRange(visibleRanges, selected, value.length);
    onChange?.(next);
    window.getSelection()?.removeAllRanges();
  };

  const pieces = [];
  let cursor = 0;
  visibleRanges.forEach((range, index) => {
    if (range.start > cursor) {
      pieces.push(value.slice(cursor, range.start));
    }
    pieces.push(
      <mark className="meaning-highlight-stroke" key={`${range.start}-${range.end}-${index}`}>
        {value.slice(range.start, range.end)}
      </mark>
    );
    cursor = range.end;
  });
  if (cursor < value.length) pieces.push(value.slice(cursor));

  return (
    <span
      className={`${className} ${active ? "is-editable" : ""}`.trim()}
      onMouseUp={handleMouseUp}
      title={active ? "Drag over meaning text to highlight or erase" : undefined}
    >
      {pieces}
    </span>
  );
}
