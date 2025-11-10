import express from 'express';
const router = express.Router();

// Mock DB (exportado para compartir estado con index.js)
export let groups = [];

// Crear grupo
router.post('/', (req, res) => {
  const { name, members } = req.body;
  if (!name) return res.status(400).json({ error: 'Nombre requerido' });
  if (!Array.isArray(members)) return res.status(400).json({ error: 'Miembros debe ser un array' });
  // Cada miembro: { email, role }
  const uniqueMembers = [];
  members.forEach(m => {
    if (!uniqueMembers.find(u => u.email === m.email)) uniqueMembers.push(m);
  });
  const group = { id: Date.now(), name, members: uniqueMembers };
  groups.push(group);
  res.json(group);
});

// Listar grupos
router.get('/', (req, res) => {
  res.json(groups);
});

// Agregar miembro con rol
router.post('/:id/members', (req, res) => {
  const id = Number(req.params.id);
  const { email, role } = req.body;
  const group = groups.find(g => g.id === id);
  if (!group) return res.status(404).json({ error: 'Grupo no encontrado' });
  if (group.members.find(m => m.email === email)) return res.status(400).json({ error: 'Miembro ya existe' });
  group.members.push({ email, role: role || 'member' });
  res.json({ success: true });
});

// Cambiar rol de miembro
router.put('/:id/members', (req, res) => {
  const id = Number(req.params.id);
  const { email, role } = req.body;
  const group = groups.find(g => g.id === id);
  if (!group) return res.status(404).json({ error: 'Grupo no encontrado' });
  const member = group.members.find(m => m.email === email);
  if (!member) return res.status(404).json({ error: 'Miembro no encontrado' });
  member.role = role;
  res.json({ success: true });
});

export default router;
