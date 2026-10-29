import { pipeline, env } from "@huggingface/transformers";
import { groupTimedWords } from "./timed-words.js";
env.allowLocalModels = false;
let recognizer;
self.onmessage = async ({ data }) => {
  try {
    if (!recognizer)
      recognizer = await pipeline(
        "automatic-speech-recognition",
        data.language === "hi"
          ? "Xenova/whisper-tiny"
          : "Xenova/whisper-tiny.en",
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
      return_timestamps: "word",
      ...(data.language === "hi"
        ? { language: "hindi", task: "transcribe" }
        : {}),
    });
    const chunks = result.chunks || [];
    const segments = groupTimedWords(chunks, data.duration);
    if (!segments.length)
      throw new Error(
        "No clear speech was found. Try a recording with clearer audio or import an SRT transcript.",
      );
    self.postMessage({ type: "complete", segments });
  } catch (e) {
    self.postMessage({ type: "error", message: e.message });
  }
};
