import { Router } from "express";
import { db } from "@workspace/db";
import { jobsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { ai } from "@workspace/integrations-gemini-ai";
import { generateImage } from "@workspace/integrations-gemini-ai/image";
import { textToSpeech } from "@workspace/integrations-openai-ai-server/audio";
import {
  GenerateScriptBody,
  GenerateSceneImageBody,
  CreateJobBody,
  UpdateJobBody,
  GetJobParams,
  UpdateJobParams,
} from "@workspace/api-zod";

const router = Router();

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

    const styleGuides: Record<string, string> = {
      cinematic: "cinematic lighting, dramatic composition, film grain, ultra-detailed, 4K, no text, no watermarks",
      anime: "anime art style, vibrant colors, detailed illustration, no text, no watermarks",
      illustration: "digital illustration, painterly style, rich colors, detailed, no text, no watermarks",
      photorealistic: "photorealistic, sharp focus, natural lighting, ultra-detailed, 4K, no text, no watermarks",
    };

    const styleGuide = styleGuides[style ?? "cinematic"] ?? styleGuides.cinematic;
    const fullPrompt = `${visual_prompt}. ${styleGuide}. Vertical format 9:16 aspect ratio. High quality.`;

    const { b64_json, mimeType } = await generateImage(fullPrompt);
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

export default router;
