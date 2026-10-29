// Relative loudness can help surface reactions, but cannot identify highlights.
export function rankByAudioEnergy(clips, samples, sampleRate) {
  if (
    !clips.length ||
    !samples.length ||
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0
  )
    return clips;
  const windowSize = Math.max(1, Math.floor(sampleRate));
  const energies = [];
  for (let start = 0; start < samples.length; start += windowSize) {
    let sum = 0;
    const end = Math.min(samples.length, start + windowSize);
    for (let i = start; i < end; i++) sum += samples[i] * samples[i];
    energies.push(Math.sqrt(sum / (end - start)));
  }
  const baseline = [...energies].sort((a, b) => a - b)[
    Math.floor(energies.length / 2)
  ];
  if (!Number.isFinite(baseline) || baseline < 0.005) return clips;
  return clips
    .map((clip, index) => {
      const section = energies.slice(
        Math.max(0, Math.floor(clip.start)),
        Math.min(energies.length, Math.ceil(clip.end)),
      );
      const active = section.filter(
        (energy) => energy > baseline * 1.8 && energy > 0.02,
      ).length;
      return {
        clip,
        index,
        reaction: section.length > 0 && active / section.length >= 0.15,
      };
    })
    .sort(
      (a, b) => Number(b.reaction) - Number(a.reaction) || a.index - b.index,
    )
    .map(({ clip, reaction }) =>
      reaction
        ? {
            ...clip,
            reason: `${clip.reason} Contains louder audio; review for a reaction.`,
          }
        : clip,
    );
}

export async function rankProjectClipsByAudio(clips, audio) {
  const context = new AudioContext({ sampleRate: 16000 });
  try {
    const decoded = await context.decodeAudioData(await audio.arrayBuffer());
    return rankByAudioEnergy(
      clips,
      decoded.getChannelData(0),
      decoded.sampleRate,
    );
  } finally {
    await context.close();
  }
}
