/* Custom push & interactive notification handlers imported by the Vite PWA service worker. */

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { title: 'Task Reminder', body: event.data.text() };
    }
  }

  const title = typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : 'Task Reminder';
  const body = typeof payload.body === 'string' ? payload.body : '';
  const data = {
    url: typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/',
    convId: typeof payload.convId === 'string' ? payload.convId : '',
    taskId: typeof payload.taskId === 'string' ? payload.taskId : '',
    repeat: typeof payload.repeat === 'string' ? payload.repeat : 'none',
  };

  const options = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag || (data.taskId ? `task-reminder-${data.taskId}` : `task-reminder-${Date.now()}`),
    renotify: true,
    requireInteraction: true,
    vibrate: [220, 100, 220, 100, 320],
    data,
    actions:
      data.taskId && data.convId
        ? [
            { action: 'complete', title: 'Done' },
            { action: 'snooze', title: '+5m' },
          ]
        : [],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const action = event.action || 'open';
  const data = notification.data || {};
  notification.close();

  const targetUrl = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      const message = {
        type: 'REMINDER_ACTION',
        action,
        convId: data.convId || '',
        taskId: data.taskId || '',
      };

      // Focus an existing app window if open
      for (const client of windowClients) {
        if ('focus' in client) {
          if (data.convId && data.taskId) {
            client.postMessage(message);
          }
          return client.focus();
        }
      }

      // Otherwise open a fresh window with query params so the app handles the action on load
      if (self.clients.openWindow) {
        if (data.convId && data.taskId && (action === 'complete' || action === 'snooze')) {
          const sep = targetUrl.includes('?') ? '&' : '?';
          const q = `${sep}reminderAction=${encodeURIComponent(action)}&convId=${encodeURIComponent(data.convId)}&taskId=${encodeURIComponent(data.taskId)}`;
          return self.clients.openWindow(`${targetUrl}${q}`);
        }
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
