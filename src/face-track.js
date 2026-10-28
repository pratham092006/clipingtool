export function cropFocus(faceCenter, sourceWidth, sourceHeight, format) {
  const [width, height] =
    format === "square"
      ? [1080, 1080]
      : format === "landscape"
        ? [1920, 1080]
        : [1080, 1920];
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const extra = sourceWidth * scale - width;
  return extra < 1
    ? 0.5
    : Math.max(0, Math.min(1, (faceCenter * scale - width / 2) / extra));
}
export function smoothTrack(samples, smoothing = 0.8) {
  let last;
  return samples
    .map(({ time, focus }) => {
      if (Number.isFinite(focus))
        last = last === undefined ? focus : last + (focus - last) * smoothing;
      return { time, focus: last };
    })
    .filter((p) => Number.isFinite(p.focus));
}
export function trackFocusAt(points, time) {
  if (!points.length) return 0.5;
  if (time <= points[0].time) return points[0].focus;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    if (time <= b.time)
      return (
        a.focus + ((b.focus - a.focus) * (time - a.time)) / (b.time - a.time)
      );
  }
  return points.at(-1).focus;
}
export function trackExpression(points) {
  if (!Array.isArray(points) || !points.length || points.length > 50)
    throw new Error("Invalid face tracking data.");
  let previous = -1;
  for (const p of points) {
    if (
      !Number.isFinite(p.time) ||
      p.time < 0 ||
      p.time <= previous ||
      !Number.isFinite(p.focus) ||
      p.focus < 0 ||
      p.focus > 1
    )
      throw new Error("Invalid face tracking data.");
    previous = p.time;
  }
  const num = (n) => Number(n.toFixed(4)).toString();
  let expr = num(points.at(-1).focus);
  for (let i = points.length - 2; i >= 0; i--) {
    const a = points[i],
      b = points[i + 1];
    expr = `if(lt(t,${num(b.time)}),${num(a.focus)}+(${num(b.focus - a.focus)})*(t-${num(a.time)})/${num(b.time - a.time)},${expr})`;
  }
  return expr;
}
const waitFor = (target, event, timeout = 15000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => finish(new Error("Video analysis timed out. Try a shorter clip.")),
      timeout,
    );
    function finish(error) {
      clearTimeout(timer);
      target.removeEventListener(event, done);
      target.removeEventListener("error", fail);
      error ? reject(error) : resolve();
    }
    function done() {
      finish();
    }
    function fail() {
      finish(new Error("Video could not be read for face tracking."));
    }
    target.addEventListener(event, done, { once: true });
    target.addEventListener("error", fail, { once: true });
  });
export async function analyzeFaceTrack(
  source,
  { start, end, format },
  onProgress = () => {},
) {
  if (
    !source ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end - start < 1 ||
    end - start > 90
  )
    throw new Error("Choose a clip between 1 and 90 seconds before tracking.");
  const { FaceDetector, FilesetResolver } =
    await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.0/wasm",
  );
  const detector = await FaceDetector.createFromOptions(files, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    minDetectionConfidence: 0.55,
  });
  const video = document.createElement("video"),
    url = URL.createObjectURL(source);
  video.muted = true;
  video.preload = "auto";
  video.playsInline = true;
  try {
    const loaded = waitFor(video, "loadeddata");
    video.src = url;
    await loaded;
    const duration = end - start,
      steps = Math.min(48, Math.max(1, Math.ceil(duration / 1.5))),
      samples = [];
    for (let i = 0; i <= steps; i++) {
      const time = Math.min(duration - 0.05, (i * duration) / steps),
        target = Math.min(video.duration - 0.05, start + time);
      if (Math.abs(video.currentTime - target) > 0.01) {
        const seek = waitFor(video, "seeked");
        video.currentTime = target;
        await seek;
      }
      const detections = detector.detect(video).detections || [];
      const box = detections
        .map((d) => d.boundingBox)
        .filter(Boolean)
        .sort((a, b) => b.width * b.height - a.width * a.height)[0];
      samples.push({
        time: Math.max(0, time),
        focus: box
          ? cropFocus(
              box.originX + box.width / 2,
              video.videoWidth,
              video.videoHeight,
              format,
            )
          : undefined,
      });
      onProgress(Math.round((i / steps) * 100));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const detected = smoothTrack(samples);
    if (!detected.length)
      throw new Error("No face was found in this clip. Use manual framing.");
    if (detected[0].time > 0)
      detected.unshift({ time: 0, focus: detected[0].focus });
    return detected;
  } finally {
    detector.close();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
