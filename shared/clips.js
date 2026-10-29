export function timedCaptionWords(segment) {
  if (
    !Array.isArray(segment.words) ||
    !segment.words.length ||
    segment.words.length > 100
  )
    return [];
  let previous = -Infinity;
  const words = [];
  for (const word of segment.words) {
    const start = Number(word.start),
      end = Number(word.end),
      text = String(word.text || "").trim();
    if (
      !text ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < previous ||
      start < segment.start ||
      end > segment.end ||
      end <= start
    )
      return [];
    previous = start;
    words.push({ start, end, text });
  }
  return words
    .map((w) => w.text)
    .join(" ")
    .replace(/\s+/g, " ") === segment.text.trim().replace(/\s+/g, " ")
    ? words
    : [];
}
export function validateSegments(segments, duration) {
  if (
    !Array.isArray(segments) ||
    segments.length === 0 ||
    segments.length > 20000
  )
    throw new Error("A timestamped transcript is required.");
  let previous = 0;
  return segments.map((s) => {
    const start = Number(s.start),
      end = Number(s.end),
      text = String(s.text ?? "").trim();
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < previous ||
      end <= start ||
      end > duration + 1 ||
      text.length > 2000 ||
      !text
    )
      throw new Error("The transcript contains invalid timestamps or text.");
    previous = start;
    const segment = { start, end: Math.min(end, duration), text };
    const words = timedCaptionWords({ ...segment, words: s.words });
    return words.length ? { ...segment, words } : segment;
  });
}

// Transparent, deterministic selection on AI-generated speech. Not a virality prediction.
export function suggestClips(segments, duration, target = 45, count = 5) {
  const candidates = [];
  for (let i = 0; i < segments.length; i++) {
    const start = segments[i].start;
    const selected = [];
    let longestGap = 0;
    let best;
    for (let j = i; j < Math.min(segments.length, i + 300); j++) {
      if (segments[j].end - start > target + 15) break;
      if (j > i)
        longestGap = Math.max(
          longestGap,
          segments[j].start - segments[j - 1].end,
        );
      selected.push(segments[j]);
      const length = segments[j].end - start;
      if (length < Math.min(15, duration * 0.8)) continue;
      const text = selected
        .map((s) => s.text)
        .join(" ")
        .trim();
      const hook =
        /\b(why|how|secret|mistake|imagine|never|best|learn|because|actually|first|important)\b/i.test(
          selected[0].text,
        );
      const complete = /[.!?]["']?$/.test(segments[j].text);
      const startsAtBoundary =
        i === 0 ||
        /[.!?]["']?$/.test(segments[i - 1].text) ||
        start - segments[i - 1].end >= 0.8;
      const endsAtBoundary =
        complete ||
        j === segments.length - 1 ||
        segments[j + 1].start - segments[j].end >= 0.8;
      const danglingStart = /^(and|but|so|because|then|also|or)\b/i.test(
        selected[0].text,
      );
      const score =
        50 +
        (hook ? 6 : 0) +
        (startsAtBoundary ? 14 : 0) +
        (endsAtBoundary ? 12 : 0) -
        (danglingStart && !startsAtBoundary ? 8 : 0) -
        Math.min(15, Math.max(0, longestGap - 2) * 2) -
        Math.abs(length - target) * 0.45 +
        Math.min(text.split(/\s+/).length / 20, 5);
      if (!best || score > best.score)
        best = {
          start,
          end: segments[j].end,
          text,
          score,
          reason:
            startsAtBoundary && endsAtBoundary
              ? "Starts and ends near a pause or sentence boundary."
              : "A passage to review and refine; adjust its timing as needed.",
        };
    }
    if (best) candidates.push(best);
  }
  candidates.sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const c of candidates) {
    if (
      chosen.some(
        (p) =>
          Math.max(0, Math.min(p.end, c.end) - Math.max(p.start, c.start)) >
          Math.min(p.end - p.start, c.end - c.start) * 0.25,
      )
    )
      continue;
    chosen.push(c);
    if (chosen.length >= count) break;
  }
  if (!chosen.length && segments.length)
    chosen.push({
      start: segments[0].start,
      end: Math.min(duration, segments.at(-1).end, segments[0].start + 90),
      text: segments.map((s) => s.text).join(" "),
      score: 40,
      reason:
        duration <= 90
          ? "Short source: review the full passage."
          : "Sparse transcript: review this passage and adjust the timing.",
    });
  return chosen.map((c, i) => ({
    ...c,
    id: `clip-${i + 1}`,
    title:
      c.text
        .split(/\s+/)
        .slice(0, 9)
        .join(" ")
        .replace(/[,:;]$/, "") + (c.text.split(/\s+/).length > 9 ? "…" : ""),
    score: Math.min(99, Math.round(c.score)),
  }));
}

export function assTime(seconds) {
  const cs = Math.round(Math.max(0, seconds) * 100);
  return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, "0")}:${String(Math.floor(cs / 100) % 60).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}
export function safeCaption(text) {
  return String(text)
    .replace(/[\\{}]/g, "")
    .replace(/\r?\n/g, "\\N");
}
export function captionHighlightWords(segment) {
  const aligned = timedCaptionWords(segment);
  if (aligned.length) return aligned;
  const words = segment.text.trim().split(/\s+/).filter(Boolean);
  return words.map((text, i) => ({
    text,
    start: segment.start + ((segment.end - segment.start) * i) / words.length,
    end:
      segment.start + ((segment.end - segment.start) * (i + 1)) / words.length,
  }));
}
export function createAss(
  segments,
  start,
  end,
  style = "clean",
  format = "vertical",
  devanagariFont = false,
) {
  const captionText = (text) => {
    const safe = safeCaption(text);
    return devanagariFont
      ? safe.replace(
          /[\u0900-\u097f]+/g,
          (run) => `{\\fnNoto Sans Devanagari}${run}{\\fnNoto Sans}`,
        )
      : safe;
  };
  const [w, h] =
    format === "square"
      ? [1080, 1080]
      : format === "landscape"
        ? [1920, 1080]
        : [1080, 1920];
  const size = ["bold", "wordpop", "highlight"].includes(style) ? 70 : 56;
  const color =
    style === "bold" || style === "wordpop" ? "&H0045F5D9" : "&H00FFFFFF";
  const header = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${w}\nPlayResY: ${h}\nWrapStyle: 0\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,${size},${color},&H00FFFFFF,&H00101018,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,2,85,85,${Math.round(h * 0.16)},1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  const events = [];
  for (const s of segments.filter((s) => s.end > start && s.start < end)) {
    if (style === "highlight") {
      const words = captionHighlightWords(s);
      for (let i = 0; i < words.length; i++) {
        const left = Math.max(start, words[i].start),
          right = Math.min(end, words[i].end);
        if (right <= left) continue;
        const group = words.slice(
          Math.floor(i / 3) * 3,
          Math.floor(i / 3) * 3 + 3,
        );
        const text = group
          .map((word, index) =>
            index === i % 3
              ? `{\\c&H00D9F5&}${captionText(word.text)}{\\c&HFFFFFF&}`
              : captionText(word.text),
          )
          .join(" ");
        events.push(
          `Dialogue: 0,${assTime(left - start)},${assTime(right - start)},Default,,0,0,0,,${text}`,
        );
      }
      continue;
    }
    const aligned = style === "wordpop" ? timedCaptionWords(s) : [];
    if (aligned.length) {
      for (const word of aligned) {
        const left = Math.max(start, word.start),
          right = Math.min(end, word.end);
        if (right > left)
          events.push(
            `Dialogue: 0,${assTime(left - start)},${assTime(right - start)},Default,,0,0,0,,${captionText(word.text)}`,
          );
      }
      continue;
    }
    const words = s.text.split(/\s+/),
      groups = [];
    const groupSize = style === "wordpop" ? 1 : 7;
    for (let i = 0; i < words.length; i += groupSize)
      groups.push(words.slice(i, i + groupSize).join(" "));
    groups.forEach((text, i) => {
      const left = Math.max(
        start,
        s.start + ((s.end - s.start) * i) / groups.length,
      );
      const right = Math.min(
        end,
        s.start + ((s.end - s.start) * (i + 1)) / groups.length,
      );
      if (right > left)
        events.push(
          `Dialogue: 0,${assTime(left - start)},${assTime(right - start)},Default,,0,0,0,,${captionText(text)}`,
        );
    });
  }
  return header + events.join("\n");
}
export function toSrt(segments, start = 0, end = Infinity) {
  const time = (n) => {
    const ms = Math.round(Math.max(0, n) * 1000);
    return `${String(Math.floor(ms / 3600000)).padStart(2, "0")}:${String(Math.floor(ms / 60000) % 60).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`;
  };
  return segments
    .filter((s) => s.end > start && s.start < end)
    .map(
      (s, i) =>
        `${i + 1}\n${time(Math.max(start, s.start) - start)} --> ${time(Math.min(end, s.end) - start)}\n${s.text}\n`,
    )
    .join("\n");
}
