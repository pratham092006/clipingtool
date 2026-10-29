import {
  allRecords,
  readRecord,
  writeRecord,
  ownedProject,
  usageFor,
  saveTranscriptAndUsage,
  deleteProject,
} from "./project-store.js";
import {
  inspectVideo,
  extractAudio,
  renderBrowserClip,
  validateBrowserClipOptions,
} from "./browser-media.js";
import { validateSegments, suggestClips, toSrt } from "../shared/clips.js";
import { rankProjectClipsByAudio } from "./audio-highlights.js";
const urls = new Map();
const activeJobs = new Set();
async function recoverInterruptedExport(job) {
  if (job.blob instanceof Blob && job.blob.size > 0) {
    job.status = "ready";
    job.cloud = { state: "failed", error: "Cloud backup was interrupted." };
    delete job.error;
  } else {
    job.status = "failed";
    job.error = "This export was interrupted. Please try again.";
  }
  await writeRecord("exports", job);
}
async function safeBackup(file, metadata) {
  try {
    const { backupIfConnected } = await import("./cloudinary-storage.js");
    return await backupIfConnected(file, metadata);
  } catch {
    return { state: "failed", error: "Cloud backup could not be started." };
  }
}
function asset(project, name, blob) {
  const key = project.id + ":" + name;
  if (!urls.has(key)) urls.set(key, URL.createObjectURL(blob));
  return urls.get(key);
}
function serialize(p, jobs = []) {
  const { source, audio, thumbnail, owner, ...result } = p;
  return {
    ...result,
    hasAudio: audio instanceof Blob && audio.size > 0,
    exports: jobs
      .filter((e) => e.projectId === p.id && e.owner === p.owner)
      .map(({ id, status, created, error, cloud }) => ({
        id,
        status,
        created,
        error,
        cloud,
      })),
    assets: {
      video: asset(p, "video", source),
      audio:
        audio instanceof Blob && audio.size > 0
          ? asset(p, "audio", audio)
          : null,
      thumbnail: asset(p, "thumbnail", thumbnail),
    },
  };
}
export async function localUsage(owner) {
  return usageFor(owner);
}
export async function browserResponse(route, options, user) {
  const url = new URL(route, "https://local.invalid"),
    parts = url.pathname.split("/").filter(Boolean),
    method = options.method || "GET";
  const json = (data, status = 200) => Response.json(data, { status });
  if (!user?.id) return json({ error: "Please sign in to continue." }, 401);
  const owner = user.id,
    limit = user.active ? 150 : 30;
  try {
    if (parts.length === 2 && method === "GET") {
      const jobs = await allRecords("exports");
      for (const job of jobs) {
        if (
          job.owner === owner &&
          job.status === "rendering" &&
          !activeJobs.has(job.id)
        ) {
          await recoverInterruptedExport(job);
        }
      }
      return json(
        (await allRecords("projects"))
          .filter((p) => p.owner === owner)
          .sort((a, b) => b.created - a.created)
          .map((p) => serialize(p, jobs)),
      );
    }
    if (parts.length === 2 && method === "POST") {
      const form = options.body,
        file = form.get("video");
      if (form.get("rights") !== "true")
        throw new Error("Confirm your permission to use this recording.");
      if (!file) throw new Error("Choose a video.");
      const meta = await inspectVideo(file);
      if ((await usageFor(owner)) + meta.duration / 60 > limit)
        throw new Error(
          "This recording exceeds your remaining processing minutes in this browser.",
        );
      const library = (await allRecords("projects")).filter(
        (p) => p.owner === owner,
      );
      if (library.length >= 10)
        throw new Error(
          "This browser holds 10 projects. Download your clips and delete an older project.",
        );
      let audio = null;
      try {
        audio = await extractAudio(file);
      } catch {
        // The browser can still edit the video when audio is missing or unsupported.
      }
      const p = {
        id: crypto.randomUUID(),
        owner,
        name: file.name.replace(/\.[^.]+$/, ""),
        ...meta,
        source: file,
        audio,
        created: Date.now(),
        status: "uploaded",
        transcript: [],
        clips: [],
      };
      await writeRecord("projects", p);
      p.cloud = await safeBackup(file, {
        projectId: p.id,
        kind: "source",
      });
      await writeRecord("projects", p);
      return json(serialize(p), 201);
    }
    const p = await ownedProject(owner, parts[2]);
    if (parts.length === 3 && method === "DELETE") {
      await deleteProject(owner, p.id);
      for (const key of [...urls.keys()].filter((k) =>
        k.startsWith(p.id + ":"),
      )) {
        URL.revokeObjectURL(urls.get(key));
        urls.delete(key);
      }
      return json({ ok: true });
    }
    if (parts[3] === "audio" && !(p.audio instanceof Blob && p.audio.size > 0))
      return json(
        {
          error:
            "No readable audio was found. Create a manual clip or import captions.",
        },
        400,
      );
    if (parts[3] === "audio")
      return new Response(p.audio, {
        headers: { "Content-Type": "audio/wav" },
      });
    if (parts[3] === "transcript" && method === "PUT") {
      const body = JSON.parse(options.body);
      const segments = validateSegments(body.segments, p.duration);
      const target = [25, 45, 75].includes(body.target) ? body.target : 45;
      let clips = suggestClips(segments, p.duration, target, 10);
      try {
        if (!p.audio) throw new Error("No audio available");
        clips = await rankProjectClipsByAudio(clips, p.audio);
      } catch {
        // Keep transcript-based suggestions if audio analysis is unavailable.
      }
      const saved = await saveTranscriptAndUsage(p, segments, clips, limit);
      return json(serialize(saved));
    }
    if (parts[3] === "subtitles")
      return new Response(
        toSrt(
          p.transcript,
          Number(url.searchParams.get("start") || 0),
          Number(url.searchParams.get("end") || p.duration),
        ),
        { headers: { "Content-Type": "text/plain" } },
      );
    if (parts[3] === "exports" && method === "POST") {
      const exportOptions = JSON.parse(options.body);
      validateBrowserClipOptions(p, exportOptions);
      if (!p.transcript.length && exportOptions.captions)
        throw new Error("Generate or import captions first.");
      if (
        (await allRecords("exports")).filter(
          (e) => e.projectId === p.id && e.owner === owner,
        ).length >= 10
      )
        throw new Error(
          "This project has 10 saved exports. Download your clips and remove the project to free browser storage.",
        );
      if (!p.transcript.length)
        await saveTranscriptAndUsage(p, p.transcript, p.clips, limit);
      const job = {
        id: crypto.randomUUID(),
        owner,
        projectId: p.id,
        status: "rendering",
        created: Date.now(),
      };
      await writeRecord("exports", job);
      activeJobs.add(job.id);
      renderBrowserClip(p, exportOptions)
        .then(async (blob) => {
          await writeRecord("exports", { ...job, blob, status: "rendering" });
          const cloud = await safeBackup(blob, {
            projectId: p.id,
            kind: "export",
            exportId: job.id,
          });
          return writeRecord("exports", {
            ...job,
            blob,
            cloud,
            status: "ready",
          });
        })
        .catch((e) =>
          writeRecord("exports", {
            ...job,
            status: "failed",
            error: e.message,
          }),
        )
        .finally(() => activeJobs.delete(job.id))
        .catch(() => {});
      return json({ id: job.id, status: "rendering" }, 202);
    }
    if (parts[3] === "exports") {
      const job = await readRecord("exports", parts[4]);
      if (!job || job.owner !== owner || job.projectId !== p.id)
        throw new Error("Export not found.");
      if (job.status === "rendering" && !activeJobs.has(job.id)) {
        await recoverInterruptedExport(job);
      }
      if (parts[5] === "download") {
        if (job.status !== "ready") throw new Error("The export is not ready.");
        return new Response(job.blob, {
          headers: { "Content-Type": "video/mp4" },
        });
      }
      return json({ id: job.id, status: job.status, error: job.error });
    }
    throw new Error("This action is unavailable.");
  } catch (e) {
    return json({ error: e.message }, 400);
  }
}
