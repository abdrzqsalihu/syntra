/** The two notes that say someone is at the door. Made in the browser: no file to load. */
const PREF = "syntra-join-sound";

export function joinSoundOn(): boolean {
  try {
    return localStorage.getItem(PREF) !== "off";
  } catch {
    return true;
  }
}

export function setJoinSound(on: boolean) {
  try {
    localStorage.setItem(PREF, on ? "on" : "off");
  } catch {}
}

let ctx: AudioContext | null = null;

export async function playKnock(speakerId?: string): Promise<void> {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx ??= new Ctx();
    // Through the speaker chosen for the call, where the browser can.
    const sink = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (speakerId && speakerId !== "default") await sink.setSinkId?.(speakerId).catch(() => {});
    if (ctx.state !== "running") await ctx.resume();
    [587.33, 880].forEach((hz, i) => {
      const at = ctx!.currentTime + i * 0.16;
      const tone = ctx!.createOscillator();
      const level = ctx!.createGain();
      tone.frequency.value = hz;
      level.gain.setValueAtTime(0, at);
      level.gain.linearRampToValueAtTime(0.16, at + 0.015);
      level.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
      tone.connect(level).connect(ctx!.destination);
      tone.start(at);
      tone.stop(at + 0.5);
    });
  } catch {
    /* no audio: the request is still on screen */
  }
}
