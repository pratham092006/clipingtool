import React, { useEffect, useRef, useState } from "react";

import {
  Scissors,
  LayoutDashboard,
  FolderOpen,
  Palette,
  CreditCard,
  ArrowUpRight,
  Upload,
  Link as LinkIcon,
  Plus,
  ArrowRight,
  Play,
  Sparkles,
  Check,
  ChevronDown,
  ChevronRight,
  X,
  Download,
  LogOut,
  Clock,
  Film,
  Loader2,
  Trash2,
  Subtitles,
  RefreshCw,
  HelpCircle,
  Menu,
  ShieldCheck,
  MonitorPlay,
  Search,
  Volume2,
  Cloud,
} from "lucide-react";
import { parseSrt } from "./subtitles.js";
import { fetchVideoLink } from "./video-link.js";
import { findTranscriptMoments } from "./moment-search.js";
import { timedCaptionWords, captionHighlightWords } from "../shared/clips.js";
import { analyzeFaceTrack, trackFocusAt } from "./face-track.js";
import "./styles.css";
import AuthModal from "./components/AuthModal.jsx";
import CloudLibrary from "./components/CloudLibrary.jsx";
import {
  api,
  apiFetch,
  apiUrl,
  authHeaders,
  downloadFile,
  currentAccount,
  initializeIdentity,
  signOut,
  supabase,
  browserProcessing,
} from "./client.js";

const formatTime = (n) =>
  `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;
function App() {
  const [dirty, setDirty] = useState(false);
  const [view, setView] = useState("home"),
    [user, setUser] = useState(null),
    [projects, setProjects] = useState([]),
    [auth, setAuth] = useState(null),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(""),
    [sourceTab, setSourceTab] = useState("upload"),
    [link, setLink] = useState(""),
    [rights, setRights] = useState(false),
    [target, setTarget] = useState(45),
    [speechLanguage, setSpeechLanguage] = useState("en"),
    [style, setStyle] = useState("clean"),
    [mobile, setMobile] = useState(false),
    [selected, setSelected] = useState(null),
    [clip, setClip] = useState(null),
    [search, setSearch] = useState(""),
    [momentSearch, setMomentSearch] = useState(""),
    [exportJob, setExportJob] = useState(null),
    [format, setFormat] = useState("vertical"),
    [framing, setFraming] = useState("crop"),
    [focus, setFocus] = useState(50),
    [faceTrack, setFaceTrack] = useState(null),
    [captions, setCaptions] = useState(true),
    [playTime, setPlayTime] = useState(0);
  const input = useRef(null),
    srtInput = useRef(null),
    video = useRef(null),
    worker = useRef(null),
    poll = useRef(null),
    pendingUpload = useRef(null),
    uploadRequest = useRef(null);
  useEffect(() => {
    const progress = (event) => setBusy(event.detail);
    window.addEventListener("clipforge:storage-progress", progress);
    return () =>
      window.removeEventListener("clipforge:storage-progress", progress);
  }, []);
  useEffect(() => {
    let mounted = true;
    initializeIdentity()
      .then(({ user, recovery }) => {
        if (!mounted) return;
        setUser(user);
        if (user?.connectionError) setError(user.connectionError);
        if (recovery) setAuth("recovery");
      })
      .catch((e) => setError(e.message));
    const listener = supabase?.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") setUser(null);
    });
    return () => {
      mounted = false;
      listener?.data.subscription.unsubscribe();
      worker.current?.terminate();
      clearInterval(poll.current);
      uploadRequest.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (user) loadProjects();
    else setProjects([]);
  }, [user?.id]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6500);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    const state = new URLSearchParams(location.search).get("billing");
    if (state) {
      setNotice(
        state === "success"
          ? "Checkout completed. Your plan activates after payment confirmation; refresh your account in a moment."
          : "Checkout cancelled. No new subscription was created.",
      );
      history.replaceState(null, "", location.pathname);
    }
  }, []);
  async function loadProjects() {
    try {
      const result = await api("/api/projects");
      setProjects(result);
      return result;
    } catch (e) {
      setError(e.message);
    }
  }
  function navigate(next) {
    setView(next);
    setSelected(null);
    setMobile(false);
    setError("");
  }
  async function backupToCloud(project, exportId) {
    setBusy("Saving a private cloud copy…");
    setError("");
    try {
      const storage = await import("./cloudinary-storage.js");
      const store = await import("./project-store.js");
      if (!(await storage.cloudStatus(true)).connected)
        throw new Error(
          "Cloudinary is awaiting its account connection in Vercel.",
        );
      const record = exportId
        ? await store.readRecord("exports", exportId)
        : await store.ownedProject(user.id, project.id);
      if (
        !record ||
        record.owner !== user.id ||
        (exportId && record.projectId !== project.id)
      )
        throw new Error("This video is unavailable in your browser.");
      const saved = await storage.uploadCloudVideo(
        exportId ? record.blob : record.source,
        {
          projectId: project.id,
          kind: exportId ? "export" : "source",
          exportId,
        },
        (percent) => setBusy(`Saving a private cloud copy · ${percent}%`),
      );
      await store.writeRecord(exportId ? "exports" : "projects", {
        ...record,
        cloud: { ...saved, state: "stored" },
      });
      const items = await loadProjects();
      const updated = items?.find((p) => p.id === project.id);
      if (updated)
        setSelected((previous) =>
          previous?.id === project.id
            ? { ...previous, cloud: updated.cloud, exports: updated.exports }
            : previous,
        );
      setNotice("Private video backup saved to Cloudinary.");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  function requireUser() {
    if (user) return true;
    setAuth("register");
    return false;
  }
  function chooseFile() {
    if (busy) return;
    if (!requireUser()) return;
    if (!user.active && !user.canProcess) {
      navigate("billing");
      return;
    }
    input.current?.click();
  }
  async function uploadFile(file) {
    if (!file) return;
    if (!user) {
      pendingUpload.current = file;
      setAuth("register");
      return;
    }
    if (!rights) {
      pendingUpload.current = file;
      setNotice(
        "Confirm your permission to use this video, then click Create clips.",
      );
      return;
    }
    if (
      !/\.(mp4|mov)$/i.test(file.name) ||
      file.size > (browserProcessing ? 100 * 1024 ** 2 : 1024 ** 3)
    ) {
      setError(
        browserProcessing
          ? "Choose an MP4 or MOV up to 100 MB."
          : "Upload an MP4 or MOV video up to 1 GB.",
      );
      return;
    }
    setError("");
    setBusy(
      browserProcessing
        ? "Preparing your video in this browser…"
        : "Uploading your video…",
    );
    setExportJob(null);
    try {
      const body = new FormData();
      body.append("video", file);
      body.append("rights", "true");
      const headers = await authHeaders();
      const project = browserProcessing
        ? await api("/api/projects", { method: "POST", body })
        : await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            uploadRequest.current = xhr;
            xhr.open("POST", apiUrl("/api/projects"));
            for (const [key, value] of Object.entries(headers))
              xhr.setRequestHeader(key, value);
            xhr.upload.onprogress = (e) => {
              if (e.lengthComputable)
                setBusy(
                  e.loaded === e.total
                    ? "Preparing video and audio…"
                    : `Uploading video · ${Math.round((e.loaded / e.total) * 100)}%`,
                );
            };
            xhr.onload = () => {
              try {
                const data = JSON.parse(xhr.responseText);
                xhr.status < 300
                  ? resolve(data)
                  : reject(new Error(data.error));
              } catch {
                reject(new Error("Could not upload the video."));
              }
            };
            xhr.onerror = () =>
              reject(
                new Error(
                  "Upload interrupted. Check your connection and try again.",
                ),
              );
            xhr.send(body);
          });
      pendingUpload.current = null;
      setSelected(project);
      setView("editor");
      setClip(null);
      await loadProjects();
      if (browserProcessing && !project.hasAudio) {
        setNotice(
          "No readable audio found. Create a manual clip or import an SRT file.",
        );
      } else await transcribe(project);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
      if (input.current) input.current.value = "";
    }
  }
  async function importLink() {
    if (!requireUser()) return;
    if (!rights) {
      setError("Confirm your permission to use this video first.");
      return;
    }
    if (!user.active && !user.canProcess) {
      navigate("billing");
      return;
    }
    setError("");
    setBusy("Getting your video from the link…");
    try {
      const file = await fetchVideoLink(link, {
        onProgress: (percent) =>
          setBusy(`Getting your video from the link · ${percent}%`),
      });
      await uploadFile(file);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  async function transcribe(project) {
    if (browserProcessing && !project.hasAudio) {
      setError(
        "No readable audio found. Create a manual clip or import an SRT file.",
      );
      return;
    }
    setBusy("Preparing audio for the speech model…");
    setError("");
    try {
      const response = await apiFetch(`/api/projects/${project.id}/audio`);
      if (!response.ok) throw new Error("Could not load this recording.");
      const buffer = await response.arrayBuffer();
      const context = new AudioContext({ sampleRate: 16000 });
      let decoded;
      try {
        decoded = await context.decodeAudioData(buffer);
      } finally {
        await context.close();
      }
      const audio = decoded.getChannelData(0).slice();
      if (decoded.sampleRate !== 16000)
        throw new Error(
          "Your browser could not decode 16 kHz audio. Try Chrome or import an SRT transcript.",
        );
      worker.current?.terminate();
      worker.current = new Worker(
        new URL("./transcribe.worker.js", import.meta.url),
        { type: "module" },
      );
      const segments = await new Promise((resolve, reject) => {
        worker.current.onmessage = ({ data }) => {
          if (data.type === "progress") setBusy(data.message);
          if (data.type === "complete") resolve(data.segments);
          if (data.type === "error") reject(new Error(data.message));
        };
        worker.current.onerror = () =>
          reject(
            new Error(
              "The speech model could not start. Check your connection or import an SRT transcript.",
            ),
          );
        worker.current.postMessage(
          { audio, duration: project.duration, language: speechLanguage },
          [audio.buffer],
        );
      });
      await saveTranscript(project, segments);
      setNotice(
        "Your clips are ready. Review captions and framing before exporting.",
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
      worker.current?.terminate();
      worker.current = null;
    }
  }
  async function saveTranscript(project, segments) {
    const updated = await api(`/api/projects/${project.id}/transcript`, {
      method: "PUT",
      body: JSON.stringify({ segments, target }),
    });
    setSelected(updated);
    setClip(updated.clips[0] || null);
    setDirty(false);
    await loadProjects();
    setUser(await currentAccount());
    return updated;
  }
  function openProject(project) {
    setMomentSearch("");
    setSelected(project);
    setClip(project.clips[0] || null);
    setView("editor");
    setExportJob(null);
    setError("");
  }
  function startManualClip() {
    setClip({
      id: "manual",
      start: 0,
      end: Math.min(selected.duration, target, 90),
      title: "Manual clip",
    });
    if (!selected.transcript.length) setCaptions(false);
    setExportJob(null);
    setError("");
    if (video.current) {
      video.current.currentTime = 0;
      video.current.pause();
    }
  }
  async function removeProject(project) {
    if (
      !confirm(
        browserProcessing
          ? `Delete “${project.name}” from this browser? Cloudinary copies remain in your cloud library. Processing minutes are not refunded.`
          : `Delete “${project.name}” and all of its video files? Processing minutes already used are not refunded.`,
      )
    )
      return;
    try {
      await api(`/api/projects/${project.id}`, { method: "DELETE" });
      if (selected?.id === project.id) navigate("projects");
      await loadProjects();
    } catch (e) {
      setError(e.message);
    }
  }
  async function billing(action) {
    if (!requireUser()) return;
    setBusy("Opening billing…");
    setError("");
    try {
      const result = await api(`/api/billing/${action}`, {
        method: "POST",
        body: "{}",
      });
      location.assign(result.url);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  async function download(route, filename) {
    try {
      await downloadFile(route, filename);
    } catch (e) {
      setError(e.message);
    }
  }
  async function exportClip() {
    if (dirty) {
      setError(
        "Save your caption edits before exporting so the download matches your corrected transcript.",
      );
      return;
    }
    if (!clip || busy) return;
    setError("");
    setBusy("Preparing your export…");
    setExportJob(null);
    try {
      const job = await api(`/api/projects/${selected.id}/exports`, {
        method: "POST",
        body: JSON.stringify({
          start: +clip.start,
          end: +clip.end,
          format,
          ...(browserProcessing ? { framing } : {}),
          focus,
          ...(currentTrack ? { track: currentTrack.points } : {}),
          style,
          captions,
        }),
      });
      setExportJob(job);
      setBusy("Rendering your captioned video…");
      const projectId = selected.id;
      clearInterval(poll.current);
      poll.current = setInterval(async () => {
        try {
          const next = await api(
            `/api/projects/${projectId}/exports/${job.id}`,
          );
          setExportJob(next);
          if (next.status !== "rendering") {
            clearInterval(poll.current);
            setBusy("");
            if (next.status === "failed") setError(next.error);
            else {
              setNotice("Export ready. Download your finished MP4.");
              const items = await loadProjects();
              const fresh = items?.find((p) => p.id === projectId);
              if (fresh)
                setSelected((p) => (p ? { ...p, exports: fresh.exports } : p));
            }
          }
        } catch (e) {
          clearInterval(poll.current);
          setBusy("");
          setError(e.message);
        }
      }, 1800);
    } catch (e) {
      setBusy("");
      setError(e.message);
    }
  }
  const currentSegment = selected?.transcript?.find(
    (s) => s.start <= playTime && s.end > playTime,
  );
  const currentWords = currentSegment?.text.trim().split(/\s+/) || [];
  const currentTrack =
    faceTrack &&
    selected &&
    clip &&
    faceTrack.projectId === selected.id &&
    faceTrack.start === clip.start &&
    faceTrack.end === clip.end &&
    faceTrack.format === format
      ? faceTrack
      : null;
  async function trackFace() {
    if (!browserProcessing || !selected || !clip) return;
    setError("");
    setBusy("Loading face detector…");
    setFaceTrack(null);
    setExportJob(null);
    try {
      const { ownedProject } = await import("./project-store.js");
      const project = await ownedProject(user.id, selected.id);
      const points = await analyzeFaceTrack(
        project.source,
        { start: clip.start, end: clip.end, format },
        (percent) => setBusy(`Tracking face · ${percent}%`),
      );
      setFaceTrack({
        projectId: selected.id,
        start: clip.start,
        end: clip.end,
        format,
        points,
      });
      setNotice("Face tracking ready. Play the clip to review framing.");
    } catch (e) {
      setError(
        e.message || "Face tracking could not start. Use manual framing.",
      );
    } finally {
      setBusy("");
    }
  }
  const alignedWords = currentSegment ? timedCaptionWords(currentSegment) : [];
  const highlightWords =
    currentSegment && style === "highlight"
      ? captionHighlightWords(currentSegment)
      : [];
  const highlightIndex = highlightWords.findIndex(
    (word) => word.start <= playTime && word.end > playTime,
  );
  const currentCaption =
    style === "wordpop" && currentSegment
      ? alignedWords.length
        ? alignedWords.find(
            (word) => word.start <= playTime && word.end > playTime,
          )?.text || ""
        : currentWords[
            Math.min(
              currentWords.length - 1,
              Math.floor(
                ((playTime - currentSegment.start) /
                  (currentSegment.end - currentSegment.start)) *
                  currentWords.length,
              ),
            )
          ]
      : currentSegment?.text || "";
  const searchedMoments = selected
    ? findTranscriptMoments(
        selected.transcript,
        selected.duration,
        momentSearch,
        target,
      )
    : [];
  const nav = [
    ["home", LayoutDashboard, "Overview"],
    ["projects", FolderOpen, "My projects"],
    ["styles", Palette, "Caption styles"],
  ];
  const filtered = projects.filter((p) =>
    p.name.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <div className="app-shell">
      <input
        hidden
        ref={input}
        type="file"
        accept="video/mp4,video/quicktime,.mp4,.mov"
        onChange={(e) => uploadFile(e.target.files[0])}
      />
      <input
        hidden
        ref={srtInput}
        type="file"
        accept=".srt"
        onChange={async (e) => {
          const file = e.target.files[0];
          if (!file) return;
          setBusy("Importing subtitles…");
          try {
            await saveTranscript(selected, parseSrt(await file.text()));
            setNotice("Subtitles imported. Your clips are ready to review.");
          } catch (err) {
            setError(err.message);
          } finally {
            setBusy("");
            e.target.value = "";
          }
        }}
      />
      {mobile && (
        <div className="sidebar-backdrop" onClick={() => setMobile(false)} />
      )}
      <aside className={`sidebar ${mobile ? "open" : ""}`}>
        <a
          href="/"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            navigate("home");
          }}
        >
          <span className="brand-mark">
            <Scissors size={23} />
          </span>
          clipforge<span className="brand-dot">.</span>
        </a>
        <div className="workspace">
          <span className="workspace-avatar">
            {user ? user.email[0].toUpperCase() : "Y"}
          </span>
          <span>
            <strong>Your workspace</strong>
            <small>
              {user ? "Personal workspace" : "Let’s make something great"}
            </small>
          </span>
          <ChevronDown size={15} />
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {nav.map(([id, Icon, label]) => (
            <button
              key={id}
              className={view === id ? "nav-item active" : "nav-item"}
              onClick={() => navigate(id)}
            >
              <Icon size={19} />
              {label}
              {id === "projects" && projects.length > 0 && (
                <span className="nav-count">{projects.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="plan-card">
            <div className="plan-symbol">
              <Sparkles size={19} />
              <span>
                More moments.
                <br />
                Less editing.
              </span>
            </div>
            <p>Meet your new creative shortcut.</p>
            <button onClick={() => navigate("billing")}>
              Explore Creator <ArrowUpRight size={16} />
            </button>
            <small>$20 / month · cancel anytime</small>
          </div>
          <button
            className={`nav-item ${view === "billing" ? "active" : ""}`}
            onClick={() => navigate("billing")}
          >
            <CreditCard size={19} />
            Plan & billing
          </button>
          <button
            className={`nav-item ${view === "help" ? "active" : ""}`}
            onClick={() => navigate("help")}
          >
            <HelpCircle size={19} />
            Help & getting started
          </button>
          <div className="account-row">
            <span className="account-avatar">
              {user ? user.email[0].toUpperCase() : "C"}
            </span>
            <div>
              <strong>
                {user ? user.email.split("@")[0] : "Creator workspace"}
              </strong>
              <small>
                {user?.development
                  ? "Local development"
                  : user?.active
                    ? "Creator plan"
                    : "Ready when you are"}
              </small>
            </div>
            <button
              aria-label={user ? "Sign out" : "Sign in"}
              onClick={async () => {
                if (user) {
                  await signOut();
                  setUser(null);
                  navigate("home");
                } else setAuth("login");
              }}
            >
              {user ? <LogOut size={17} /> : <ArrowRight size={17} />}
            </button>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div>
            <button
              className="mobile-menu icon-button"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <Menu size={21} />
            </button>
            <span className="muted">Workspace</span>
            <ChevronRight size={14} />
            <span>
              {view === "editor"
                ? "Clip editor"
                : view === "home"
                  ? "Overview"
                  : view === "projects"
                    ? "My projects"
                    : view === "styles"
                      ? "Caption styles"
                      : view === "billing"
                        ? "Plan & billing"
                        : "Getting started"}
            </span>
          </div>
          <div>
            <span className="local-badge">
              <span />
              {user?.development || import.meta.env.DEV
                ? "Local studio"
                : "Studio"}
            </span>
            {!user ? (
              <button className="small-button" onClick={() => setAuth("login")}>
                Sign in <ArrowUpRight size={14} />
              </button>
            ) : (
              <button
                className="small-button"
                disabled={!!busy}
                onClick={chooseFile}
              >
                <Plus size={15} />
                New project
              </button>
            )}
          </div>
        </header>
        <main>
          {error && (
            <div className="alert error" role="alert">
              <span>{error}</span>
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                <X size={17} />
              </button>
            </div>
          )}
          {notice && (
            <div className="alert success" role="status">
              <span>{notice}</span>
              <button
                aria-label="Dismiss notification"
                onClick={() => setNotice("")}
              >
                <X size={17} />
              </button>
            </div>
          )}
          {busy && (
            <div className="processing-banner" role="status">
              <Loader2 className="spin" size={18} />
              <span>{busy}</span>
              <small>Keep this tab open</small>
            </div>
          )}
          {view === "home" && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">
                    A LITTLE AI. A LOT OF POTENTIAL.
                  </div>
                  <h1>
                    Your next great clip
                    <br />
                    starts <span className="underline-accent">right here.</span>
                  </h1>
                  <p>
                    Turn long videos into short-form stories worth watching.
                  </p>
                </div>
                <div className="heading-note">
                  <span className="little-star">✳</span>
                  <span>
                    Less time editing.
                    <br />
                    <strong>More time creating.</strong>
                  </span>
                </div>
              </div>
              <section className="create-grid">
                <div className="create-card">
                  <div className="section-heading">
                    <span className="step-number">01</span>
                    <h2>Let’s make some clips</h2>
                    <span className="mini-badge">AI-powered</span>
                  </div>
                  <div className="source-tabs">
                    <button
                      className={sourceTab === "upload" ? "selected" : ""}
                      onClick={() => setSourceTab("upload")}
                    >
                      <Upload size={16} />
                      Upload a video
                    </button>
                    <button
                      className={sourceTab === "link" ? "selected" : ""}
                      onClick={() => setSourceTab("link")}
                    >
                      <LinkIcon size={16} />
                      Paste a link
                    </button>
                  </div>
                  {sourceTab === "upload" ? (
                    <div
                      className="dropzone"
                      role="button"
                      tabIndex={0}
                      onClick={chooseFile}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          chooseFile();
                        }
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (!busy) uploadFile(e.dataTransfer.files[0]);
                      }}
                    >
                      <div className="upload-icon">
                        <Upload size={25} />
                        <span>+</span>
                      </div>
                      <strong>
                        Drop your video here, or <u>browse files</u>
                      </strong>
                      <p>
                        {browserProcessing
                          ? "MP4 or MOV · up to 100 MB · max 15 minutes"
                          : "MP4 or MOV · up to 1 GB · max 60 minutes"}
                      </p>
                      <span className="private-note">
                        <ShieldCheck size={13} />
                        Private workspace · cloud backups when connected
                      </span>
                    </div>
                  ) : (
                    <div className="link-panel">
                      <label htmlFor="video-link">Video URL</label>
                      <div className="link-input">
                        <LinkIcon size={17} />
                        <input
                          id="video-link"
                          value={link}
                          onChange={(e) => setLink(e.target.value)}
                          placeholder="https://example.com/video.mp4"
                        />
                      </div>
                      <p>
                        Use a direct HTTPS link to an MP4 or MOV that permits
                        browser access. YouTube and Kick page links are not
                        supported by browser processing yet; upload a video file
                        you have permission to use instead.
                      </p>
                      <button
                        className="text-button"
                        onClick={() => setSourceTab("upload")}
                      >
                        Use a video file <ArrowRight size={15} />
                      </button>
                    </div>
                  )}
                  <div className="upload-options">
                    <label>
                      Clip length{" "}
                      <select
                        value={target}
                        onChange={(e) => setTarget(+e.target.value)}
                      >
                        <option value={25}>15–30 seconds</option>
                        <option value={45}>30–60 seconds</option>
                        <option value={75}>60–90 seconds</option>
                      </select>
                    </label>
                    <label>
                      Speech language{" "}
                      <select
                        value={speechLanguage}
                        onChange={(e) => setSpeechLanguage(e.target.value)}
                      >
                        <option value="en">English</option>
                        <option value="hi">
                          Hindi / mixed Hindi-English (experimental)
                        </option>
                      </select>
                    </label>
                  </div>
                  <label className="rights-check">
                    <input
                      type="checkbox"
                      checked={rights}
                      onChange={(e) => setRights(e.target.checked)}
                    />
                    I own this video or have permission to use it.
                  </label>
                  <button
                    className="primary full"
                    disabled={!!busy}
                    onClick={() => {
                      if (sourceTab === "link") {
                        importLink();
                        return;
                      }
                      if (pendingUpload.current) {
                        uploadFile(pendingUpload.current);
                      } else chooseFile();
                    }}
                  >
                    <Sparkles size={17} />
                    {busy ? "Working on your video…" : "Create clips"}
                    <ArrowRight size={18} />
                  </button>
                  <p className="upload-footnote">
                    {user?.development
                      ? "Free local development · no payment required"
                      : "Review every moment. Make it yours. Export when ready."}
                  </p>
                </div>
                <div className="spotlight-card">
                  <div className="spotlight-top">
                    <span>
                      <span />
                      MADE FOR THE MOMENT
                    </span>
                    <ArrowUpRight size={20} />
                  </div>
                  <h2>
                    One long video.
                    <br />
                    <span>So many possibilities.</span>
                  </h2>
                  <div
                    className="poster-scene"
                    aria-label="Illustration of three vertical video formats"
                  >
                    <div className="orbit orbit-one" />
                    <div className="orbit orbit-two" />
                    <div className="mini-poster poster-left">
                      <div className="poster-grain" />
                      <div className="abstract-sun" />
                      <span>
                        THE BIG
                        <br />
                        IDEA.
                      </span>
                      <small>PODCAST CLIP</small>
                    </div>
                    <div className="mini-poster poster-main">
                      <span className="poster-tag">
                        <Sparkles size={10} /> STYLE PREVIEW
                      </span>
                      <div className="abstract-arch" />
                      <span className="poster-title">
                        MAKE
                        <br />
                        EVERY
                        <br />
                        <em>MOMENT</em>
                        <br />
                        COUNT.
                      </span>
                      <div className="poster-play">
                        <Play size={15} fill="currentColor" />
                      </div>
                    </div>
                    <div className="mini-poster poster-right">
                      <span>
                        Something
                        <br />
                        <em>worth</em>
                        <br />
                        sharing.
                      </span>
                      <div className="poster-lines" />
                      <small>YOUR NEXT REEL</small>
                    </div>
                  </div>
                  <div className="spotlight-bottom">
                    <span className="platform-chip">YouTube Shorts</span>
                    <span className="platform-chip">Instagram Reels</span>
                    <span className="platform-chip">TikTok</span>
                  </div>
                </div>
              </section>
              <section className="workflow-strip">
                <div>
                  <span className="feature-icon lavender">
                    <Scissors size={19} />
                  </span>
                  <div>
                    <strong>Find the good stuff</strong>
                    <p>Suggested moments from your transcript</p>
                  </div>
                </div>
                <div>
                  <span className="feature-icon peach">
                    <Subtitles size={19} />
                  </span>
                  <div>
                    <strong>Say it with captions</strong>
                    <p>Editable, readable, unmistakably you</p>
                  </div>
                </div>
                <div>
                  <span className="feature-icon mint">
                    <MonitorPlay size={19} />
                  </span>
                  <div>
                    <strong>Ready for the small screen</strong>
                    <p>Vertical formats, polished exports</p>
                  </div>
                </div>
              </section>
              <div className="section-title">
                <h2>
                  Recent projects <span>{projects.length}</span>
                </h2>
                <button
                  className="text-button"
                  onClick={() => navigate("projects")}
                >
                  View all projects <ArrowRight size={15} />
                </button>
              </div>
              {projects.length ? (
                <div className="project-grid">
                  {projects.slice(0, 3).map((p) => (
                    <ProjectCard
                      key={p.id}
                      project={p}
                      open={openProject}
                      remove={removeProject}
                      disabled={!!busy}
                    />
                  ))}
                </div>
              ) : (
                <div className="empty-projects">
                  <div className="empty-folder">
                    <FolderOpen size={26} />
                  </div>
                  <div>
                    <strong>Your best moments belong here.</strong>
                    <p>
                      Upload your first video to start building your clip
                      library.
                    </p>
                  </div>
                  <button className="secondary" onClick={chooseFile}>
                    Create your first project <Plus size={15} />
                  </button>
                </div>
              )}
            </>
          )}
          {view === "projects" && (
            <>
              <div className="simple-heading">
                <div>
                  <div className="eyebrow">YOUR CREATIVE LIBRARY</div>
                  <h1>My projects</h1>
                  <p>Every recording. Every possibility. All in one place.</p>
                </div>
                <button
                  className="primary"
                  disabled={!!busy}
                  onClick={chooseFile}
                >
                  <Plus size={17} />
                  New project
                </button>
              </div>
              <div className="search-input">
                <Search size={17} />
                <input
                  placeholder="Search projects…"
                  aria-label="Search projects"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {filtered.length ? (
                <div className="project-grid">
                  {filtered.map((p) => (
                    <ProjectCard
                      key={p.id}
                      project={p}
                      open={openProject}
                      remove={removeProject}
                      disabled={!!busy}
                    />
                  ))}
                </div>
              ) : (
                <div className="large-empty">
                  <FolderOpen size={40} />
                  <h2>
                    {search
                      ? "No matching projects"
                      : "A fresh start for your content"}
                  </h2>
                  <p>
                    {search
                      ? "Try another search."
                      : "Your uploaded videos and suggested clips will appear here."}
                  </p>
                  <button className="primary" onClick={chooseFile}>
                    Upload a video <ArrowRight size={17} />
                  </button>
                </div>
              )}
            </>
          )}
          {view === "projects" && browserProcessing && (
            <CloudLibrary user={user} busy={busy} />
          )}
          {view === "styles" && (
            <>
              <div className="simple-heading">
                <div>
                  <div className="eyebrow">MAKE IT SOUND LIKE YOU</div>
                  <h1>Words with personality.</h1>
                  <p>
                    Choose a caption style for your next export. You can change
                    it in the editor.
                  </p>
                </div>
              </div>
              <div className="style-grid">
                {["clean", "bold", "wordpop", "highlight"].map((s) => (
                  <button
                    key={s}
                    className={`style-card ${style === s ? "chosen" : ""}`}
                    onClick={() => {
                      setStyle(s);
                      setNotice(
                        `${s === "clean" ? "Studio clean" : s === "bold" ? "Creator bold" : s === "highlight" ? "Word highlight" : "Word pop"} selected for your next export.`,
                      );
                    }}
                  >
                    <div className={`caption-demo ${s}`}>
                      <span>
                        {s === "highlight" ? (
                          <>
                            Good <em>stories</em> matter
                          </>
                        ) : s === "wordpop" ? (
                          "stories"
                        ) : (
                          <>
                            Good stories
                            <br />
                            deserve to be seen.
                          </>
                        )}
                      </span>
                    </div>
                    <div>
                      <strong>
                        {s === "clean"
                          ? "Studio clean"
                          : s === "bold"
                            ? "Creator bold"
                            : s === "highlight"
                              ? "Word highlight"
                              : "Word pop"}
                      </strong>
                      <span>
                        {style === s ? <Check size={18} /> : <Plus size={18} />}
                      </span>
                      <p>
                        {s === "clean"
                          ? "White, outlined, and easy to read."
                          : s === "bold"
                            ? "Bold energy with a fresh lime accent."
                            : s === "highlight"
                              ? "Three words at a time, with the current word highlighted."
                              : "One word at a time, using available word timings."}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
              <div className="info-box">
                <Subtitles size={21} />
                <p>
                  Captions are generated from the original speech. Always review
                  names, numbers, and technical terms before posting.
                </p>
              </div>
            </>
          )}
          {view === "billing" && (
            <>
              <div className="simple-heading">
                <div>
                  <div className="eyebrow">
                    A LITTLE INVESTMENT. MORE CREATIVE TIME.
                  </div>
                  <h1>Your content, upgraded.</h1>
                  <p>One straightforward plan for your next chapter.</p>
                </div>
              </div>
              <div className="billing-layout">
                <section className="pricing-card">
                  <span className="pricing-badge">
                    <Sparkles size={14} />
                    THE CREATOR PLAN
                  </span>
                  <h2>Make more of every video.</h2>
                  <div className="price">
                    $20<span> / month</span>
                  </div>
                  <p>USD · monthly billing · cancel anytime</p>
                  <ul>
                    {[
                      "150 source minutes each calendar month",
                      "AI-generated English transcripts",
                      "Suggested short clips and editable captions",
                      "1080p MP4 exports without a watermark",
                      "Vertical, square, and landscape formats",
                      "SRT subtitle downloads",
                    ].map((t) => (
                      <li key={t}>
                        <Check size={17} />
                        {t}
                      </li>
                    ))}
                  </ul>
                  <button
                    className="primary full"
                    disabled={
                      !!busy ||
                      (user?.billingConfigured === false && !user?.development)
                    }
                    onClick={() =>
                      billing(
                        user?.active && !user?.development
                          ? "portal"
                          : "checkout",
                      )
                    }
                  >
                    {user?.billingConfigured === false && !user?.development
                      ? "Payments coming soon"
                      : user?.active && !user?.development
                        ? "Manage subscription"
                        : "Get Creator"}
                    <ArrowUpRight size={17} />
                  </button>
                  <small>
                    {user?.development
                      ? "Development access is free. Checkout requires a connected Stripe account."
                      : "Secure checkout through Stripe. Applicable taxes may vary."}
                  </small>
                </section>
                <section className="usage-card">
                  <div className="feature-icon lavender">
                    <CreditCard size={22} />
                  </div>
                  <h2>
                    {user?.development
                      ? "Your local studio"
                      : "Your workspace usage"}
                  </h2>
                  <p>
                    {user?.development
                      ? "Build and test on your computer without paying for an AI API. Development access does not represent a paid subscription."
                      : "Processing minutes reset on the first day of each month (UTC). Unused minutes do not roll over."}
                  </p>
                  <div className="usage-label">
                    <strong>
                      {Math.ceil(user?.minutesUsed || 0)} minutes used
                    </strong>
                    <span>of {user?.minutesLimit || 150}</span>
                  </div>
                  <div className="usage-track">
                    <div
                      style={{
                        width: `${Math.min(100, ((user?.minutesUsed || 0) / (user?.minutesLimit || 150)) * 100)}%`,
                      }}
                    />
                  </div>
                  <button
                    className="secondary"
                    onClick={async () => {
                      if (!requireUser()) return;
                      try {
                        setUser(await currentAccount({ refresh: true }));
                        setNotice(
                          "Your account and subscription have been refreshed.",
                        );
                      } catch (e) {
                        setError(e.message);
                      }
                    }}
                  >
                    <RefreshCw size={15} />
                    Refresh account
                  </button>
                  <div className="small-print">
                    {browserProcessing
                      ? "Processing and editing projects stay in this browser. Connected Cloudinary storage backs up videos separately. Up to 10 local projects, 10 exports per project, and 90 seconds per clip. Clearing site data removes local files and the browser usage counter."
                      : "Local storage: up to 3 hours of source video and 20 exports per project. Processing is limited by your hardware."}
                  </div>
                  {user?.billingConfigured && (
                    <button
                      className="text-button"
                      onClick={() => billing("portal")}
                    >
                      Manage an existing subscription <ArrowRight size={15} />
                    </button>
                  )}
                </section>
              </div>
            </>
          )}
          {view === "help" && (
            <>
              <div className="simple-heading">
                <div>
                  <div className="eyebrow">FROM LONG-FORM TO LET’S POST</div>
                  <h1>A few good first steps.</h1>
                  <p>Your quick guide to making your first clip.</p>
                </div>
              </div>
              <div className="help-grid">
                {[
                  [
                    "01",
                    "Upload your recording",
                    browserProcessing
                      ? "Choose an MP4 or MOV up to 100 MB and 15 minutes. Select English or experimental Hindi speech. When Cloudinary is connected, your recording also gets a private cloud backup."
                      : "Choose an MP4 or MOV with English speech, up to 60 minutes and 1 GB. Confirm you own it or have permission to use it.",
                  ],
                  [
                    "02",
                    "Let the speech model listen",
                    "The first run downloads a free speech model. Your browser transcribes the extracted audio; keep the tab open. If model loading fails, import an SRT file.",
                  ],
                  [
                    "03",
                    "Find and refine your moments",
                    "Review transcript-based clip suggestions. Correct captions, adjust start and end points, and set the horizontal focus of your crop. Automatic speaker tracking is a future feature.",
                  ],
                  [
                    "04",
                    "Export something worth sharing",
                    browserProcessing
                      ? "Choose a format and render a captioned MP4 up to 90 seconds long in this browser. Keep the tab open, then download your clip."
                      : "Choose a format and render an MP4 with captions. Clips can be up to three minutes. Download and post through your chosen platform.",
                  ],
                ].map(([n, title, text]) => (
                  <section key={n}>
                    <span className="step-number">{n}</span>
                    <h2>{title}</h2>
                    <p>{text}</p>
                  </section>
                ))}
              </div>
              <div className="info-box">
                <ShieldCheck size={23} />
                <p>
                  {browserProcessing
                    ? "Editing projects are stored in this browser. Cloudinary backups contain video files, not transcripts or editing sessions. Clearing site data removes local projects. Keep this tab open while processing. "
                    : "This first version saves projects on the server’s local disk. "}
                  Deleting a project removes its local source, transcript, and
                  exports. Cloudinary copies are deleted separately in My
                  projects; used processing minutes remain on your account.
                  Cloud accounts support Google, email confirmation, and
                  password recovery after Supabase setup. Public launch still
                  needs connected services, retention automation, and
                  operational review.
                </p>
              </div>
            </>
          )}
          {view === "editor" && selected && (
            <>
              <div className="editor-heading">
                <div>
                  <button
                    className="text-button"
                    disabled={!!busy}
                    onClick={() => navigate("projects")}
                  >
                    ← All projects
                  </button>
                  <h1>{selected.name}</h1>
                  <p>
                    {formatTime(selected.duration)} source · {selected.width} ×{" "}
                    {selected.height}
                  </p>
                </div>
                <div className="editor-actions">
                  {browserProcessing && (
                    <button
                      className="secondary"
                      disabled={!!busy}
                      onClick={startManualClip}
                    >
                      <Scissors size={16} />
                      Create manual clip
                    </button>
                  )}
                  <button
                    className="secondary"
                    disabled={!!busy}
                    onClick={() => srtInput.current.click()}
                  >
                    <Upload size={16} />
                    Import SRT
                  </button>
                  {!selected.transcript.length && (
                    <button
                      className="primary"
                      disabled={!!busy}
                      onClick={() => transcribe(selected)}
                    >
                      <Sparkles size={16} />
                      Generate captions
                    </button>
                  )}
                </div>
              </div>
              {browserProcessing && (
                <div className="project-cloud-status">
                  <Cloud size={17} />
                  <span>
                    {selected.cloud?.state === "stored"
                      ? "Original video backed up privately to Cloudinary."
                      : selected.cloud?.state === "failed"
                        ? "Cloud backup failed. Your video is saved in this browser."
                        : "Original video saved in this browser."}
                  </span>
                  {selected.cloud?.state !== "stored" && (
                    <button
                      className="secondary"
                      disabled={!!busy}
                      onClick={() => backupToCloud(selected)}
                    >
                      Save cloud copy
                    </button>
                  )}
                </div>
              )}
              {browserProcessing && !selected.hasAudio && (
                <div className="info-box">
                  <p>
                    No readable audio was found. You can create a manual clip or
                    import an SRT file; automatic captions require readable
                    speech audio.
                  </p>
                </div>
              )}
              {!clip ? (
                <div className="large-empty">
                  <Film size={42} />
                  <h2>
                    {busy
                      ? "Your story is taking shape."
                      : "Your recording is ready."}
                  </h2>
                  <p>
                    {busy
                      ? "The speech model is preparing a transcript. You can return to this project later."
                      : browserProcessing
                        ? "Generate captions, import an SRT file, or create a manual clip."
                        : "Generate captions or import an SRT file to find your first clips."}
                  </p>
                  {!busy && (
                    <button
                      className="primary"
                      onClick={() => transcribe(selected)}
                    >
                      <Sparkles size={17} />
                      Generate captions & clips
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="editor-grid">
                    <section className="preview-card">
                      <div className="preview-label">
                        <span>
                          <span className="green-dot" />
                          CLIP PREVIEW
                        </span>
                        <span>
                          {format === "vertical"
                            ? "9:16"
                            : format === "square"
                              ? "1:1"
                              : "16:9"}
                        </span>
                      </div>
                      <div className={`video-stage ${format}`}>
                        <div
                          className="video-frame"
                          style={{
                            background:
                              browserProcessing && framing === "fit"
                                ? "black"
                                : undefined,
                            aspectRatio:
                              format === "vertical"
                                ? "9/16"
                                : format === "square"
                                  ? "1"
                                  : "16/9",
                          }}
                        >
                          <video
                            ref={video}
                            src={apiUrl(
                              selected.assets?.video ||
                                `/api/projects/${selected.id}/video`,
                            )}
                            controls
                            playsInline
                            style={{
                              objectFit:
                                browserProcessing && framing === "fit"
                                  ? "contain"
                                  : "cover",
                              objectPosition: `${currentTrack ? trackFocusAt(currentTrack.points, Math.max(0, playTime - clip.start)) * 100 : focus}% 50%`,
                            }}
                            onLoadedMetadata={(e) => {
                              e.currentTarget.currentTime = clip.start;
                            }}
                            onTimeUpdate={(e) => {
                              setPlayTime(e.currentTarget.currentTime);
                              if (e.currentTarget.currentTime >= clip.end) {
                                e.currentTarget.pause();
                              }
                            }}
                          />
                          {captions &&
                            (style === "highlight"
                              ? highlightIndex >= 0
                              : currentCaption) && (
                              <div className={`live-caption ${style}`}>
                                {style === "highlight"
                                  ? highlightWords
                                      .slice(
                                        Math.floor(highlightIndex / 3) * 3,
                                        Math.floor(highlightIndex / 3) * 3 + 3,
                                      )
                                      .map((word, index) => (
                                        <span
                                          key={index}
                                          className={
                                            index === highlightIndex % 3
                                              ? "active-word"
                                              : ""
                                          }
                                        >
                                          {index > 0 ? " " : ""}
                                          {word.text}
                                        </span>
                                      ))
                                  : currentCaption}
                              </div>
                            )}
                        </div>
                      </div>
                      <p className="preview-hint">
                        Word Pop uses model word timings when available. Edited
                        or imported captions use estimated timing.
                      </p>
                      {!!selected.exports?.filter((e) => e.status === "ready")
                        .length && (
                        <div className="saved-exports">
                          <strong>Saved exports</strong>
                          {selected.exports
                            .filter((e) => e.status === "ready")
                            .map((e, i) => (
                              <div className="saved-export-row" key={e.id}>
                                <button
                                  className="text-button"
                                  onClick={() =>
                                    download(
                                      `/api/projects/${selected.id}/exports/${e.id}/download`,
                                      `clipforge-${i + 1}.mp4`,
                                    )
                                  }
                                >
                                  <Download size={13} />
                                  Clip {i + 1} ·{" "}
                                  {new Date(e.created).toLocaleTimeString([], {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </button>
                                {browserProcessing &&
                                  (e.cloud?.state === "stored" ? (
                                    <small>Cloud backup saved</small>
                                  ) : (
                                    <button
                                      className="text-button"
                                      disabled={!!busy}
                                      onClick={() =>
                                        backupToCloud(selected, e.id)
                                      }
                                    >
                                      <Cloud size={13} />
                                      Save cloud copy
                                    </button>
                                  ))}
                              </div>
                            ))}
                        </div>
                      )}
                    </section>
                    <section className="edit-controls">
                      <h2>
                        Make it yours <Scissors size={18} />
                      </h2>
                      <div className="control-section">
                        <label>
                          Clip timing{" "}
                          <span>{formatTime(clip.end - clip.start)}</span>
                        </label>
                        <div className="time-inputs">
                          <label>
                            START (SECONDS)
                            <input
                              type="number"
                              min="0"
                              max={selected.duration}
                              step="0.1"
                              value={clip.start}
                              onChange={(e) => {
                                setClip({ ...clip, start: +e.target.value });
                                setExportJob(null);
                              }}
                            />
                          </label>
                          <span>→</span>
                          <label>
                            END (SECONDS)
                            <input
                              type="number"
                              min="0"
                              max={selected.duration}
                              step="0.1"
                              value={clip.end}
                              onChange={(e) => {
                                setClip({ ...clip, end: +e.target.value });
                                setExportJob(null);
                              }}
                            />
                          </label>
                        </div>
                        <button
                          className="text-button"
                          onClick={() => {
                            video.current.currentTime = clip.start;
                            video.current.play().catch(() => {});
                          }}
                        >
                          <Play size={13} />
                          Play selected range
                        </button>
                      </div>
                      <div className="control-section">
                        <label>Output format</label>
                        <div className="format-buttons">
                          {[
                            ["vertical", "9:16"],
                            ["square", "1:1"],
                            ["landscape", "16:9"],
                          ].map(([id, label]) => (
                            <button
                              className={format === id ? "selected" : ""}
                              key={id}
                              onClick={() => {
                                setFormat(id);
                                setExportJob(null);
                              }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="control-section">
                        {browserProcessing && (
                          <>
                            <label>Video framing</label>
                            <div className="format-buttons">
                              {[
                                ["crop", "Fill frame"],
                                ["fit", "Show full video"],
                              ].map(([id, label]) => (
                                <button
                                  className={framing === id ? "selected" : ""}
                                  key={id}
                                  onClick={() => {
                                    setFraming(id);
                                    setExportJob(null);
                                  }}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                            <p className="tracking-hint">
                              {framing === "fit"
                                ? "Keeps the whole video visible with black bars where needed. Great for gameplay."
                                : "Fills the frame by cropping the sides. Adjust framing below."}
                            </p>
                          </>
                        )}
                      </div>
                      {(!browserProcessing || framing === "crop") && (
                        <div className="control-section">
                          <label htmlFor="focus">
                            Horizontal framing <span>{focus}%</span>
                          </label>
                          {browserProcessing && (
                            <>
                              <button
                                className="secondary"
                                disabled={!!busy}
                                onClick={trackFace}
                              >
                                <Sparkles size={14} />{" "}
                                {currentTrack
                                  ? "Re-track face"
                                  : "Auto-track face"}
                              </button>
                              <p className="tracking-hint">
                                {currentTrack
                                  ? "Face tracking active. Moving the slider switches to manual framing."
                                  : "Tracks the largest visible face; review before exporting."}
                              </p>
                            </>
                          )}
                          <input
                            id="focus"
                            type="range"
                            min="0"
                            max="100"
                            value={focus}
                            onChange={(e) => {
                              setFaceTrack(null);
                              setFocus(+e.target.value);
                              setExportJob(null);
                            }}
                          />
                          <small>
                            Move the crop left or right to keep your subject in
                            view.
                          </small>
                        </div>
                      )}
                      <div className="control-section">
                        <label className="toggle-label">
                          Burn in captions
                          <input
                            type="checkbox"
                            disabled={!selected.transcript.length}
                            checked={captions}
                            onChange={(e) => {
                              setCaptions(e.target.checked);
                              setExportJob(null);
                            }}
                          />
                        </label>
                        {!selected.transcript.length && (
                          <small>
                            Generate or import a transcript to add captions.
                          </small>
                        )}
                        <select
                          value={style}
                          onChange={(e) => {
                            setStyle(e.target.value);
                            setExportJob(null);
                          }}
                        >
                          <option value="clean">Studio clean</option>
                          <option value="bold">Creator bold</option>
                          <option value="wordpop">Word pop</option>
                          <option value="highlight">Word highlight</option>
                        </select>
                      </div>
                      <button
                        className="primary full"
                        disabled={!!busy}
                        onClick={exportClip}
                      >
                        {busy ? (
                          <Loader2 className="spin" size={16} />
                        ) : (
                          <Download size={16} />
                        )}
                        Export 1080p MP4
                      </button>
                      {exportJob?.status === "ready" && (
                        <a
                          className="download-ready"
                          href={apiUrl(
                            `/api/projects/${selected.id}/exports/${exportJob.id}/download`,
                          )}
                          onClick={(e) => {
                            e.preventDefault();
                            download(
                              `/api/projects/${selected.id}/exports/${exportJob.id}/download`,
                              "clipforge-clip.mp4",
                            );
                          }}
                        >
                          <Download size={16} />
                          Download finished clip <Check size={16} />
                        </a>
                      )}
                      {!!selected.transcript.length && (
                        <a
                          className="subtitle-download"
                          href={apiUrl(
                            `/api/projects/${selected.id}/subtitles?start=${clip.start}&end=${clip.end}`,
                          )}
                          onClick={(e) => {
                            e.preventDefault();
                            download(
                              `/api/projects/${selected.id}/subtitles?start=${clip.start}&end=${clip.end}`,
                              "captions.srt",
                            );
                          }}
                        >
                          Download subtitles (.srt)
                        </a>
                      )}
                    </section>
                  </div>
                  <div className="section-title">
                    <h2>
                      {momentSearch.trim()
                        ? "Matching moments"
                        : "Suggested moments"}{" "}
                      <span>
                        {momentSearch.trim()
                          ? searchedMoments.length
                          : selected.clips.length}
                      </span>
                    </h2>
                    <small>
                      {momentSearch.trim()
                        ? "Search matches spoken words in the transcript"
                        : "Ranked by transcript cues · review context before posting"}
                    </small>
                  </div>
                  <div className="moment-search">
                    <Search size={17} />
                    <input
                      aria-label="Search transcript for moments"
                      placeholder="Find a word or phrase in your video"
                      value={momentSearch}
                      onChange={(e) => setMomentSearch(e.target.value)}
                    />
                    {momentSearch && (
                      <button
                        className="text-button"
                        onClick={() => setMomentSearch("")}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {momentSearch.trim() && !searchedMoments.length && (
                    <p className="moment-search-empty">
                      No matching words found. Try another phrase or review the
                      transcript.
                    </p>
                  )}
                  <div className="moments-list">
                    {(momentSearch.trim()
                      ? searchedMoments
                      : selected.clips
                    ).map((c, i) => (
                      <button
                        key={c.id}
                        disabled={!!busy}
                        className={`moment ${clip.id === c.id ? "selected" : ""}`}
                        onClick={() => {
                          setClip(c);
                          setExportJob(null);
                          if (video.current) {
                            video.current.currentTime = c.start;
                            video.current.pause();
                          }
                        }}
                      >
                        <span className="moment-number">
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <div>
                          <strong>{c.title}</strong>
                          <p>{c.reason}</p>
                        </div>
                        <span>
                          {formatTime(c.start)} – {formatTime(c.end)}
                        </span>
                        <Play size={16} />
                      </button>
                    ))}
                  </div>
                  <div className="section-title">
                    <h2>Review the transcript</h2>
                    <button
                      className="secondary"
                      disabled={!!busy || !selected.transcript.length}
                      onClick={async () => {
                        setBusy("Saving captions…");
                        try {
                          await saveTranscript(selected, selected.transcript);
                          setExportJob(null);
                          setNotice(
                            "Captions saved and suggestions refreshed.",
                          );
                        } catch (e) {
                          setError(e.message);
                        } finally {
                          setBusy("");
                        }
                      }}
                    >
                      <Check size={15} />
                      Save caption edits
                    </button>
                  </div>
                  <div className="transcript-editor">
                    {selected.transcript.map((s, i) => (
                      <label key={i}>
                        <button
                          onClick={() => {
                            if (video.current)
                              video.current.currentTime = s.start;
                          }}
                        >
                          {formatTime(s.start)}
                        </button>
                        <textarea
                          aria-label={`Caption at ${formatTime(s.start)}`}
                          rows={2}
                          value={s.text}
                          onChange={(e) => {
                            setDirty(true);
                            setExportJob(null);
                            setSelected({
                              ...selected,
                              transcript: selected.transcript.map((x, j) =>
                                j === i ? { ...x, text: e.target.value } : x,
                              ),
                            });
                          }}
                        />
                      </label>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
          <footer>
            <span>Made for your next great moment.</span>
            <span>
              clipforge<span className="footer-dot">✳</span>
            </span>
          </footer>
        </main>
      </div>
      {auth && (
        <AuthModal
          mode={auth}
          setMode={setAuth}
          close={() => setAuth(null)}
          done={(u) => {
            setUser(u);
            setAuth(null);
            if (u?.connectionError) setError(u.connectionError);
            setNotice(
              u?.development
                ? "Welcome to your free local studio. Upload a recording to begin."
                : browserProcessing
                  ? "Your browser studio is ready. Start with 30 trial minutes in this browser."
                  : "Your workspace is ready. Choose Creator to start processing.",
            );
          }}
        />
      )}
    </div>
  );
}
function ProjectCard({ project: p, open, remove, disabled }) {
  return (
    <article className="project-card">
      <button
        disabled={disabled}
        className="project-thumbnail"
        onClick={() => open(p)}
      >
        <img
          src={apiUrl(p.assets?.thumbnail || `/api/projects/${p.id}/thumbnail`)}
          alt=""
        />
        <span className="thumbnail-play">
          <Play size={20} fill="currentColor" />
        </span>
        <span className="duration">{formatTime(p.duration)}</span>
      </button>
      <div className="project-meta">
        <button disabled={disabled} onClick={() => open(p)}>
          <h3>{p.name}</h3>
        </button>
        <button
          disabled={disabled}
          className="icon-button"
          aria-label={`Delete ${p.name}`}
          onClick={() => remove(p)}
        >
          <Trash2 size={15} />
        </button>
      </div>
      <div className="project-details">
        <span>
          <span
            className={`status-dot ${p.status === "ready" ? "ready" : ""}`}
          />
          {p.status === "ready"
            ? `${p.clips.length} moments ready`
            : "Ready to transcribe"}
        </span>
        <time>
          {new Date(p.created).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          })}
        </time>
      </div>
    </article>
  );
}
export default App;
