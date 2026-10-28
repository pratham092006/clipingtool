export function findTranscriptMoments(segments, duration, query, target = 45) {
  const term = String(query || "")
    .trim()
    .toLocaleLowerCase();
  if (!term || !Number.isFinite(duration) || duration <= 0) return [];
  const length = Math.min(90, Math.max(1, Number(target) || 45), duration);
  const found = [];
  for (const segment of segments) {
    if (!segment.text.toLocaleLowerCase().includes(term)) continue;
    const start = Math.max(
      0,
      Math.min(duration - length, segment.start - Math.min(5, length / 4)),
    );
    const end = Math.min(duration, start + length);
    found.push({
      id: `search-${found.length}-${segment.start}`,
      start,
      end,
      title: segment.text.slice(0, 100),
      reason: `Match at ${Math.floor(segment.start / 60)}:${String(Math.floor(segment.start % 60)).padStart(2, "0")}`,
      matchTime: segment.start,
    });
    if (found.length === 50) break;
  }
  return found;
}
