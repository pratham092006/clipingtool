import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import {
  writeRecord,
  ownedProject,
  usageFor,
  saveTranscriptAndUsage,
  deleteProject,
  readRecord,
} from "../src/project-store.js";
import { encodeWav } from "../src/browser-media.js";
import { browserResponse } from "../src/browser-projects.js";

test("browser projects enforce ownership, charge once, and preserve usage after deletion", async () => {
  const project = {
    id: "persistent-project",
    owner: "owner-a",
    duration: 60,
    source: new Blob(["video"]),
    transcript: [],
    clips: [],
  };
  await writeRecord("projects", project);
  await assert.rejects(() => ownedProject("owner-b", project.id), /not found/);
  const segments = [{ start: 0, end: 60, text: "A complete idea." }];
  await saveTranscriptAndUsage(project, segments, [], 30);
  await saveTranscriptAndUsage(project, segments, [], 30);
  assert.equal(await usageFor("owner-a"), 1);
  assert.equal((await ownedProject("owner-a", project.id)).status, "ready");
  await writeRecord("exports", {
    id: "output",
    owner: "owner-a",
    projectId: project.id,
    blob: new Blob(["mp4"]),
  });
  await deleteProject("owner-a", project.id);
  assert.equal(await readRecord("exports", "output"), undefined);
  assert.equal(await usageFor("owner-a"), 1);
});
test("usage and transcript are committed atomically when allowance is exceeded", async () => {
  const project = {
    id: "quota-project",
    owner: "quota-user",
    duration: 120,
    status: "uploaded",
  };
  await writeRecord("projects", project);
  await assert.rejects(
    () =>
      saveTranscriptAndUsage(
        project,
        [{ start: 0, end: 120, text: "A thought." }],
        [],
        1,
      ),
    /exceeds/,
  );
  assert.equal(await usageFor("quota-user"), 0);
  assert.equal(
    (await ownedProject("quota-user", project.id)).status,
    "uploaded",
  );
});
test("manual export rejects invalid ranges and captions without charging usage", async () => {
  const user = { id: "manual-owner", active: false };
  const project = {
    id: "manual-project",
    owner: user.id,
    duration: 60,
    source: new Blob(["video"]),
    audio: new Blob(["audio"]),
    thumbnail: new Blob(["thumbnail"]),
    transcript: [],
    clips: [],
  };
  await writeRecord("projects", project);
  const options = {
    start: 0,
    end: 10,
    format: "vertical",
    framing: "fit",
    style: "clean",
    focus: 50,
    captions: true,
  };
  const call = (body) =>
    browserResponse(
      `/api/projects/${project.id}/exports`,
      { method: "POST", body: JSON.stringify(body) },
      user,
    );
  const needsTranscript = await call(options);
  assert.equal(needsTranscript.status, 400);
  assert.match((await needsTranscript.json()).error, /captions first/);
  const invalid = await call({ ...options, captions: false, end: 91 });
  assert.equal(invalid.status, 400);
  assert.equal(await usageFor(user.id), 0);
});
test("a silent project reports missing audio without breaking its listing", async () => {
  const user = { id: "silent-owner", active: false };
  const project = {
    id: "silent-project",
    owner: user.id,
    created: 1,
    duration: 10,
    source: new Blob(["video"]),
    audio: null,
    thumbnail: new Blob(["thumbnail"]),
    transcript: [],
    clips: [],
  };
  await writeRecord("projects", project);
  const response = await browserResponse("/api/projects", {}, user);
  const projects = await response.json();
  assert.equal(projects[0].hasAudio, false);
  assert.equal(projects[0].assets.audio, null);
  const audio = await browserResponse(
    `/api/projects/${project.id}/audio`,
    {},
    user,
  );
  assert.equal(audio.status, 400);
  assert.match((await audio.json()).error, /No readable audio/);
});
test("browser audio encoder creates bounded mono PCM WAV samples", async () => {
  const data = new DataView(
    await encodeWav(new Float32Array([-2, 0, 2])).arrayBuffer(),
  );
  assert.equal(data.byteLength, 50);
  assert.equal(data.getUint32(24, true), 16000);
  assert.equal(data.getUint16(22, true), 1);
  assert.equal(data.getInt16(44, true), -32768);
  assert.equal(data.getInt16(48, true), 32767);
});
test("saved browser exports can be recovered and interrupted jobs stop hanging", async () => {
  const user = { id: "route-owner", active: false };
  const project = {
    id: "browser-routes",
    owner: user.id,
    created: 1,
    duration: 3,
    source: new Blob(["video"]),
    audio: new Blob(["wav"]),
    thumbnail: new Blob(["jpg"]),
    transcript: [],
    clips: [],
  };
  await writeRecord("projects", project);
  await writeRecord("exports", {
    id: "saved",
    owner: user.id,
    projectId: project.id,
    status: "ready",
    created: 2,
    blob: new Blob(["mp4"]),
  });
  await writeRecord("exports", {
    id: "interrupted",
    owner: user.id,
    projectId: project.id,
    status: "rendering",
    created: 3,
  });
  await writeRecord("exports", {
    id: "backup-interrupted",
    owner: user.id,
    projectId: project.id,
    status: "rendering",
    created: 4,
    blob: new Blob(["recovered video"]),
  });
  const listed = await (
    await browserResponse("/api/projects", {}, user)
  ).json();
  assert.equal(listed.length, 1);
  assert.equal(
    listed[0].exports.find((e) => e.id === "interrupted").status,
    "failed",
  );
  const recovered = listed[0].exports.find(
    (e) => e.id === "backup-interrupted",
  );
  assert.equal(recovered.status, "ready");
  assert.equal(recovered.cloud.state, "failed");
  const recoveredDownload = await browserResponse(
    `/api/projects/${project.id}/exports/backup-interrupted/download`,
    {},
    user,
  );
  assert.equal(await recoveredDownload.text(), "recovered video");
  const download = await browserResponse(
    `/api/projects/${project.id}/exports/saved/download`,
    {},
    user,
  );
  assert.equal(await download.text(), "mp4");
  const denied = await browserResponse(
    `/api/projects/${project.id}/exports/saved/download`,
    {},
    { id: "other-owner" },
  );
  assert.equal(denied.status, 400);
});
