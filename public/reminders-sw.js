self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const action = event.notification.data.action;
      const url = "/?reminder=" + encodeURIComponent(action);
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      if (windows.length) {
        const client = windows[0];
        client.postMessage({ reminderAction: action });
        await client.focus();
      } else {
        await self.clients.openWindow(url);
      }
    })(),
  );
});
