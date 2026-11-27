import { setEnabled, unlock } from "cuelume";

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
 * Turns sound on or off and remembers it. Turning on unlocks audio inside the click that asked for
 * it, and trusts that over the request: if the browser won't play sound, it stays off.
 */
export async function setSound(on: boolean): Promise<boolean> {
  const enabled = on && (await unlock());
  setEnabled(enabled);
  try {
    localStorage.setItem(KEY, enabled ? "on" : "off");
  } catch {
    // Storage blocked: the setting lasts for this page only.
  }
  return enabled;
}
