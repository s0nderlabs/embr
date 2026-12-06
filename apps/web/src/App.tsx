import { lazy, Suspense, useMemo, useState } from "react";
import { type GpuId, REAL_GPUS } from "@embr/client";
import { useChipData, useLock } from "./chip/model";
import { SignSheet } from "./chip/SignSheet";
import { useLiveStream } from "./lib/data";
import { Fx } from "./fx/Cursor";
import { BARE, FRAMED, setStage, useStage } from "./lib/stage";
import { useWalletAddress } from "./wallet/store";
import { WalletRoot } from "./wallet/WalletRoot";
import { Guide } from "./guide/Guide";
import { ApproveHost } from "./home/AgentAsk";
import { Home } from "./home/Home";

// The lab's own chrome (mock control, comment tool) never ships: this import is dropped from a
// production build unless the mock flag is set on purpose.
const LAB = import.meta.env.DEV || import.meta.env.VITE_EMBR_MOCK === "1";
const LabChrome = LAB ? lazy(() => import("./lab/LabChrome")) : null;

export function App() {
  const stage = useStage();
  // the lab: the stage's fixture wallet; live: the connected wallet (src/wallet)
  const wallet = useWalletAddress();
  useLiveStream(wallet);

  const data = useChipData(stage.gpu);
  const lock = useLock(stage.gpu, data.series, data.today?.value);
  const [review, setReview] = useState(false);

  const gpus = useMemo<GpuId[]>(
    () => (data.config?.gpus.filter((g) => !g.demo).map((g) => g.id) ?? [...REAL_GPUS]) as GpuId[],
    [data.config],
  );

  return (
    <>
      <Home gpu={stage.gpu} gpus={gpus} onGpu={(g) => setStage({ gpu: g })} data={data} lock={lock} onReview={() => setReview(true)} wallet={wallet} />
      <Guide />
      <Fx cursor={FRAMED ? "off" : stage.cursor} sound={stage.sound} />
      <SignSheet open={review} onClose={() => setReview(false)} lock={lock} gpu={stage.gpu} wallet={wallet} />
      <ApproveHost wallet={wallet} />
      <WalletRoot />
      {LabChrome && !BARE ? (
        <Suspense fallback={null}>
          <LabChrome />
        </Suspense>
      ) : null}
    </>
  );
}
