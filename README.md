# CodeGraph Sentinel

<div align="center">

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D18-green.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/typescript-enabled-blue.svg)](https://www.typescriptlang.org/)

**Enterprise-grade Graph RAG platform for intelligent code analysis and team collaboration**

[Features](#features) • [Quick Start](#quick-start) • [Documentation](#documentation) • [Support](#support)

</div>

---

## Overview

CodeGraph Sentinel is an enterprise-ready Graph RAG (Retrieval-Augmented Generation) platform designed to help engineering teams understand and navigate unfamiliar codebases with confidence. By combining intelligent code indexing, semantic graph retrieval, and explainable AI, CodeGraph Sentinel delivers actionable code intelligence with full audit trails and team governance.

### Key Differentiators

- **Evidence-Based Answers**: Every response includes ranked citations with source code context
- **Repository-Specific Memory**: Persistent Neo4j graph index maintains accurate, contextual understanding
- **Enterprise Access Control**: JWT-based authentication with granular role-based access (Admin, Member, Viewer)
- **Quality Assurance**: Built-in evaluation benchmarking and metrics dashboards
- **Operational Transparency**: Prometheus-compatible metrics, structured logging, and request tracing

---

## Features

### 🔐 Secure Access & Team Governance

- JWT token-based authentication with configurable expiration
- Three-tier RBAC model with fine-grained capability mapping
- Admin-only user role management and audit capabilities
- Protected API surfaces with role-based endpoint access

### 📊 Advanced Code Intelligence

- **Multi-language Support**: JavaScript, Python, and Jupyter notebooks
- **Semantic Extraction**: Entities, imports, function calls, and dependencies
- **Graph Indexing**: Relationship-aware storage in Neo4j for context-aware retrieval
- **Streaming Responses**: Token-by-token output with confidence scoring
- **Smart Citations**: Ranked code blocks with source context and relevance scores

### 💬 Productive Chat Interface

- Persistent chat history with full-text search
- Thread management (rename, delete, export to Markdown)
- Per-user local state persistence
- Real-time streaming with stop/retry controls

### ⚙️ Scalable Ingestion Pipeline

- Asynchronous job-based repository ingestion
- Real-time progress tracking and polling
- Automatic retry mechanism for resilience
- Per-user job visibility and history

### 📈 Quality Assurance Dashboard

- Benchmark case management with custom test suites
- Automated test execution with detailed metrics
- Quality trends: pass rate, confidence, latency, keyword hit accuracy
- Persisted run history per user with regression detection

### 📡 Enterprise Observability

- Unique request IDs for end-to-end tracing
- Structured JSON logging with context propagation
- Prometheus text-format metrics endpoint
- Counters for auth, ingestion, evaluation, and RAG operations

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     Next.js Frontend                        │
│              (React + TypeScript + Tailwind)                │
└────────────────┬──────────────────────────────┬─────────────┘
                 │ JWT + REST/SSE              │
       ┌─────────▼─────────────────────────────▼──────┐
       │      Express.js Backend (Node.js)            │
       └─┬──────┬────────┬──────────┬─────────┬───────┘
         │      │        │          │         │
    ┌────▼──┐ ┌─▼──┐ ┌──▼──┐ ┌────▼──┐ ┌───▼────┐
    │ Auth  │ │Git │ │Ingest│ │ RAG   │ │ Eval   │
    │Service│ │ Hub │ │Queue │ │Service│ │Service │
    └───────┘ └──┬─┘ └──┬───┘ └───┬───┘ └────────┘
                 │      │         │
        ┌────────▼──────▼─────────▼──────┐
        │       Neo4j Database           │
        │   (Graph + Code Chunks)        │
        └────────────────────────────────┘
                 │
        ┌────────▼──────────────┐
        │   GitHub API & Groq   │
        └───────────────────────┘
```

---

## Prerequisites

Before you begin, ensure your environment meets these requirements:

| Component | Version | Purpose |
|-----------|---------|---------|
| Node.js | 18+ | Runtime environment |
| npm | 9+ | Package management |
| Neo4j | 4.4+ | Graph database |
| Groq API Key | Latest | LLM inference |
| GitHub Token | - | Repository access (recommended) |

**Optional**: Docker for containerized Neo4j deployment

---

## Quick Start

### 1️⃣ Clone & Install Dependencies

```bash
# Clone the repository
git clone https://github.com/yourusername/codegraph-sentinel.git
cd codegraph-sentinel

# Install backend dependencies
npm --prefix codegraph-backend install

# Install frontend dependencies
npm --prefix codegraph-frontend install
```

### 2️⃣ Configure Backend Environment

Create `codegraph-backend/.env` from the provided `.env.example`:

```env
# Neo4j Configuration
NEO4J_URI=bolt://localhost:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=your_secure_password

# External APIs
GITHUB_TOKEN=ghp_your_github_personal_access_token
GROQ_API_KEY=gsk_your_groq_api_key

# Server Configuration
PORT=5000
NODE_ENV=development

# Security
JWT_SECRET=your_long_random_secret_change_this_in_production
JWT_EXPIRES_IN=12h

# Access Control
DEFAULT_NEW_USER_ROLE=member

# Rate Limiting (requests per time window)
RATE_LIMIT_GLOBAL_MAX=300          # per 15 minutes
RATE_LIMIT_AUTH_MAX=30             # per 10 minutes
RATE_LIMIT_RAG_MAX_PER_MIN=30      # per minute

# Observability
METRICS_TOKEN=optional_metrics_bearer_token
```

### 3️⃣ Configure Frontend Environment

Create `codegraph-frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000
```

### 4️⃣ Start Services

```bash
# Terminal 1: Backend
npm --prefix codegraph-backend run dev

# Terminal 2: Frontend
npm --prefix codegraph-frontend run dev
```

**Access the application**:
- Frontend: http://localhost:3000
- Backend API: http://localhost:5000
- API Documentation: http://localhost:5000/api/docs

---

## Configuration Reference

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| **Neo4j** | | | |
| `NEO4J_URI` | ✓ | - | Neo4j connection URI (e.g., `bolt://localhost:7687`) |
| `NEO4J_USER` | ✓ | - | Neo4j database username |
| `NEO4J_PASSWORD` | ✓ | - | Neo4j database password |
| **External APIs** | | | |
| `GITHUB_TOKEN` | ✓* | - | GitHub PAT for increased rate limits (*recommended*) |
| `GROQ_API_KEY` | ✓ | - | Groq API key for LLM operations |
| **Server** | | | |
| `PORT` | | 5000 | Backend server port |
| `NODE_ENV` | | development | Runtime environment (development/production) |
| **Security** | | | |
| `JWT_SECRET` | ✓** | dev fallback | JWT signing secret (**required in production**) |
| `JWT_EXPIRES_IN` | | 12h | Token expiration duration |
| **Access Control** | | | |
| `DEFAULT_NEW_USER_ROLE` | | member | Default role for new users (admin/member/viewer) |
| **Rate Limiting** | | | |
| `RATE_LIMIT_GLOBAL_MAX` | | 300 | Global requests per 15 minutes |
| `RATE_LIMIT_AUTH_MAX` | | 30 | Auth requests per 10 minutes |
| `RATE_LIMIT_RAG_MAX_PER_MIN` | | 30 | RAG requests per minute |
| **Observability** | | | |
| `METRICS_TOKEN` | | - | Optional bearer token for `/api/metrics` |

---

## API Documentation

### Authentication Endpoints

#### Register User
```http
POST /api/auth/register
Content-Type: application/json

{
  "username": "john.doe",
  "password": "secure_password"
}
```

**Response** (201):
```json
{
  "userId": "user-123",
  "username": "john.doe",
  "role": "admin",
  "token": "eyJhbGc..."
}
```

#### Login
```http
POST /api/auth/login
Content-Type: application/json

{
  "username": "john.doe",
  "password": "secure_password"
}
```

#### Get Current User
```http
GET /api/auth/me
Authorization: Bearer eyJhbGc...
```

#### List All Users (Admin)
```http
GET /api/auth/users
Authorization: Bearer admin_token
```

#### Update User Role (Admin)
```http
PATCH /api/auth/users/:userId/role
Authorization: Bearer admin_token
Content-Type: application/json

{
  "role": "member"
}
```

---

### Repository Management

#### Fetch Repository Metadata
```http
POST /api/github/fetch-repo
Authorization: Bearer token
Content-Type: application/json

{
  "owner": "nodejs",
  "repo": "node"
}
```

**Response** (200):
```json
{
  "owner": "nodejs",
  "repo": "node",
  "url": "https://github.com/nodejs/node",
  "description": "...",
  "fileCount": 2847,
  "files": [...]
}
```

#### Ingest Repository (Synchronous)
```http
POST /api/github/ingest-repo
Authorization: Bearer token
Content-Type: application/json

{
  "owner": "nodejs",
  "repo": "node"
}
```

#### Ingest Repository (Asynchronous with Queuing)
```http
POST /api/github/ingest-repo-queued
Authorization: Bearer token
Content-Type: application/json

{
  "owner": "nodejs",
  "repo": "node"
}
```

**Response** (202):
```json
{
  "jobId": "job-abc123",
  "status": "queued",
  "createdAt": "2024-01-15T10:30:00Z"
}
```

#### Check Ingestion Status
```http
GET /api/github/ingest-status/:jobId
Authorization: Bearer token
```

**Response** (200):
```json
{
  "jobId": "job-abc123",
  "status": "in_progress",
  "progress": 45,
  "filesProcessed": 450,
  "totalFiles": 1000
}
```

#### List Ingestion Jobs
```http
GET /api/github/ingest-jobs
Authorization: Bearer token
```

---

### RAG (Retrieval-Augmented Generation)

#### Query Repository (HTTP)
```http
POST /api/rag/query
Authorization: Bearer token
Content-Type: application/json

{
  "repoOwner": "nodejs",
  "repoName": "node",
  "question": "How does the event loop work?",
  "maxContextChunks": 5,
  "confidenceThreshold": 0.6
}
```

**Response** (200):
```json
{
  "answer": "The event loop is...",
  "confidence": 0.85,
  "reasoning": "Retrieved from 3 core modules...",
  "citations": [
    {
      "rank": 1,
      "filePath": "src/lib/internal/event-loop.js",
      "startLine": 42,
      "endLine": 68,
      "relevanceScore": 0.94,
      "snippet": "class EventLoop { ... }"
    }
  ],
  "retrievalDiagnostics": {
    "rankedBlocks": 5,
    "averageScore": 0.87,
    "retrievalTimeMs": 234
  },
  "requestId": "req-xyz789"
}
```

#### Query Repository (Server-Sent Events - Streaming)
```http
POST /api/rag/query-stream
Authorization: Bearer token
Content-Type: application/json

{
  "repoOwner": "nodejs",
  "repoName": "node",
  "question": "What are the security best practices?",
  "streaming": true
}
```

**Stream Response**:
```
data: {"token":"The"}
data: {"token":" event"}
data: {"token":" loop"}
data: {"citations":[...]}
data: {"complete":true}
```

---

### Evaluation & Quality Assurance

#### List Evaluation Cases
```http
GET /api/eval/cases
Authorization: Bearer token
```

#### Create Custom Evaluation Case
```http
POST /api/eval/cases
Authorization: Bearer token
Content-Type: application/json

{
  "name": "Architecture Understanding",
  "question": "What is the high-level architecture?",
  "expectedKeywords": ["module", "interface", "abstraction"],
  "repoOwner": "nodejs",
  "repoName": "node"
}
```

#### Run Evaluation Suite
```http
POST /api/eval/run
Authorization: Bearer token
Content-Type: application/json

{
  "repoOwner": "nodejs",
  "repoName": "node",
  "caseIds": ["case-1", "case-2"]
}
```

**Response** (202):
```json
{
  "runId": "run-123",
  "status": "in_progress",
  "startTime": "2024-01-15T10:30:00Z"
}
```

#### Get Evaluation Results
```http
GET /api/eval/runs?repoOwner=nodejs&repoName=node
Authorization: Bearer token
```

**Response** (200):
```json
{
  "runs": [
    {
      "runId": "run-123",
      "timestamp": "2024-01-15T10:35:00Z",
      "passRate": 0.92,
      "averageConfidence": 0.88,
      "avgLatencyMs": 1243,
      "keywordHitRate": 0.95
    }
  ]
}
```

---

### Metrics & Observability

#### Get Prometheus Metrics
```http
GET /api/metrics
Authorization: Bearer admin_token
```

or with metrics token:

```http
GET /api/metrics
X-Metrics-Token: your_metrics_token
```

**Response** (200 - Prometheus text format):
```
# HELP requests_total Total HTTP requests
# TYPE requests_total counter
requests_total{endpoint="/api/rag/query"} 1245
requests_total{endpoint="/api/github/ingest-repo"} 87

# HELP request_duration_seconds HTTP request duration
# TYPE request_duration_seconds histogram
request_duration_seconds_bucket{endpoint="/api/rag/query",le="0.5"} 1200
request_duration_seconds_bucket{endpoint="/api/rag/query",le="1.0"} 1240

# HELP auth_attempts_total Authentication attempts
# TYPE auth_attempts_total counter
auth_attempts_total{status="success"} 456
auth_attempts_total{status="failure"} 12
```

---

## Role-Based Access Control (RBAC)

CodeGraph Sentinel implements a three-tier access model designed for enterprise teams:

| Capability | Admin | Member | Viewer |
|-----------|:-----:|:------:|:------:|
| **Access & Query** | | | |
| Sign in to platform | ✓ | ✓ | ✓ |
| Query RAG system | ✓ | ✓ | ✓ |
| Fetch repository metadata | ✓ | ✓ | ✓ |
| **Ingestion & Indexing** | | | |
| Run ingestion jobs | ✓ | ✓ | ✗ |
| Manage ingestion queues | ✓ | ✗ | ✗ |
| **Evaluation & Quality** | | | |
| Create evaluation cases | ✓ | ✓ | ✗ |
| Run evaluation suites | ✓ | ✓ | ✗ |
| View evaluation results | ✓ | ✓ | ✓ |
| **Administration** | | | |
| Manage user roles | ✓ | ✗ | ✗ |
| Access metrics endpoint | ✓ | ✗ | ✗ |
| View audit logs | ✓ | ✗ | ✗ |

**Key Rules**:
- The first registered user automatically becomes an `admin`
- Subsequent users receive the role specified in `DEFAULT_NEW_USER_ROLE`
- Only admins can change user roles via the management endpoint

---

## Quality Assurance & Evaluation

CodeGraph Sentinel includes a built-in evaluation framework to measure and track response quality:

### Default Benchmark Cases

The system includes pre-configured test cases that assess:

1. **Architecture Understanding**: Can the system explain the codebase structure?
2. **Dependency Analysis**: Does it correctly identify key dependencies?
3. **Entry Points**: Can it identify main entry points and initialization?
4. **Edge Cases**: Does it acknowledge unknown or complex patterns?

### Custom Evaluation Cases

Teams can create custom cases with:
- Custom questions relevant to their codebase
- Expected keyword sets for pass/fail criteria
- Repository-specific test suites
- Integration with CI/CD pipelines

### Quality Metrics

Each evaluation run produces:
- **Pass Rate**: Percentage of cases meeting criteria
- **Confidence Scores**: Average LLM confidence per case
- **Latency**: Response time distribution
- **Keyword Hit Rate**: Accuracy of expected terms
- **Trend Analysis**: Historical comparison for regression detection

---

## Metrics & Observability

### Request Tracing

Every API request includes a unique `requestId` for end-to-end tracing:

```json
{
  "requestId": "req-550e8400-e29b-41d4-a716-446655440000",
  "answer": "...",
  "citations": [...]
}
```

### Structured Logging

All logs are emitted in structured JSON format with context:

```json
{
  "timestamp": "2024-01-15T10:30:45.123Z",
  "level": "info",
  "requestId": "req-123",
  "userId": "user-456",
  "action": "rag_query",
  "repoOwner": "nodejs",
  "repoName": "node",
  "statusCode": 200,
  "durationMs": 1240
}
```

### Prometheus Metrics

Access real-time metrics in Prometheus-compatible format:

```bash
curl -H "Authorization: Bearer <admin_jwt>" \
  http://localhost:5000/api/metrics
```

**Available Metrics**:
- Request counts and latencies (by endpoint)
- Authentication success/failure rates
- Ingestion job queue depth and completion times
- Evaluation run counts and pass rates
- Token usage and cost estimation
- Process uptime and memory utilization

---

## Project Structure

```
codegraph-sentinel/
├── README.md
├── bloom-visualisation.png
│
├── codegraph-backend/
│   ├── .env.example
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── server.js                 # Express app initialization
│       ├── middleware/
│       │   ├── authMiddleware.js      # JWT validation & RBAC
│       │   ├── requestContext.js      # Request ID propagation
│       │   └── errorHandler.js        # Centralized error handling
│       ├── routes/
│       │   ├── authRoutes.js          # /api/auth/*
│       │   ├── githubRoutes.js        # /api/github/*
│       │   ├── ragRoutes.js           # /api/rag/*
│       │   ├── evalRoutes.js          # /api/eval/*
│       │   └── metricsRoutes.js       # /api/metrics
│       ├── services/
│       │   ├── authService.js         # User auth & JWT
│       │   ├── githubService.js       # GitHub API integration
│       │   ├── ingestionService.js    # Code parsing & extraction
│       │   ├── ingestionQueueService.js # Job queue management
│       │   ├── ragService.js          # RAG orchestration
│       │   ├── neo4jService.js        # Graph operations
│       │   ├── evaluationService.js   # Quality benchmarking
│       │   ├── metricsService.js      # Prometheus metrics
│       │   └── simpleCodeParser.js    # Language parsers
│       ├── utils/
│       │   ├── repoScope.js           # Repository context
│       │   └── logger.js              # Structured logging
│       └── data/
│           ├── users.json             # User store
│           └── evaluations.json       # Evaluation cases
│
├── codegraph-frontend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── next.config.js
│   ├── tailwind.config.js
│   └── app/
│       ├── layout.tsx                 # Root layout
│       ├── page.tsx                   # Home page
│       ├── globals.css                # Global styles
│       ├── (auth)/
│       │   ├── login/page.tsx
│       │   └── register/page.tsx
│       ├── (app)/
│       │   ├── dashboard/page.tsx
│       │   ├── chat/[id]/page.tsx
│       │   └── eval/page.tsx
│       └── components/
│           ├── RepoInput.tsx          # Repository selector
│           ├── QueryInput.tsx         # Question input
│           ├── ResponseRenderer.tsx   # Answer display with citations
│           ├── ChatHistory.tsx        # Previous chats list
│           └── EvalDashboard.tsx      # Quality metrics view

```

---

## Troubleshooting

### Common Issues

#### ❌ Frontend Shows "Server Component" Errors

**Solution**:
```bash
# Stop frontend process (Ctrl+C on port 3000)
cd codegraph-frontend
rm -rf .next
npm run dev
```

#### ❌ Backend Returns 401 Unauthorized

**Causes & Fixes**:
- Invalid or expired JWT token: Re-login to get a fresh token
- Missing `Authorization` header: Include `Authorization: Bearer <token>`
- Incorrect role for endpoint: Check RBAC table above

```bash
# Verify token in request
curl -H "Authorization: Bearer YOUR_TOKEN" http://localhost:5000/api/auth/me
```

#### ❌ Viewer Role Cannot Run Ingestion

**Expected Behavior**: This is by design. Only `admin` and `member` roles can ingest repositories.

**Solution**: Contact an admin to upgrade your role:
```bash
# Admin: Upgrade user role
curl -X PATCH http://localhost:5000/api/auth/users/user-id/role \
  -H "Authorization: Bearer admin_token" \
  -H "Content-Type: application/json" \
  -d '{"role":"member"}'
```

#### ❌ GitHub Fetch Returns Limited Files

**Cause**: GitHub API rate limiting (60 requests/hour for unauthenticated)

**Solution**: Add GitHub token to `.env`:
```env
GITHUB_TOKEN=ghp_your_personal_access_token
```

[Create a GitHub PAT](https://github.com/settings/tokens)

#### ❌ Neo4j Connection Failed

**Solution**:
1. Verify Neo4j is running:
   ```bash
   docker ps | grep neo4j
   ```

2. Check connection details in `.env`:
   ```env
   NEO4J_URI=bolt://localhost:7687
   NEO4J_USER=neo4j
   NEO4J_PASSWORD=your_password
   ```

3. Test connection:
   ```bash
   curl -u neo4j:your_password http://localhost:7474/
   ```

#### ❌ Groq API Key Invalid

**Cause**: Invalid or expired Groq API key

**Solution**:
1. Get a new key: [Groq Console](https://console.groq.com)
2. Update `.env`:
   ```env
   GROQ_API_KEY=gsk_your_new_key
   ```
3. Restart backend: `npm --prefix codegraph-backend run dev`

---

## Security Considerations

### 🔒 Production Deployment Checklist

- [ ] Change `JWT_SECRET` to a long, random value (min 32 characters)
- [ ] Set `NODE_ENV=production`
- [ ] Use HTTPS for all external connections
- [ ] Configure CORS to restrict to your domain:
  ```javascript
  // codegraph-backend/src/server.js
  app.use(cors({
    origin: 'https://your-domain.com',
    credentials: true
  }));
  ```
- [ ] Use environment variables for all secrets (never commit `.env` files)
- [ ] Rotate credentials regularly
- [ ] Enable Neo4j authentication and encryption
- [ ] Set up database backups and disaster recovery
- [ ] Implement rate limiting (already included)
- [ ] Add request signing/verification for external APIs
- [ ] Enable audit logging for sensitive operations
- [ ] Use strong password policies (enforce in `authService.js`)

### 🔑 Credential Management

```bash
# Generate secure JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Generate secure METRICS_TOKEN
node -e "console.log(require('crypto').randomBytes(24).toString('base64'))"
```

### 📋 Data Privacy

- User data is stored locally in `users.json` - keep this file private
- Evaluation data in `evaluations.json` is per-user isolated
- Consider implementing encryption at rest for production
- Implement data retention policies for compliance

---

## Contributing

We welcome contributions! Please follow these guidelines:

1. **Fork** the repository
2. **Create** a feature branch: `git checkout -b feature/your-feature`
3. **Commit** with clear messages: `git commit -m 'Add feature: description'`
4. **Push** to your fork: `git push origin feature/your-feature`
5. **Open** a pull request with description of changes

### Development Setup

```bash
# Install dependencies and set up pre-commit hooks
npm install --prefix codegraph-backend
npm install --prefix codegraph-frontend

# Run linting
npm --prefix codegraph-backend run lint
npm --prefix codegraph-frontend run lint

# Run tests (if available)
npm --prefix codegraph-backend run test
npm --prefix codegraph-frontend run test
```

---

## Support & Documentation

### Getting Help

- **Issues**: [GitHub Issues](https://github.com/bhasithsai/codegraph-sentinel/issues)
- **Discussions**: [GitHub Discussions](https://github.com/bhasithsai/codegraph-sentinel/discussions)
- **Email**: bhasithsai@gmail.com

### Additional Resources

- [Neo4j Documentation](https://neo4j.com/docs/)
- [Groq API Reference](https://console.groq.com/docs)
- [GitHub API Docs](https://docs.github.com/en/rest)
- [Next.js Guide](https://nextjs.org/docs)

---

## Roadmap

### 🚀 Upcoming Features

- **Q2 2024**: Admin dashboard for team management
- **Q2 2024**: Shared workspace collaboration
- **Q3 2024**: Vector embeddings for hybrid retrieval
- **Q3 2024**: CI/CD pipeline integration for evaluation
- **Q4 2024**: Exportable dashboards and reports
- **Q4 2024**: Multi-tenant support with organization isolation
- **2025**: Browser extension for GitHub navigation
- **2025**: IDE plugin for integrated code assistance

### 📋 Planned Enhancements

- Real-time collaboration features
- Advanced GraphQL queries
- Custom RAG prompt templates
- Database anonymization tools
- Performance optimization (caching, indexing)
- Mobile application support

---

## License

This project is licensed under the **MIT License** - see the [LICENSE](LICENSE) file for details.

---

## Acknowledgments

Built with:
- [Next.js](https://nextjs.org/)
- [Express.js](https://expressjs.com/)
- [Neo4j](https://neo4j.com/)
- [Groq](https://groq.com/)
- [TypeScript](https://www.typescriptlang.org/)

---

<div align="center">

**Made with ❤️ for engineering teams**

[⭐ Star us on GitHub](https://github.com/bhasithsai/codegraph-sentinel)
| [📧 Contact](mailto:bhasithsai@gmail.com)

</div>