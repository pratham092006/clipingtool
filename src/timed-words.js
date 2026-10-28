export function groupTimedWords(chunks, duration) {
  const groups = [];
  let pending = [];
  let previousStart = -1;
  const flush = () => {
    if (!pending.length) return;
    groups.push({
      start: pending[0].start,
      end: Math.max(...pending.map((w) => w.end)),
      text: pending.map((w) => w.text).join(" "),
      words: pending,
    });
    pending = [];
  };
  for (const chunk of chunks) {
    const text = String(chunk.text || "").trim();
    let start = chunk.timestamp?.[0],
      end = chunk.timestamp?.[1];
    if (!text || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    start = Math.max(0, Math.min(duration, start));
    end = Math.max(start, Math.min(duration, end));
    if (end <= start || start < previousStart) continue;
    previousStart = start;
    if (
      pending.length &&
      (start < pending.at(-1).start || start - pending.at(-1).end > 1.5)
    )
      flush();
    pending.push({ start, end, text });
    if (pending.length >= 7 || /[.!?]["']?$/.test(text)) flush();
  }
  flush();
  return groups;
}
