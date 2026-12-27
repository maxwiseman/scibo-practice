import { Suspense } from "react";

import { Loading } from "~/components/controls";
import { HomeClient } from "./client";

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <HomeClient />
    </Suspense>
  );
}
