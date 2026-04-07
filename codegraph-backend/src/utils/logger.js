function serializeError(error) {
  if (!error) {
    return null;
  }

  return {
    name: error.name,
    message: error.message,
    stack: error.stack
  };
}

function write(level, message, meta = {}) {
  const payload = {
    ts: new Date().toISOString(),
    level,
    message,
    ...meta
  };

  const serialized = JSON.stringify(payload);

  if (level === 'error') {
    console.error(serialized);
    return;
  }

  if (level === 'warn') {
    console.warn(serialized);
    return;
  }

  console.log(serialized);
}

function info(message, meta = {}) {
  write('info', message, meta);
}

function warn(message, meta = {}) {
  write('warn', message, meta);
}

function error(message, meta = {}) {
  const nextMeta = { ...meta };
  if (nextMeta.error instanceof Error) {
    nextMeta.error = serializeError(nextMeta.error);
  }

  write('error', message, nextMeta);
}

module.exports = {
  info,
  warn,
  error
};
