import React, { useEffect, useRef, useState } from 'react';
import TaskTree from './components/TaskTree';
import GroupTree from './components/GroupTree';
import StructureTree from './components/StructureTree';
import { useAuth } from './hooks/useAuth';
import { useGroupRole } from './hooks/useGroupRole';
import Notifications from './components/Notifications.jsx';
import './App.css';

const API = import.meta.env.VITE_API_URL || '/api';
const API_BASE = API.replace(/\/?api\/?$/, '');
const toFullUrl = (maybeUrlOrPath) => {
  if (!maybeUrlOrPath) return '';
  if (/^https?:\/\//i.test(maybeUrlOrPath)) return maybeUrlOrPath;
  return `${API_BASE}${maybeUrlOrPath}`;
};

function App() {
  const { user, token, login, logout, register } = useAuth();

  // Grupo actual (puede perderse tras reiniciar backend)
  const [groupId, setGroupId] = useState(null);
  useEffect(() => {
    if (!user?.email) return;
    fetch(`${API}/groups`)
      .then(res => res.json())
      .then(groups => {
        const group = groups.find(g => g.members?.some(m => m.email === user.email));
        setGroupId(group ? group.id : null);
      });
  }, [user]);

  const role = useGroupRole(user?.email, groupId);

  // Datos básicos
  const [tasks, setTasks] = useState([]);
  const [dependencies, setDependencies] = useState([]);
  const [groups, setGroups] = useState([]);
  const [structure] = useState([
    { id: 'mod1', name: 'Gestión de Tareas' },
    { id: 'mod2', name: 'Recordatorios' },
    { id: 'mod3', name: 'Grupos y Permisos' }
  ]);

  useEffect(() => {
    fetch(`${API}/tasks`).then(r => r.json()).then(setTasks);
    fetch(`${API}/dependencies`).then(r => r.json()).then(setDependencies);
    fetch(`${API}/groups`).then(r => r.json()).then(setGroups);
  }, []);

  // Pantallas auth
  const [screen, setScreen] = useState('main'); // main | login | register
  const [regSuccess, setRegSuccess] = useState(false);
  const [nombre, setNombre] = useState('');
  const [apellido, setApellido] = useState('');
  useEffect(() => {
    if (!user?.email) return;
    fetch(`${API}/auth/user?email=${encodeURIComponent(user.email)}`)
      .then(res => res.json())
      .then(data => {
        setNombre(data.nombre || '');
        setApellido(data.apellido || '');
      });
  }, [user]);

  // Crear tarea extendida (admin)
  const [newTask, setNewTask] = useState({ title: '', status: 'todo' });
  const [newDep, setNewDep] = useState({ taskId: '', dependsOn: '' });
  const [newDueDate, setNewDueDate] = useState('');
  const [newTaskComment, setNewTaskComment] = useState('');
  const [newTaskPdf, setNewTaskPdf] = useState(null);
  const [loadingTask, setLoadingTask] = useState(false);

  const createMyAdminGroup = async () => {
    if (!user?.email) return null;
    const res = await fetch(`${API}/groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Grupo Principal', members: [{ email: user.email, role: 'admin' }] })
    });
    if (!res.ok) return null;
    const group = await res.json();
    const all = await fetch(`${API}/groups`).then(r => r.json());
    setGroups(all);
    setGroupId(group.id);
    return group.id;
  };

  const handleAddTask = async (e) => {
    e.preventDefault();
    if (!newTask.title || !user?.email) {
      alert('Faltan datos obligatorios para crear la tarea.');
      return;
    }
    let ensuredGroupId = groupId;
    try {
      const all = await fetch(`${API}/groups`).then(r => r.json());
      const valid = ensuredGroupId && all.some(g => g.id === ensuredGroupId && g.members?.some(m => m.email === user.email && m.role === 'admin'));
      if (!valid) ensuredGroupId = await createMyAdminGroup();
    } catch {
      ensuredGroupId = await createMyAdminGroup();
    }
    if (!ensuredGroupId) {
      alert('No se pudo asegurar el grupo.');
      return;
    }

    setLoadingTask(true);
    const formData = new FormData();
    formData.append('title', newTask.title);
    formData.append('status', newTask.status);
    formData.append('dueDate', newDueDate);
    formData.append('comment', newTaskComment);
    formData.append('email', user.email);
    formData.append('groupId', ensuredGroupId);
    if (newTaskPdf) formData.append('pdf', newTaskPdf);

    const res = await fetch(`${API}/tasks`, { method: 'POST', body: formData });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(`Error al crear tarea: ${err.error || res.status}`);
      setLoadingTask(false);
      return;
    }
    await fetch(`${API}/tasks`).then(r => r.json()).then(setTasks);
    setNewTask({ title: '', status: 'todo' });
    setNewDueDate('');
    setNewTaskComment('');
    setNewTaskPdf(null);
    setLoadingTask(false);
  };

  // Entregas y calificación
  const [submissionsByTask, setSubmissionsByTask] = useState({});
  const [openSubmissions, setOpenSubmissions] = useState({});
  const [expandedSubmission, setExpandedSubmission] = useState({});
  const [gradingValue, setGradingValue] = useState({});

  const loadSubmissions = async (taskId) => {
    const res = await fetch(`${API}/tasks/${taskId}/submissions`);
    if (!res.ok) return [];
    const subs = await res.json();
    setSubmissionsByTask(prev => ({ ...prev, [taskId]: subs }));
    return subs;
  };
  const toggleSubmissions = async (taskId) => {
    const isOpen = !!openSubmissions[taskId];
    if (!isOpen && !submissionsByTask[taskId]) {
      const task = tasks.find(t => t.id === taskId);
      if (task?.submissions?.length) {
        setSubmissionsByTask(prev => ({ ...prev, [taskId]: task.submissions }));
      } else {
        await loadSubmissions(taskId);
      }
    }
    setOpenSubmissions(prev => ({ ...prev, [taskId]: !isOpen }));
  };

  // Vista de miembro (mi entrega puntual)
  const [memberViewTaskId, setMemberViewTaskId] = useState(null);
  const [mySubmission, setMySubmission] = useState(null);
  const [mySubmissionLoading, setMySubmissionLoading] = useState(false);
  const mySubPollRef = useRef(null);

  const fetchMySubmission = async (taskId) => {
    try {
      const res = await fetch(`${API}/tasks/${taskId}/submissions`);
      if (!res.ok) return;
      const subs = await res.json();
      const mine = subs.find(s => s.email === user?.email) || null;
      setMySubmission(prev => (JSON.stringify(prev) === JSON.stringify(mine) ? prev : mine));
    } catch {}
  };
  const openMemberSubmissionView = async (taskId) => {
    setMemberViewTaskId(taskId);
    setMySubmissionLoading(true);
    await fetchMySubmission(taskId);
    setMySubmissionLoading(false);
    if (mySubPollRef.current) clearInterval(mySubPollRef.current);
    mySubPollRef.current = setInterval(() => fetchMySubmission(taskId), 5000);
  };
  const closeMemberSubmissionView = () => {
    setMemberViewTaskId(null);
    setMySubmission(null);
    if (mySubPollRef.current) { clearInterval(mySubPollRef.current); mySubPollRef.current = null; }
  };
  useEffect(() => () => { if (mySubPollRef.current) clearInterval(mySubPollRef.current); }, []);

  // Subir entrega / marcar como hecha
  const [submissionPdf, setSubmissionPdf] = useState({});
  const [submissionComment, setSubmissionComment] = useState({});
  const handleSubmitTask = async (taskId) => {
    const formData = new FormData();
    formData.append('email', user.email);
    if (submissionPdf[taskId]) formData.append('pdf', submissionPdf[taskId]);
    if (submissionComment[taskId]) formData.append('comment', submissionComment[taskId]);
    let data = null;
    try {
      const res = await fetch(`${API}/tasks/${taskId}/submit`, { method: 'POST', body: formData });
      if (res.ok) data = await res.json().catch(() => null);
    } catch {}
    // Actualizar estado inmediato con respuesta
    if (data?.submission) {
      setMySubmission(data.submission);
      setTasks(prev => prev.map(t => t.id === taskId ? { ...t, submissions: (() => {
        const others = (t.submissions || []).filter(s => s.email !== user.email);
        return [...others, data.submission];
      })() } : t));
    }
    await openMemberSubmissionView(taskId); // asegura polling posterior
    await reloadMyHistory();
  };
  const handleMarkDone = async (taskId) => {
    try {
      await fetch(`${API}/tasks/${taskId}/done`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user.email }) });
    } catch {}
    // Reflejar done inmediato en tasks y miSubmission
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, submissions: (() => {
      const list = t.submissions || [];
      const existing = list.find(s => s.email === user.email);
      if (existing) {
        return list.map(s => s.email === user.email ? { ...s, done: true } : s);
      }
      return [...list, { email: user.email, done: true }];
    })() } : t));
    await openMemberSubmissionView(taskId);
    await reloadMyHistory();
  };

  // Calificar (admin) con actualización inmediata
  const saveGrade = async (taskId, studentEmail, value) => {
    const raw = (value ?? '').toString().trim();
    if (!raw) return false;
    // Asegurar groupId si falta (por reinicio) solo cuando admin califica
    let ensuredGroupId = groupId;
    if (role === 'admin' && !ensuredGroupId) {
      ensuredGroupId = await createMyAdminGroup();
    }
    const numeric = !isNaN(Number(raw)) && raw !== '' ? Number(raw) : raw;
    const bodyPayload = { adminEmail: user.email, groupId: ensuredGroupId, email: studentEmail, grade: numeric };
    let res;
    try {
      res = await fetch(`${API}/tasks/${taskId}/submissions/grade`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bodyPayload) });
    } catch (e) {
      alert('Error de red al calificar');
      return false;
    }
    if (!res.ok) {
      let err = {}; try { err = await res.json(); } catch {}
      alert(`Error al calificar: ${err.error || res.status}`);
      return false;
    }
    const data = await res.json().catch(() => ({}));
    const newGrade = data?.submission?.grade ?? numeric;
    const updatedSubmission = data?.submission;
    setSubmissionsByTask(prev => {
      const list = prev[taskId] || [];
      const updated = list.map(s => s.email === studentEmail ? (updatedSubmission ? { ...s, ...updatedSubmission } : { ...s, grade: newGrade }) : s);
      return { ...prev, [taskId]: updated };
    });
    // Actualizar tasks (fuente para historial)
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, submissions: (t.submissions || []).map(s => s.email === studentEmail ? { ...s, grade: newGrade } : s) } : t));
    if (memberViewTaskId === taskId && mySubmission?.email === studentEmail) {
      setMySubmission(ms => ms ? { ...ms, grade: newGrade } : ms);
    }
    if (user?.email === studentEmail) {
      setMyHistory(prev => prev.map(h => h.taskId === taskId ? { ...h, grade: newGrade } : h));
    }
    // Refrescar submissions del task para incorporar otros posibles cambios
    await loadSubmissions(taskId);
    return true;
  };

  // Historial propio (member)
  const [myHistory, setMyHistory] = useState([]);
  const [openHistory, setOpenHistory] = useState(false);
  const [expandedHistory, setExpandedHistory] = useState({});
  const myHistoryPollRef = useRef(null);
  const reloadMyHistory = async () => {
    if (!user?.email) return;
    try {
      const res = await fetch(`${API}/tasks`);
      if (!res.ok) return;
      const allTasks = await res.json();
      const history = (allTasks || [])
        .filter(t => Array.isArray(t.submissions) && t.submissions.some(s => s.email === user.email))
        .map(t => {
          const s = t.submissions.find(x => x.email === user.email) || {};
          return {
            taskId: t.id,
            taskTitle: t.title,
            dueDate: t.dueDate || null,
            pdf: s.pdf || null,
            comment: s.comment || null,
            grade: s.grade ?? null,
            done: !!s.done
          };
        });
      setMyHistory(curr => (JSON.stringify(curr) === JSON.stringify(history) ? curr : history));
    } catch {}
  };
  useEffect(() => { if (user?.email) reloadMyHistory(); }, [user]);
  useEffect(() => () => { if (myHistoryPollRef.current) clearInterval(myHistoryPollRef.current); }, []);

  // Derivar historial desde tasks cuando cambien (fallback en tiempo real)
  useEffect(() => {
    if (!user?.email) return;
    const derived = (tasks || [])
      .filter(t => Array.isArray(t.submissions) && t.submissions.some(s => s.email === user.email))
      .map(t => {
        const s = (t.submissions || []).find(x => x.email === user.email) || {};
        return {
          taskId: t.id,
          taskTitle: t.title,
          dueDate: t.dueDate || null,
          pdf: s.pdf || null,
          comment: s.comment || null,
          grade: s.grade ?? null,
          done: !!s.done
        };
      });
    setMyHistory(curr => (JSON.stringify(curr) === JSON.stringify(derived) ? curr : derived));
  }, [tasks, user]);

  // Otras utilidades
  const [showTrees, setShowTrees] = useState(false);
  const promoteMeToAdmin = async () => {
    if (!user?.email || !groupId) return;
    const res = await fetch(`${API}/groups/${groupId}/members`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user.email, role: 'admin' }) });
    if (!res.ok) {
      console.warn('[PROMOTE][ERROR]', res.status);
      return;
    }
    // Refrescar grupos y forzar re-evaluación de rol
    const all = await fetch(`${API}/groups`).then(r => r.json()).catch(() => []);
    setGroups(all);
    // Trigger manual para que useGroupRole vuelva a correr cambiando groupId a sí mismo
    setGroupId(g => g);
  };

  // Edición simple (mantener existente)
  const [editId, setEditId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editStatus, setEditStatus] = useState('todo');
  const handleEditTask = (id) => {
    const t = tasks.find(x => x.id === id);
    if (!t) return;
    setEditId(id); setEditTitle(t.title); setEditStatus(t.status);
  };
  const handleSaveEdit = async () => {
    await fetch(`${API}/tasks/${editId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ title: editTitle, status: editStatus }) });
    setTasks(tasks.map(t => (t.id === editId ? { ...t, title: editTitle, status: editStatus } : t)));
    setEditId(null); setEditTitle(''); setEditStatus('todo');
  };
  const handleDeleteTask = async (id) => {
    if (role !== 'admin') return alert('Solo admin puede eliminar tareas');
    await fetch(`${API}/tasks/${id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ email: user.email, groupId }) });
    setTasks(tasks.filter(t => t.id !== id));
    setDependencies(dependencies.filter(dep => dep.taskId !== id && dep.dependsOn !== id));
  };
  const handleAddDep = async (e) => {
    e.preventDefault();
    if (!newDep.taskId || !newDep.dependsOn || newDep.taskId === newDep.dependsOn) return;
    await fetch(`${API}/dependencies`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ taskId: Number(newDep.taskId), dependsOn: Number(newDep.dependsOn) }) });
    setDependencies([...dependencies, { taskId: Number(newDep.taskId), dependsOn: Number(newDep.dependsOn) }]);
    setNewDep({ taskId: '', dependsOn: '' });
  };

  const testApi = async () => {
    try {
      const r = await fetch(`${API}/health`);
      const j = await r.json().catch(()=>({}));
      alert(`API status: ${r.status} ok=${j.ok}`);
    } catch (e) {
      alert('Fallo conexión: ' + (e?.message || 'desconocido'));
      console.error('[TEST_API][ERROR]', e);
    }
  };

  return (
    <div style={{ maxWidth: 1280, margin: '0 auto', padding: 24 }}>
      <h1>Gestión de Tareas - Demo</h1>
      {!user ? (
        <>
          {screen === 'main' && (
            <div style={{ marginBottom: 32 }}>
              <button style={{ fontSize: '1.2em', marginRight: 16 }} onClick={() => setScreen('login')}>Login</button>
              <button style={{ fontSize: '1.2em', marginRight: 16 }} onClick={() => setScreen('register')}>Registro</button>
              <button style={{ fontSize: '1.2em' }} onClick={testApi}>Probar API</button>
            </div>
          )}
          {screen === 'login' && (
            <form onSubmit={async e => { e.preventDefault(); const email = e.target.email.value; const password = e.target.password.value; const r = await login(email, password); if (!r.ok) alert(r.message || 'Login fallido'); }} style={{ marginBottom: 16 }}>
              <input name="email" type="email" placeholder="Email" required />
              <input name="password" type="password" placeholder="Contraseña" required />
              <button type="submit">Login</button>
              <button type="button" style={{ marginLeft: 16 }} onClick={() => setScreen('main')}>Volver</button>
            </form>
          )}
          {screen === 'register' && (
            <form onSubmit={async e => { e.preventDefault(); const nombre = e.target.nombre.value; const apellido = e.target.apellido.value; const email = e.target.email.value; const password = e.target.password.value; const confirm = e.target.confirm.value; if (password !== confirm) { alert('Las contraseñas no coinciden'); return; } const r = await register(email, password, `${nombre} ${apellido}`); if (!r.ok) { alert(r.message || 'Registro fallido'); } else { setRegSuccess(true); setScreen('login'); } }} style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1em', maxWidth: 320, margin: '0 auto' }}>
              <input name="nombre" type="text" placeholder="Nombre" required />
              <input name="apellido" type="text" placeholder="Apellido" required />
              <input name="email" type="email" placeholder="Correo" required />
              <input name="password" type="password" placeholder="Contraseña (min 6)" required minLength={6} />
              <input name="confirm" type="password" placeholder="Confirmar contraseña" required minLength={6} />
              <button type="submit">Registrarse</button>
              <button type="button" style={{ marginLeft: 0 }} onClick={() => setScreen('main')}>Volver</button>
              {regSuccess && <div style={{ color: '#00fff7', marginTop: 8 }}>Registro exitoso, ingresa tus credenciales.</div>}
            </form>
          )}
        </>
      ) : (
        <>
          <div style={{ marginBottom: 16 }}>
            <span>Bienvenido, {nombre} {apellido} (rol: {role})</span>
            {!groupId && (<button onClick={createMyAdminGroup} style={{ marginLeft: 8 }}>Crear mi grupo (admin)</button>)}
            {groupId && role !== 'admin' && (<button onClick={promoteMeToAdmin} style={{ marginLeft: 8 }}>Promoverme a admin</button>)}
          </div>
          <div style={{ position: 'fixed', top: 12, right: 16, display: 'flex', alignItems: 'center', gap: 12, zIndex: 1000 }}>
            <Notifications email={user.email} />
            <button onClick={logout}>Logout</button>
          </div>

          {role === 'admin' && (
            <form onSubmit={handleAddTask} style={{ marginBottom: 16 }} encType="multipart/form-data">
              <input type="text" placeholder="Nueva tarea" value={newTask.title} onChange={e => setNewTask({ ...newTask, title: e.target.value })} style={{ marginRight: 8 }} />
              <select value={newTask.status} onChange={e => setNewTask({ ...newTask, status: e.target.value })} style={{ marginRight: 8 }}>
                <option value="todo">Por hacer</option>
                <option value="in-progress">En progreso</option>
                <option value="done">Hecha</option>
              </select>
              <input type="date" value={newDueDate} onChange={e => setNewDueDate(e.target.value)} style={{ marginRight: 8 }} placeholder="Fecha límite" />
              <input type="file" accept="application/pdf" onChange={e => setNewTaskPdf(e.target.files[0])} style={{ marginRight: 8 }} />
              <input type="text" placeholder="Comentario" value={newTaskComment} onChange={e => setNewTaskComment(e.target.value)} style={{ marginRight: 8 }} />
              <button type="submit" disabled={loadingTask}>Agregar tarea</button>
              {loadingTask && <div style={{ color: '#a020f0', marginTop: 8, fontWeight: 'bold' }}>Cargando tarea...</div>}
            </form>
          )}

          {role === 'admin' && (
            <form onSubmit={handleAddDep} style={{ marginBottom: 16 }}>
              <select value={newDep.taskId} onChange={e => setNewDep({ ...newDep, taskId: e.target.value })} style={{ marginRight: 8 }}>
                <option value="">Tarea dependiente</option>
                {tasks.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
              <select value={newDep.dependsOn} onChange={e => setNewDep({ ...newDep, dependsOn: e.target.value })} style={{ marginRight: 8 }}>
                <option value="">Depende de</option>
                {tasks.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
              <button type="submit">Agregar dependencia</button>
            </form>
          )}

          {/* Lista de tareas */}
          <div style={{ marginBottom: 24 }}>
            <h3>Lista de tareas</h3>
            <ul style={{ listStyle: 'none', padding: 0 }}>
              {tasks.map(t => (
                <li key={t.id} style={{ border: '1px solid #2b2b3a', background: '#1f2130', borderRadius: 12, padding: 16, marginBottom: 12 }}>
                  <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 6 }}>
                    {t.title || 'Sin título'} <span style={{ opacity: 0.8 }}>({t.status || 'todo'})</span>
                  </div>
                  <div style={{ marginBottom: 6 }}><b>Fecha máxima de entrega:</b> {t.dueDate || t.deadline || 'Sin fecha'}</div>
                  <div style={{ marginBottom: 10 }}><b>Comentario:</b> {t.comment || 'Sin comentario'}</div>
                  {(t.pdf || t.pdfUrl) && (
                    <div style={{ border: '1px solid #3a3a50', borderRadius: 8, overflow: 'hidden', background: '#11131f', marginBottom: 10 }}>
                      <iframe src={toFullUrl(t.pdfUrl || `/uploads/${t.pdf}`)} title={(t.title || 'Tarea') + ' PDF'} width="100%" height="220px" style={{ border: 'none' }} />
                      <div style={{ padding: 8 }}>
                        <a href={toFullUrl(t.pdfUrl || `/uploads/${t.pdf}`)} target="_blank" rel="noopener noreferrer">Abrir PDF</a>
                      </div>
                    </div>
                  )}

                  {role === 'admin' && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                      <button onClick={() => handleDeleteTask(t.id)}>Eliminar</button>
                      <button onClick={() => toggleSubmissions(t.id)}>{openSubmissions[t.id] ? 'Ocultar entregas' : 'Ver entregas'}</button>
                    </div>
                  )}

                  {role === 'admin' && openSubmissions[t.id] && (
                    <div style={{ background: '#141722', padding: 12, borderRadius: 8 }}>
                      <h4 style={{ marginTop: 0 }}>Entregas</h4>
                      {(() => {
                        const subsList = (submissionsByTask[t.id] && submissionsByTask[t.id].length) ? submissionsByTask[t.id] : (t.submissions || []);
                        if (!subsList.length) return <div style={{ opacity: 0.7 }}>Sin entregas aún.</div>;
                        return subsList.map(sub => {
                          const displayName = (sub.nombre || sub.apellido) ? `${sub.nombre || ''} ${sub.apellido || ''}`.trim() : sub.email;
                          const isOpen = expandedSubmission[t.id] === sub.email;
                          return (
                            <div key={sub.email} style={{ border: '1px solid #2d3042', borderRadius: 6, marginBottom: 10, overflow: 'hidden' }}>
                              <div onClick={() => setExpandedSubmission(prev => ({ ...prev, [t.id]: isOpen ? null : sub.email }))} style={{ cursor: 'pointer', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 12, background: isOpen ? '#1d2233' : '#1a1f2d' }}>
                                <div style={{ flex: 1, fontWeight: 600 }}>{displayName} <span style={{ opacity: 0.6, fontSize: 12 }}>({sub.email})</span></div>
                                <div style={{ fontSize: 12, opacity: 0.75 }}>Estado: {sub.done ? '✔' : '—'}</div>
                                <div style={{ fontSize: 12, opacity: 0.75 }}>Calif: {sub.grade == null ? '—' : sub.grade}</div>
                                {sub.pdf && <div style={{ fontSize: 12, opacity: 0.75 }}>PDF</div>}
                                <div style={{ fontSize: 16 }}>{isOpen ? '▾' : '▸'}</div>
                              </div>
                              {isOpen && (
                                <div style={{ padding: 12, background: '#10131d' }}>
                                  <div style={{ marginBottom: 6 }}><b>Comentario privado:</b> {sub.comment || '—'}</div>
                                  <div style={{ marginBottom: 6 }}><b>Calificación:</b> {sub.grade == null ? 'Sin calificar' : sub.grade}</div>
                                  <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                    <input type="text" placeholder="Calificación" value={gradingValue[`${t.id}_${sub.email}`] || ''} onChange={e => setGradingValue({ ...gradingValue, [`${t.id}_${sub.email}`]: e.target.value })} style={{ flex: '1 1 140px' }} />
                                    <button onClick={async () => { const val = gradingValue[`${t.id}_${sub.email}`]; if (val === undefined || val === null || val === '') return; const ok = await saveGrade(t.id, sub.email, val); if (ok) setGradingValue(gv => ({ ...gv, [`${t.id}_${sub.email}`]: '' })); }}>Guardar</button>
                                  </div>
                                  {sub.pdf && (
                                    <div style={{ marginTop: 12 }}>
                                      <div style={{ border: '1px solid #3a3a50', borderRadius: 6, overflow: 'hidden', background: '#0e1018' }}>
                                        <iframe src={toFullUrl(sub.pdfUrl || `/uploads/${sub.pdf}`)} title={`Entrega ${sub.email}`} width="100%" height="200px" style={{ border: 'none' }} />
                                        <div style={{ padding: 6 }}>
                                          <a href={toFullUrl(sub.pdfUrl || `/uploads/${sub.pdf}`)} target="_blank" rel="noopener noreferrer">Abrir PDF entrega</a>
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        });
                      })()}
                    </div>
                  )}

                  {role === 'member' && (
                    <div style={{ marginTop: 10 }}>
                      <input type="file" accept="application/pdf" onChange={e => setSubmissionPdf({ ...submissionPdf, [t.id]: e.target.files[0] })} />
                      <input type="text" placeholder="Comentario privado" value={submissionComment[t.id] || ''} onChange={e => setSubmissionComment({ ...submissionComment, [t.id]: e.target.value })} />
                      <button onClick={() => handleSubmitTask(t.id)}>Subir entrega</button>
                      <button onClick={() => handleMarkDone(t.id)} style={{ marginLeft: 8 }}>Marcar como hecha</button>

                      {memberViewTaskId === t.id && (
                        <div style={{ marginTop: 12, background: '#141722', border: '1px solid #2b2e42', borderRadius: 10, padding: 12 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <h4 style={{ margin: 0 }}>Mi entrega</h4>
                            <button onClick={closeMemberSubmissionView}>Cerrar</button>
                          </div>
                          {mySubmissionLoading && <div style={{ opacity: 0.8 }}>Cargando mi entrega...</div>}
                          {!mySubmissionLoading && !mySubmission && (<div style={{ opacity: 0.8 }}>Aún no hay archivo ni comentario subidos.</div>)}
                          {!mySubmissionLoading && mySubmission && (
                            <div>
                              <div style={{ marginBottom: 6 }}><b>Comentario:</b> {mySubmission.comment || '—'}</div>
                              <div style={{ marginBottom: 6 }}><b>Calificación:</b> {mySubmission.grade == null ? 'Sin calificar' : mySubmission.grade}</div>
                              {mySubmission.pdf ? (
                                <div style={{ border: '1px solid #3a3a50', borderRadius: 6, overflow: 'hidden', background: '#0e1018' }}>
                                  <iframe src={toFullUrl(mySubmission.pdfUrl || `/uploads/${mySubmission.pdf}`)} title={`Mi entrega ${user.email}`} width="100%" height="220px" style={{ border: 'none' }} />
                                  <div style={{ padding: 6 }}>
                                    <a href={toFullUrl(mySubmission.pdfUrl || `/uploads/${mySubmission.pdf}`)} target="_blank" rel="noopener noreferrer">Abrir mi PDF</a>
                                  </div>
                                </div>
                              ) : (<div style={{ opacity: 0.7 }}>Sin PDF adjunto.</div>)}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* Historial del miembro */}
          {role === 'member' && (
            <div style={{ marginBottom: 24, background: '#141722', border: '1px solid #2b2e42', borderRadius: 10, padding: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0 }}>Mis entregas</h3>
                <button onClick={() => {
                  setOpenHistory(v => {
                    const next = !v;
                    if (next) {
                      reloadMyHistory();
                      if (myHistoryPollRef.current) clearInterval(myHistoryPollRef.current);
                      myHistoryPollRef.current = setInterval(reloadMyHistory, 5000);
                    } else if (myHistoryPollRef.current) {
                      clearInterval(myHistoryPollRef.current);
                      myHistoryPollRef.current = null;
                    }
                    return next;
                  });
                }}>{openHistory ? 'Ocultar' : 'Ver historial'}</button>
              </div>
              {openHistory && (
                <div style={{ marginTop: 12 }}>
                  {myHistory.length === 0 && <div style={{ opacity: 0.75 }}>Aún no has subido entregas.</div>}
                  {myHistory.map(item => {
                    const isOpen = !!expandedHistory[item.taskId];
                    return (
                      <div key={item.taskId} style={{ border: '1px solid #2d3042', borderRadius: 6, marginBottom: 10, overflow: 'hidden' }}>
                        <div onClick={() => setExpandedHistory(prev => ({ ...prev, [item.taskId]: !isOpen }))} style={{ cursor: 'pointer', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 12, background: isOpen ? '#1d2233' : '#1a1f2d' }}>
                          <div style={{ flex: 1 }}>
                            <b>{item.taskTitle}</b>
                            <div style={{ fontSize: 12, opacity: 0.7 }}>Archivo: {item.pdf || '—'}</div>
                          </div>
                          <div style={{ fontSize: 12, opacity: 0.75 }}>Calif: {item.grade == null ? '—' : item.grade}</div>
                          <div style={{ fontSize: 16 }}>{isOpen ? '▾' : '▸'}</div>
                        </div>
                        {isOpen && (
                          <div style={{ padding: 12, background: '#10131d' }}>
                            <div style={{ marginBottom: 6 }}><b>Comentario:</b> {item.comment || '—'}</div>
                            <div style={{ marginBottom: 6 }}><b>Calificación:</b> {item.grade == null ? 'Sin calificar' : item.grade}</div>
                            {item.pdf && (
                              <div style={{ marginTop: 8 }}>
                                <a href={toFullUrl(item.pdfUrl || `/uploads/${item.pdf}`)} target="_blank" rel="noopener noreferrer">Abrir PDF</a>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <button onClick={() => setShowTrees(!showTrees)} style={{ marginBottom: 24 }}>Estructuras Árbol</button>
          {user && showTrees && (
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 280 }}>
                <TaskTree tasks={tasks} dependencies={dependencies} />
              </div>
              <div style={{ flex: 1, minWidth: 280 }}>
                <GroupTree groups={groups} />
              </div>
              <div style={{ flex: 1, minWidth: 280 }}>
                <StructureTree structure={structure} />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default App;
