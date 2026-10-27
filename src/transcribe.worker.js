import { pipeline, env } from "@huggingface/transformers";
env.allowLocalModels = false;
let recognizer;
self.onmessage = async ({ data }) => {
  try {
    if (!recognizer)
      recognizer = await pipeline(
        "automatic-speech-recognition",
        "onnx-community/whisper-tiny.en",
        {
          dtype: "q8",
          device: "wasm",
          progress_callback: (p) =>
            self.postMessage({
              type: "progress",
              message:
                p.status === "progress"
                  ? `Downloading speech model · ${Math.round(p.progress || 0)}% of ${p.file}`
                  : "Preparing the free speech model…",
            }),
        },
      );
    self.postMessage({
      type: "progress",
      message: "Listening to your video. Keep this tab open…",
    });
    const result = await recognizer(data.audio, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
    });
    const chunks = result.chunks || [];
    const segments = chunks
      .map((c, i) => ({
        start: c.timestamp[0] ?? 0,
        end: c.timestamp[1] ?? chunks[i + 1]?.timestamp?.[0] ?? data.duration,
        text: c.text.trim(),
      }))
      .filter((s) => s.end > s.start && s.text);
    if (!segments.length)
      throw new Error(
        "No clear English speech was found. Try a recording with clearer audio or import an SRT transcript.",
      );
    self.postMessage({ type: "complete", segments });
  } catch (e) {
    self.postMessage({ type: "error", message: e.message });
  }
};
