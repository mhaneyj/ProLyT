// ProLyt service worker: shows phone notifications and opens the right screen when one is tapped.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: "ProLyt", body: event.data ? event.data.text() : "" }; }
  const title = d.title || "ProLyt";
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || "",
    icon: "/brand-icon?s=192",
    badge: "/brand-icon?s=192",
    tag: d.tag || undefined,
    renotify: Boolean(d.tag),
    data: { url: d.url || "/home" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/home", self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin && "focus" in w) { await w.focus(); if ("navigate" in w) await w.navigate(url); return; }
    }
    await self.clients.openWindow(url);
  })());
});
