import { createHmac, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { Server } from 'socket.io';
import { configDotenv } from 'dotenv';

const app = express();

configDotenv();

let messages = [];

const PORT = Number(process.env.PORT || 4000);

app.get('/', (req, res) => {
  res.send(`Server is live! ${new Date().toLocaleString('en')}`);
});

const expressServer = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

const io = new Server(expressServer, {
  cors: {
    origin: ['https://demochat.emmanuelp.dev', 'https://chat-app-mkp.netlify.app'],
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type'],
    credentials: true,
  },
});


// The protected Vercel preview issues a short-lived, app-specific admission ticket.
io.use((socket, next) => {
  if (process.env.DATA_SCOPE === 'live') {
    const origin = socket.handshake.headers.origin;
    if (origin === 'https://demochat.emmanuelp.dev' || origin === 'https://chat-app-mkp.netlify.app') return next();
    return next(new Error('Invalid origin'));
  }
  const ticket = String(socket.handshake.auth.ticket || '');
  const parts = /^(\d{13})\.([a-f0-9]{64})$/.exec(ticket);
  const key = process.env.DEMO_TICKET_KEY;
  if (!parts || !key || Number(parts[1]) < Date.now()) return next(new Error('Preview access required'));
  const expected = createHmac('sha256', key).update('demo:' + parts[1]).digest();
  if (!timingSafeEqual(expected, Buffer.from(parts[2], 'hex'))) return next(new Error('Preview access required'));
  next();
});
io.on('connection', (socket) => {

  socket.join('public chat');

  socket.broadcast
    .to('public chat')
    .emit('join', socket.handshake.auth.currentUser);
  socket.emit('welcome', messages);

  socket.on('typing', (user) => {
    socket.broadcast.to('public chat').emit('typing', user);
  });

  socket.on('message', (message) => {
    if (!message || typeof message !== 'object') return;
    messages.push(message);
    if (messages.length > 250) messages.shift();
    socket.broadcast.to('public chat').emit('message', message);
  });

  socket.on('disconnect', () => {

    socket.broadcast.emit('leave-chat', socket.handshake.auth.currentUser);
  });
});

// Function to delete messages older than 1 hour
function clearOldMessages() {
  const ONE_HOUR = 60 * 60 * 1000;
  const currentTime = new Date().getTime();

  messages = messages.filter((message) => {
    const messageTime = new Date(message.time).getTime();
    return currentTime - messageTime < ONE_HOUR;
  });

  io.to('public chat').emit('clear messages', messages);
}

setInterval(() => {
  clearOldMessages();
}, 60 * 60 * 1000);
