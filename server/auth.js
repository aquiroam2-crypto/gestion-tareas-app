import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { addNotification, addLoginLog } from './notifications.js';
const router = express.Router();
const SECRET = process.env.JWT_SECRET || 'supersecretkey';

// Mock DB
export let users = [];

// Registro
router.post('/register', async (req, res) => {
  const { email, password, name } = req.body;
  // name puede ser "Nombre Apellido"
  const [nombre, apellido] = name.split(' ');
  if (!password || password.length < 6) return res.status(400).json({ error: 'Contraseña muy corta' });
  if (users.find(u => u.email === email)) return res.status(400).json({ error: 'Usuario ya existe' });
  const hash = await bcrypt.hash(password, 10);
  const user = { id: Date.now(), email, password: hash, nombre, apellido };
  users.push(user);
  // Notificación de registro
  addNotification(email, 'register', 'Registro exitoso', {});
  res.json({ success: true });
});

// Login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  const user = users.find(u => u.email === email);
  if (!user) return res.status(401).json({ error: 'Credenciales inválidas' });
  const valid = await bcrypt.compare(password, user.password);
  if (!valid) return res.status(401).json({ error: 'Credenciales inválidas' });
  const token = jwt.sign({ id: user.id, email: user.email }, SECRET, { expiresIn: '1d' });
  const loginLog = addLoginLog(email);
  const notif = addNotification(email, 'login', 'Inicio de sesión exitoso', { loginLogId: loginLog.id });
  res.json({ token, notificationCreated: !!notif, loginLog });
});

// Obtener datos de usuario por email
router.get('/user', (req, res) => {
  const { email } = req.query;
  const user = users.find(u => u.email === email);
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
  res.json({ nombre: user.nombre, apellido: user.apellido, email: user.email });
});

export default router;
