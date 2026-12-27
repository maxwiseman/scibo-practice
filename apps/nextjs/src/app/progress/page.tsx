import { Navigation } from "~/components/navigation";
import { Progress } from "./progress";

export const metadata = { title: "Progress" };

export default function ProgressPage() {
  return (
    <>
      <main className="page-width flex flex-1 flex-col py-10 sm:py-16">
        <Progress />
      </main>
      <Navigation />
    </>
  );
}
