import React, { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Film, History, PlaySquare, ChevronRight, Activity } from "lucide-react";
import { cn } from "@/lib/utils";

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col md:flex-row dark">
      {/* Sidebar */}
      <aside className="w-full md:w-64 border-r border-border bg-card/50 backdrop-blur-xl flex-shrink-0 flex flex-col">
        <div className="p-6 border-b border-border flex items-center gap-3">
          <div className="bg-primary/20 p-2 rounded-lg text-primary">
            <Film size={24} />
          </div>
          <div>
            <h1 className="font-bold text-lg tracking-tight text-white">AutoReel AI</h1>
            <p className="text-xs text-muted-foreground font-mono">STUDIO DASHBOARD</p>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-2">
          <Link href="/" className={cn(
            "flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 group",
            location === "/" ? "bg-primary/10 text-primary border border-primary/20 shadow-[0_0_15px_rgba(139,92,246,0.1)]" : "text-muted-foreground hover:bg-secondary/50 hover:text-white"
          )}>
            <PlaySquare size={18} className={cn("transition-colors", location === "/" ? "text-primary" : "group-hover:text-white")} />
            <span className="font-medium">Generator</span>
            {location === "/" && <ChevronRight size={16} className="ml-auto opacity-50" />}
          </Link>
          
          <Link href="/jobs" className={cn(
            "flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 group",
            location.startsWith("/jobs") ? "bg-primary/10 text-primary border border-primary/20 shadow-[0_0_15px_rgba(139,92,246,0.1)]" : "text-muted-foreground hover:bg-secondary/50 hover:text-white"
          )}>
            <History size={18} className={cn("transition-colors", location.startsWith("/jobs") ? "text-primary" : "group-hover:text-white")} />
            <span className="font-medium">Job History</span>
            {location.startsWith("/jobs") && <ChevronRight size={16} className="ml-auto opacity-50" />}
          </Link>
        </nav>

        <div className="p-4 border-t border-border">
          <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-secondary/30 border border-border/50">
            <div className="flex items-center gap-2">
              <Activity size={14} className="text-emerald-400" />
              <span className="text-xs font-medium text-emerald-400">System Online</span>
            </div>
            <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-primary/5 via-background to-background">
        {children}
      </main>
    </div>
  );
}
