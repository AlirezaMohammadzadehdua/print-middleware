'use strict';
const net = require('node:net');

/** Sends raw bytes to host:port (network printer or escpos-emulator). */
function createTcpTransport({ host, port, timeoutMs }) {
  return {
    name: `tcp://${host}:${port}`,
    send(buf) {
      return new Promise((resolve, reject) => {
        const sock = net.createConnection({ host, port });
        let done = false;
        const finish = (err) => { if (!done) { done = true; sock.destroy(); err ? reject(err) : resolve(); } };
        sock.setTimeout(timeoutMs, () => finish(Object.assign(new Error('Printer timeout'), { code: 'ETIMEDOUT' })));
        sock.on('error', finish);
        sock.on('connect', () => sock.end(buf, () => { /* flushed */ }));
        sock.on('close', () => finish());
      });
    },
  };
}
module.exports = { createTcpTransport };
