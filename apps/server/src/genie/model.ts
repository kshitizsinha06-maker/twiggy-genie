
import type { Data } from "./mcp-client";
import { config } from "../config";

export type Part = {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: {
    name: string;
    args?: Data;
    id?: string;
  };
  functionResponse?: {
    name: string;
    response: Data;
    id?: string;
  };
};

export type Content = {
  role: "user" | "model";
  parts: Part[];
};

export type Declaration = {
  name: string;
  description: string;
  parametersJsonSchema: Data;
};

type ModelInput = {
  system: string;
  contents: Content[];
  tools: Declaration[];
  signal?: AbortSignal;
  onAttempt?: (model: string) => void;
};

type ModelResult = {
  parts: Part[];
  inputTokens: number;
  outputTokens: number;
};

export type Model = (
  input: ModelInput,
  onText: (text: string) => void
) => Promise<ModelResult>;

class GeminiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly dailyQuota: boolean = false,
    public readonly retryAfterMs: number = 0
  ) {
    super(message);
    this.name = "GeminiError";
  }
}

// Shared across requests within this backend process.
const nextRequestAt = new Map<string, number>();
const cooldownUntil = new Map<string, number>();

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Request ended."));
      return;
    }

    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      reject(new Error("Request ended."));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);

    signal?.addEventListener("abort", abort, { once: true });
  });
}

async function throttle(model: string, signal?: AbortSignal) {
  const now = Date.now();

  const scheduled = Math.max(
    now,
    nextRequestAt.get(model) ?? 0
  );

  // Reserve the next slot before awaiting to handle concurrency.
  nextRequestAt.set(
    model,
    scheduled + config.GEMINI_REQUEST_INTERVAL_MS
  );

  if (scheduled > now) {
    console.log(
      `[Gemini] Waiting ${scheduled - now}ms for ${model}`
    );

    await sleep(scheduled - now, signal);
  }
}

function parseRetryAfter(value: string | null): number {
  if (!value) return 0;

  const seconds = Number(value);

  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds * 1000);
  }

  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp)
    ? Math.max(0, timestamp - Date.now())
    : 0;
}

function nextPacificMidnight(): number {
  // Find the next date boundary in Google's quota-reset timezone.
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "numeric",
    day: "numeric"
  });

  const now = Date.now();
  const today = formatter.format(now);

  let low = now;
  let high = now + 26 * 60 * 60 * 1000;

  while (high - low > 1000) {
    const mid = Math.floor((low + high) / 2);

    if (formatter.format(mid) === today) {
      low = mid;
    } else {
      high = mid;
    }
  }

  return high + 1000;
}

async function responseError(
  response: Response,
  model: string
): Promise<GeminiError> {
  const raw = await response.text();

  let payload: any = {};

  try {
    payload = JSON.parse(raw);
  } catch {
    // A proxy may return a non-JSON error.
  }

  const details = payload?.error?.details ?? [];

  const diagnostic = JSON.stringify({
    message: payload?.error?.message ?? raw,
    details
  });

  const dailyQuota =
    response.status === 429 &&
    /perday|per_day|per day|daily|requestsperday/i.test(
      diagnostic
    );

  let retryAfterMs = parseRetryAfter(
    response.headers.get("retry-after")
  );

  for (const detail of details) {
    if (typeof detail.retryDelay === "string") {
      const seconds = Number(
        detail.retryDelay.replace(/s$/, "")
      );

      if (Number.isFinite(seconds)) {
        retryAfterMs = Math.max(
          retryAfterMs,
          seconds * 1000
        );
      }
    }
  }

  console.warn(
    `[Gemini] ${model}: HTTP ${response.status}; ` +
    `dailyQuota=${dailyQuota}; retryAfterMs=${retryAfterMs}`
  );

  if (response.status === 429) {
    return new GeminiError(
      dailyQuota
        ? `Daily Gemini quota exhausted for ${model}.`
        : `Gemini rate limit reached for ${model}.`,
      429,
      dailyQuota,
      retryAfterMs
    );
  }

  return new GeminiError(
    `Gemini request failed for ${model} (HTTP ${response.status}).`,
    response.status,
    false,
    retryAfterMs
  );
}

async function requestModel(
  model: string,
  input: ModelInput,
  onText: (text: string) => void
): Promise<ModelResult> {
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) {
    throw new Error("Invalid Gemini model name.");
  }

  const throttleStarted = performance.now();

await throttle(model, input.signal);

console.log(
  `[Perf] Gemini throttle ${model}: ${Math.round(
    performance.now() - throttleStarted
  )}ms`
);

const inferenceStarted = performance.now();

  const signal = input.signal
    ? AbortSignal.any([
        input.signal,
        AbortSignal.timeout(75_000)
      ])
    : AbortSignal.timeout(75_000);

  console.log(`[Gemini] Requesting model: ${model}`);

  input.onAttempt?.(model);

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY ?? ""
      },
      signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: input.system }]
        },
        contents: input.contents,
        tools: [
          { functionDeclarations: input.tools }
        ],
        toolConfig: {
          functionCallingConfig: { mode: "AUTO" }
        },
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 4096
        }
      })
    }
  );

  if (!response.ok) {
    throw await responseError(response, model);
  }

  if (!response.body) {
    throw new Error("Gemini returned an empty response.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  const parts: Part[] = [];

  let buffer = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let finish = "";
  let reportedVersion = "";

  function consume(frame: string) {
    const raw = frame
      .split(/\r?\n/)
      .filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).trim())
      .join("\n");

    if (!raw || raw === "[DONE]") return;

    const chunk = JSON.parse(raw);

    if (chunk.modelVersion && !reportedVersion) {
      reportedVersion = chunk.modelVersion;

      console.log(
        `[Gemini] Requested: ${model}; ` +
        `reported version: ${reportedVersion}`
      );
    }

    if (chunk.error) {
      throw new Error("Gemini stream returned an error.");
    }

    const candidate = chunk.candidates?.[0];

    if (candidate?.finishReason) {
      finish = candidate.finishReason;
    }

    for (const part of (
      candidate?.content?.parts ?? []
    ) as Part[]) {
      // Preserve thought signatures and function-call metadata.
      parts.push(part);

      if (part.text && !part.thought) {
        onText(part.text);
      }
    }

    inputTokens =
      chunk.usageMetadata?.promptTokenCount ?? inputTokens;

    outputTokens =
      (chunk.usageMetadata?.candidatesTokenCount ?? 0) +
      (chunk.usageMetadata?.thoughtsTokenCount ?? 0) ||
      outputTokens;
  }

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      let match: RegExpExecArray | null;

      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        consume(buffer.slice(0, match.index));

        buffer = buffer.slice(
          match.index + match[0].length
        );
      }
    }

    buffer += decoder.decode();

    if (buffer.trim()) consume(buffer);
  } finally {
    await reader.cancel().catch(() => {});
  }

  if (!parts.length || (finish && finish !== "STOP")) {
    throw new Error(
      "Gemini response did not finish normally. Please try again."
    );
  }
  console.log(
    `[Perf] Gemini inference ${model}: ${Math.round(
      performance.now() - inferenceStarted
    )}ms`
  );
  return { parts, inputTokens, outputTokens };
}

// Keep one model throughout a tool-calling turn.
// Thought signatures may not be portable between models.
const turnModels = new WeakMap<Content[], string>();

export const geminiModel: Model = async (input, onText) => {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      "Set GEMINI_API_KEY in apps/server/.env and restart the backend."
    );
  }

  const pinnedModel = turnModels.get(input.contents);

  const models = pinnedModel
    ? [pinnedModel]
    : [...new Set([
        process.env.GEMINI_MODEL || config.GEMINI_MODEL,
        ...config.GEMINI_FALLBACK_MODELS
          .split(",")
          .map(model => model.trim())
          .filter(Boolean)
      ])];

  let lastError: unknown;

  for (const model of models) {
    if ((cooldownUntil.get(model) ?? 0) > Date.now()) {
      continue;
    }

    for (
      let attempt = 0;
      attempt <= config.GEMINI_MAX_RETRIES;
      attempt++
    ) {
      let emittedText = false;

      try {
        const result = await requestModel(
          model,
          input,
          text => {
            emittedText = true;
            onText(text);
          }
        );

        turnModels.set(input.contents, model);

        return result;
      } catch (error) {
        lastError = error;

        // Never replay a partially streamed response.
        if (input.signal?.aborted || emittedText) {
          throw error;
        }

        if (!(error instanceof GeminiError)) {
          throw error;
        }

        if (error.dailyQuota) {
          cooldownUntil.set(
            model,
            nextPacificMidnight()
          );

          break;
        }

        const retryable = [
          429, 500, 502, 503, 504
        ].includes(error.status);

        if (!retryable) {
          throw error;
        }

        if (attempt >= config.GEMINI_MAX_RETRIES) {
          cooldownUntil.set(
            model,
            Date.now() + Math.max(
              error.retryAfterMs,
              30000
            )
          );

          break;
        }

        const delay = Math.max(
          error.retryAfterMs,
          2000 * 2 ** attempt
        ) + Math.floor(Math.random() * 500);

        // Do not hold a chat request open for a long quota delay.
        if (delay > 60000) {
          cooldownUntil.set(model, Date.now() + delay);
          break;
        }

        console.warn(
          `[Gemini] Retrying ${model} in ${delay}ms`
        );

        await sleep(delay, input.signal);
      }
    }
  }

  console.warn(
    "[Gemini] No configured model currently available.",
    lastError instanceof Error ? lastError.message : ""
  );

  throw new Error(
    "Gemini is temporarily unavailable or its quota is exhausted. " +
    "Your cart is preserved. You can still view, clear or preview " +
    "your cart without using Gemini."
  );
};