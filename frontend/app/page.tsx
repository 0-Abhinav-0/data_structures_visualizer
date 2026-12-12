import { CodeEditor } from "@/components/CodeEditor";
import { InputPanel } from "@/components/InputPanel";
import { Player } from "@/components/Player";
import { TopBar } from "@/components/TopBar";
import { Visualization } from "@/components/Visualization";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col lg:h-screen">
      <TopBar />
      <main className="grid flex-1 grid-cols-[minmax(0,1fr)] gap-3 p-3 lg:min-h-0 lg:grid-cols-[minmax(380px,42%)_minmax(0,1fr)] lg:overflow-hidden">
        {/* On short windows this column scrolls inside itself instead of spilling over the player */}
        <section className="flex min-h-0 min-w-0 flex-col gap-3 lg:overflow-y-auto" aria-label="Code">
          <InputPanel />
          <div className="min-h-[320px] flex-1 lg:min-h-[260px]">
            <CodeEditor />
          </div>
        </section>
        <section className="min-h-0 min-w-0 overflow-y-auto" aria-label="Visualization">
          <Visualization />
        </section>
      </main>
      <Player />
    </div>
  );
}
