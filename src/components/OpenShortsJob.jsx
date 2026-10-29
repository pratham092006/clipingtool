import React, { useEffect, useState } from "react";
import { api } from "../client.js";
import { Download, RefreshCw } from "lucide-react";
const endpoint = "/api/media/openshorts";
export default function OpenShortsJob({ user, link, rights, busy }) {
  const [enabled, setEnabled] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [job, setJob] = useState(null),
    [token, setToken] = useState(null);
  const storageKey = user?.id ? `clipforge-openshorts-${user.id}` : null;
  useEffect(() => {
    let alive = true;
    setEnabled(false);
    setJob(null);
    setToken(storageKey ? sessionStorage.getItem(storageKey) : null);
    if (user)
      api(endpoint)
        .then((r) => {
          if (alive) setEnabled(r.available);
        })
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user?.id]);
  useEffect(() => {
    if (!token || !enabled) return;
    let active = true;
    let timer;
    const poll = async () => {
      try {
        const result = await api(
          endpoint + "?action=status&token=" + encodeURIComponent(token),
        );
        if (!active) return;
        setJob(result);
        if (["queued", "processing"].includes(result.status))
          timer = setTimeout(poll, 6000);
      } catch (e) {
        if (active) setError(e.message);
      }
    };
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, enabled]);
  if (!user || !enabled) return null;
  async function start() {
    if (!rights) {
      setError("Confirm permission to use this video first.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const result = await api(endpoint + "?action=start", {
        method: "POST",
        body: JSON.stringify({ url: link, rights: true }),
      });
      sessionStorage.setItem(storageKey, result.token);
      setJob({ status: "queued", clips: [] });
      setToken(result.token);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className="openshorts-box">
      <strong>YouTube link test</strong>
      <p>
        OpenShorts will process this link on its hosted service and return
        finished clips. Its free plan may have limits and watermarks. Use only
        videos you have permission to use.
      </p>
      {error && (
        <p className="openshorts-error" role="alert">
          {error}
        </p>
      )}
      <button
        className="secondary"
        disabled={
          loading || !!busy || ["queued", "processing"].includes(job?.status)
        }
        onClick={start}
      >
        <RefreshCw size={14} />{" "}
        {loading ? "Starting…" : "Create clips from YouTube"}
      </button>
      {job && (
        <div className="openshorts-results">
          <p>
            {job.status === "completed"
              ? "Clips ready"
              : job.status === "failed"
                ? "The processing job failed. Try another video."
                : job.status === "queued"
                  ? "Your job is queued. Keep this tab open."
                  : "Processing your video…"}
          </p>
          {job.partial && (
            <p>
              Only part of the source was processed due to the provider’s limit.
            </p>
          )}
          {job.clips?.map((clip, i) => (
            <div key={i}>
              <span>{clip.title}</span>
              {clip.download ? (
                <a href={clip.download} target="_blank" rel="noreferrer">
                  <Download size={14} />
                  Download
                </a>
              ) : (
                <small>Download unavailable</small>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
