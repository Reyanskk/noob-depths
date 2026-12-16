'use strict';

/**
 * Wispbyte starts the file named in JS_FILE, which defaults to index.js.
 * Keep this thin entry point so both `node index.js` and `node server.js` work.
 */
require('./server.js');
