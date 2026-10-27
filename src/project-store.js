let connection;
export function openStore() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open("clipforge-studio", 1);
    request.onupgradeneeded = () => {
      for (const name of ["projects", "usage", "exports"])
        request.result.createObjectStore(name, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        new Error(
          "Browser storage is unavailable. Enable storage for this website.",
        ),
      );
  });
  return connection;
}
export async function readRecord(store, id) {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const r = db.transaction(store).objectStore(store).get(id);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export async function allRecords(store) {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export async function writeRecord(store, record) {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () =>
      reject(
        new Error(
          "Not enough browser storage. Download your clips and remove older projects.",
        ),
      );
  });
}
export async function ownedProject(owner, id) {
  const p = await readRecord("projects", id);
  if (!p || p.owner !== owner)
    throw new Error("Project not found in this browser.");
  return p;
}
export async function usageFor(
  owner,
  period = new Date().toISOString().slice(0, 7),
) {
  return (await allRecords("usage"))
    .filter((u) => u.owner === owner && u.period === period)
    .reduce((sum, u) => sum + u.minutes, 0);
}
export async function saveTranscriptAndUsage(project, segments, clips, limit) {
  const db = await openStore();
  const period = new Date().toISOString().slice(0, 7);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["projects", "usage"], "readwrite");
    let problem;
    const usage = tx.objectStore("usage");
    const req = usage.getAll();
    req.onsuccess = () => {
      const all = req.result,
        charged = all.some((u) => u.id === project.id);
      const total = all
        .filter((u) => u.owner === project.owner && u.period === period)
        .reduce((sum, u) => sum + u.minutes, 0);
      if (!charged && total + project.duration / 60 > limit) {
        problem = new Error(
          "This video exceeds the processing minutes available in this browser.",
        );
        tx.abort();
        return;
      }
      if (!charged)
        usage.put({
          id: project.id,
          owner: project.owner,
          period,
          minutes: project.duration / 60,
        });
      project = { ...project, transcript: segments, clips, status: "ready" };
      tx.objectStore("projects").put(project);
    };
    tx.oncomplete = () => resolve(project);
    tx.onabort = () =>
      reject(
        problem || tx.error || new Error("The transcript could not be saved."),
      );
    tx.onerror = () => {};
  });
}
export async function deleteProject(owner, id) {
  await ownedProject(owner, id);
  const db = await openStore();
  const exports = (await allRecords("exports")).filter(
    (e) => e.projectId === id && e.owner === owner,
  );
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["projects", "exports"], "readwrite");
    tx.objectStore("projects").delete(id);
    for (const e of exports) tx.objectStore("exports").delete(e.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
