import http from 'node:http';
import handler from './api/index.js';
http.createServer(handler).listen(3000, () => console.log('http://localhost:3000'));
