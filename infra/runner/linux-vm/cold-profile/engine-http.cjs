// Trusted guest-only reads of the private Docker socket. No request body is sent.
const { get } = require('node:http');
const { setTimeout: wait } = require('node:timers/promises');

function dockerRead(path, timeout) {
  if (!['/info', '/containers/json?all=1'].includes(path))
    throw new Error('Unsupported engine check');
  return new Promise((resolve, reject) => {
    const request = get(
      {
        socketPath: '/run/alunza-docker.sock',
        path,
        signal: AbortSignal.timeout(timeout),
      },
      (response) => {
        const chunks = [];
        let count = 0;
        response.on('error', reject);
        response.on('data', (chunk) => {
          count += chunk.length;
          if (count > 131072)
            request.destroy(new Error('Oversized engine response'));
          else chunks.push(chunk);
        });
        response.on('end', () => {
          try {
            if (response.statusCode !== 200)
              throw new Error('Engine check failed');
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    request.on('error', reject);
  });
}

async function waitForEngine(remaining) {
  for (;;) {
    const limit = remaining();
    try {
      return await dockerRead('/info', limit);
    } catch (error) {
      if (!['ENOENT', 'ECONNREFUSED', 'ECONNRESET'].includes(error.code))
        throw error;
      await wait(Math.min(remaining(), 10));
    }
  }
}

module.exports = { dockerRead, waitForEngine };
