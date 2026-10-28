import React, { useEffect, useState } from "react";
import { Cloud, Download, RefreshCw, Trash2, ShieldCheck } from "lucide-react";
import {
  cloudStatus,
  listCloudVideos,
  downloadCloudVideo,
  deleteCloudVideo,
} from "../cloudinary-storage.js";
export default function CloudLibrary({ user, busy }) {
  const [status, setStatus] = useState(null),
    [assets, setAssets] = useState([]),
    [cursor, setCursor] = useState(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  async function refresh(more = false) {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const info = await cloudStatus(true);
      setStatus(info);
      if (info.connected) {
        const list = await listCloudVideos(more ? cursor : undefined);
        setAssets((previous) =>
          more ? [...previous, ...list.assets] : list.assets,
        );
        setCursor(list.nextCursor);
      } else {
        setAssets([]);
        setCursor(null);
      }
    } catch (e) {
      setStatus(null);
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (!busy) refresh();
  }, [user?.id, busy]);
  if (!user) return null;
  return (
    <section className="cloud-library">
      <div className="section-title">
        <h2>
          <Cloud size={19} />
          Cloudinary library
        </h2>
        <button
          className="secondary"
          disabled={loading || !!busy}
          onClick={() => refresh()}
        >
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>
      <p>
        Private copies of original videos and finished clips. Editing projects
        stay in this browser.
      </p>
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {status && !status.connected && (
        <div className="cloud-empty">
          <Cloud size={23} />
          <span>
            Cloudinary is awaiting its account connection. Files can still be
            processed and downloaded locally.
          </span>
        </div>
      )}
      {status?.connected && (
        <>
          <div className="cloud-connected">
            <ShieldCheck size={15} />
            Cloud account reachable · backups require a successful upload
          </div>
          {!assets.length ? (
            <div className="cloud-empty">
              Your Cloudinary backups will appear here after uploading a video
              or exporting a clip.
            </div>
          ) : (
            <div className="cloud-asset-list">
              {assets.map((asset) => (
                <article key={asset.publicId}>
                  <Cloud size={18} />
                  <div>
                    <strong>{asset.name}</strong>
                    <small>
                      {asset.kind === "source"
                        ? "Original video"
                        : "Exported clip"}{" "}
                      · {(asset.bytes / 1024 ** 2).toFixed(1)} MB ·{" "}
                      {new Date(asset.created).toLocaleDateString()}
                    </small>
                  </div>
                  <button
                    className="secondary"
                    disabled={loading || !!busy}
                    onClick={async () => {
                      try {
                        await downloadCloudVideo(asset.publicId);
                      } catch (e) {
                        setError(e.message);
                      }
                    }}
                  >
                    <Download size={14} />
                    Download
                  </button>
                  <button
                    className="icon-button"
                    disabled={loading || !!busy}
                    aria-label={`Delete cloud copy of ${asset.name}`}
                    onClick={async () => {
                      if (
                        !confirm(
                          "Permanently delete this Cloudinary copy? Local browser files will remain.",
                        )
                      )
                        return;
                      setLoading(true);
                      try {
                        await deleteCloudVideo(asset.publicId);
                        await refresh();
                      } catch (e) {
                        setError(e.message);
                      } finally {
                        setLoading(false);
                      }
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </article>
              ))}
            </div>
          )}
          {cursor && (
            <button
              className="secondary"
              disabled={loading}
              onClick={() => refresh(true)}
            >
              Load more cloud files
            </button>
          )}
        </>
      )}
    </section>
  );
}
