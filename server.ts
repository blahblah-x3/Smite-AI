import "dotenv/config";
import http from "node:http";
import path from "node:path";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import { LiveServerMessage, Modality, Type } from "@google/genai";
import {
  ai,
  audioAi,
  liveAi,
  buildSparkSystemInstruction,
  evaluateSafeMath,
  extractJsonFromText,
  formatGeminiError,
  getModelCandidates,
  isGeminiConfigured,
  isTransientModelError,
  tryExtractDeterministicMath,
  TutorModelMode,
  verifyMathDeclaration,
} from "./server/gemini.ts";

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

function sanitizeMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " [code block omitted] ")
    .replace(/\$\$([\s\S]*?)\$\$/g, " equation ")
    .replace(/\$([^$\n]+)\$/g, "$1")
    .replace(/[#*_`~>\[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 3000);
}

function formatConversationForInteractions(
  messages: Array<{ role: "user" | "assistant"; content: string }>
): string {
  if (messages.length === 1) {
    return messages[0].content;
  }
  const history = messages
    .slice(0, -1)
    .map((m) => `${m.role === "assistant" ? "SPARK" : "Student"}: ${m.content}`)
    .join("\n\n");
  const latest = messages[messages.length - 1]?.content || "";
  return `Previous conversation context:\n${history}\n\nCurrent Student Question:\n${latest}`;
}

function extractInteractionText(interaction: unknown): string {
  const obj = interaction as {
    output_text?: string;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  if (typeof obj?.output_text === "string" && obj.output_text.trim()) {
    return obj.output_text;
  }
  if (Array.isArray(obj?.outputs)) {
    return obj.outputs
      .filter((o) => typeof o?.text === "string")
      .map((o) => o.text as string)
      .join("");
  }
  return "";
}

async function generateStructuredJsonWithFallback<T>(params: {
  prompt: string;
  schemaHint: string;
  responseSchema: Record<string, unknown>;
  preferFast?: boolean;
}): Promise<T> {
  const candidates: Array<{ model: string; viaInteractions?: boolean }> = [
    { model: "gemini-3.5-flash-lite" },
    { model: "gemini-3.5-flash-lite", viaInteractions: true },
    { model: "gemini-4-hydrogen" },
  ];

  let lastError: unknown = null;

  for (const candidate of candidates) {
    try {
      if (candidate.viaInteractions) {
        const interaction = await ai.interactions.create({
          model: candidate.model,
          input: `${params.prompt}\n\nRespond ONLY with valid JSON matching this exact shape (no markdown commentary outside JSON):\n${params.schemaHint}`,
          store: false,
        });
        const text = extractInteractionText(interaction);
        if (text) {
          return extractJsonFromText<T>(text);
        }
        continue;
      }

      const response = await ai.models.generateContent({
        model: candidate.model,
        contents: params.prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: params.responseSchema,
        },
      });
      const raw = (response.text ?? "").trim();
      if (raw) {
        return extractJsonFromText<T>(raw);
      }
    } catch (err) {
      lastError = err;
      if (!isTransientModelError(err)) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  throw lastError ?? new Error("All Gemini models were temporarily unavailable.");
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "30mb" }));

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      geminiConfigured: isGeminiConfigured(),
    });
  });

  // 1. Streaming Chat & Multimodal Analysis (with Retry, Fallback Chain, Search Grounding & Safe Math Tool)
  app.post("/api/chat", async (req, res) => {
    if (!isGeminiConfigured()) {
      const err = formatGeminiError(new Error("Missing API key"));
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }

    const {
      messages = [],
      modelMode = "balanced",
      subject = "General",
      gradeLevel = "High School / University",
      useSearch = false,
      attachment,
    } = req.body as {
      messages: Array<{ role: "user" | "assistant"; content: string }>;
      modelMode?: TutorModelMode;
      subject?: string;
      gradeLevel?: string;
      useSearch?: boolean;
      attachment?: { mimeType: string; data: string; kind: "image" | "video" };
    };

    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: "At least one message is required." });
      return;
    }

    const hasVisualAttachment = Boolean(attachment?.data && attachment?.mimeType);
    const recentMessages = messages.slice(-20);
    const lastUserText = recentMessages[recentMessages.length - 1]?.content || "";

    // Deterministic math verification when applicable (e.g., 1+1, 2*3, what is factorial of 10)
    const deterministicMath = !hasVisualAttachment
      ? tryExtractDeterministicMath(lastUserText)
      : null;

    const systemInstruction = buildSparkSystemInstruction({
      subject,
      gradeLevel,
      useSearch,
      verifiedMathNote: deterministicMath
        ? `${deterministicMath.expression} = ${deterministicMath.result}`
        : undefined,
    });

    const contents = recentMessages.map((msg, idx) => {
      const isLastUser = idx === recentMessages.length - 1 && msg.role === "user";
      const parts: Array<Record<string, unknown>> = [];

      if (isLastUser && hasVisualAttachment && attachment) {
        const cleanBase64 = attachment.data.includes(",")
          ? attachment.data.split(",")[1]
          : attachment.data;
        parts.push({
          inlineData: {
            mimeType: attachment.mimeType,
            data: cleanBase64,
          },
        });
      }

      parts.push({
        text: msg.content || (hasVisualAttachment ? "Analyze this visual and explain clearly." : ""),
      });

      return {
        role: msg.role === "assistant" ? "model" : "user",
        parts,
      };
    });

    // SSE setup
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    if (deterministicMath) {
      sendEvent({
        type: "tool",
        name: "verify_math",
        expression: deterministicMath.expression,
        outcome: { ok: true, result: deterministicMath.result },
      });
    }

    const candidates = getModelCandidates(modelMode, {
      hasVisualAttachment,
      useSearch,
    });

    let lastError: unknown = null;
    let succeeded = false;

    for (const candidate of candidates) {
      try {
        if (candidate.viaInteractions && !hasVisualAttachment && !useSearch) {
          sendEvent({ type: "meta", model: candidate.model });
          const promptInput = formatConversationForInteractions(recentMessages);
          const interaction = await ai.interactions.create({
            model: candidate.model,
            input: promptInput,
            system_instruction: systemInstruction,
            store: false,
          });
          const textOut = extractInteractionText(interaction);
          if (textOut) {
            sendEvent({ type: "delta", text: textOut });
            sendEvent({ type: "done", sources: [] });
            succeeded = true;
            break;
          }
          continue;
        }

        const config: Record<string, unknown> = {
          systemInstruction,
        };
        if (candidate.thinkingLevel) {
          config.thinkingConfig = { thinkingLevel: candidate.thinkingLevel };
        }
        if (useSearch) {
          config.tools = [{ googleSearch: {} }];
        } else if (!hasVisualAttachment && modelMode !== "fast" && !deterministicMath) {
          config.tools = [{ functionDeclarations: [verifyMathDeclaration] }];
        }

        sendEvent({ type: "meta", model: candidate.model });

        const stream = await ai.models.generateContentStream({
          model: candidate.model,
          contents,
          config,
        });

        const collectedSources = new Map<string, { title: string; uri: string }>();
        const pendingToolCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }> = [];
        let emittedAnyText = false;

        for await (const chunk of stream) {
          if (chunk.text) {
            emittedAnyText = true;
            sendEvent({ type: "delta", text: chunk.text });
          }
          if (chunk.functionCalls && chunk.functionCalls.length > 0) {
            pendingToolCalls.push(...chunk.functionCalls);
          }
          const chunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
          if (Array.isArray(chunks)) {
            for (const c of chunks) {
              if (c.web?.uri) {
                collectedSources.set(c.web.uri, {
                  title: c.web.title || c.web.uri,
                  uri: c.web.uri,
                });
              }
            }
          }
        }

        // Handle model-requested deterministic math tool call if emitted during stream
        if (pendingToolCalls.length > 0 && !emittedAnyText) {
          const toolResponses = pendingToolCalls.map((call) => {
            const expr = String(call.args?.expression ?? "");
            const mathOutcome = evaluateSafeMath(expr);
            sendEvent({
              type: "tool",
              name: "verify_math",
              expression: expr,
              outcome: mathOutcome,
            });
            return {
              functionResponse: {
                id: call.id,
                name: call.name || "verify_math",
                response: mathOutcome,
              },
            };
          });

          const followUpStream = await ai.models.generateContentStream({
            model: candidate.model,
            contents: [
              ...contents,
              {
                role: "model",
                parts: pendingToolCalls.map((call) => ({
                  functionCall: { name: call.name || "verify_math", args: call.args || {} },
                })),
              },
              { role: "user", parts: toolResponses },
            ],
            config,
          });

          for await (const chunk of followUpStream) {
            if (chunk.text) {
              emittedAnyText = true;
              sendEvent({ type: "delta", text: chunk.text });
            }
          }
        }

        if (emittedAnyText) {
          sendEvent({
            type: "done",
            sources: Array.from(collectedSources.values()),
          });
          succeeded = true;
          break;
        }
      } catch (err) {
        lastError = err;
        if (!isTransientModelError(err)) {
          break;
        }
        // Brief pause before falling back to next healthy model
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    if (!succeeded) {
      if (deterministicMath) {
        sendEvent({ type: "meta", model: "deterministic-math-engine" });
        sendEvent({
          type: "delta",
          text: `The cloud AI model is temporarily busy, so I computed this directly with SPARK's verified math engine:\n\n$$\n${deterministicMath.expression} = ${deterministicMath.result}\n$$\n\n**Result:** \`${deterministicMath.result}\``,
        });
        sendEvent({ type: "done", sources: [] });
      } else {
        const formatted = formatGeminiError(lastError);
        sendEvent({
          type: "error",
          error: formatted.message,
          code: formatted.code,
        });
      }
    }

    res.end();
  });

  // 2. Text-to-Speech (gemini-3.8-flash-tts via v1beta Interactions API)
  app.post("/api/tts", async (req, res) => {
    if (!isGeminiConfigured()) {
      const err = formatGeminiError(new Error("Missing API key"));
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }

    const { text, voice = "Kore", style = "Warm, clear, encouraging academic tutor" } = req.body as {
      text?: string;
      voice?: string;
      style?: string;
    };

    const cleanText = sanitizeMarkdownForSpeech(text || "");
    if (!cleanText) {
      res.status(400).json({ error: "Text is required for speech generation." });
      return;
    }

    try {
      let audio: { data?: string; mime_type?: string } | undefined;
      let lastTtsErr: unknown = null;

      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const interaction = await audioAi.interactions.create({
            model: "gemini-3.8-flash-tts",
            input: [
              {
                type: "text",
                text: cleanText,
                annotations: [
                  {
                    type: "speech_metadata",
                    style,
                  },
                ],
              },
            ],
            response_format: { type: "audio" },
            generation_config: {
              speech_config: [
                {
                  language: "en-US",
                  voice,
                },
              ],
            },
          });
          audio = interaction.output_audio;
          if (audio?.data) break;
        } catch (err) {
          lastTtsErr = err;
          if (!isTransientModelError(err) || attempt === 1) throw err;
          await new Promise((r) => setTimeout(r, 400));
        }
      }

      if (!audio?.data) {
        if (lastTtsErr) throw lastTtsErr;
        res.status(502).json({ error: "No audio returned by text-to-speech model." });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || "audio/wav",
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // 3. Audio Transcription (gemini-3.5-transcribe via v1beta Interactions API)
  app.post("/api/transcribe", async (req, res) => {
    if (!isGeminiConfigured()) {
      const err = formatGeminiError(new Error("Missing API key"));
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }

    const { audioBase64, mimeType = "audio/webm" } = req.body as {
      audioBase64?: string;
      mimeType?: string;
    };

    if (!audioBase64) {
      res.status(400).json({ error: "Audio payload is required." });
      return;
    }

    const cleanData = audioBase64.includes(",") ? audioBase64.split(",")[1] : audioBase64;
    const baseMime = (mimeType.split(";")[0] || "audio/webm").trim().toLowerCase();

    try {
      let transcript = "";
      let lastErr: unknown = null;

      // 1. Interactions API (gemini-3.5-transcribe on v1beta)
      try {
        const interaction = await audioAi.interactions.create({
          model: "gemini-3.5-transcribe",
          input: [
            {
              type: "audio",
              data: cleanData,
              mime_type: baseMime,
            },
            {
              type: "text",
              text: "Transcribe this spoken student question accurately, preserving mathematical terms.",
            },
          ],
        });
        transcript = extractInteractionText(interaction).trim();
      } catch (err) {
        lastErr = err;
      }

      // 2. Fallback: generateContent on gemini-3.5-transcribe (v1beta)
      if (!transcript) {
        try {
          const response = await audioAi.models.generateContent({
            model: "gemini-3.5-transcribe",
            contents: {
              parts: [
                { inlineData: { mimeType: baseMime, data: cleanData } },
                { text: "Transcribe this spoken student question accurately, preserving mathematical terms." },
              ],
            },
          });
          transcript = (response.text || "").trim();
        } catch (err) {
          lastErr = err;
        }
      }

      // 3. Fallback: multimodal audio transcription via gemini-3.5-flash-lite
      if (!transcript) {
        try {
          const response = await ai.models.generateContent({
            model: "gemini-3.5-flash-lite",
            contents: {
              parts: [
                { inlineData: { mimeType: baseMime, data: cleanData } },
                {
                  text: "Transcribe this spoken audio verbatim as plain text. Return only the words spoken (or empty string if silent).",
                },
              ],
            },
          });
          transcript = (response.text || "").trim();
        } catch (err) {
          lastErr = err;
          if (!isTransientModelError(err)) throw err;
        }
      }

      if (!transcript && lastErr) {
        throw lastErr;
      }

      res.json({ text: transcript });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // 4. Image Create / Edit / High-Res Generation (gemini-nano-banana-2.1 & gemini-3-pro-image)
  app.post("/api/images/generate", async (req, res) => {
    if (!isGeminiConfigured()) {
      const err = formatGeminiError(new Error("Missing API key"));
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }

    const {
      prompt,
      sourceImageBase64,
      sourceMimeType = "image/png",
      mode = "create",
      imageSize = "1K",
      aspectRatio = "16:9",
    } = req.body as {
      prompt?: string;
      sourceImageBase64?: string;
      sourceMimeType?: string;
      mode?: "create" | "edit" | "high-res";
      imageSize?: "1K" | "2K" | "4K";
      aspectRatio?: "1:1" | "16:9" | "4:3" | "3:4" | "9:16";
    };

    if (!prompt?.trim()) {
      res.status(400).json({ error: "An image prompt is required." });
      return;
    }

    try {
      const selectedModel =
        mode === "high-res" ? "gemini-3-pro-image" : "gemini-nano-banana-2.1";

      const parts: Array<Record<string, unknown>> = [];
      if (sourceImageBase64) {
        const cleanData = sourceImageBase64.includes(",")
          ? sourceImageBase64.split(",")[1]
          : sourceImageBase64;
        parts.push({
          inlineData: {
            data: cleanData,
            mimeType: sourceMimeType,
          },
        });
      }
      parts.push({ text: prompt.trim() });

      const config: Record<string, unknown> = {
        imageConfig: {
          aspectRatio,
          ...(mode === "high-res" ? { imageSize } : {}),
        },
      };

      const response = await ai.models.generateContent({
        model: selectedModel,
        contents: { parts },
        config,
      });

      let imageUrl: string | null = null;
      let textOutput = "";

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType || "image/png";
          imageUrl = `data:${mime};base64,${part.inlineData.data}`;
        } else if (part.text) {
          textOutput += part.text;
        }
      }

      if (!imageUrl) {
        res.status(502).json({
          error: textOutput || "The image model did not return an image asset.",
        });
        return;
      }

      res.json({
        imageUrl,
        caption: textOutput.trim(),
        modelUsed: selectedModel,
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // 5. Video Generation & Image Animation (gemini-omni-1.2-flash via Interactions API)
  app.post("/api/videos/generate", async (req, res) => {
    if (!isGeminiConfigured()) {
      const err = formatGeminiError(new Error("Missing API key"));
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }

    const {
      prompt,
      imageBase64,
      imageMimeType = "image/png",
      aspectRatio = "16:9",
      duration = "6s",
    } = req.body as {
      prompt?: string;
      imageBase64?: string;
      imageMimeType?: string;
      aspectRatio?: "16:9" | "9:16";
      duration?: string;
    };

    if (!prompt?.trim()) {
      res.status(400).json({ error: "A description prompt is required for video generation." });
      return;
    }

    const validAspect = aspectRatio === "9:16" ? "9:16" : "16:9";

    try {
      const input = imageBase64
        ? [
            {
              type: "image" as const,
              mime_type: imageMimeType,
              data: imageBase64.includes(",") ? imageBase64.split(",")[1] : imageBase64,
            },
            {
              type: "text" as const,
              text: prompt.trim(),
            },
          ]
        : prompt.trim();

      const interaction = await ai.interactions.create(
        {
          model: "gemini-omni-1.2-flash",
          input,
          background: false,
          store: false,
          stream: false,
          response_format: {
            type: "video",
            aspect_ratio: validAspect,
            duration,
            resolution: "720p",
          },
        },
        { timeout: 300000 }
      );

      const videoPart = interaction.output_video;
      if (!videoPart?.data) {
        res.status(502).json({ error: "No video stream returned by gemini-omni-1.2-flash." });
        return;
      }

      const mime = videoPart.mime_type || "video/mp4";
      res.json({
        videoUrl: `data:${mime};base64,${videoPart.data}`,
        mimeType: mime,
        modelUsed: "gemini-omni-1.2-flash",
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // 6. Personalized Lesson Path Generator (Structured JSON)
  app.post("/api/lessons/generate", async (req, res) => {
    if (!isGeminiConfigured()) {
      const err = formatGeminiError(new Error("Missing API key"));
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }

    const { topic, subject = "General", gradeLevel = "High School / University" } = req.body as {
      topic?: string;
      subject?: string;
      gradeLevel?: string;
    };

    if (!topic?.trim()) {
      res.status(400).json({ error: "A learning topic is required." });
      return;
    }

    try {
      const parsed = await generateStructuredJsonWithFallback({
        prompt: `Design a motivating, structured 4-step personalized lesson path on "${topic.trim()}" in ${subject} for a learner at the "${gradeLevel}" level. Each module should build cleanly on the previous one, include clear concept explanations, an illustrative example, a tutor discussion prompt, and a quick check question with its answer.`,
        schemaHint: `{
  "title": "string",
  "description": "string",
  "difficulty": "string",
  "modules": [
    {
      "id": "mod-1",
      "title": "string",
      "estimatedMinutes": 10,
      "coreIdea": "string",
      "example": "string",
      "tutorPrompt": "string",
      "checkQuestion": "string",
      "checkAnswer": "string"
    }
  ]
}`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            description: { type: Type.STRING },
            difficulty: { type: Type.STRING },
            modules: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  title: { type: Type.STRING },
                  estimatedMinutes: { type: Type.INTEGER },
                  coreIdea: { type: Type.STRING },
                  example: { type: Type.STRING },
                  tutorPrompt: { type: Type.STRING },
                  checkQuestion: { type: Type.STRING },
                  checkAnswer: { type: Type.STRING },
                },
                required: [
                  "id",
                  "title",
                  "estimatedMinutes",
                  "coreIdea",
                  "example",
                  "tutorPrompt",
                  "checkQuestion",
                  "checkAnswer",
                ],
              },
            },
          },
          required: ["title", "description", "difficulty", "modules"],
        },
      });

      res.json(parsed);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // 7. Instant Low-Latency Practice Answer Check
  app.post("/api/practice/check", async (req, res) => {
    if (!isGeminiConfigured()) {
      const err = formatGeminiError(new Error("Missing API key"));
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }

    const { question, expectedAnswer, studentAnswer } = req.body as {
      question?: string;
      expectedAnswer?: string;
      studentAnswer?: string;
    };

    if (!question || !studentAnswer?.trim()) {
      res.status(400).json({ error: "Question and student answer are required." });
      return;
    }

    try {
      const parsed = await generateStructuredJsonWithFallback({
        preferFast: true,
        prompt: `Question: ${question}\nReference Answer: ${expectedAnswer || "Evaluate conceptually"}\nStudent's Attempt: ${studentAnswer}\n\nProvide brief, encouraging, accurate feedback on whether the student's answer is correct or partially correct, and explain the exact next thought if anything needs adjustment.`,
        schemaHint: `{ "isCorrect": true, "feedback": "string" }`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            isCorrect: { type: Type.BOOLEAN },
            feedback: { type: Type.STRING },
          },
          required: ["isCorrect", "feedback"],
        },
      });

      res.json(parsed);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // Setup Vite middleware in development or static serving in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const server = http.createServer(app);

  // WebSocket Server for Real-Time Gemini Live Voice Tutoring (/ws/live)
  const wss = new WebSocketServer({ server, path: "/ws/live" });

  wss.on("connection", async (clientWs: WebSocket, request) => {
    if (!isGeminiConfigured()) {
      clientWs.send(
        JSON.stringify({
          type: "error",
          error: "Gemini API key is missing. Add GEMINI_API_KEY in Settings > Secrets.",
        })
      );
      clientWs.close();
      return;
    }

    const reqUrl = new URL(request.url || "/ws/live", `http://${request.headers.host || "localhost"}`);
    const voiceName = reqUrl.searchParams.get("voice") || "Zephyr";
    const subject = reqUrl.searchParams.get("subject") || "General";

    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosed = false;

    try {
      liveSession = await liveAi.live.connect({
        model: "gemini-4-live",
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: `${buildSparkSystemInstruction({ subject })} Keep spoken explanations conversational, clear, and concise so the student can easily follow along aloud.`,
        },
        callbacks: {
          onopen: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: "ready" }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;

            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: "inputTranscript",
                  text: content.inputTranscription.text,
                })
              );
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: "outputTranscript",
                  text: content.outputTranscription.text,
                })
              );
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(
                  JSON.stringify({
                    type: "audio",
                    data: part.inlineData.data,
                  })
                );
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ type: "interrupted" }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ type: "turnComplete" }));
            }
          },
          onerror: (err) => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: "error",
                  error: err instanceof Error ? err.message : "Live voice session error.",
                })
              );
            }
          },
          onclose: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: "closed" }));
              clientWs.close();
            }
          },
        },
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: "error", error: formatted.message }));
        clientWs.close();
      }
      return;
    }

    clientWs.on("message", (raw) => {
      if (!liveSession || isClosed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          video?: string;
          mimeType?: string;
          text?: string;
        };

        if (msg.audio) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" },
          });
        } else if (msg.video) {
          liveSession.sendRealtimeInput({
            video: { data: msg.video, mimeType: msg.mimeType || "image/jpeg" },
          });
        } else if (msg.text) {
          liveSession.sendRealtimeInput({
            text: msg.text,
          });
        }
      } catch (err) {
        console.error("Error forwarding Live API message:", err);
      }
    });

    clientWs.on("close", () => {
      isClosed = true;
      try {
        liveSession?.close();
      } catch {
        // ignore close errors
      }
    });
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`SPARK 2.0 server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
