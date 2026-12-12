import { Player } from "@/components/Player";
import { TopBar } from "@/components/TopBar";
import { Workspace } from "@/components/Workspace";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col lg:h-screen">
      <TopBar />
      <Workspace />
      <Player />
    </div>
  );
}
