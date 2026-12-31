/**
 * A browser notification, if the person has allowed them. Returns a function
 * that takes it away again (the thing it was about has been dealt with).
 */
export function desktopNotify(title: string, { body, tag, onClick }: { body: string; tag: string; onClick?: () => void }): () => void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return () => {};
  try {
    const n = new Notification(title, { body, tag, icon: "/icon-192x192.png" });
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
    return () => n.close();
  } catch {
    // Android only allows them from the service worker.
    const worker = navigator.serviceWorker?.ready;
    worker?.then((r) => r.showNotification(title, { body, tag, icon: "/icon-192x192.png", data: { url: window.location.href } })).catch(() => {});
    return () => void worker?.then((r) => r.getNotifications({ tag })).then((all) => all.forEach((n) => n.close())).catch(() => {});
  }
}
