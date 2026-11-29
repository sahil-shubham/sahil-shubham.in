import { play, setEnabled, unlock } from "cuelume";

/** The visitor's choice, kept across visits. Cuelume itself remembers nothing. */
const KEY = "sound";

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

/**
 * Turns sound on or off and remembers it. Turning on plays the switch's cue inside the click, which
 * is also what starts audio, then trusts the browser over the request: if it won't play sound, sound
 * stays off. Turning off is silent.
 */
export async function setSound(on: boolean): Promise<boolean> {
  setEnabled(on);
  if (on) play("toggle");
  const enabled = on && (await unlock());
  if (!enabled) setEnabled(false);
  try {
    localStorage.setItem(KEY, enabled ? "on" : "off");
  } catch {
    // Storage blocked: the setting lasts for this page only.
  }
  return enabled;
}
