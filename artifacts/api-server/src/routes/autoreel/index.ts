import { Router } from "express";
import { db } from "@workspace/db";
import { jobsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { ai } from "@workspace/integrations-gemini-ai";
import { generateImage as generateImageGemini } from "@workspace/integrations-gemini-ai/image";
import { generateImageBuffer } from "@workspace/integrations-openai-ai-server/image";
import { textToSpeech } from "@workspace/integrations-openai-ai-server/audio";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  GenerateScriptBody,
  GenerateSceneImageBody,
  CreateJobBody,
  UpdateJobBody,
  GetJobParams,
  UpdateJobParams,
} from "@workspace/api-zod";

const router = Router();

// ---------------------------------------------------------------------------
// Image generation helpers
// ---------------------------------------------------------------------------

/**
 * Words/phrases that reliably trigger DALL-E 3's safety filter in visual prompts.
 * Each entry maps a regex to a safe replacement.
 */
const DALLE_SAFETY_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bextreme\s+close[-\s]?up\b/gi, "tight close-up"],
  [/\bextreme\b/gi, "intense"],
  [/\bblood(y|ied|shed)?\b/gi, "dramatic"],
  [/\bviolent(ly)?\b/gi, "intense"],
  [/\bexplosi[ove]+n?\b/gi, "burst of energy"],
  [/\battack(ing|ed|s)?\b/gi, "movement"],
  [/\bkill(ing|ed|er|s)?\b/gi, "action"],
  [/\bwar\b/gi, "conflict"],
  [/\bdeath\b/gi, "transformation"],
  [/\bdead\b/gi, "still"],
  [/\bcorpse\b/gi, "figure"],
  [/\bweapon(s|ry)?\b/gi, "object"],
  [/\bgun(s|fire|shot)?\b/gi, "tool"],
  [/\bknife\b/gi, "blade"],
  [/\bsword\b/gi, "blade"],
  [/\bfire\b/gi, "light"],
  [/\bflames?\b/gi, "glow"],
  [/\bdangerous?\b/gi, "bold"],
  [/\bthreat(ening)?\b/gi, "powerful"],
  [/\bvictim\b/gi, "person"],
  [/\btorture\b/gi, "struggle"],
  [/\bhorrifyi?n?g?\b/gi, "dramatic"],
  [/\bnaked\b/gi, ""],
  [/\bnude\b/gi, ""],
];

/**
 * Sanitize a visual prompt to reduce DALL-E 3 safety rejections.
 * Adds a safe-content preamble and replaces known trigger terms.
 */
function sanitizeDallePrompt(prompt: string): string {
  let safe = prompt;
  for (const [pattern, replacement] of DALLE_SAFETY_REPLACEMENTS) {
    safe = safe.replace(pattern, replacement);
  }
  // Prepend a safety anchor that nudges DALL-E toward SFW interpretation
  return `Safe-for-all-audiences illustration: ${safe}`;
}

/**
 * Minimal fallback prompt used when the full prompt is rejected by safety filter.
 * Built from only the style description so it's guaranteed safe.
 */
function buildFallbackPrompt(style: string): string {
  const fallbacks: Record<string, string> = {
    cinematic: "Safe-for-all-audiences illustration: Cinematic wide shot of a modern urban skyline at golden hour, dramatic lighting, film grain, 4K, no text",
    anime: "Safe-for-all-audiences illustration: Anime-style scene of a character standing in a peaceful Japanese garden, vibrant colors, no text",
    illustration: "Safe-for-all-audiences illustration: Digital painting of a serene mountain landscape at sunset, rich colors, no text",
    photorealistic: "Safe-for-all-audiences illustration: Photorealistic image of a modern office workspace with natural lighting, 4K, no text",
  };
  return fallbacks[style] ?? fallbacks["cinematic"];
}

/**
 * Unified image generator — selects provider based on IMAGE_PROVIDER env var.
 * Defaults to "openai" (DALL-E 3). Set IMAGE_PROVIDER=gemini to use Gemini.
 * For OpenAI: sanitizes the prompt first, and retries with a safe fallback
 * if the safety filter still rejects it.
 */
async function generateImage(
  prompt: string,
  style = "cinematic"
): Promise<{ b64_json: string; mimeType: string }> {
  const provider = (process.env.IMAGE_PROVIDER ?? "openai").toLowerCase().trim();

  if (provider === "gemini") {
    return generateImageGemini(prompt);
  }

  // --- OpenAI DALL-E 3 with safety-aware prompt handling ---
  const sanitizedPrompt = sanitizeDallePrompt(prompt);

  try {
    const imageBuffer = await generateImageBuffer(sanitizedPrompt, "1024x1024");
    return { b64_json: imageBuffer.toString("base64"), mimeType: "image/png" };
  } catch (err: unknown) {
    // Check if this is a content policy rejection (400) — retry with a safe fallback
    const isSafetyRejection =
      err instanceof Error &&
      (err.message.includes("safety") ||
        err.message.includes("rejected") ||
        err.message.includes("400") ||
        (err as { status?: number }).status === 400);

    if (isSafetyRejection) {
      const fallback = buildFallbackPrompt(style);
      const fallbackBuffer = await generateImageBuffer(fallback, "1024x1024");
      return {
        b64_json: fallbackBuffer.toString("base64"),
        mimeType: "image/png",
      };
    }
    throw err;
  }
}



router.post("/generate-script", async (req, res) => {
  try {
    const body = GenerateScriptBody.parse(req.body);
    const { topic, niche, tone = "educational", style = "cinematic" } = body;

    const systemPrompt = `You are a YouTube Shorts script writer. Generate a punchy, retention-optimized script for a 60-second vertical video.

Rules:
- Generate a scroll-stopping hook in the first 3 seconds
- Each scene narration must be 8-15 words to match a 3-5 second visual beat
- Visual prompts must be camera-direction-aware (e.g., 'Extreme close-up of...')
- Must produce exactly 6-8 scenes
- Output ONLY valid JSON, no markdown fences, no prose
- Style preset: ${style}
- Tone: ${tone}
${niche ? `- Niche: ${niche}` : ""}

Output JSON schema:
{
  "title": "string",
  "hook": "string",
  "scenes": [
    {
      "scene_id": number,
      "narration": "string (8-15 words)",
      "visual_prompt": "string (detailed cinematic prompt)",
      "duration_hint_seconds": number
    }
  ],
  "cta": "string"
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        { role: "user", parts: [{ text: `Create a YouTube Shorts script about: ${topic}` }] },
      ],
      config: {
        systemInstruction: systemPrompt,
        maxOutputTokens: 8192,
        temperature: 0.8,
        responseMimeType: "application/json",
      },
    });

    const text = response.text;
    if (!text) {
      throw new Error("No text response from Gemini");
    }

    let script;
    try {
      script = JSON.parse(text);
    } catch {
      const match = text.match(/\{[\s\S]*\}/);
      if (match) {
        script = JSON.parse(match[0]);
      } else {
        throw new Error("Could not parse JSON from response");
      }
    }

    res.json(script);
  } catch (err) {
    req.log.error({ err }, "Error generating script");
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to generate script" });
  }
});

router.post("/generate-image", async (req, res) => {
  try {
    const body = GenerateSceneImageBody.parse(req.body);
    const { visual_prompt, style = "cinematic", scene_id } = body;

    // Strong, hyper-specific style anchors — identical wording reused for EVERY scene
    // so all images in a storyboard share the same visual fingerprint.
    const styleGuides: Record<string, string> = {
      cinematic:
        "STYLE: cinematic film still, anamorphic lens, golden hour side-lighting, " +
        "shallow depth of field, muted earth tones, heavy film grain, no text, no watermarks, " +
        "consistent color grade across all scenes",
      anime:
        "STYLE: anime illustration, Makoto Shinkai color palette, cel-shaded, " +
        "soft pastel backgrounds, bold outlines, vibrant but harmonious tones, " +
        "no text, no watermarks, consistent art style across all scenes",
      illustration:
        "STYLE: professional digital illustration, painterly brushwork, warm rich colors, " +
        "detailed environment, storybook aesthetic, no text, no watermarks, " +
        "consistent illustration style across all scenes",
      photorealistic:
        "STYLE: hyperrealistic photography, 85mm portrait lens, natural studio lighting, " +
        "sharp focus, true-to-life colors, no text, no watermarks, " +
        "consistent photographic look across all scenes",
    };

    const styleGuide = styleGuides[style ?? "cinematic"] ?? styleGuides["cinematic"];
    const fullPrompt =
      `${visual_prompt}. ${styleGuide}. ` +
      `Vertical format 9:16 aspect ratio. High quality. Single coherent scene.`;

    const { b64_json, mimeType } = await generateImage(fullPrompt, style ?? "cinematic");
    res.json({ b64_json, mimeType, scene_id });
  } catch (err) {
    req.log.error({ err }, "Error generating image");
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to generate image" });
  }
});

router.get("/jobs", async (req, res) => {
  try {
    const jobs = await db.select().from(jobsTable).orderBy(jobsTable.createdAt);
    res.json(jobs.map(j => ({
      ...j,
      createdAt: j.createdAt.toISOString(),
      updatedAt: j.updatedAt.toISOString(),
    })));
  } catch (err) {
    req.log.error({ err }, "Error listing jobs");
    res.status(500).json({ error: "Failed to list jobs" });
  }
});

router.post("/jobs", async (req, res) => {
  try {
    const body = CreateJobBody.parse(req.body);
    const [job] = await db.insert(jobsTable).values({
      topic: body.topic,
      niche: body.niche ?? null,
      tone: body.tone ?? null,
      style: body.style ?? null,
      status: "pending",
    }).returning();

    res.status(201).json({
      ...job,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Error creating job");
    res.status(500).json({ error: "Failed to create job" });
  }
});

router.get("/jobs/:jobId", async (req, res) => {
  try {
    const { jobId } = GetJobParams.parse({ jobId: Number(req.params.jobId) });
    const [job] = await db.select().from(jobsTable).where(eq(jobsTable.id, jobId));
    if (!job) {
      res.status(404).json({ error: "Job not found" });
      return;
    }
    res.json({
      ...job,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Error getting job");
    res.status(500).json({ error: "Failed to get job" });
  }
});

router.patch("/jobs/:jobId", async (req, res) => {
  try {
    const { jobId } = UpdateJobParams.parse({ jobId: Number(req.params.jobId) });
    const body = UpdateJobBody.parse(req.body);

    const updateData: Record<string, unknown> = {
      updatedAt: new Date(),
    };
    if (body.status !== undefined) updateData.status = body.status;
    if (body.title !== undefined) updateData.title = body.title;
    if (body.script !== undefined) updateData.script = body.script;
    if (body.scene_images !== undefined) updateData.scene_images = body.scene_images;

    const [job] = await db.update(jobsTable)
      .set(updateData)
      .where(eq(jobsTable.id, jobId))
      .returning();

    if (!job) {
      res.status(404).json({ error: "Job not found" });
      return;
    }

    res.json({
      ...job,
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    });
  } catch (err) {
    req.log.error({ err }, "Error updating job");
    res.status(500).json({ error: "Failed to update job" });
  }
});

// ---------------------------------------------------------------------------
// Video stitching
// ---------------------------------------------------------------------------

function ffmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    proc.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    proc.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg error (code ${code}): ${stderr.slice(-400)}`)),
    );
    proc.on("error", (err) =>
      reject(new Error(`ffmpeg not found. Install FFmpeg and add it to PATH.\n${err.message}`)),
    );
  });
}

/**
 * Uses ffprobe to get the duration of a media file in seconds.
 */
function getMediaDuration(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const proc = spawn("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      filePath,
    ]);
    let output = "";
    proc.stdout.on("data", (d) => (output += d.toString()));
    proc.on("close", (code) => {
      const duration = parseFloat(output.trim());
      if (code === 0 && !isNaN(duration)) resolve(duration);
      else reject(new Error(`ffprobe error getting duration for ${filePath}`));
    });
    proc.on("error", (err) => reject(err));
  });
}

/**
 * POST /api/autoreel/jobs/:jobId/stitch
 *
 * Stitches all generated scene images + narration audio into a
 * vertical 1080x1920 MP4 (YouTube-Shorts ready) and streams it to the client.
 *
 * Requirements:
 *   - FFmpeg must be installed and available in system PATH.
 *   - The job must have `script` and `scene_images` saved (run generate-script
 *     and generate-image for all scenes first).
 */
router.post("/jobs/:jobId/stitch", async (req, res) => {
  const jobId = Number(req.params.jobId);
  const tmpDir = path.join(os.tmpdir(), `autoreel-job-${jobId}-${Date.now()}`);
  const TRANSITION_DURATION = 0.5; // 0.5s crossfade

  try {
    // 1. Load job from DB
    const [job] = await db.select().from(jobsTable).where(eq(jobsTable.id, jobId));
    if (!job) {
      res.status(404).json({ error: "Job not found" });
      return;
    }
    if (!job.script || !job.scene_images) {
      res.status(400).json({
        error: "Job is missing script or scene images. Generate both before stitching.",
      });
      return;
    }

    // 2. Parse stored JSON
    const script = JSON.parse(job.script) as {
      scenes: Array<{
        scene_id: number;
        narration: string;
        duration_hint_seconds: number;
      }>;
    };
    const sceneImages = JSON.parse(job.scene_images) as Array<{
      scene_id: number;
      b64_json: string;
      mimeType: string;
    }>;

    fs.mkdirSync(tmpDir, { recursive: true });
    req.log.info({ jobId, tmpDir }, "Stitching video — saving scene assets");

    const clips: Array<{ path: string; vDuration: number }> = [];

    // 3. Per-scene: save image + generate TTS audio + create clip
    for (const scene of script.scenes) {
      const sceneImage = sceneImages.find((img) => img.scene_id === scene.scene_id);
      if (!sceneImage) {
        req.log.warn({ scene_id: scene.scene_id }, "No image for scene, skipping");
        continue;
      }

      const imagePath = path.join(tmpDir, `scene_${scene.scene_id}.png`);
      const audioPath = path.join(tmpDir, `narration_${scene.scene_id}.wav`);
      const clipPath  = path.join(tmpDir, `clip_${scene.scene_id}.mp4`);

      // Save the base64 image as PNG
      fs.writeFileSync(imagePath, Buffer.from(sceneImage.b64_json, "base64"));

      // Generate TTS narration (WAV) using standard tts-1
      req.log.info({ scene_id: scene.scene_id, voice: "onyx" }, "Generating OpenAI TTS-1 narration");
      // Use "onyx" by default as requested/standard
      const audioBuffer = await textToSpeech(scene.narration, "onyx", "wav");
      fs.writeFileSync(audioPath, audioBuffer);

      // Combine image + audio into a vertical MP4 clip
      await ffmpeg([
        "-y",
        "-loop", "1",
        "-i", imagePath,
        "-i", audioPath,
        "-c:v", "libx264",
        "-tune", "stillimage",
        "-c:a", "aac",
        "-b:a", "192k",
        "-pix_fmt", "yuv420p",
        "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black",
        "-r", "30", // Consistent 30fps for transitions
        "-shortest",
        clipPath,
      ]);

      const duration = await getMediaDuration(clipPath);
      clips.push({ path: clipPath, vDuration: duration });
      req.log.info({ scene_id: scene.scene_id, duration }, "Scene clip created");
    }

    if (clips.length === 0) {
      res.status(400).json({ error: "No scene clips could be created" });
      return;
    }

    // 4. Implement transitions using filter_complex
    // We only apply transitions if more than 1 clip
    const outputPath = path.join(tmpDir, `autoreel-${jobId}.mp4`);
    
    if (clips.length === 1) {
       fs.copyFileSync(clips[0].path, outputPath);
    } else {
      req.log.info({ clipCount: clips.length }, "Applying transitions and stitching video");
      
      const args: string[] = ["-y"];
      clips.forEach(c => {
        args.push("-i", c.path);
      });

      let filterComplex = "";
      let lastVideoLabel = "0:v";
      let lastAudioLabel = "0:a";
      let currentOffset = 0;

      for (let i = 1; i < clips.length; i++) {
        // Offset for the next transition is cumulative: 
        // end time of previous combined stream - TRANSITION_DURATION
        currentOffset += clips[i-1].vDuration - TRANSITION_DURATION;
        
        const nextVideoLabel = `v_trans_${i}`;
        const nextAudioLabel = `a_trans_${i}`;
        
        filterComplex += `[${lastVideoLabel}][${i}:v]xfade=transition=fade:duration=${TRANSITION_DURATION}:offset=${currentOffset.toFixed(3)}[${nextVideoLabel}];`;
        filterComplex += `[${lastAudioLabel}][${i}:a]acrossfade=d=${TRANSITION_DURATION}[${nextAudioLabel}];`;
        
        lastVideoLabel = nextVideoLabel;
        lastAudioLabel = nextAudioLabel;
      }

      await ffmpeg([
        ...args,
        "-filter_complex", filterComplex,
        "-map", `[${lastVideoLabel}]`,
        "-map", `[${lastAudioLabel}]`,
        "-c:v", "libx264",
        "-preset", "veryfast", // Balance speed/quality
        "-c:a", "aac",
        "-b:a", "192k",
        outputPath,
      ]);
    }

    req.log.info({ outputPath }, "Video stitch with transitions complete");

    // 5. Stream the final video back as a download
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="autoreel-job-${jobId}.mp4"`,
    );
    const readStream = fs.createReadStream(outputPath);
    readStream.pipe(res);
    readStream.on("end", () => {
      // Cleanup temp directory after download completes
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });
    readStream.on("error", () => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });
  } catch (err) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    req.log.error({ err }, "Error stitching video");
    res.status(500).json({
      error: err instanceof Error ? err.message : "Failed to stitch video",
    });
  }
});

export default router;
