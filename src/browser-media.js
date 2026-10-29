import { createAss } from "../shared/clips.js";
import { trackExpression } from "./face-track.js";
export const MAX_BYTES = 100 * 1024 * 1024;
export const MAX_DURATION = 15 * 60;
export async function inspectVideo(file) {
  if (file.size > MAX_BYTES || !/\.(mp4|mov)$/i.test(file.name))
    throw new Error(
      "Choose an MP4 or MOV up to 100 MB for browser processing.",
    );
  const url = URL.createObjectURL(file),
    video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  try {
    const meta = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Error(
              "The browser could not read this video. Try an H.264 MP4 recording.",
            ),
          ),
        20000,
      );
      video.onloadeddata = () => {
        clearTimeout(timer);
        resolve({
          duration: video.duration,
          width: video.videoWidth,
          height: video.videoHeight,
        });
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(
          new Error(
            "This video cannot be decoded by your browser. Try H.264 MP4.",
          ),
        );
      };
      video.src = url;
    });
    if (
      !Number.isFinite(meta.duration) ||
      meta.duration < 1 ||
      meta.duration > MAX_DURATION
    )
      throw new Error(
        "Use a recording between 1 second and 15 minutes for browser processing.",
      );
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = Math.max(1, Math.round((480 * meta.height) / meta.width));
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    const thumbnail = await new Promise((r) =>
      canvas.toBlob(r, "image/jpeg", 0.8),
    );
    return { ...meta, thumbnail };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
export function encodeWav(samples, rate = 16000) {
  const buffer = new ArrayBuffer(44 + samples.length * 2),
    view = new DataView(buffer),
    text = (offset, s) => {
      for (let i = 0; i < s.length; i++)
        view.setUint8(offset + i, s.charCodeAt(i));
    };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) =>
    view.setInt16(
      44 + i * 2,
      Math.round(Math.max(-1, Math.min(1, s)) * (s < 0 ? 32768 : 32767)),
      true,
    ),
  );
  return new Blob([buffer], { type: "audio/wav" });
}
export async function extractAudio(file) {
  const context = new AudioContext({ sampleRate: 16000 });
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    if (decoded.sampleRate !== 16000)
      throw new Error("Unsupported audio rate.");
    const mono = new Float32Array(decoded.length);
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      const channel = decoded.getChannelData(c);
      for (let i = 0; i < mono.length; i++)
        mono[i] += channel[i] / decoded.numberOfChannels;
    }
    return encodeWav(mono);
  } catch {
    throw new Error(
      "The browser could not extract the audio. Try an MP4 recording with AAC audio.",
    );
  } finally {
    await context.close();
  }
}
let rendering = false;
export function videoFramingFilter(width, height, framing, focusExpression) {
  if (framing === "fit")
    return `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`;
  return `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}:'(iw-ow)*(${focusExpression})':(ih-oh)/2,setsar=1`;
}
export function validateBrowserClipOptions(project, options) {
  if (
    !Number.isFinite(options.start) ||
    !Number.isFinite(options.end) ||
    options.start < 0 ||
    options.end > project.duration ||
    options.end <= options.start ||
    options.end - options.start > 90
  )
    throw new Error(
      "Choose a clip between 1 and 90 seconds for browser exports.",
    );
  if (
    !["vertical", "square", "landscape"].includes(options.format) ||
    (options.framing !== undefined &&
      !["crop", "fit"].includes(options.framing)) ||
    !["clean", "bold", "wordpop", "highlight"].includes(options.style) ||
    !Number.isFinite(options.focus) ||
    options.focus < 0 ||
    options.focus > 100
  )
    throw new Error("Invalid export settings.");
}
export async function renderBrowserClip(project, options) {
  if (rendering) throw new Error("An export is already running in this tab.");
  validateBrowserClipOptions(project, options);
  rendering = true;
  let ffmpeg;
  try {
    const [{ FFmpeg }, { default: coreURL }, { default: wasmURL }] =
      await Promise.all([
        import("@ffmpeg/ffmpeg"),
        import("@ffmpeg/core?url"),
        import("@ffmpeg/core/wasm?url"),
      ]);
    ffmpeg = new FFmpeg();
    let loadTimer;
    try {
      await Promise.race([
        ffmpeg.load({ coreURL, wasmURL }),
        new Promise((_, reject) => {
          loadTimer = setTimeout(
            () =>
              reject(
                new Error(
                  "The video engine could not load. Check your connection and try again.",
                ),
              ),
            120000,
          );
        }),
      ]);
    } finally {
      clearTimeout(loadTimer);
    }
    await ffmpeg.writeFile(
      "source.mp4",
      new Uint8Array(await project.source.arrayBuffer()),
    );
    const [w, h] =
      options.format === "square"
        ? [1080, 1080]
        : options.format === "landscape"
          ? [1920, 1080]
          : [1080, 1920];
    const focusExpression = options.track?.length
      ? trackExpression(options.track)
      : String(options.focus / 100);
    let filter = videoFramingFilter(w, h, options.framing, focusExpression);
    if (options.captions) {
      const fontResponse = await fetch("/fonts/NotoSans.ttf");
      if (!fontResponse.ok)
        throw new Error("Caption font could not be loaded.");
      await ffmpeg.createDir("/fonts");
      await ffmpeg.writeFile(
        "/fonts/NotoSans.ttf",
        new Uint8Array(await fontResponse.arrayBuffer()),
      );
      const devanagari = project.transcript.some((s) =>
        /[\u0900-\u097f]/.test(s.text),
      );
      if (devanagari) {
        const response = await fetch("/fonts/NotoSansDevanagari.ttf");
        if (!response.ok)
          throw new Error("Hindi caption font could not be loaded.");
        await ffmpeg.writeFile(
          "/fonts/NotoSansDevanagari.ttf",
          new Uint8Array(await response.arrayBuffer()),
        );
      }
      await ffmpeg.writeFile(
        "captions.ass",
        new TextEncoder().encode(
          createAss(
            project.transcript,
            options.start,
            options.end,
            options.style,
            options.format,
            devanagari,
          ).replace(",Arial,", ",Noto Sans,"),
        ),
      );
      filter += ",ass=captions.ass:fontsdir=/fonts";
    }
    const result = await ffmpeg.exec(
      [
        "-ss",
        String(options.start),
        "-i",
        "source.mp4",
        "-t",
        String(options.end - options.start),
        "-vf",
        filter,
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "21",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "clip.mp4",
      ],
      600000,
    );
    if (result !== 0)
      throw new Error(
        "The browser could not render this clip. Try a shorter selection or export without captions.",
      );
    const bytes = await ffmpeg.readFile("clip.mp4");
    return new Blob([bytes], { type: "video/mp4" });
  } finally {
    ffmpeg?.terminate();
    rendering = false;
  }
}
