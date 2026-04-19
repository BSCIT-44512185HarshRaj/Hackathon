# ⚡ CollabEngine

A distributed real-time collaboration engine built with the **MERN stack** (MongoDB, Express, React, Node.js) + Socket.IO. Supports 50+ concurrent users per document with strong consistency, conflict resolution via **Operational Transform (OT)**, and sub-100ms latency.

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        CLIENT (React)                           │
│  ┌─────────────┐  ┌───────────────┐  ┌──────────────────────┐  │
│  │ Quill Editor│  │  Chat Panel   │  │  Sidebar (History,   │  │
│  │ (Delta OT)  │  │  (WebSocket)  │  │  RBAC, Presence)     │  │
│  └──────┬──────┘  └───────┬───────┘  └──────────┬───────────┘  │
│         └─────────────────┼──────────────────────┘             │
│                    Socket.IO Client                             │
└────────────────────────────┬────────────────────────────────────┘
                             │ WebSocket
┌────────────────────────────▼────────────────────────────────────┐
│                        SERVER (Node/Express)                    │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                    Socket.IO Server                      │   │
│  │  ┌──────────────┐  ┌─────────────┐  ┌───────────────┐   │   │
│  │  │ Collaboration│  │  OT Service │  │ Vector Clock  │   │   │
│  │  │   Service    │  │  (Transform)│  │ (Causality)   │   │   │
│  │  └──────┬───────┘  └──────┬──────┘  └───────┬───────┘   │   │
│  └─────────┼─────────────────┼──────────────────┼───────────┘   │
│            │          REST API (Express)         │               │
│  ┌─────────▼─────────────────▼──────────────────▼───────────┐   │
│  │         MongoDB (Documents, Users, Operations)            │   │
│  │                    + Redis (Sessions)                     │   │
│  └──────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

## ✨ Features

| Feature | Implementation |
|---|---|
| Multi-user real-time editing | Socket.IO rooms + Quill Delta sync |
| Conflict resolution | Operational Transform (OT) with server authority |
| Live cursor tracking | Socket.IO selection events + DOM overlay |
| Chat layer | Real-time WebSocket messages with typing indicators |
| Version history & rollback | MongoDB snapshot system (up to 50 versions) |
| Role-based access control | owner / editor / commenter / viewer roles |
| Event ordering | Vector clocks for causality tracking |
| Optimistic UI | Local apply first, server transform + ack |
| Offline sync | Delta-based resync on reconnect |
| Horizontal scaling | Redis adapter ready (stateless sessions) |

---

## 🚀 Quick Start

### Prerequisites
- Node.js 18+
- MongoDB (local or Atlas)
- Redis (optional but recommended)

### 1. Clone & Install

```bash
# Install all dependencies at once
npm run install:all
```

### 2. Configure Environment

```bash
# Server
cp server/.env.example server/.env
# Edit server/.env and set:
#   MONGODB_URI=mongodb://localhost:27017/collab_engine
#   JWT_SECRET=your_super_secret_key_here
#   CLIENT_URL=http://localhost:3000

# Client
cp client/.env.example client/.env
# REACT_APP_API_URL=http://localhost:5000/api
# REACT_APP_SOCKET_URL=http://localhost:5000
```

### 3. Run Development Servers

```bash
# Start both server and client concurrently
npm run dev

# Or separately:
npm run dev:server   # http://localhost:5000
npm run dev:client   # http://localhost:3000
```

### 4. Docker (Alternative)

```bash
docker-compose up -d
# App: http://localhost:3000
# API: http://localhost:5000
```

---

## 🧠 Core Technical Design

### Operational Transform (OT)

When two users edit simultaneously, we need to reconcile concurrent operations:

```
User A (revision 5): insert("Hello", position=0)
User B (revision 5): delete(position=0, length=3)

Server receives A first → applies it → revision becomes 6
B arrives at revision 5 → transform B against A:
  delete position shifts from 0 to 5 (after the insert)
  → delete(position=5, length=3) is applied → revision 7
```

The `OTService` handles four transformation cases:
- **insert vs insert** — shift positions based on order/userId tie-break
- **insert vs delete** — adjust insert position around deleted region
- **delete vs insert** — expand delete range if insert falls within
- **delete vs delete** — handle overlapping deletions gracefully

### Vector Clocks

Each operation carries a **vector clock** for causality tracking:

```javascript
// User A's clock after 3 edits
{ "userA": 3, "userB": 1 }

// User B's clock
{ "userA": 2, "userB": 4 }

// Concurrent if neither happens-before the other
```

### Delta Sync Protocol

```
Client joins → receives full document state (delta + revision)
Client edits → emits delta to server
Server applies delta → broadcasts to all other clients in room
Client reconnects → requests ops since last known revision
Server sends: ops if buffered, or full state if too stale
```

### Session Management

```
Document session (in-memory):
  ├── content: string          (plain text)
  ├── delta: QuillDelta        (rich text)
  ├── revision: number         (monotonically increasing)
  ├── users: Map<socketId, userInfo>
  ├── vectorClock: VectorClock
  └── saveTimer: debounced DB write (2s)

Persistence: MongoDB
  ├── operations buffer (last 1000 ops)
  ├── snapshots (last 50 versions)
  └── chat messages (last 500)
```

---

## 📁 Project Structure

```
collab-engine/
├── server/
│   └── src/
│       ├── index.js              # Entry point
│       ├── app.js                # Express setup
│       ├── socket/index.js       # Socket.IO all events
│       ├── models/
│       │   ├── User.js           # User schema + auth
│       │   └── Document.js       # Document schema (ops, snapshots, chat)
│       ├── routes/
│       │   ├── auth.js           # Register, login, me
│       │   ├── documents.js      # CRUD + collaborators + history
│       │   └── users.js          # Search, profile
│       ├── services/
│       │   ├── otService.js      # OT + VectorClock + DeltaOT
│       │   └── collaborationService.js  # Session management
│       ├── middleware/
│       │   ├── auth.js           # JWT middleware
│       │   └── errorHandler.js
│       └── utils/
│           ├── db.js, redis.js, logger.js
│
└── client/
    └── src/
        ├── App.js                # Routes
        ├── contexts/
        │   ├── AuthContext.js    # User auth state
        │   ├── SocketContext.js  # Socket.IO connection
        │   └── ToastContext.js   # Notifications
        ├── hooks/
        │   └── useCollaboration.js  # All socket event handling
        ├── services/
        │   ├── api.js            # Axios instance
        │   └── documentService.js
        └── components/
            ├── Auth/             # Login, Register
            ├── Dashboard/        # Document list
            ├── Editor/           # CollabEditor (Quill), EditorHeader, EditorPage
            ├── Chat/             # ChatPanel
            ├── Cursors/          # PresenceBar
            └── Sidebar/          # SidebarPanel (people, history, info)
```

---

## 🔌 Socket Events Reference

### Client → Server

| Event | Payload | Description |
|---|---|---|
| `document:join` | `{ docId }` | Join document room |
| `document:leave` | `{ docId }` | Leave document room |
| `document:delta` | `{ docId, delta, source }` | Rich text change (Quill) |
| `document:operation` | `{ docId, operation }` | Raw text operation (OT) |
| `document:sync` | `{ docId, fromRevision }` | Request ops since revision |
| `cursor:update` | `{ docId, cursor }` | Cursor position |
| `selection:update` | `{ docId, selection }` | Text selection |
| `chat:message` | `{ docId, content }` | Send chat message |
| `chat:typing` | `{ docId, isTyping }` | Typing indicator |
| `document:title` | `{ docId, title }` | Update title |
| `document:snapshot` | `{ docId, label }` | Create snapshot |
| `document:rollback` | `{ docId, snapshotId }` | Restore version |

### Server → Client

| Event | Description |
|---|---|
| `document:state` | Full document state on join |
| `document:delta` | Remote user's delta change |
| `document:operation` | Transformed remote operation |
| `document:rollback` | Document rolled back |
| `presence:list` | Active users list |
| `presence:joined` | User joined |
| `presence:left` | User left |
| `cursor:update` | Remote cursor moved |
| `selection:update` | Remote selection changed |
| `chat:message` | New chat message |
| `chat:typing` | Typing indicator |
| `operation:ack` | Operation acknowledged |

---

## 🛡️ Edge Cases Handled

- **Simultaneous edits**: OT transforms concurrent ops on server before broadcast
- **Out-of-order delivery**: Revision numbers + server authority ensure ordering
- **Disconnection/reconnect**: Delta sync from last known revision; full state fallback
- **Data loss prevention**: Debounced saves + pre-rollback checkpoints + op buffer
- **Network partitions**: Reconnection with exponential backoff, re-sync on connect
- **Offline edits**: Pending ops queue, replayed on reconnect

---

## ⚙️ Configuration

| Variable | Default | Description |
|---|---|---|
| `PORT` | `5000` | Server port |
| `MONGODB_URI` | `mongodb://localhost:27017/collab_engine` | MongoDB connection |
| `REDIS_URL` | optional | Redis for pub/sub scaling |
| `JWT_SECRET` | required | Token signing secret |
| `JWT_EXPIRES_IN` | `7d` | Token expiry |
| `CLIENT_URL` | `http://localhost:3000` | CORS origin |

---

## 📈 Scaling

For **multi-instance** deployment:

1. Add Redis URL → enables Socket.IO Redis adapter
2. Use `socket.io-redis` adapter in `socket/index.js`  
3. All instances share session via Redis pub/sub
4. MongoDB Atlas for managed, replicated storage

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, React Router v6 |
| Real-time editor | Quill.js (Delta format) |
| WebSocket | Socket.IO 4 |
| Backend | Node.js, Express 4 |
| Database | MongoDB + Mongoose |
| Cache/Pub-Sub | Redis (optional) |
| Auth | JWT + bcryptjs |
| Containerization | Docker + Docker Compose |
| Logging | Winston |
