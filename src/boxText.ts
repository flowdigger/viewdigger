export const MAX_LINES = 3;

function fit(s: string, max: number) {
  return s.length <= max ? s : s.slice(0, Math.max(1, max - 1)) + "…";
}

/** Names shown stacked in a group box: all when <= 3, else the first 3 with "..." on the third. */
export function boxLines(preview: string[], total: number, maxChars = Infinity): string[] {
  return preview.slice(0, MAX_LINES).map((name, i) => {
    const more = total > MAX_LINES && i === MAX_LINES - 1;
    return fit(name, more ? maxChars - 3 : maxChars) + (more ? "..." : "");
  });
}
