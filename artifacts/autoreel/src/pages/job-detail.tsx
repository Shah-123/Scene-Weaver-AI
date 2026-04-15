import { useGetJob, getGetJobQueryKey } from "@workspace/api-client-react";
import { useParams, Link } from "wouter";
import { motion } from "framer-motion";
import { Loader2, ArrowLeft, Film, Volume2, VolumeX, Play, CheckCircle2, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState, useRef } from "react";

type Scene = {
  scene_id: number;
  narration: string;
  visual_prompt: string;
  duration_hint_seconds: number;
};

type SceneImage = {
  scene_id: number;
  b64_json: string;
  mimeType: string;
};

export function JobDetail() {
  const { id } = useParams<{ id: string }>();
  const jobId = Number(id);
  const { data: job, isLoading } = useGetJob(jobId, {
    query: { enabled: !!jobId, queryKey: getGetJobQueryKey(jobId) },
  });
  const [speakingSceneId, setSpeakingSceneId] = useState<number | null>(null);
  const [isSpeakingAll, setIsSpeakingAll] = useState(false);
  const isSpeakingAllRef = useRef(false);
  const [isStitching, setIsStitching] = useState(false);
  const [stitchError, setStitchError] = useState<string | null>(null);
  const currentUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  const downloadVideo = async () => {
    if (!jobId || isStitching) return;
    setIsStitching(true);
    setStitchError(null);
    try {
      const res = await fetch(`/api/autoreel/jobs/${jobId}/stitch`, { method: "POST" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `Server error ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `autoreel-job-${jobId}.mp4`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setStitchError(err instanceof Error ? err.message : "Failed to stitch video");
    } finally {
      setIsStitching(false);
    }
  };

  const script = job?.script ? (() => {
    try { return JSON.parse(job.script); } catch { return null; }
  })() : null;

  const sceneImages: SceneImage[] = job?.scene_images ? (() => {
    try { return JSON.parse(job.scene_images); } catch { return []; }
  })() : [];

  const speakNarration = (text: string, sceneId: number) => {
    if (!window.speechSynthesis) return;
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

  const playAll = async () => {
    if (!script?.scenes) return;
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
      
      // Check if we should still be speaking (in case Stop was clicked during the previous scene)
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      
      setSpeakingSceneId(scene.scene_id);
      await new Promise<void>((resolve) => {
        const u = new SpeechSynthesisUtterance(scene.narration);
        u.rate = 1.1;
        
        // Critical: Store reference to prevent garbage collection
        currentUtteranceRef.current = u;
        
        u.onend = () => {
          currentUtteranceRef.current = null;
          resolve();
        };
        u.onerror = () => {
          currentUtteranceRef.current = null;
          resolve();
        };
        
        window.speechSynthesis.speak(u);
      });
    }
    
    setIsSpeakingAll(false);
    isSpeakingAllRef.current = false;
    setSpeakingSceneId(null);
  };

  return (
    <div className="flex flex-col h-full overflow-auto">
      <div className="border-b border-border p-6 flex items-center gap-4">
        <Link href="/jobs">
          <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-white">
            <ArrowLeft size={16} className="mr-1" /> Back
          </Button>
        </Link>
        <div className="flex-1">
          <h2 className="text-xl font-bold text-white">
            {job?.title ?? job?.topic ?? "Job Details"}
          </h2>
          {job && (
            <div className="flex items-center gap-2 mt-1">
              <span className={`text-xs font-mono px-2 py-0.5 rounded-lg border ${
                job.status === "done" ? "text-emerald-400 border-emerald-500/20 bg-emerald-500/10" : "text-primary border-primary/20 bg-primary/10"
              }`}>{job.status}</span>
              {job.style && <span className="text-muted-foreground text-xs">{job.style}</span>}
              {job.tone && <span className="text-muted-foreground text-xs">{job.tone}</span>}
            </div>
          )}
        </div>
        {script?.scenes?.length > 0 && (
          <div className="flex items-center gap-2">
            <Button
              data-testid="button-play-all-detail"
              variant="outline"
              size="sm"
              onClick={playAll}
              className="border-primary/30 text-primary hover:bg-primary/10"
            >
              {isSpeakingAll ? <VolumeX size={14} className="mr-1" /> : <Play size={14} className="mr-1" />}
              {isSpeakingAll ? "Stop" : "Play All"}
            </Button>
            {sceneImages.length === script.scenes.length && (
              <Button
                data-testid="button-download-video"
                size="sm"
                onClick={downloadVideo}
                disabled={isStitching}
                className="bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-60"
              >
                {isStitching
                  ? <><Loader2 size={14} className="mr-1 animate-spin" /> Stitching…</>
                  : <><Download size={14} className="mr-1" /> Download Video</>}
              </Button>
            )}
          </div>
        )}
        {stitchError && (
          <p className="text-red-400 text-xs mt-1">{stitchError}</p>
        )}
      </div>

      <div className="p-6 max-w-5xl mx-auto w-full">
        {isLoading && (
          <div className="flex items-center justify-center py-16">
            <Loader2 size={24} className="animate-spin text-primary" />
          </div>
        )}

        {job && !script && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Film size={40} className="text-muted-foreground/30 mb-4" />
            <p className="text-muted-foreground">No script data available for this job</p>
          </div>
        )}

        {script && (
          <>
            {/* Script header */}
            <div className="bg-card/50 border border-border rounded-2xl p-5 mb-6">
              <div className="flex items-start gap-3">
                <div className="bg-primary/10 p-2 rounded-lg">
                  <Film size={18} className="text-primary" />
                </div>
                <div className="flex-1">
                  <h3 className="text-white font-bold">{script.title}</h3>
                  <p className="text-primary text-sm mt-1 italic">"{script.hook}"</p>
                  <p className="text-muted-foreground text-sm mt-2 pt-2 border-t border-border">{script.cta}</p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-border">
                <div className="text-center">
                  <p className="text-2xl font-bold text-white">{script.scenes?.length ?? 0}</p>
                  <p className="text-muted-foreground text-xs">Scenes</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold text-white">{sceneImages.length}</p>
                  <p className="text-muted-foreground text-xs">Images</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold text-white">
                    {script.scenes?.reduce((acc: number, s: Scene) => acc + (s.duration_hint_seconds ?? 0), 0).toFixed(0)}s
                  </p>
                  <p className="text-muted-foreground text-xs">Duration</p>
                </div>
              </div>
            </div>

            {/* Scenes grid */}
            <h4 className="font-semibold text-white mb-4">Storyboard</h4>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {script.scenes.map((scene: Scene, idx: number) => {
                const img = sceneImages.find((i) => i.scene_id === scene.scene_id);
                return (
                  <motion.div
                    key={scene.scene_id}
                    data-testid={`card-scene-detail-${scene.scene_id}`}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: idx * 0.05 }}
                    className="flex flex-col bg-card/60 border border-border rounded-xl overflow-hidden"
                  >
                    <div className="relative bg-secondary/30 overflow-hidden" style={{ aspectRatio: "9/16" }}>
                      {img ? (
                        <img
                          src={`data:${img.mimeType};base64,${img.b64_json}`}
                          alt={`Scene ${scene.scene_id}`}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <span className="text-muted-foreground/30 font-mono text-2xl font-bold">{idx + 1}</span>
                        </div>
                      )}
                      <div className="absolute top-2 left-2 bg-black/60 backdrop-blur-sm rounded-lg px-2 py-1">
                        <span className="text-white text-xs font-mono font-bold">S{scene.scene_id}</span>
                      </div>
                      <div className="absolute top-2 right-2 bg-black/60 backdrop-blur-sm rounded-lg px-2 py-1">
                        <span className="text-muted-foreground text-xs font-mono">{scene.duration_hint_seconds}s</span>
                      </div>
                      {img && (
                        <div className="absolute bottom-2 right-2 bg-emerald-500/20 border border-emerald-500/30 rounded-lg p-1">
                          <CheckCircle2 size={12} className="text-emerald-400" />
                        </div>
                      )}
                    </div>
                    <div className="p-3 flex flex-col gap-2 flex-1">
                      <p className="text-white text-xs font-medium leading-relaxed line-clamp-3">{scene.narration}</p>
                      {img && (
                        <Button
                          data-testid={`button-speak-detail-${scene.scene_id}`}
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
          </>
        )}
      </div>
    </div>
  );
}
