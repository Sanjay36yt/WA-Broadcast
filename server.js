const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Client, LocalAuth } = require('whatsapp-web.js');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 8080;

// Find Chrome: prefer the exact version puppeteer expects, fall back to any cached
function findChrome() {
  const cacheDir = path.join(require('os').homedir(), '.cache', 'puppeteer', 'chrome');
  if (!fs.existsSync(cacheDir)) return null;
  // First try the exact version puppeteer uses by default
  try {
    const defaultPath = require('puppeteer').executablePath();
    if (fs.existsSync(defaultPath)) return defaultPath;
  } catch (_) {}
  // Fall back to any cached Chrome
  const entries = fs.readdirSync(cacheDir).sort();
  for (const entry of entries) {
    const exe = path.join(cacheDir, entry, 'chrome-win64', 'chrome.exe');
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}
const CONTACTS_FILE = path.join(__dirname, 'contacts.json');
const SEND_HISTORY_FILE = path.join(__dirname, 'send-history.json');
const CONFIG_FILE = path.join(__dirname, 'config.json');
const GROUPS_FILE = path.join(__dirname, 'message-groups.json');

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function loadJSON(file, fallback) {
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch (e) {
    console.error(`Error loading ${file}:`, e.message);
  }
  return fallback;
}

function saveJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function loadContacts() {
  return loadJSON(CONTACTS_FILE, []);
}
function saveContacts(contacts) {
  saveJSON(CONTACTS_FILE, contacts);
}

function loadConfig() {
  return loadJSON(CONFIG_FILE, { dailyLimit: 50, minDelay: 30, maxDelay: 90, shuffle: true, enableTimeRestriction: true });
}
function saveConfig(config) {
  saveJSON(CONFIG_FILE, config);
}

function loadSendHistory() {
  return loadJSON(SEND_HISTORY_FILE, { dates: {} });
}
function saveSendHistory(history) {
  saveJSON(SEND_HISTORY_FILE, history);
}

function loadGroups() {
  return loadJSON(GROUPS_FILE, []);
}
function saveGroups(groups) {
  saveJSON(GROUPS_FILE, groups);
}

let client = null;
let clientReady = false;
let lastQR = null;
let lastLoadingState = null;

function initClient() {
  const chromeExe = findChrome();
  const puppeteerOpts = {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  };
  if (chromeExe) {
    puppeteerOpts.executablePath = chromeExe;
    console.log('Using Chrome:', chromeExe);
  }
  client = new Client({
    authStrategy: new LocalAuth({ clientId: 'whatsapp-bulk' }),
    puppeteer: puppeteerOpts,
  });

  client.on('qr', async (qr) => {
    try {
      console.log('QR code received from WhatsApp');
      lastQR = await QRCode.toDataURL(qr, { width: 300, margin: 2 });
      io.emit('qr', lastQR);
      console.log('QR code emitted to clients');
    } catch (e) {
      console.error('QR generation error:', e.message);
    }
  });

  client.on('loading_screen', (percent, message) => {
    console.log(`Loading screen: ${percent}% - ${message}`);
    lastLoadingState = { percent, message };
    io.emit('loading-screen', lastLoadingState);
  });

  client.on('change_state', (state) => {
    console.log('State changed:', state);
  });

  client.on('authenticated', () => {
    io.emit('authenticated');
  });

  client.on('auth_failure', (msg) => {
    io.emit('auth-failure', msg);
    clientReady = false;
  });

  client.on('ready', () => {
    clientReady = true;
    lastQR = null;
    lastLoadingState = null;
    io.emit('ready');
    console.log('WhatsApp client is ready!');
  });

  client.on('disconnected', (reason) => {
    clientReady = false;
    lastQR = null;
    lastLoadingState = null;
    io.emit('disconnected', reason);
    console.log('WhatsApp disconnected:', reason);
    try { client.destroy(); } catch (_) {}
    client = null;
    setTimeout(() => {
      console.log('Reconnecting...');
      initClient();
    }, 10000);
  });

  client.initialize();
}

let sending = false;
let sendCancelled = false;

async function sendMessages(contacts, messageTemplate, config) {
  if (sending) return;
  sending = true;
  sendCancelled = false;

  let contactsToSend = [...contacts];

  if (config.shuffle) {
    contactsToSend = contactsToSend.sort(() => Math.random() - 0.5);
    io.emit('send-log', 'Contact order shuffled.');
  }

  const today = new Date().toISOString().split('T')[0];
  const history = loadSendHistory();
  if (!history.dates[today]) history.dates[today] = 0;

  const remaining = Math.max(0, config.dailyLimit - history.dates[today]);
  if (remaining <= 0) {
    io.emit('send-error', 'Daily send limit reached. Try again tomorrow.');
    sending = false;
    return;
  }

  if (contactsToSend.length > remaining) {
    const excess = contactsToSend.length - remaining;
    contactsToSend = contactsToSend.slice(0, remaining);
    io.emit('send-log', `Daily limit: truncated ${excess} contacts, sending ${remaining}.`);
  }

  let sent = 0;
  const total = contactsToSend.length;
  io.emit('send-log', `Starting send of ${total} messages...`);

  for (const contact of contactsToSend) {
    if (sendCancelled) {
      io.emit('send-log', 'Send cancelled by user.');
      break;
    }

    if (config.enableTimeRestriction) {
      const hour = new Date().getHours();
      if (hour < 9 || hour >= 20) {
        io.emit('message-status', {
          number: contact.number,
          name: contact.name || '',
          status: 'skipped',
          error: 'Outside allowed hours (9 AM – 8 PM)',
        });
        continue;
      }
    }

    const number = contact.number.includes('@c.us') ? contact.number : `${contact.number}@c.us`;

    let personalMessage = messageTemplate;
    if (contact.name) {
      personalMessage = personalMessage.replace(/\{name\}/g, contact.name);
    }

    try {
      await client.sendMessage(number, personalMessage);
      sent++;
      history.dates[today]++;
      saveSendHistory(history);

      io.emit('message-status', {
        number: contact.number,
        name: contact.name || '',
        status: 'sent',
      });
    } catch (e) {
      io.emit('message-status', {
        number: contact.number,
        name: contact.name || '',
        status: 'failed',
        error: e.message,
      });
    }

    io.emit('send-progress', { sent, total });

    if (sent < total) {
      const delayMs = Math.floor(Math.random() * (config.maxDelay - config.minDelay + 1) + config.minDelay) * 1000;
      io.emit('send-log', `Waiting ${(delayMs / 1000).toFixed(0)}s...`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  io.emit('send-complete', { sent, total: contactsToSend.length });
  if (sent === total) {
    io.emit('send-log', `Done! ${sent} of ${total} messages sent.`);
  } else {
    io.emit('send-log', `Partial complete: ${sent} of ${total} sent.`);
  }
  sending = false;
}

io.on('connection', (socket) => {
  socket.emit('connection-status', { connected: clientReady });
  if (clientReady) {
    socket.emit('ready');
  } else if (lastQR) {
    socket.emit('qr', lastQR);
  } else if (lastLoadingState) {
    socket.emit('loading-screen', lastLoadingState);
  }
});

// --- API Routes ---

app.get('/api/contacts', (req, res) => {
  res.json(loadContacts());
});

app.post('/api/contacts', (req, res) => {
  const { contacts } = req.body;
  if (!Array.isArray(contacts)) {
    return res.status(400).json({ error: 'contacts must be an array' });
  }
  const existing = loadContacts();
  const updated = [...existing, ...contacts];
  saveContacts(updated);
  res.json({ success: true, count: updated.length });
});

app.delete('/api/contacts/:index', (req, res) => {
  const idx = parseInt(req.params.index, 10);
  const contacts = loadContacts();
  if (isNaN(idx) || idx < 0 || idx >= contacts.length) {
    return res.status(400).json({ error: 'Invalid index' });
  }
  contacts.splice(idx, 1);
  saveContacts(contacts);
  res.json({ success: true, count: contacts.length });
});

app.delete('/api/contacts', (req, res) => {
  saveContacts([]);
  res.json({ success: true, count: 0 });
});

app.get('/api/config', (req, res) => {
  res.json(loadConfig());
});

app.post('/api/config', (req, res) => {
  const config = loadConfig();
  ['dailyLimit', 'minDelay', 'maxDelay', 'shuffle', 'enableTimeRestriction'].forEach((k) => {
    if (req.body[k] !== undefined) config[k] = req.body[k];
  });
  saveConfig(config);
  res.json({ success: true, config });
});

app.get('/api/client/status', (req, res) => {
  res.json({ ready: clientReady, sending, hasQR: !!lastQR });
});

app.get('/api/qr', (req, res) => {
  if (lastQR) {
    res.json({ qr: lastQR });
  } else {
    res.status(404).json({ error: 'No QR code available yet' });
  }
});

app.post('/api/reset-session', (req, res) => {
  try {
    if (client) {
      client.destroy();
      client = null;
    }
    const sessionPath = path.join(__dirname, '.wwebjs_auth', 'session-whatsapp-bulk');
    if (fs.existsSync(sessionPath)) {
      fs.rmSync(sessionPath, { recursive: true, force: true });
    }
    clientReady = false;
    lastQR = null;
    lastLoadingState = null;
    res.json({ success: true, message: 'Session cleared. New QR will appear shortly.' });
    setTimeout(() => initClient(), 1000);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/logout', async (req, res) => {
  try {
    if (client && clientReady) {
      try { await client.logout(); } catch (_) {}
    }
    if (client) {
      try { client.destroy(); } catch (_) {}
      client = null;
    }
    const sessionPath = path.join(__dirname, '.wwebjs_auth', 'session-whatsapp-bulk');
    if (fs.existsSync(sessionPath)) {
      fs.rmSync(sessionPath, { recursive: true, force: true });
    }
    clientReady = false;
    lastQR = null;
    lastLoadingState = null;
    io.emit('disconnected', 'logout');
    res.json({ success: true, message: 'Logged out. New QR will appear shortly.' });
    setTimeout(() => initClient(), 1000);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/send-single', async (req, res) => {
  if (!clientReady) {
    return res.status(400).json({ error: 'WhatsApp not connected. Scan QR code first.' });
  }
  const { number, message, scheduleTime } = req.body;
  if (!number || !number.trim()) {
    return res.status(400).json({ error: 'Phone number is required.' });
  }
  if (!message || !message.trim()) {
    return res.status(400).json({ error: 'Message is required.' });
  }
  const cleanNumber = number.trim().replace(/[\s\-\(\)\.\+]/g, '');
  if (cleanNumber.length < 5) {
    return res.status(400).json({ error: 'Invalid phone number.' });
  }
  const chatId = cleanNumber.includes('@c.us') ? cleanNumber : `${cleanNumber}@c.us`;
  const msg = message.trim();

  if (scheduleTime) {
    const scheduled = new Date(scheduleTime).getTime();
    const now = Date.now();
    const delay = Math.max(0, scheduled - now);
    io.emit('send-log', `Single message scheduled for ${new Date(scheduleTime).toLocaleString()} (in ${Math.round(delay / 1000)}s)`);
    setTimeout(async () => {
      try {
        await client.sendMessage(chatId, msg);
        io.emit('message-status', { number: cleanNumber, name: '', status: 'sent' });
        io.emit('send-log', `Scheduled message sent to ${cleanNumber}`);
      } catch (e) {
        io.emit('message-status', { number: cleanNumber, name: '', status: 'failed', error: e.message });
        io.emit('send-log', `Scheduled message failed to ${cleanNumber}: ${e.message}`);
      }
    }, delay);
    res.json({ success: true, scheduled: true, at: scheduleTime });
  } else {
    try {
      await client.sendMessage(chatId, msg);
      io.emit('message-status', { number: cleanNumber, name: '', status: 'sent' });
      res.json({ success: true, scheduled: false });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  }
});

app.post('/api/send', (req, res) => {
  if (!clientReady) {
    return res.status(400).json({ error: 'WhatsApp not connected. Scan QR code first.' });
  }
  if (sending) {
    return res.status(400).json({ error: 'Already sending messages.' });
  }
  const { message, scheduleTime } = req.body;
  if (!message || !message.trim()) {
    return res.status(400).json({ error: 'Message template is required.' });
  }
  const contacts = loadContacts();
  if (contacts.length === 0) {
    return res.status(400).json({ error: 'No contacts loaded.' });
  }
  const config = loadConfig();

  if (scheduleTime) {
    const scheduled = new Date(scheduleTime).getTime();
    const now = Date.now();
    const delay = Math.max(0, scheduled - now);
    io.emit('send-log', `Scheduled for ${new Date(scheduleTime).toLocaleString()} (in ${Math.round(delay / 1000)}s)`);
    setTimeout(() => {
      sendMessages(contacts, message.trim(), config);
    }, delay);
    res.json({ success: true, scheduled: true, at: scheduleTime });
  } else {
    sendMessages(contacts, message.trim(), config);
    res.json({ success: true, scheduled: false });
  }
});

app.post('/api/cancel', (req, res) => {
  sendCancelled = true;
  res.json({ success: true });
});

// --- Message Groups API ---

function normalizePhone(str) {
  return str.replace(/[\s\-\(\)\.\+]/g, '');
}

app.get('/api/groups', (req, res) => {
  res.json(loadGroups());
});

app.post('/api/groups', (req, res) => {
  const { name, numbers, message, scheduleTime } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Group name is required.' });
  }
  if (!Array.isArray(numbers) || numbers.length === 0) {
    return res.status(400).json({ error: 'At least one phone number is required.' });
  }
  if (!message || !message.trim()) {
    return res.status(400).json({ error: 'Message is required.' });
  }
  const cleanNumbers = numbers.map(n => normalizePhone(n)).filter(n => n.length >= 5);
  if (cleanNumbers.length === 0) {
    return res.status(400).json({ error: 'No valid phone numbers provided.' });
  }
  const group = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    name: name.trim(),
    numbers: cleanNumbers,
    message: message.trim(),
    scheduleTime: scheduleTime || null,
  };
  const groups = loadGroups();
  groups.push(group);
  saveGroups(groups);
  res.json({ success: true, group });
});

app.put('/api/groups/:id', (req, res) => {
  const { id } = req.params;
  const { name, numbers, message, scheduleTime } = req.body;
  const groups = loadGroups();
  const idx = groups.findIndex(g => g.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Group not found.' });
  }
  if (name !== undefined) groups[idx].name = name.trim();
  if (Array.isArray(numbers)) {
    const cleanNumbers = numbers.map(n => normalizePhone(n)).filter(n => n.length >= 5);
    groups[idx].numbers = cleanNumbers;
  }
  if (message !== undefined) groups[idx].message = message.trim();
  if (scheduleTime !== undefined) groups[idx].scheduleTime = scheduleTime || null;
  saveGroups(groups);
  res.json({ success: true, group: groups[idx] });
});

app.delete('/api/groups/:id', (req, res) => {
  const { id } = req.params;
  const groups = loadGroups();
  const idx = groups.findIndex(g => g.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Group not found.' });
  }
  groups.splice(idx, 1);
  saveGroups(groups);
  res.json({ success: true });
});

app.post('/api/groups/:id/send', async (req, res) => {
  if (!clientReady) {
    return res.status(400).json({ error: 'WhatsApp not connected. Scan QR code first.' });
  }
  if (sending) {
    return res.status(400).json({ error: 'Already sending messages.' });
  }
  const { id } = req.params;
  const groups = loadGroups();
  const group = groups.find(g => g.id === id);
  if (!group) {
    return res.status(404).json({ error: 'Group not found.' });
  }
  if (group.numbers.length === 0) {
    return res.status(400).json({ error: 'Group has no valid numbers.' });
  }
  const config = loadConfig();

  const doSend = async () => {
    sending = true;
    sendCancelled = false;
    let sent = 0;
    const total = group.numbers.length;
    io.emit('send-log', `Sending group "${group.name}" to ${total} numbers...`);

    for (const num of group.numbers) {
      if (sendCancelled) {
        io.emit('send-log', 'Send cancelled by user.');
        break;
      }
      const chatId = num.includes('@c.us') ? num : `${num}@c.us`;
      try {
        await client.sendMessage(chatId, group.message);
        sent++;
        io.emit('message-status', { number: num, name: group.name, status: 'sent' });
      } catch (e) {
        io.emit('message-status', { number: num, name: group.name, status: 'failed', error: e.message });
      }
      io.emit('send-progress', { sent, total });
      if (sent < total) {
        const delayMs = Math.floor(Math.random() * (config.maxDelay - config.minDelay + 1) + config.minDelay) * 1000;
        io.emit('send-log', `Waiting ${(delayMs / 1000).toFixed(0)}s...`);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }

    io.emit('send-complete', { sent, total });
    io.emit('send-log', `Group "${group.name}": ${sent}/${total} sent.`);
    sending = false;
  };

  if (group.scheduleTime) {
    const scheduled = new Date(group.scheduleTime).getTime();
    const delay = Math.max(0, scheduled - Date.now());
    io.emit('send-log', `Group "${group.name}" scheduled for ${new Date(group.scheduleTime).toLocaleString()} (in ${Math.round(delay / 1000)}s)`);
    setTimeout(doSend, delay);
    res.json({ success: true, scheduled: true, at: group.scheduleTime });
  } else {
    doSend();
    res.json({ success: true, scheduled: false });
  }
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled Rejection:', err);
});

// If QR not received in 90s, log a warning (helps diagnose issues)
setTimeout(() => {
  if (!clientReady && !lastQR) {
    console.warn('WARNING: No QR code received after 90 seconds. WhatsApp Web may have failed to load.');
    console.warn('Check network connectivity and WhatsApp Web status.');
  }
}, 90000);

initClient();

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
