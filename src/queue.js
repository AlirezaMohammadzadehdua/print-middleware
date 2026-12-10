'use strict';
/** Serializes jobs so two invoices never interleave on one printer. */
function createQueue(transport) {
  let tail = Promise.resolve();
  let pending = 0;
  return {
    get pending() { return pending; },
    print(buf) {
      pending++;
      const job = tail.then(() => transport.send(buf));
      tail = job.catch(() => {}).finally(() => { pending--; });
      return job;
    },
  };
}
module.exports = { createQueue };
