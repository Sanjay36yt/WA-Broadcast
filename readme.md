# WA Broadcast

A local, self-hosted WhatsApp bulk messaging tool with a browser-based UI.

## Overview

WA Broadcast connects to WhatsApp Web via QR code authentication and allows you to send personalized messages to multiple contacts through a clean, dark-themed web interface. It includes built-in anti-flagging measures to help avoid WhatsApp restrictions.

## Features

- **QR Code Authentication** — Scan with your WhatsApp mobile app to connect
- **Bulk Messaging** — Send messages to multiple contacts at once
- **Message Personalization** — Use `{name}` placeholder to personalize messages per contact
- **Message Groups** — Create saved groups with their own numbers, message, and schedule
- **Scheduling** — Send messages immediately or schedule for a specific time
- **Send to Single Number** — Send a message to any phone number directly
- **CSV Import** — Upload CSV/TXT files with contacts (auto-detects format)
- **Anti-Flag Settings** — Configurable delays, daily limits, time restrictions, and contact shuffling
- **Real-Time Progress** — Live progress bar, status logs, and per-message results
- **Session Persistence** — Stay logged in across restarts (no repeated QR scans)
- **Logout & Reset** — Logout WhatsApp or reset session from the UI

## Quick Start

### Prerequisites
- Node.js 18+
- Chrome browser (Puppeteer downloads its own if needed)

### Install & Run
```bash
# Install dependencies
npm install

# Start the server
npm start
```

Open `http://localhost:8080` in your browser.

### Connect WhatsApp
1. Wait for QR code to appear
2. Open WhatsApp on your phone
3. Go to **Settings → Linked Devices → Link a Device**
4. Scan the QR code

You're connected! Add contacts and start sending.

## Technology Stack

| Layer | Technology |
|-------|-----------|
| Backend | Node.js, Express.js |
| Real-Time | Socket.IO |
| WhatsApp | whatsapp-web.js (Puppeteer) |
| Frontend | Vanilla HTML/CSS/JS |
| QR Code | qrcode (npm) |

## Project Structure

```
wp1/
├── server.js              # Backend (Express + WhatsApp client)
├── public/index.html      # Frontend (single-page app)
├── config.json            # Messaging settings
├── contacts.json          # Stored contacts
├── send-history.json      # Daily send counter
├── message-groups.json    # Saved message groups
└── .wwebjs_auth/          # WhatsApp session (auto-created)
```

## Configuration

Edit `config.json` or use the UI settings card:

| Setting | Default | Description |
|---------|---------|-------------|
| `dailyLimit` | 50 | Max messages per day |
| `minDelay` | 7 | Min seconds between messages |
| `maxDelay` | 10 | Max seconds between messages |
| `shuffle` | false | Randomize contact order |
| `enableTimeRestriction` | true | Only send 9 AM – 8 PM |

## Documentation

- **[Technical Documentation](tech_data.md)** — Full technical reference (API, architecture, data structures)
- **[Deployment Guide](deploy.md)** — Installation, configuration, troubleshooting

## Disclaimer

This tool is intended for legitimate personal and business communication use only. Use responsibly and in compliance with WhatsApp's Terms of Service. The developers are not responsible for misuse of this software.
