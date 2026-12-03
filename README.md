# StateSync — Local-First Workflow Recovery & Synchronization Engine

<p align="center">
  <img src="docs/images/statesync-banner.png" alt="StateSync Project Banner" width="100%" />
</p>

<h1 align="center">StateSync</h1>

<p align="center">
  <strong>Never Lose Your Work. Recover Anywhere. Continue Seamlessly.</strong>
</p>

<p align="center">
  A local-first workflow recovery and synchronization platform designed to preserve unfinished work across browser crashes, network interruptions, and multiple devices.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Java-21-orange?logo=openjdk" alt="Java 21" />
  <img src="https://img.shields.io/badge/Spring_Boot-3.4-brightgreen?logo=springboot" alt="Spring Boot" />
  <img src="https://img.shields.io/badge/React-TypeScript-blue?logo=react" alt="React TypeScript" />
  <img src="https://img.shields.io/badge/MySQL-8.4-blue?logo=mysql" alt="MySQL" />
  <img src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker" alt="Docker Compose" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-blue" alt="GPL 3.0 License" />
</p>

---

## 1. Overview

**StateSync** is a local-first workflow recovery system that ensures users can continue working even when their internet connection becomes unavailable or their browser unexpectedly closes.

Traditional web applications often depend on continuous server connectivity. When a browser crashes, a network connection drops, or a user switches devices, unfinished work can be lost or become difficult to recover.

StateSync addresses this problem by storing workflow changes locally, maintaining a reliable synchronization queue, and synchronizing changes with a central backend when connectivity returns.

The platform also supports conflict detection, conflict resolution, versioned history, and cross-device workflow recovery.

### The core idea

**Work locally first. Synchronize reliably. Recover everywhere.**

## 2. Problem Statement

Users frequently experience interruptions while working with web applications:

- Browser crashes or unexpected refreshes.
- Internet disconnections during editing.
- Partially completed operations.
- Switching between multiple devices.
- Concurrent edits to the same workflow.
- Synchronization failures or delayed server responses.

Without a reliable recovery mechanism, users may lose important progress or overwrite each other's changes.

StateSync provides a recovery-oriented architecture that minimizes these risks through local persistence, operation tracking, version control, and intelligent synchronization.

## 3. Key Features

| Feature | Description |
|---|---|
| Local-first editing | Stores workflow changes locally before server synchronization |
| Offline support | Allows users to continue editing without internet connectivity |
| Browser crash recovery | Recovers locally persisted work after reopening the application |
| Offline refresh recovery | Retains unfinished changes after refreshing the browser while offline |
| Reliable synchronization | Uses an operation queue to synchronize pending changes |
| Idempotent operations | Prevents duplicate application of retried operations |
| Conflict detection | Identifies incompatible concurrent updates |
| Conflict resolution | Supports Mine, Theirs, and Custom resolution workflows |
| Cross-device recovery | Retrieves server-synchronized workflow data on another device |
| Versioned history | Maintains snapshots and supports restoration |
| Integrity verification | Uses SHA-256 and optional HMAC-based integrity checks |
| Device management | Tracks devices associated with user sessions |
| Health monitoring | Displays connectivity, pending operations, failures, and backend health |
| Metrics dashboard | Provides synchronization and operational telemetry |
| PWA support | Uses a service worker to support offline application access |

## 4. Application Screenshots

The following screenshots showcase the StateSync interface. Add your actual screenshots to `docs/images/` using these filenames.

### Workflow Sessions Dashboard

Displays workflow sessions, cloud synchronization status, session search, and active or archived workflows.

![StateSync Sessions Dashboard](docs/images/dashboard.png)

### Workflow Editor

Provides an interface for editing workflow information and tracking changes.

![StateSync Workflow Editor](docs/images/editor.png)

### Recovery Dashboard

Helps users identify and recover workflow sessions across devices.

![StateSync Recovery Dashboard](docs/images/recovery.png)

### Conflict Resolution

Displays conflicting changes and provides resolution options.

![StateSync Conflict Resolution](docs/images/conflicts.png)

### System Health Dashboard

Monitors application connectivity, local persistence, synchronization queues, failures, and backend health.

![StateSync Health Dashboard](docs/images/health.png)

### Device Management

Displays registered devices and device activity.

![StateSync Devices Dashboard](docs/images/devices.png)

### Metrics Dashboard

Visualizes synchronization activity and application telemetry.

![StateSync Metrics Dashboard](docs/images/metrics.png)

### History and Snapshot Management

Provides access to historical snapshots and restoration functionality.

![StateSync History Dashboard](docs/images/history.png)

## 5. System Architecture

StateSync follows a local-first architecture with a browser-based application, persistent local storage, a synchronization engine, and a centralized backend.

```mermaid
flowchart TB
    U["User"] --> FE["React + TypeScript Frontend"]

    FE --> SW["Service Worker / PWA"]
    FE --> DB["IndexedDB / Dexie"]
    FE --> SE["Synchronization Engine"]

    DB --> OB["Local Outbox"]
    OB --> SE

    SE -->|"HTTPS Sync Requests"| API["Spring Boot REST API"]

    API --> AUTH["Authentication / Authorization"]
    API --> SYNC["Sync Service"]
    API --> CON["Conflict Detection & Resolution"]
    API --> SNAP["Snapshot & History Service"]

    AUTH --> MYSQL[("MySQL Database")]
    SYNC --> MYSQL
    CON --> MYSQL
    SNAP --> MYSQL

    SE -->|"ACK / Rejected / Conflict"| OB
```

### Architecture components

**Frontend**
- React and TypeScript.
- Local persistence using IndexedDB and Dexie.
- Service worker and offline application shell.
- Synchronization engine and outbox management.
- Workflow editor and observability dashboards.

**Backend**
- Java 21.
- Spring Boot REST APIs.
- Spring Security and JWT-based authentication.
- Synchronization and conflict-resolution services.
- Snapshot and integrity verification.

**Database**
- MySQL 8.4.
- Flyway database migrations.
- Persistent workflow and synchronization records.

**Infrastructure**
- Docker and Docker Compose.
- Nginx frontend serving and reverse proxy.
- Separate frontend, backend, and database services.

## 6. Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| UI | CSS, responsive components, SVG visualizations |
| Local storage | IndexedDB, Dexie |
| Offline support | Service Worker, Workbox, PWA |
| Backend | Java 21, Spring Boot 3.4 |
| API | REST APIs |
| Authentication | Spring Security, JWT |
| Database | MySQL 8.4 |
| Database migration | Flyway |
| Integrity | SHA-256, optional HMAC |
| Containerization | Docker, Docker Compose |
| Web server | Nginx |
| Testing | JUnit, Spring Boot tests, frontend unit tests |
| Version control | Git and GitHub |

## 7. How StateSync Works

### 7.1 Local-First Editing

When a user modifies a workflow:

1. The frontend captures the edit.
2. The change is persisted in IndexedDB.
3. An operation is created with a unique operation ID.
4. The operation is added to the local outbox.
5. The synchronization engine attempts to send it to the backend.

The user does not need to wait for the server to continue editing.

### 7.2 Offline Recovery

When internet connectivity is lost:

1. The application remains accessible through its cached application shell.
2. Previously persisted workflow information remains available in IndexedDB.
3. New changes are stored locally.
4. Pending operations remain in the outbox.
5. Refreshing the browser does not automatically discard locally persisted work.

When connectivity returns, the synchronization engine can retry pending operations.

### 7.3 Synchronization Workflow

```mermaid
flowchart TD
    A["User Edits Workflow"] --> B["Persist Locally"]
    B --> C["Create Operation"]
    C --> D["Add to Outbox"]
    D --> E{"Internet Available?"}

    E -->|"No"| F["Keep Operation Locally"]
    F --> G["Retry When Online"]
    G --> E

    E -->|"Yes"| H["Send to Backend"]
    H --> I{"Server Result"}

    I -->|"Accepted"| J["Acknowledge Operation"]
    I -->|"Conflict"| K["Create Conflict Record"]
    I -->|"Temporary Failure"| L["Retry Safely"]

    L --> H
    J --> M["Remove from Pending Queue"]
    K --> N["User Resolves Conflict"]
```

### 7.4 Idempotent Synchronization

StateSync uses unique operation identifiers to help prevent duplicate updates when network requests are retried.

- Temporary network failures can retry the same operation.
- Retried requests preserve their original operation identity.
- Previously accepted operations can be recognized by the backend.
- Corrected rejected operations can be submitted as new operations with appropriate supersession information.

This improves synchronization reliability under unstable network conditions.

### 7.5 Conflict Detection and Resolution

When two devices modify the same workflow concurrently, their changes may be based on different server versions.

StateSync uses version-aware synchronization.

Its conflict-handling design distinguishes between:

- Changes to different fields that can be automatically merged.
- Changes to the same field that require conflict resolution.

The conflict interface provides three resolution approaches:

| Option | Meaning |
|---|---|
| Mine | Keep the current device's value |
| Theirs | Accept the other device's value |
| Custom | Enter a manually selected value |

```mermaid
flowchart TD
    A["Device A Changes Workflow"] --> C["Backend Version Check"]
    B["Device B Changes Workflow"] --> C

    C --> D{"Overlapping Fields?"}

    D -->|"No"| E["Automatic Merge"]
    D -->|"Yes"| F["Create Conflict"]

    F --> G["Display Three-Way Difference"]
    G --> H["Mine / Theirs / Custom"]
    H --> I["Submit Resolution"]
    I --> J["Update Server Version"]
```

### 7.6 Cross-Device Recovery

Users can sign in from another device and retrieve server-synchronized workflow information.

The recovery process helps users continue unfinished work without depending exclusively on the original browser.

## 8. Project Modules

| Module | Responsibility |
|---|---|
| Authentication | User registration, login, and authentication |
| Sessions | Create, edit, rename, and archive workflow sessions |
| Editor | Capture and persist workflow changes |
| Local storage | Persist local workflow state |
| Outbox | Track operations awaiting synchronization |
| Sync engine | Send, retry, and acknowledge operations |
| Recovery | Retrieve and continue workflows |
| Conflicts | Detect and resolve concurrent changes |
| History | View and restore snapshots |
| Devices | Manage registered devices |
| Health | Monitor local and backend system health |
| Metrics | Display operational telemetry |

## 9. Project Structure

The following is a representative layout. Adjust directory names if your repository differs.

```text
StateSync/
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── db/
│   │   ├── sync/
│   │   └── ...
│   ├── package.json
│   └── vite.config.ts
│
├── backend/
│   ├── src/
│   │   └── main/
│   │       ├── java/
│   │       └── resources/
│   │           └── db/
│   │               └── migration/
│   ├── pom.xml
│   └── Dockerfile
│
├── docs/
│   └── images/
│
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

## 10. Running the Project Locally

### Prerequisites

Install the following:

- Git
- Docker Desktop
- Docker Compose
- Node.js and npm (for standalone frontend development)
- Java 21 and Maven (for standalone backend development)

### Step 1: Clone the repository

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
cd statesync
```

Replace the repository URL with your actual GitHub repository URL.

### Step 2: Configure environment variables

Create your local environment file using the supplied example:

```bash
copy .env.example .env
```

On Linux or macOS:

```bash
cp .env.example .env
```

Configure all required database, authentication, and integrity secrets according to the environment template.

Never commit `.env` or production credentials to GitHub.

### Step 3: Start the application

```bash
docker compose up --build -d
```

### Step 4: Verify containers

```bash
docker compose ps
```

Check application logs:

```bash
docker compose logs -f api
```

```bash
docker compose logs -f web
```

### Step 5: Open StateSync

The current local development setup uses:

| Service | Address |
|---|---|
| Frontend | http://localhost:8088 |
| Backend API | http://localhost:8080 |
| MySQL host mapping | localhost:3307 |

The MySQL port is intended for local development access; it should not be publicly exposed in production.

## 11. Health Check

StateSync provides a backend health endpoint.

```http
GET /api/health
```

For detailed health information:

```http
GET /api/health?detail=true
```

The detailed response includes server-side session and conflict information, along with snapshot metadata and overall backend status.

Example response shape:

```json
{
  "sessions": 4,
  "latestSnapshotAgeSeconds": 9315,
  "latestSnapshotAt": "2026-12-03T14:48:46.637Z",
  "openConflicts": 0,
  "status": "UP"
}
```

The values above are illustrative and are not live production data.

## 12. Deployment

StateSync can be deployed using a cloud-hosted frontend, backend, and database.

### Recommended hosting architecture

| Component | Hosting platform |
|---|---|
| React frontend | Vercel |
| Spring Boot backend | Railway |
| MySQL database | Railway |

```mermaid
flowchart TB
    USER["Users / Evaluators"]
    USER --> VERCEL["Vercel - React PWA"]
    VERCEL -->|"HTTPS API Requests"| RAIL["Railway - Spring Boot"]
    RAIL --> DB[("Railway - MySQL")]
```

### Frontend deployment

1. Import the GitHub repository into Vercel.
2. Configure the frontend root directory.
3. Set the build command to `npm run build`.
4. Set the output directory to `dist`.
5. Configure the production API base URL.
6. Deploy the application.

### Backend deployment

1. Connect the GitHub repository to Railway.
2. Configure the backend root directory or Dockerfile.
3. Configure the required environment variables.
4. Configure the assigned Railway application port.
5. Connect the Railway MySQL service.
6. Generate a public HTTPS domain for the API.

### Production deployment checklist

- [ ] Configure production database credentials.
- [ ] Configure a strong JWT signing secret.
- [ ] Configure the snapshot HMAC key if enabled.
- [ ] Configure frontend CORS origin.
- [ ] Configure secure authentication cookies.
- [ ] Verify database migrations.
- [ ] Verify API health.
- [ ] Verify PWA installation.
- [ ] Test offline refresh recovery.
- [ ] Test synchronization after reconnection.
- [ ] Test recovery from another device.
- [ ] Verify persistent database storage.

**Important:** Production configuration must be tested independently. Localhost success does not guarantee production offline functionality or cookie authentication.

## 13. Testing

StateSync uses automated tests to validate important frontend and backend behavior.

### Frontend testing

```bash
npm test
```

### Frontend production build

```bash
npm run build
```

### Backend testing

```bash
mvn test
```

If the project contains integration tests with an `*IT` naming convention, run the configured integration-test command separately. `mvn test` does not necessarily execute those tests.

### Manual testing scenarios

| Test | Expected behavior |
|---|---|
| Create workflow | New session is created |
| Edit while online | Changes are saved locally and synchronized |
| Disconnect internet | Application remains usable |
| Edit offline | Changes remain locally persisted |
| Refresh offline | Previously persisted work is recovered |
| Reconnect | Pending operations are synchronized |
| Retry request | Duplicate operation is not applied twice |
| Concurrent updates | Conflicts are detected where required |
| Resolve conflict | Selected value is synchronized |
| Switch device | Server-synchronized workflow can be recovered |
| Restore history | Previous snapshot can be restored |

## 14. Security Considerations

StateSync incorporates several security-related design elements:

- JWT-based authentication.
- Spring Security authorization.
- Server-side validation of synchronization requests.
- Operation-level idempotency.
- SHA-256 snapshot integrity verification.
- Optional HMAC-based integrity verification.
- Protected environment secrets.
- Controlled cross-origin access.

Production deployments should also use HTTPS, secure cookie settings, restricted database access, and appropriate rate limiting.

## 15. Future Enhancements

Potential future improvements include:

- Automated browser crash and recovery testing.
- Playwright-based offline and multi-device E2E testing.
- Advanced synchronization observability.
- More granular device-session controls.
- Enhanced conflict comparison tools.
- Automated backup and disaster recovery.
- Production monitoring and alerting.
- Additional cloud deployment options.

## 16. Why StateSync?

StateSync focuses on a critical problem in modern web applications: **unfinished work should not disappear just because connectivity or a browser session fails.**

Its local-first approach allows users to continue working during interruptions, while its synchronization engine and version-aware conflict handling help maintain consistent workflow data across devices.

Rather than treating offline support as a simple cached page, StateSync treats recovery and synchronization as core application capabilities.

## 17. Hackathon Project

**Event:** SNH'26 — SpectoV National Hackathon  
**Track:** Web Development  
**Problem Statement:** WD-01 — StateSync

StateSync was developed to demonstrate a practical solution for recovering unfinished browser-based work after crashes, disconnections, and device changes.

## 18. Author

**Pranesh D**

- GitHub: [@pranesh2006-doc](https://github.com/pranesh2006-doc)
- Project repository: [StateSync — GitHub](YOUR_GITHUB_REPOSITORY_URL)

## 19. License

This project is distributed under the MIT License, provided that an MIT `LICENSE` file is included in the repository. Otherwise, replace this section with the actual license selected for the project.

---

<p align="center">
  <strong>StateSync — Your Work, Always Within Reach.</strong>
</p>

<p align="center">
  Built with React, Spring Boot, MySQL, and a local-first architecture.
</p>
