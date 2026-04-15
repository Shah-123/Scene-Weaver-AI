import { useState, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  useGenerateScript,
  useGenerateSceneImage,
  useCreateJob,
  useUpdateJob,
  useListJobs,
} from "@workspace/api-client-react";
import { Loader2, Zap, Image, Mic, CheckCircle2, AlertCircle, Volume2, VolumeX, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";

type Scene = {
  scene_id: number;
  narration: string;
  visual_prompt: string;
  duration_hint_seconds: number;
};

type VideoScript = {
  title: string;
  hook: string;
  scenes: Scene[];
  cta: string;
};

type SceneImage = {
  scene_id: number;
  b64_json: string;
  mimeType: string;
};

type PipelineStage = "idle" | "script" | "images" | "saving" | "done" | "error";

const STAGE_LABELS: Record<PipelineStage, string> = {
  idle: "Ready",
  script: "Writing Script",
  images: "Generating Images",
  saving: "Saving Job",
  done: "Complete",
  error: "Error",
};

export function Home() {
  const { toast } = useToast();
  const [topic, setTopic] = useState("");
  const [niche, setNiche] = useState("");
  const [tone, setTone] = useState<string>("educational");
  const [style, setStyle] = useState<string>("cinematic");
  const [stage, setStage] = useState<PipelineStage>("idle");
  const [script, setScript] = useState<VideoScript | null>(null);
  const [sceneImages, setSceneImages] = useState<SceneImage[]>([]);
  const [currentImageScene, setCurrentImageScene] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [speakingSceneId, setSpeakingSceneId] = useState<number | null>(null);
  const [isSpeakingAll, setIsSpeakingAll] = useState(false);
  const isSpeakingAllRef = useRef(false);
  const currentUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  const generateScript = useGenerateScript();
  const generateImage = useGenerateSceneImage();
  const createJob = useCreateJob();
  const updateJob = useUpdateJob();
  const { refetch: refetchJobs } = useListJobs({ query: { enabled: false } });

  const handleGenerate = useCallback(async () => {
    if (!topic.trim()) {
      toast({ title: "Topic required", description: "Enter a topic to generate a video." });
      return;
    }
    setStage("script");
    setScript(null);
    setSceneImages([]);
    setErrorMsg("");
    setCurrentImageScene(0);

    try {
      const result = await generateScript.mutateAsync({
        data: { topic: topic.trim(), niche: niche || undefined, tone: tone as "educational" | "entertaining" | "motivational", style: style as "cinematic" | "anime" | "illustration" | "photorealistic" },
      });
      setScript(result as VideoScript);
      setStage("images");

      const images: SceneImage[] = [];
      const scenes = (result as VideoScript).scenes;
      for (let i = 0; i < scenes.length; i++) {
        setCurrentImageScene(i + 1);
        const scene = scenes[i];
        const imgResult = await generateImage.mutateAsync({
          data: { visual_prompt: scene.visual_prompt, style, scene_id: scene.scene_id },
        });
        const img = imgResult as { b64_json: string; mimeType: string; scene_id: number };
        images.push({ scene_id: scene.scene_id, b64_json: img.b64_json, mimeType: img.mimeType });
        setSceneImages([...images]);
      }

      setStage("saving");
      const job = await createJob.mutateAsync({
        data: { topic: topic.trim(), niche: niche || undefined, tone, style },
      });
      await updateJob.mutateAsync({
        jobId: (job as { id: number }).id,
        data: {
          status: "done",
          title: (result as VideoScript).title,
          script: JSON.stringify(result),
          scene_images: JSON.stringify(images),
        },
      });
      await refetchJobs();
      setStage("done");
    } catch (err) {
      setStage("error");
      setErrorMsg(err instanceof Error ? err.message : "Generation failed");
    }
  }, [topic, niche, tone, style, generateScript, generateImage, createJob, updateJob, refetchJobs, toast]);

  const speakNarration = (text: string, sceneId: number) => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    if (speakingSceneId === sceneId) {
      setSpeakingSceneId(null);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.1;
    utterance.onend = () => setSpeakingSceneId(null);
    setSpeakingSceneId(sceneId);
    window.speechSynthesis.speak(utterance);
    currentUtteranceRef.current = utterance;
  };

  const playAllNarrations = async () => {
    if (!script) return;
    if (isSpeakingAll) {
      window.speechSynthesis.cancel();
      setIsSpeakingAll(false);
      isSpeakingAllRef.current = false;
      setSpeakingSceneId(null);
      return;
    }
    
    setIsSpeakingAll(true);
    isSpeakingAllRef.current = true;
    
    for (const scene of script.scenes) {
      if (!isSpeakingAllRef.current) break;
      
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      setSpeakingSceneId(scene.scene_id);
      
      await new Promise<void>((resolve) => {
        const utterance = new SpeechSynthesisUtterance(scene.narration);
        utterance.rate = 1.1;
        
        currentUtteranceRef.current = utterance;
        
        utterance.onend = () => {
          currentUtteranceRef.current = null;
          resolve();
        };
        utterance.onerror = () => {
          currentUtteranceRef.current = null;
          resolve();
        };
        
        window.speechSynthesis.speak(utterance);
      });
    }
    
    setIsSpeakingAll(false);
    isSpeakingAllRef.current = false;
    setSpeakingSceneId(null);
  };

  const isPending = stage === "script" || stage === "images" || stage === "saving";

  return (
    <div className="flex flex-col h-full overflow-auto">
      <div className="border-b border-border p-6">
        <h2 className="text-xl font-bold text-white">Video Generator</h2>
        <p className="text-muted-foreground text-sm mt-1">Transform any topic into a YouTube Short with AI-generated scenes</p>
      </div>

      <div className="p-6 max-w-5xl mx-auto w-full">
        {/* Input Form */}
        <div className="bg-card/50 border border-border rounded-2xl p-6 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div className="md:col-span-2">
              <Label htmlFor="topic-input" className="text-sm font-medium text-muted-foreground mb-2 block">Topic *</Label>
              <Input
                id="topic-input"
                data-testid="input-topic"
                placeholder="e.g. The dark side of social media algorithms"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                disabled={isPending}
                className="bg-secondary/30 border-border text-white placeholder:text-muted-foreground/50"
              />
            </div>
            <div>
              <Label htmlFor="niche-input" className="text-sm font-medium text-muted-foreground mb-2 block">Niche (optional)</Label>
              <Input
                id="niche-input"
                data-testid="input-niche"
                placeholder="e.g. Tech, Finance, Health"
                value={niche}
                onChange={(e) => setNiche(e.target.value)}
                disabled={isPending}
                className="bg-secondary/30 border-border text-white placeholder:text-muted-foreground/50"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-sm font-medium text-muted-foreground mb-2 block">Tone</Label>
                <Select value={tone} onValueChange={setTone} disabled={isPending}>
                  <SelectTrigger data-testid="select-tone" className="bg-secondary/30 border-border text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="educational">Educational</SelectItem>
                    <SelectItem value="entertaining">Entertaining</SelectItem>
                    <SelectItem value="motivational">Motivational</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-sm font-medium text-muted-foreground mb-2 block">Style</Label>
                <Select value={style} onValueChange={setStyle} disabled={isPending}>
                  <SelectTrigger data-testid="select-style" className="bg-secondary/30 border-border text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cinematic">Cinematic</SelectItem>
                    <SelectItem value="anime">Anime</SelectItem>
                    <SelectItem value="illustration">Illustration</SelectItem>
                    <SelectItem value="photorealistic">Photorealistic</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <Button
            data-testid="button-generate"
            onClick={handleGenerate}
            disabled={isPending || !topic.trim()}
            className="w-full bg-primary hover:bg-primary/90 text-white font-semibold py-3 rounded-xl"
            size="lg"
          >
            {isPending ? (
              <><Loader2 size={18} className="animate-spin mr-2" /> {STAGE_LABELS[stage]}...</>
            ) : (
              <><Zap size={18} className="mr-2" /> Generate Video</>
            )}
          </Button>
        </div>

        {/* Pipeline Progress */}
        <AnimatePresence>
          {stage !== "idle" && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="bg-card/50 border border-border rounded-2xl p-5 mb-6"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold text-white text-sm uppercase tracking-widest">Pipeline</h3>
                {stage === "error" && <span className="text-destructive text-sm">{errorMsg}</span>}
              </div>
              <div className="grid grid-cols-4 gap-3">
                {[
                  { id: "script", label: "Script", icon: Zap, activeStages: ["script"] },
                  { id: "images", label: `Images${stage === "images" ? ` (${currentImageScene}/${script?.scenes.length ?? "?"})` : ""}`, icon: Image, activeStages: ["images"] },
                  { id: "voiceover", label: "Voiceover", icon: Mic, activeStages: ["done"] },
                  { id: "done", label: "Complete", icon: CheckCircle2, activeStages: ["done"] },
                ].map((step) => {
                  const isActive = step.activeStages.includes(stage);
                  const isDone = (
                    (step.id === "script" && ["images", "saving", "done"].includes(stage)) ||
                    (step.id === "images" && ["saving", "done"].includes(stage)) ||
                    (step.id === "voiceover" && stage === "done") ||
                    (step.id === "done" && stage === "done")
                  );
                  const isError = stage === "error";
                  const Icon = isError && isActive ? AlertCircle : step.icon;
                  return (
                    <div key={step.id} className={`flex flex-col items-center gap-2 p-3 rounded-xl border transition-all ${
                      isDone ? "border-emerald-500/30 bg-emerald-500/10" :
                      isActive ? "border-primary/30 bg-primary/10" :
                      "border-border bg-secondary/20"
                    }`}>
                      <div className={`p-2 rounded-lg ${isDone ? "text-emerald-400" : isActive ? "text-primary" : "text-muted-foreground"}`}>
                        {isActive && !isDone ? (
                          <Loader2 size={18} className="animate-spin" />
                        ) : (
                          <Icon size={18} />
                        )}
                      </div>
                      <span className={`text-xs font-medium text-center ${isDone ? "text-emerald-400" : isActive ? "text-primary" : "text-muted-foreground"}`}>
                        {step.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Script Info */}
        <AnimatePresence>
          {script && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-card/50 border border-border rounded-2xl p-5 mb-6"
            >
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-white font-bold text-lg">{script.title}</h3>
                  <p className="text-primary text-sm mt-1 italic">"{script.hook}"</p>
                </div>
                {stage === "done" && (
                  <Button
                    data-testid="button-play-all"
                    variant="outline"
                    size="sm"
                    onClick={playAllNarrations}
                    className="border-primary/30 text-primary hover:bg-primary/10"
                  >
                    {isSpeakingAll ? <VolumeX size={14} className="mr-1" /> : <Play size={14} className="mr-1" />}
                    {isSpeakingAll ? "Stop" : "Play All"}
                  </Button>
                )}
              </div>
              <p className="text-muted-foreground text-sm mt-2 border-t border-border pt-2">{script.cta}</p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Scene Storyboard Grid */}
        <AnimatePresence>
          {script && script.scenes.length > 0 && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold text-white">Storyboard</h3>
                <span className="text-xs text-muted-foreground font-mono">{sceneImages.length}/{script.scenes.length} scenes generated</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {script.scenes.map((scene, idx) => {
                  const img = sceneImages.find((i) => i.scene_id === scene.scene_id);
                  const isCurrentlyGenerating = stage === "images" && currentImageScene === idx + 1;
                  return (
                    <motion.div
                      key={scene.scene_id}
                      data-testid={`card-scene-${scene.scene_id}`}
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: idx * 0.05 }}
                      className="flex flex-col bg-card/60 border border-border rounded-xl overflow-hidden group"
                    >
                      {/* Image area - 9:16 aspect ratio */}
                      <div className="relative bg-secondary/30 overflow-hidden" style={{ aspectRatio: "9/16" }}>
                        {img ? (
                          <img
                            src={`data:${img.mimeType};base64,${img.b64_json}`}
                            alt={`Scene ${scene.scene_id}`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-3">
                            {isCurrentlyGenerating ? (
                              <>
                                <Loader2 size={24} className="animate-spin text-primary" />
                                <span className="text-xs text-primary font-mono">Generating...</span>
                              </>
                            ) : (
                              <div className="text-muted-foreground/30 font-mono text-2xl font-bold">
                                {idx + 1}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="absolute top-2 left-2 bg-black/60 backdrop-blur-sm rounded-lg px-2 py-1">
                          <span className="text-white text-xs font-mono font-bold">S{scene.scene_id}</span>
                        </div>
                        <div className="absolute top-2 right-2 bg-black/60 backdrop-blur-sm rounded-lg px-2 py-1">
                          <span className="text-muted-foreground text-xs font-mono">{scene.duration_hint_seconds}s</span>
                        </div>
                      </div>

                      {/* Scene info */}
                      <div className="p-3 flex flex-col gap-2 flex-1">
                        <p className="text-white text-xs font-medium leading-relaxed line-clamp-3">{scene.narration}</p>
                        {img && (
                          <Button
                            data-testid={`button-speak-${scene.scene_id}`}
                            variant="ghost"
                            size="sm"
                            onClick={() => speakNarration(scene.narration, scene.scene_id)}
                            className={`w-full mt-auto text-xs border border-border/50 hover:border-primary/30 hover:text-primary transition-colors ${speakingSceneId === scene.scene_id ? "text-primary border-primary/30 bg-primary/10" : "text-muted-foreground"}`}
                          >
                            {speakingSceneId === scene.scene_id ? <VolumeX size={12} className="mr-1" /> : <Volume2 size={12} className="mr-1" />}
                            {speakingSceneId === scene.scene_id ? "Stop" : "Speak"}
                          </Button>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
