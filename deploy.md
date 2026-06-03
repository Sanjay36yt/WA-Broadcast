# WA Broadcast — Deployment Guide

## 1. Prerequisites

| Requirement | Minimum Version | Notes |
|-------------|----------------|-------|
| **Node.js** | 18+ | Required by @puppeteer/browsers |
| **npm** | Comes with Node.js | Used for dependency installation |
| **Chrome/Chromium** | Latest | Puppeteer downloads its own, or uses system Chrome |
| **Network** | — | Must access `web.whatsapp.com` |

### Check Your Environment

```bash
node --version    # Should be 18+
npm --version     # Should be 8+
```

---

## 2. Installation

### Step 1: Navigate to Project Directory
```bash
cd D:\VS_code\Automation\wp1
```

### Step 2: Install Dependencies
```bash
npm install
```

This installs:
- express, socket.io, whatsapp-web.js, qrcode
- All transitive dependencies (Puppeteer, etc.)
- Downloads Chrome for Puppeteer (if not already cached)

### Step 3: Verify Installation
```bash
dir node_modules
```

You should see folders for `express`, `socket.io`, `whatsapp-web.js`, `qrcode`, `puppeteer`, etc.

---

## 3. Running the Application

### Start the Server
```bash
npm start
```

Or directly:
```bash
node server.js
```

### Expected Output
```
Using Chrome: C:\Users\<user>\.cache\puppeteer\chrome\win64-...\chrome.exe
Server running at http://localhost:8080
QR code received from WhatsApp
QR code emitted to clients
```

### Open in Browser
```
http://localhost:8080
```

---

## 4. Port Configuration

### Default Port
The server runs on port **8080** by default.

### Changing the Port

**Option A: Environment Variable (temporary)**
```bash
set PORT=3000 && node server.js
```

**Option B: Edit server.js (permanent)**
Change line 13:
```javascript
const PORT = process.env.PORT || 8080;
```

### Windows Hyper-V Port Reservation Issue

Windows Hyper-V reserves port ranges that can block your app. To check:

```powershell
netsh interface ipv4 show excludedportrange protocol=tcp
```

If your chosen port falls within a reserved range (e.g., 2970-3069 includes port 3000), pick a port outside all reserved ranges. Port **8080** is typically safe.

---

## 5. First Use — WhatsApp Authentication

### Step 1: Start the Server
```bash
npm start
```

### Step 2: Open Browser
Navigate to `http://localhost:8080`

### Step 3: Scan QR Code
1. Wait for QR code to appear in the "WhatsApp Login" card
2. Open WhatsApp on your phone
3. Go to **Settings → Linked Devices → Link a Device**
4. Scan the QR code displayed in the browser

### Step 4: Connected
- Status dot turns **green**
- Badge shows "Connected ✓"
- You can now send messages

### Session Persistence
- The session is saved in `.wwebjs_auth/session-whatsapp-bulk/`
- On subsequent starts, you do **not** need to scan QR again
- Session persists until you explicitly **Logout** or **Reset Session**

---

## 6. Configuration

### config.json Settings

| Field | Default | Range | Description |
|-------|---------|-------|-------------|
| `dailyLimit` | 50 | 1–500 | Max messages per day |
| `minDelay` | 7 | 5+ | Min seconds between messages |
| `maxDelay` | 10 | 5+ | Max seconds between messages |
| `shuffle` | false | true/false | Randomize contact order |
| `enableTimeRestriction` | true | true/false | Only send 9 AM – 8 PM |

### Editing Configuration

**Via UI:** Use the "Anti-Flag Settings" card → change values → click "Save Settings"

**Via File:** Edit `config.json` directly:
```json
{
  "dailyLimit": 100,
  "minDelay": 10,
  "maxDelay": 30,
  "shuffle": false,
  "enableTimeRestriction": true
}
```

---

## 7. Data Files

| File | Purpose | Editable? |
|------|---------|-----------|
| `config.json` | Messaging settings | Yes (via UI or file) |
| `contacts.json` | Stored contacts | Yes (via UI) |
| `send-history.json` | Daily send counter | Auto-managed |
| `message-groups.json` | Saved message groups | Yes (via UI) |

### Backup
Before updating or moving the project, back up these files to preserve your data.

---

## 8. Troubleshooting

### Port Already in Use
```
Error: listen EACCES: permission denied 0.0.0.0:8080
```
**Solution:** Change the port or kill the process using it:
```powershell
netstat -ano | findstr ":8080"
taskkill /PID <pid> /F
```

### Chrome Not Found
```
WARNING: No QR code received after 90 seconds
```
**Solution:** Ensure Chrome is installed. Puppeteer will download its own, or install Chrome manually.

### QR Code Not Appearing
1. Check server terminal for errors
2. Ensure network can reach `web.whatsapp.com`
3. Try resetting session: click "New QR" or call `POST /api/reset-session`
4. Check firewall/antivirus settings

### Session Expired
If WhatsApp shows "logged out" in the browser:
1. The session may have been invalidated by WhatsApp
2. Click "New QR" to get a new QR code
3. Scan with your phone again

### Messages Not Sending
1. Ensure WhatsApp is connected (green dot)
2. Check daily limit hasn't been reached
3. Check time restriction (if enabled, only sends 9 AM – 8 PM)
4. Check `minDelay` and `maxDelay` are reasonable (not too high)

### Reset Everything
To start fresh:
1. Delete `.wwebjs_auth/session-whatsapp-bulk/` folder
2. Delete `contacts.json` contents → `[]`
3. Delete `send-history.json` contents → `{"dates": {}}`
4. Delete `message-groups.json` contents → `[]`
5. Restart server

---

## 9. Project File Structure

```
wp1/
├── server.js              # Backend entry point (Node.js/Express)
├── package.json           # NPM dependencies
├── package-lock.json      # Dependency lock file
├── config.json            # Messaging configuration
├── contacts.json          # Stored contacts
├── send-history.json      # Daily send tracking
├── message-groups.json    # Saved message groups
├── public/
│   └── index.html         # Frontend SPA (HTML/CSS/JS)
├── .wwebjs_auth/          # WhatsApp session data (auto-created)
├── .wwebjs_cache/         # WhatsApp Web cache (auto-created)
├── sessions/              # LocalAuth storage (auto-created)
└── node_modules/          # Dependencies (auto-created)
```

### Files You Edit
- `config.json` — Messaging settings

### Files Auto-Managed
- `contacts.json` — Managed via UI
- `send-history.json` — Auto-incremented on each send
- `message-groups.json` — Managed via UI

### Files Auto-Created
- `.wwebjs_auth/` — Created by whatsapp-web.js on first auth
- `.wwebjs_cache/` — Created by whatsapp-web.js
- `node_modules/` — Created by `npm install`

---

## 10. Updating the Application

```bash
# 1. Back up data files
copy config.json config.json.bak
copy contacts.json contacts.json.bak
copy message-groups.json message-groups.json.bak

# 2. Pull new code / replace files

# 3. Reinstall dependencies (if package.json changed)
npm install

# 4. Restart
npm start
```

---

## 11. Running as a Windows Service (Optional)

To run WA Broadcast in the background on Windows, use **nssm** or **PM2**:

### Using PM2
```bash
npm install -g pm2
pm2 start server.js --name "wa-broadcast"
pm2 save
pm2 startup
```

### Using nssm
```bash
nssm install WA-Broadcast "C:\path\to\node.exe" "D:\VS_code\Automation\wp1\server.js"
nssm start WA-Broadcast
```

---

## 12. Security Notes

- The server binds to `0.0.0.0` by default (accessible from network)
- To restrict to localhost only, change server.js line 390:
  ```javascript
  server.listen(PORT, '127.0.0.1', () => { ... });
  ```
- No authentication on the web UI — anyone with access to the port can use it
- WhatsApp session data is stored locally — do not share the `.wwebjs_auth/` folder
- Phone numbers and messages are stored in plain text JSON files
