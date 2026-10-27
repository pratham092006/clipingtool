import bundledFfmpeg from "ffmpeg-static";
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { createAss } from "./clips.js";
export const ffmpeg = process.env.FFMPEG_PATH || bundledFfmpeg;
export function runFfmpeg(args, cwd, timeout = 180000) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, ["-hide_banner", "-nostdin", ...args], {
      cwd,
      windowsHide: true,
    });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Video processing timed out. Try a shorter source."));
    }, timeout);
    child.stderr.on("data", (b) => {
      stderr = (stderr + b.toString()).slice(-12000);
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      code === 0
        ? resolve(stderr)
        : reject(
            new Error(
              `FFmpeg could not process this video. ${stderr.slice(-800)}`,
            ),
          );
    });
  });
}
export async function prepareMedia(dir) {
  const log = await runFfmpeg(
    [
      "-y",
      "-i",
      "source",
      "-map",
      "0:v:0",
      "-frames:v",
      "1",
      "-vf",
      "scale=640:-2",
      "thumbnail.jpg",
    ],
    dir,
  );
  const time = log.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const dimensions = log.match(/Video: [^\n]*?\b(\d{2,5})x(\d{2,5})\b/);
  if (!time || !dimensions)
    throw new Error(
      "Could not read the duration or dimensions. Upload an MP4 or MOV recording.",
    );
  const duration =
    Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]);
  if (duration > 3600 || duration < 1)
    throw new Error("Please upload a video between 1 second and 60 minutes.");
  await runFfmpeg(
    [
      "-y",
      "-i",
      "source",
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "pcm_s16le",
      "audio.wav",
    ],
    dir,
    600000,
  );
  return {
    duration,
    width: Number(dimensions[1]),
    height: Number(dimensions[2]),
  };
}
export async function renderMedia(dir, id, project, options) {
  const {
    start,
    end,
    style = "clean",
    format = "vertical",
    focus = 50,
    captions = true,
  } = options;
  const [w, h] =
    format === "square"
      ? [1080, 1080]
      : format === "landscape"
        ? [1920, 1080]
        : [1080, 1920];
  const filter = `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}:(iw-ow)*${focus / 100}:(ih-oh)/2,setsar=1`;
  if (captions)
    await writeFile(
      `${dir}/${id}.ass`,
      createAss(project.transcript, start, end, style, format),
      "utf8",
    );
  await runFfmpeg(
    [
      "-y",
      "-ss",
      String(start),
      "-i",
      "source",
      "-t",
      String(end - start),
      "-vf",
      filter + (captions ? `,ass=${id}.ass` : ""),
      "-c:v",
      "libx264",
      "-preset",
      "fast",
      "-crf",
      "20",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      `${id}.mp4`,
    ],
    dir,
    600000,
  );
}
