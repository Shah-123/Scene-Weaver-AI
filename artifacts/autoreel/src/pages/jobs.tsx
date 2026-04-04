import { useListJobs } from "@workspace/api-client-react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Loader2, Clock, CheckCircle2, XCircle, Film, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";

type Job = {
  id: number;
  topic: string;
  niche?: string | null;
  tone?: string | null;
  style?: string | null;
  status: string;
  title?: string | null;
  createdAt: string;
};

const StatusIcon = ({ status }: { status: string }) => {
  if (status === "done") return <CheckCircle2 size={14} className="text-emerald-400" />;
  if (status === "error") return <XCircle size={14} className="text-red-400" />;
  return <Clock size={14} className="text-primary animate-pulse" />;
};

const StatusBadge = ({ status }: { status: string }) => {
  const variants: Record<string, string> = {
    done: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
    error: "bg-red-500/10 text-red-400 border-red-500/20",
    pending: "bg-primary/10 text-primary border-primary/20",
  };
  return (
    <span className={`text-xs px-2 py-1 rounded-lg border font-mono ${variants[status] ?? variants.pending}`}>
      {status}
    </span>
  );
};

export function Jobs() {
  const { data: jobs, isLoading, error } = useListJobs();

  return (
    <div className="flex flex-col h-full overflow-auto">
      <div className="border-b border-border p-6">
        <h2 className="text-xl font-bold text-white">Job History</h2>
        <p className="text-muted-foreground text-sm mt-1">All past video generation runs</p>
      </div>

      <div className="p-6 max-w-4xl mx-auto w-full">
        {isLoading && (
          <div className="flex items-center justify-center py-16">
            <Loader2 size={24} className="animate-spin text-primary" />
          </div>
        )}
        {error && (
          <div className="text-red-400 text-sm text-center py-8">Failed to load jobs</div>
        )}
        {jobs && jobs.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Film size={40} className="text-muted-foreground/30 mb-4" />
            <p className="text-muted-foreground font-medium">No jobs yet</p>
            <p className="text-muted-foreground/60 text-sm mt-1">Generate your first video to see it here</p>
          </div>
        )}
        {jobs && jobs.length > 0 && (
          <div className="space-y-3">
            {[...(jobs as Job[])].reverse().map((job, idx) => (
              <motion.div
                key={job.id}
                data-testid={`row-job-${job.id}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.04 }}
              >
                <Link href={`/jobs/${job.id}`}>
                  <div className="flex items-center gap-4 bg-card/50 border border-border hover:border-primary/30 hover:bg-card/80 rounded-xl p-4 transition-all cursor-pointer group">
                    <div className="bg-secondary/40 rounded-lg p-3">
                      <Film size={18} className="text-primary" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-white font-medium text-sm truncate">
                          {job.title ?? job.topic}
                        </p>
                        <StatusBadge status={job.status} />
                      </div>
                      <div className="flex items-center gap-3 mt-1">
                        <span className="text-muted-foreground text-xs truncate">{job.topic}</span>
                        {job.niche && <Badge variant="secondary" className="text-xs">{job.niche}</Badge>}
                        {job.style && <span className="text-muted-foreground/50 text-xs font-mono">{job.style}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 flex-shrink-0">
                      <StatusIcon status={job.status} />
                      <span className="text-muted-foreground text-xs">
                        {new Date(job.createdAt).toLocaleDateString()}
                      </span>
                      <ChevronRight size={16} className="text-muted-foreground/40 group-hover:text-primary transition-colors" />
                    </div>
                  </div>
                </Link>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
