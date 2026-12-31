/** What to tell someone whose camera or microphone can't be used, from the browser's own error. */
export type DeviceIssue = "blocked" | "missing" | "busy" | "failed" | null;

export function deviceIssue(error: unknown, allowed: boolean): DeviceIssue {
  if (!allowed) return "blocked";
  if (!error) return null;
  const { name = "", message = "" } = error as { name?: string; message?: string };
  if (name === "NotAllowedError" || name === "SecurityError" || /permission|not allowed/i.test(message)) return "blocked";
  if (name === "NotFoundError" || name === "OverconstrainedError" || /not found/i.test(message)) return "missing";
  if (name === "NotReadableError" || name === "AbortError" || /in use|could not start/i.test(message)) return "busy";
  return "failed";
}

export function deviceProblem(camera: DeviceIssue, microphone: DeviceIssue): { title: string; body: string } | null {
  const issue = camera ?? microphone;
  if (!issue) return null;
  const same = camera === microphone;
  const what = same ? "Camera and microphone" : camera ? "Camera" : "Microphone";
  switch (issue) {
    case "blocked":
      return { title: same ? "Camera or microphone blocked." : `${what} blocked.`, body: "Allow access from the icon in your browser's address bar so people can see and hear you." };
    case "missing":
      return { title: same ? "No camera or microphone found." : `No ${what.toLowerCase()} found.`, body: "Plug one in or pick another. You can still join without it." };
    case "busy":
      return { title: `${what} busy.`, body: "Another app may be using it. Close that app and try again." };
    case "failed":
      return { title: `${what} didn't start.`, body: "Try again, or pick another device. You can still join without it." };
  }
}
