export function parseSrt(text) {
  const blocks = text
    .replace(/^\uFEFF/, "")
    .replace(/\r/g, "")
    .trim()
    .split(/\n\s*\n/);
  const time = (value) => {
    const m = value.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})$/);
    if (!m) throw new Error("Invalid SRT timestamp.");
    return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
  };
  const segments = blocks.map((block) => {
    const lines = block.split("\n"),
      i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) throw new Error("Choose a valid .srt subtitle file.");
    const [a, b] = lines[i].split("-->");
    return {
      start: time(a),
      end: time(b),
      text: lines
        .slice(i + 1)
        .join(" ")
        .replace(/<[^>]*>/g, "")
        .trim(),
    };
  });
  if (!segments.length) throw new Error("This subtitle file is empty.");
  return segments;
}
