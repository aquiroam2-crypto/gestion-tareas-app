import nodemailer from 'nodemailer';
import { users } from './auth.js';

// Configuración SMTP desde env
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.example.com',
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER || 'usuario@example.com',
    pass: process.env.SMTP_PASS || 'tu_contraseña'
  }
});

export function sendReminderEmail(to, taskTitle, remindAt) {
  // Buscar usuario por email
  const user = users?.find(u => u.email === to);
  const nombre = user?.nombre || '';
  const apellido = user?.apellido || '';
  const saludo = nombre ? `Hola ${nombre} ${apellido},\n\n` : '';
  const mailOptions = {
    from: 'noreply@example.com',
    to,
    subject: `Recordatorio: ${taskTitle}`,
    text: `${saludo}Tienes un recordatorio para la tarea "${taskTitle}" programado para: ${remindAt}`
  };
  return transporter.sendMail(mailOptions);
}
