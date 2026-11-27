export const DEFAULT_HIGHLIGHT_COLOR = "yellow";

export const HIGHLIGHT_COLORS = [
  { id: "yellow", label: "Yellow" },
  { id: "mint", label: "Mint" },
  { id: "blue", label: "Blue" },
  { id: "peach", label: "Peach" },
  { id: "lavender", label: "Lavender" }
];

export function normalizeHighlightColor(value) {
  return HIGHLIGHT_COLORS.some((color) => color.id === value)
    ? value
    : DEFAULT_HIGHLIGHT_COLOR;
}

export function nextHighlightColor(value) {
  const current = normalizeHighlightColor(value);
  const index = HIGHLIGHT_COLORS.findIndex((color) => color.id === current);
  return HIGHLIGHT_COLORS[(index + 1) % HIGHLIGHT_COLORS.length];
}
