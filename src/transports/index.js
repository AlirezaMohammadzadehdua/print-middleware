'use strict';
const { createTcpTransport } = require('./tcp');
const { createSpoolerTransport } = require('./spooler');

// tcp = network printer / emulator;  spooler = Windows installed printer (USB, serial, shared...).
function createTransport(cfg) {
  switch (cfg.transport) {
    case 'tcp': return createTcpTransport(cfg);
    case 'spooler': return createSpoolerTransport(cfg);
    default: throw new Error(`Unknown PRINTER_TRANSPORT: ${cfg.transport}`);
  }
}
module.exports = { createTransport };
