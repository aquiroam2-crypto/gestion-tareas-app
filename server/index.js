import express from 'express';
import cors from 'cors';
import { sendReminderEmail } from './email.js';
import authRoutes, { users as usersState } from './auth.js';
import groupRoutes, { groups as groupsState } from './groups.js';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { addNotification, getNotificationsFor, markRead, markAllRead, registerSseClient, removeSseClient } from './notifications.js';
import { notifications as notifState, loginLogs as loginLogState } from './notifications.js';
import { Storage } from '@google-cloud/storage';
import { getSseClientCount } from './notifications.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

const app = express();
// CORS dinámico
const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').filter(Boolean);
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : {}));
app.use(express.json());
app.use((req, _res, next) => { console.log('[REQ]', req.method, req.url); next(); });
app.use('/uploads', express.static(uploadsDir));

// Google Cloud Storage setup (opcional)
const GCS_BUCKET = process.env.GCS_BUCKET;
const GCS_PREFIX = process.env.GCS_PREFIX || '';
let storage = null;
if (GCS_BUCKET) {
  storage = new Storage(); // requiere GOOGLE_APPLICATION_CREDENTIALS configurado en Cloud Run o variable embebida
  console.log('[GCS] Bucket configurado:', GCS_BUCKET);
}

// Multer: memoria si subimos a GCS, disco si local
let upload;
if (GCS_BUCKET) {
  upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
} else {
  const disk = multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadsDir),
    filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
  });
  upload = multer({ storage: disk, limits: { fileSize: 25 * 1024 * 1024 } });
}

async function saveFileAndGetUrl(file) {
  if (!file) return { filename: null, url: null };
  if (!GCS_BUCKET) {
    return { filename: file.filename, url: `/uploads/${file.filename}` };
  }
  // Subir a GCS
  const bucket = storage.bucket(GCS_BUCKET);
  const gcsName = `${GCS_PREFIX}${Date.now()}-${file.originalname}`;
  const blob = bucket.file(gcsName);
  await blob.save(file.buffer, { contentType: file.mimetype, public: true, resumable: false });
  const publicUrl = `https://storage.googleapis.com/${GCS_BUCKET}/${encodeURIComponent(gcsName)}`;
  return { filename: gcsName, url: publicUrl };
}

// Estado en memoria
let tasks = [];
let dependencies = [];
let reminders = [];

// Crear tarea: multer primero para parsear form-data
app.post('/api/tasks', upload.any(), authorizeRole('admin'), async (req, res) => {
  console.log('BODY (parsed by multer):', req.body);
  console.log('FILES (if any):', req.files);
  const { title = '', status = '', dueDate = '', comment = '', email = '', groupId = '' } = req.body;
  if (!title) return res.status(400).json({ error: 'Título requerido' });
  if (!email || !groupId) return res.status(400).json({ error: 'email y groupId requeridos' });
  // Seleccionar específicamente el campo pdf
  let picked = null;
  if (Array.isArray(req.files)) {
    picked = req.files.find(f => f.fieldname === 'pdf') || null;
  }
  if (!picked && req.file) picked = req.file;
  const stored = await saveFileAndGetUrl(picked);
  console.log('[TASK][PDF_STORED]', { original: picked?.originalname, savedName: stored.filename, url: stored.url });
  const numericGroupId = Number(groupId);
  const task = { id: Date.now(), title, status, dueDate, comment, pdf: stored.filename, pdfUrl: stored.url, submissions: [], groupId: numericGroupId };
  tasks.push(task);
  console.log('TASK SAVED:', task);

  // Determinar destinatarios
  let baseGroup = groupsState.find(g => g.id === numericGroupId) || null;
  const adminGroups = (groupsState || []).filter(g => Array.isArray(g.members) && g.members.some(m => m.email === email && m.role === 'admin'));
  const groupsForNotify = [];
  if (baseGroup) groupsForNotify.push(baseGroup);
  adminGroups.forEach(g => { if (!groupsForNotify.includes(g)) groupsForNotify.push(g); });
  const recipientsSet = new Set();
  groupsForNotify.forEach(g => g.members.forEach(m => { if (m?.email) recipientsSet.add(m.email); }));
  const recipients = Array.from(recipientsSet);
  console.log('[task_created] notificando a', recipients);
  if (recipients.length === 0) {
    console.warn('[task_created] No hay destinatarios. Verifica miembros del grupo.');
  } else {
    recipients.forEach(r => addNotification(r, 'task_created', `Nueva tarea: ${task.title}${task.dueDate ? ` (fecha límite ${task.dueDate})` : ''}`, { taskId: task.id, groupId: numericGroupId }));
  }
  return res.json(task);
});

// Listar tareas
app.get('/api/tasks', (req, res) => {
  res.json(tasks);
});

// Editar tarea
app.put('/api/tasks/:id', (req, res) => {
  const id = Number(req.params.id);
  const { title, status } = req.body;
  tasks = tasks.map(t => t.id === id ? { ...t, title, status } : t);
  res.json({ success: true });
});

// Eliminar tarea
// app.delete('/api/tasks/:id', (req, res) => {
//   const id = Number(req.params.id);
//   tasks = tasks.filter(t => t.id !== id);
//   dependencies = dependencies.filter(dep => dep.taskId !== id && dep.dependsOn !== id);
//   res.json({ success: true });
// });

// Crear dependencia
app.post('/api/dependencies', (req, res) => {
  const { taskId, dependsOn } = req.body;
  dependencies.push({ taskId, dependsOn });
  res.json({ success: true });
});

// Listar dependencias
app.get('/api/dependencies', (req, res) => {
  res.json(dependencies);
});

// Crear recordatorio
app.post('/api/reminders', (req, res) => {
  const { taskId, email, remindAt } = req.body;
  reminders.push({ id: Date.now(), taskId, email, remindAt, sent: false });
  res.json({ success: true });
});

// Listar recordatorios
app.get('/api/reminders', (req, res) => {
  res.json(reminders);
});

// Notificaciones: lista
app.get('/api/notifications', (req, res) => {
  const email = (req.query.email || '').toString();
  if (!email) return res.status(400).json({ error: 'email requerido' });
  res.json(getNotificationsFor(email));
});

// Notificaciones: marcar leída
app.post('/api/notifications/:id/read', (req, res) => {
  const email = (req.body.email || req.query.email || '').toString();
  const ok = markRead(req.params.id, email);
  if (!ok) return res.status(404).json({ error: 'No encontrada' });
  res.json({ success: true });
});

// Notificaciones: marcar todas
app.post('/api/notifications/read-all', (req, res) => {
  const email = (req.body.email || req.query.email || '').toString();
  if (!email) return res.status(400).json({ error: 'email requerido' });
  const count = markAllRead(email);
  res.json({ success: true, count });
});

// Notificaciones: SSE
app.get('/api/notifications/stream', (req, res) => {
  const email = (req.query.email || '').toString();
  if (!email) return res.status(400).end();
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'Access-Control-Allow-Origin': '*'
  });
  res.write('\n');
  registerSseClient(email, res);
  req.on('close', () => removeSseClient(email, res));
});

// Mock envío de correo (ahora con Nodemailer)
setInterval(async () => {
  const now = Date.now();
  for (const rem of reminders) {
    if (!rem.sent && new Date(rem.remindAt).getTime() <= now) {
      const task = tasks.find(t => t.id === rem.taskId);
      try {
        await sendReminderEmail(rem.email, task ? task.title : 'Tarea', rem.remindAt);
        console.log(`Email enviado a ${rem.email} para tarea ${rem.taskId}`);
        rem.sent = true;
      } catch (err) {
        console.error('Error enviando email:', err);
      }
    }
  }
}, 60000);

// Middleware de autorización por rol
function authorizeRole(role) {
  return (req, res, next) => {
    // Priorizar adminEmail para operaciones administradas (como calificar)
    const email = req.body.adminEmail || req.body.email || req.query.adminEmail || req.query.email;
    const rawGroupId = req.body.groupId || req.query.groupId;
    const groupId = typeof rawGroupId === 'string' ? Number(rawGroupId) : rawGroupId;

    let group = groupsState.find(g => g.id === groupId);
    if (!group && email) {
      const candidates = groupsState.filter(g => Array.isArray(g.members) && g.members.some(m => m.email === email && m.role === role));
      if (candidates.length === 1) group = candidates[0];
    }
    if (!group) {
      console.warn('authorizeRole: grupo no encontrado', { email, rawGroupId, groupId });
      return res.status(403).json({ error: 'Grupo no encontrado' });
    }
    const member = group.members.find(m => m.email === email);
    if (!member || member.role !== role) return res.status(403).json({ error: 'Permiso denegado' });
    next();
  };
}

app.use('/api/auth', authRoutes);
app.use('/api/groups', groupRoutes);

// Proteger eliminación de tareas
app.delete('/api/tasks/:id', authorizeRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  tasks = tasks.filter(t => t.id !== id);
  dependencies = dependencies.filter(dep => dep.taskId !== id && dep.dependsOn !== id);
  res.json({ success: true });
});

// Subir entrega de tarea (member)
app.post('/api/tasks/:id/submit', upload.single('pdf'), async (req, res) => {
  const { email, comment } = req.body;
  const stored = await saveFileAndGetUrl(req.file);
  const task = tasks.find(t => t.id === Number(req.params.id));
  if (!task) return res.status(404).json({ error: 'Tarea no encontrada' });
  let submission = task.submissions.find(s => s.email === email);
  if (!submission) {
    submission = { email, pdf: stored.filename, pdfUrl: stored.url, comment, done: true, grade: null };
    task.submissions.push(submission);
  } else {
    submission.pdf = stored.filename || submission.pdf;
    submission.pdfUrl = stored.url || submission.pdfUrl || (submission.pdf ? `/uploads/${submission.pdf}` : null);
    submission.comment = comment || submission.comment;
    submission.done = true;
  }
  // Notificar a admins del grupo por nueva entrega
  const adminEmails = (groupsState || [])
    .filter(g => Array.isArray(g.members) && g.members.some(m => m.email === email))
    .flatMap(g => g.members.filter(m => m.role === 'admin').map(m => m.email));
  const uniqueAdmins = Array.from(new Set(adminEmails));
  uniqueAdmins.forEach(a => addNotification(a, 'submission_uploaded', `${email} subió una entrega en "${task.title}"`, { taskId: task.id, studentEmail: email }));
  return res.json({ success: true, submission, task: { id: task.id, title: task.title, dueDate: task.dueDate || null } });
});

// Calificar entrega (solo admin)
app.post('/api/tasks/:id/submissions/grade', authorizeRole('admin'), (req, res) => {
  const { email, grade } = req.body; // email del estudiante
  console.log('[GRADE] Request body:', req.body);
  const task = tasks.find(t => t.id === Number(req.params.id));
  if (!task) return res.status(404).json({ error: 'Tarea no encontrada' });
  const submission = task.submissions.find(s => s.email === email);
  if (!submission) return res.status(404).json({ error: 'Entrega no encontrada' });
  let normalized = grade;
  const num = Number(grade);
  if (!isNaN(num) && grade !== '' && num >= 0 && num <= 100) normalized = num;
  submission.grade = normalized;
  console.log('[GRADE] Updated submission:', submission);
  const u = usersState.find(u => u.email === email);
  const enriched = { ...submission, nombre: u?.nombre || null, apellido: u?.apellido || null };
  // Notificar al estudiante su calificación
  addNotification(email, 'grade_assigned', `Recibiste calificación ${submission.grade} en "${task.title}"`, { taskId: task.id });
  return res.json({ success: true, submission: enriched });
});

// Ver entregas (solo admin)
app.get('/api/tasks/:id/submissions', (req, res) => {
  const task = tasks.find(t => t.id === Number(req.params.id));
  if (!task) return res.status(404).json({ error: 'Tarea no encontrada' });
  const enriched = task.submissions.map(s => {
    const u = usersState.find(u => u.email === s.email);
    return { ...s, nombre: u?.nombre || null, apellido: u?.apellido || null };
  });
  res.json(enriched);
});

// Marcar tarea como hecha (member)
app.post('/api/tasks/:id/done', (req, res) => {
  const { email } = req.body;
  const task = tasks.find(t => t.id === Number(req.params.id));
  if (!task) return res.status(404).json({ error: 'Tarea no encontrada' });
  let submission = task.submissions.find(s => s.email === email);
  if (!submission) {
    submission = { email, done: true };
    task.submissions.push(submission);
  } else {
    submission.done = true;
  }
  res.json({ success: true });
});

// Historial de entregas por usuario (member)
app.get('/api/users/:email/submissions', (req, res) => {
  const email = req.params.email;
  const history = tasks
    .filter(t => Array.isArray(t.submissions) && t.submissions.some(s => s.email === email))
    .map(t => {
      const s = t.submissions.find(x => x.email === email) || {};
      const pdfUrl = s.pdfUrl || (s.pdf ? `/uploads/${s.pdf}` : null);
      return {
        taskId: t.id,
        taskTitle: t.title,
        dueDate: t.dueDate || null,
        pdf: s.pdf || null,
        pdfUrl,
        comment: s.comment || null,
        grade: s.grade ?? null,
        done: !!s.done
      };
    });
  res.json(history);
});

// Endpoints de depuración
app.get('/api/debug/notifications', (req, res) => {
  res.json({ count: notifState.length, items: notifState.slice(0, 50) });
});
app.get('/api/debug/login-logs', (req, res) => {
  res.json({ count: loginLogState.length, items: loginLogState.slice(0, 50) });
});
// Echo para verificar llegada de datos desde frontend
app.post('/api/debug/echo', (req, res) => {
  console.log('[DEBUG][ECHO][BODY]', req.body);
  res.json({ received: true, body: req.body, headers: req.headers });
});
// Verificar usuarios en memoria
app.get('/api/debug/users', (_req, res) => {
  res.json({ count: usersState.length, users: usersState.map(u => ({ id: u.id, email: u.email, nombre: u.nombre, apellido: u.apellido })) });
});
// Verificar grupos en memoria
app.get('/api/debug/groups', (_req, res) => {
  res.json({ count: groupsState.length, groups: groupsState });
});
// Verificar SSE para un email
app.get('/api/debug/sse', (req, res) => {
  const email = (req.query.email || '').toString();
  res.json({ email, clients: getSseClientCount(email) });
});

// Health-check
app.get('/api/health', (req, res) => {
  res.json({ ok: true, uptime: process.uptime(), now: new Date().toISOString() });
});

// Dump completo de estado en memoria
app.get('/api/debug/dump', (req, res) => {
  res.json({
    users: usersState,
    groups: groupsState,
    tasks,
    dependencies,
    reminders,
    notifications: notifState,
    loginLogs: loginLogState
  });
});

// Cargar estado desde dump (sobrescribe en memoria)
app.post('/api/debug/load', (req, res) => {
  const d = req.body || {};
  try {
    // users y groups: limpiar y volver a llenar (no reasignar binding importado)
    if (Array.isArray(d.users)) { usersState.length = 0; usersState.push(...d.users); }
    if (Array.isArray(d.groups)) { groupsState.length = 0; groupsState.push(...d.groups); }
    // locales
    if (Array.isArray(d.tasks)) tasks = d.tasks; 
    if (Array.isArray(d.dependencies)) dependencies = d.dependencies;
    if (Array.isArray(d.reminders)) reminders = d.reminders;
    // notificaciones
    if (Array.isArray(d.notifications)) { notifState.length = 0; notifState.push(...d.notifications); }
    if (Array.isArray(d.loginLogs)) { loginLogState.length = 0; loginLogState.push(...d.loginLogs); }
    res.json({ success: true, counts: {
      users: usersState.length,
      groups: groupsState.length,
      tasks: tasks.length,
      dependencies: dependencies.length,
      reminders: reminders.length,
      notifications: notifState.length,
      loginLogs: loginLogState.length
    }});
  } catch (e) {
    console.error('[DEBUG][LOAD][ERROR]', e);
    res.status(400).json({ error: 'Formato inválido' });
  }
});

// Servir frontend (si existe build en ../dist)
const frontDist = path.join(__dirname, '..', 'dist');
if (fs.existsSync(frontDist)) {
  console.log('[STATIC] Sirviendo frontend desde', frontDist);
  app.use(express.static(frontDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
    res.sendFile(path.join(frontDist, 'index.html'));
  });
}

app.listen(process.env.PORT || 4000, '0.0.0.0', () => {
  const used = process.env.PORT || 4000;
  console.log(`[START] API corriendo en puerto ${used}. NODE_ENV=${process.env.NODE_ENV}`);
});
