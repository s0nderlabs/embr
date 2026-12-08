/*
  The speaker: sound on or off (his ask, Dec 8: "do we have toggle to turn off or on the sound?").
  A page that makes sound needs a way to stop it that a visitor can find; before this the only
  switches were the lab panel and ?sound=0. It stands beside the lamp wherever the lamp is, and the
  choice is kept between visits with the rest of the stage.

  Drawn on the lamp's canvas (24, line 1.9) since the two are a pair: a speaker, with two waves
  when it is on and a small cross in their place when it is off.
*/
import { cue, setSound } from "../fx/sound";
import { setStage, useStage } from "../lib/stage";

export function SoundDisc() {
  const { sound } = useStage();
  return (
    <button
      type="button"
      className="disc sound-disc"
      data-on={sound ? "" : undefined}
      // it speaks for itself: turning sound on answers with a tap, turning it off is already quiet
      data-own-sound=""
      // one fixed name, and the pressed state says whether it is on
      aria-pressed={sound}
      aria-label="Sound"
      title={sound ? "Sound on" : "Sound off"}
      onClick={() => {
        if (!sound) {
          setSound(true);
          cue("tap");
        }
        setStage({ sound: !sound });
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4.4 9.7h3.1l4.3-3.6v11.8l-4.3-3.6H4.4Z" />
        <path className="sd-waves" d="M15.3 9.4a3.9 3.9 0 0 1 0 5.2M17.9 6.9a7.4 7.4 0 0 1 0 10.2" />
        <path className="sd-cross" d="m15.6 9.9 4.2 4.2M19.8 9.9l-4.2 4.2" />
      </svg>
    </button>
  );
}
