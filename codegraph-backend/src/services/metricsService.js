const DEFAULT_DURATION_BUCKETS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

const counterStore = new Map();
const histogramStore = new Map();

function normalizePath(rawPath) {
  const withoutQuery = String(rawPath || '').split('?')[0];
  return withoutQuery
    .replace(/\b\d+\b/g, ':num')
    .replace(/\b[a-f0-9]{10,}\b/gi, ':id');
}

function sortLabels(labels = {}) {
  return Object.fromEntries(
    Object.entries(labels)
      .map(([key, value]) => [String(key), String(value)])
      .sort(([a], [b]) => a.localeCompare(b))
  );
}

function labelKey(labels) {
  return JSON.stringify(sortLabels(labels));
}

function escapeLabelValue(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/"/g, '\\"');
}

function formatLabels(labels = {}) {
  const entries = Object.entries(sortLabels(labels));
  if (entries.length === 0) {
    return '';
  }

  const body = entries.map(([key, value]) => `${key}="${escapeLabelValue(value)}"`).join(',');
  return `{${body}}`;
}

function getCounterMetric(name) {
  if (!counterStore.has(name)) {
    counterStore.set(name, new Map());
  }

  return counterStore.get(name);
}

function getHistogramMetric(name) {
  if (!histogramStore.has(name)) {
    histogramStore.set(name, new Map());
  }

  return histogramStore.get(name);
}

function incrementCounter(name, labels = {}, value = 1) {
  const metric = getCounterMetric(name);
  const key = labelKey(labels);

  if (!metric.has(key)) {
    metric.set(key, {
      labels: sortLabels(labels),
      value: 0
    });
  }

  const sample = metric.get(key);
  sample.value += Number(value) || 0;
}

function observeHistogram(name, observedValue, labels = {}, buckets = DEFAULT_DURATION_BUCKETS) {
  const metric = getHistogramMetric(name);
  const key = labelKey(labels);
  const value = Number(observedValue) || 0;

  if (!metric.has(key)) {
    metric.set(key, {
      labels: sortLabels(labels),
      count: 0,
      sum: 0,
      buckets: buckets.map((item) => Number(item))
        .filter((item) => Number.isFinite(item))
        .sort((a, b) => a - b),
      bucketCounts: new Map()
    });
  }

  const sample = metric.get(key);
  sample.count += 1;
  sample.sum += value;

  for (const bucket of sample.buckets) {
    if (value <= bucket) {
      sample.bucketCounts.set(bucket, (sample.bucketCounts.get(bucket) || 0) + 1);
    }
  }

  sample.bucketCounts.set('+Inf', (sample.bucketCounts.get('+Inf') || 0) + 1);
}

function recordHttpRequest({ method, path, status, durationMs }) {
  const normalizedMethod = String(method || 'GET').toUpperCase();
  const normalizedPath = normalizePath(path || '/');
  const numericStatus = Number(status) || 500;
  const statusClass = `${Math.floor(numericStatus / 100)}xx`;

  incrementCounter('codegraph_http_requests_total', {
    method: normalizedMethod,
    path: normalizedPath,
    status: String(numericStatus)
  });

  observeHistogram('codegraph_http_request_duration_ms', Number(durationMs) || 0, {
    method: normalizedMethod,
    path: normalizedPath,
    status_class: statusClass
  });
}

function recordRagOutputChunk(model, tokenText) {
  const raw = String(tokenText || '');
  if (!raw) {
    return;
  }

  const charCount = raw.length;
  const tokenEstimate = Math.max(1, Math.ceil(charCount / 4));

  incrementCounter('codegraph_rag_output_tokens_total', {
    model: String(model || 'unknown')
  }, tokenEstimate);

  incrementCounter('codegraph_rag_output_chars_total', {
    model: String(model || 'unknown')
  }, charCount);
}

function renderCounters() {
  const lines = [];

  const helpMap = {
    codegraph_http_requests_total: 'Total number of HTTP requests processed by the backend.',
    codegraph_rag_output_tokens_total: 'Estimated number of model output tokens streamed to clients.',
    codegraph_rag_output_chars_total: 'Total number of output characters streamed from model responses.',
    codegraph_auth_logins_total: 'Total authentication login attempts partitioned by status.',
    codegraph_auth_registrations_total: 'Total authentication registrations partitioned by status.',
    codegraph_ingestion_jobs_total: 'Total ingestion jobs partitioned by terminal status.',
    codegraph_eval_runs_total: 'Total evaluation suite runs partitioned by status.'
  };

  for (const [name, samples] of counterStore.entries()) {
    lines.push(`# HELP ${name} ${helpMap[name] || 'Application counter metric.'}`);
    lines.push(`# TYPE ${name} counter`);

    for (const sample of samples.values()) {
      lines.push(`${name}${formatLabels(sample.labels)} ${sample.value}`);
    }
  }

  return lines;
}

function renderHistograms() {
  const lines = [];

  const helpMap = {
    codegraph_http_request_duration_ms: 'HTTP request duration in milliseconds.'
  };

  for (const [name, samples] of histogramStore.entries()) {
    lines.push(`# HELP ${name} ${helpMap[name] || 'Application histogram metric.'}`);
    lines.push(`# TYPE ${name} histogram`);

    for (const sample of samples.values()) {
      for (const bucket of sample.buckets) {
        lines.push(
          `${name}_bucket${formatLabels({ ...sample.labels, le: String(bucket) })} ${sample.bucketCounts.get(bucket) || 0}`
        );
      }

      lines.push(
        `${name}_bucket${formatLabels({ ...sample.labels, le: '+Inf' })} ${sample.bucketCounts.get('+Inf') || 0}`
      );
      lines.push(`${name}_sum${formatLabels(sample.labels)} ${sample.sum}`);
      lines.push(`${name}_count${formatLabels(sample.labels)} ${sample.count}`);
    }
  }

  return lines;
}

function renderRuntimeGauges() {
  const lines = [];
  const uptimeSeconds = Math.floor(process.uptime());
  const memory = process.memoryUsage();

  lines.push('# HELP codegraph_process_uptime_seconds Process uptime in seconds.');
  lines.push('# TYPE codegraph_process_uptime_seconds gauge');
  lines.push(`codegraph_process_uptime_seconds ${uptimeSeconds}`);

  lines.push('# HELP codegraph_process_memory_bytes Node.js process memory usage in bytes.');
  lines.push('# TYPE codegraph_process_memory_bytes gauge');
  lines.push(`codegraph_process_memory_bytes{type="rss"} ${memory.rss}`);
  lines.push(`codegraph_process_memory_bytes{type="heapTotal"} ${memory.heapTotal}`);
  lines.push(`codegraph_process_memory_bytes{type="heapUsed"} ${memory.heapUsed}`);
  lines.push(`codegraph_process_memory_bytes{type="external"} ${memory.external}`);

  return lines;
}

function renderPrometheusMetrics() {
  const sections = [
    ...renderCounters(),
    ...renderHistograms(),
    ...renderRuntimeGauges()
  ];

  return `${sections.join('\n')}\n`;
}

module.exports = {
  incrementCounter,
  observeHistogram,
  recordHttpRequest,
  recordRagOutputChunk,
  renderPrometheusMetrics
};
