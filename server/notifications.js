// Estado y utilidades de notificaciones (en memoria)
export let notifications = [];
export let loginLogs = [];
// Map<email, Set<res>> para conexiones SSE por usuario
const clients = new Map();

export function registerSseClient(email, res) {
  if (!clients.has(email)) clients.set(email, new Set());
  clients.get(email).add(res);
}
export function removeSseClient(email, res) {
  const set = clients.get(email);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) clients.delete(email);
}

export function addNotification(to, type, message, meta = {}) {
  const n = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    to,
    type,
    message,
    meta,
    createdAt: new Date().toISOString(),
    read: false
  };
  notifications.unshift(n);
  console.log('[NOTIFICATION][ADD]', { to, type, message, meta, total: notifications.length });
  const set = clients.get(to);
  if (set && set.size) {
    const payload = `event: notification\n` +
      `data: ${JSON.stringify(n)}\n\n`;
    for (const res of set) {
      try { res.write(payload); } catch (e) { console.warn('[NOTIFICATION][SSE_WRITE_ERROR]', e); }
    }
  }
  return n;
}

export function getNotificationsFor(email) {
  return notifications.filter(n => n.to === email).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function markRead(id, email) {
  const n = notifications.find(x => x.id === Number(id) && x.to === email);
  if (n) n.read = true;
  return !!n;
}

export function markAllRead(email) {
  let count = 0;
  notifications.forEach(n => {
    if (n.to === email && !n.read) { n.read = true; count++; }
  });
  return count;
}

export function addLoginLog(email) {
  const log = { id: Date.now(), email, at: new Date().toISOString() };
  loginLogs.push(log);
  console.log('[LOGIN][LOG]', log);
  return log;
}

export function getLoginLogs(email) {
  return loginLogs.filter(l => !email || l.email === email).sort((a, b) => (a.at < b.at ? 1 : -1));
}

export function getSseClientCount(email) {
  const set = clients.get(email);
  return set ? set.size : 0;
}
