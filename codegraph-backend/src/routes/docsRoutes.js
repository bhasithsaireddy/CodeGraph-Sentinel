const express = require('express');

const router = express.Router();

const routeGroups = [
  {
    title: 'Health',
    routes: [
      {
        method: 'GET',
        path: '/api/health',
        description: 'Backend health check with Neo4j connectivity status.',
        auth: 'Public'
      }
    ]
  },
  {
    title: 'Authentication',
    routes: [
      {
        method: 'POST',
        path: '/api/auth/register',
        description: 'Create an account with email, name, and password.',
        auth: 'Public'
      },
      {
        method: 'POST',
        path: '/api/auth/login',
        description: 'Sign in and receive a JWT access token.',
        auth: 'Public'
      },
      {
        method: 'GET',
        path: '/api/auth/me',
        description: 'Return the currently authenticated user.',
        auth: 'Bearer token'
      },
      {
        method: 'GET',
        path: '/api/auth/users',
        description: 'List users. Admin only.',
        auth: 'Bearer token (admin)'
      },
      {
        method: 'PATCH',
        path: '/api/auth/users/:userId/role',
        description: 'Update a user role. Admin only.',
        auth: 'Bearer token (admin)'
      }
    ]
  },
  {
    title: 'Localization',
    routes: [
      {
        method: 'POST',
        path: '/api/i18n/translate',
        description: 'Translate one or more strings through the backend Sarvam proxy.',
        auth: 'Public'
      }
    ]
  },
  {
    title: 'Repositories',
    routes: [
      {
        method: 'POST',
        path: '/api/github/fetch-repo',
        description: 'Fetch repository metadata plus a filtered file sample.',
        auth: 'Bearer token'
      },
      {
        method: 'POST',
        path: '/api/github/ingest-repo',
        description: 'Run synchronous ingestion into Neo4j.',
        auth: 'Bearer token (admin/member)'
      },
      {
        method: 'POST',
        path: '/api/github/ingest-repo-queued',
        description: 'Queue an ingestion job and poll it later.',
        auth: 'Bearer token (admin/member)'
      },
      {
        method: 'GET',
        path: '/api/github/ingest-status/:jobId',
        description: 'Read a queued ingestion job status.',
        auth: 'Bearer token'
      },
      {
        method: 'GET',
        path: '/api/github/ingest-jobs',
        description: 'List the caller\'s ingestion jobs.',
        auth: 'Bearer token'
      }
    ]
  },
  {
    title: 'RAG',
    routes: [
      {
        method: 'POST',
        path: '/api/rag/query',
        description: 'Run a standard repository question against Neo4j + Groq.',
        auth: 'Bearer token'
      },
      {
        method: 'POST',
        path: '/api/rag/query-stream',
        description: 'Run the same query as an SSE token stream.',
        auth: 'Bearer token'
      }
    ]
  },
  {
    title: 'Evaluation',
    routes: [
      {
        method: 'GET',
        path: '/api/eval/cases',
        description: 'List saved evaluation cases for the current user.',
        auth: 'Bearer token'
      },
      {
        method: 'POST',
        path: '/api/eval/cases',
        description: 'Create an evaluation case.',
        auth: 'Bearer token (admin/member)'
      },
      {
        method: 'POST',
        path: '/api/eval/run',
        description: 'Run an evaluation suite immediately and return results.',
        auth: 'Bearer token (admin/member)'
      },
      {
        method: 'GET',
        path: '/api/eval/runs',
        description: 'List recent evaluation runs for the current user.',
        auth: 'Bearer token'
      }
    ]
  },
  {
    title: 'Metrics',
    routes: [
      {
        method: 'GET',
        path: '/api/metrics',
        description: 'Prometheus-style metrics output.',
        auth: 'Bearer token (admin) or X-Metrics-Token'
      },
      {
        method: 'GET',
        path: '/api/docs',
        description: 'Human-readable API reference for this backend.',
        auth: 'Public'
      },
      {
        method: 'GET',
        path: '/api/docs.json',
        description: 'Machine-readable API reference for this backend.',
        auth: 'Public'
      }
    ]
  }
];

function renderHtml() {
  const sections = routeGroups.map((group) => {
    const rows = group.routes.map((route) => `
      <tr>
        <td><span class="method method-${route.method.toLowerCase()}">${route.method}</span></td>
        <td><code>${route.path}</code></td>
        <td>${route.auth}</td>
        <td>${route.description}</td>
      </tr>
    `).join('');

    return `
      <section class="group">
        <h2>${group.title}</h2>
        <table>
          <thead>
            <tr>
              <th>Method</th>
              <th>Path</th>
              <th>Auth</th>
              <th>Description</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </section>
    `;
  }).join('');

  return `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>CodeGraph Backend API Docs</title>
        <style>
          :root {
            color-scheme: light;
            --bg: #f6f2e8;
            --ink: #162032;
            --muted: #5b6678;
            --card: rgba(255, 255, 255, 0.9);
            --border: rgba(22, 32, 50, 0.12);
            --cyan: #155e75;
            --green: #166534;
            --amber: #b45309;
            --red: #b91c1c;
          }
          body {
            margin: 0;
            font-family: Arial, sans-serif;
            color: var(--ink);
            background:
              radial-gradient(circle at top left, rgba(21, 94, 117, 0.16), transparent 32%),
              radial-gradient(circle at top right, rgba(180, 83, 9, 0.14), transparent 34%),
              linear-gradient(160deg, #f7f2e8 0%, #eee3d0 100%);
          }
          main {
            max-width: 1100px;
            margin: 0 auto;
            padding: 40px 20px 56px;
          }
          .hero, .group {
            background: var(--card);
            border: 1px solid var(--border);
            border-radius: 18px;
            box-shadow: 0 22px 48px -34px rgba(15, 23, 42, 0.45);
          }
          .hero {
            padding: 28px;
            margin-bottom: 24px;
          }
          h1 {
            margin: 0 0 12px;
            font-size: 2rem;
          }
          p {
            margin: 0;
            color: var(--muted);
            line-height: 1.6;
          }
          .group {
            padding: 20px;
            margin-bottom: 16px;
          }
          h2 {
            margin: 0 0 16px;
            font-size: 1.1rem;
          }
          table {
            width: 100%;
            border-collapse: collapse;
          }
          th, td {
            text-align: left;
            padding: 12px 10px;
            border-top: 1px solid var(--border);
            vertical-align: top;
            font-size: 0.95rem;
          }
          th {
            border-top: none;
            color: var(--muted);
            font-size: 0.8rem;
            letter-spacing: 0.08em;
            text-transform: uppercase;
          }
          code {
            font-family: "IBM Plex Mono", Consolas, monospace;
            font-size: 0.9em;
          }
          .method {
            display: inline-block;
            min-width: 58px;
            border-radius: 999px;
            padding: 4px 10px;
            color: white;
            font-size: 0.75rem;
            font-weight: 700;
            text-align: center;
          }
          .method-get { background: var(--green); }
          .method-post { background: var(--cyan); }
          .method-patch { background: var(--amber); }
          .footer {
            margin-top: 18px;
            font-size: 0.9rem;
          }
          @media (max-width: 720px) {
            table, thead, tbody, tr, th, td {
              display: block;
            }
            thead {
              display: none;
            }
            td {
              border-top: none;
              padding: 6px 0;
            }
            tr {
              padding: 12px 0;
              border-top: 1px solid var(--border);
            }
          }
        </style>
      </head>
      <body>
        <main>
          <section class="hero">
            <h1>CodeGraph Backend API Docs</h1>
            <p>
              This route is generated from the backend implementation so the repository now exposes the
              <code>/api/docs</code> entry point promised in the project documentation.
            </p>
            <p class="footer">
              JSON version: <code>/api/docs.json</code>
            </p>
          </section>
          ${sections}
        </main>
      </body>
    </html>
  `;
}

router.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(renderHtml());
});

router.get('/json', (req, res) => {
  res.json({
    service: 'codegraph-backend',
    generatedAt: new Date().toISOString(),
    routeGroups
  });
});

module.exports = router;
