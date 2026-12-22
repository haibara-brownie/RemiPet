'use strict';

// 本地 HTTP server:接收 hook 事件(POST /state)和阻塞式权限请求
// (POST /permission),只绑 127.0.0.1。

const http = require('http');
const S = require('../shared/states');
const T = require('./transport');

const BODY_LIMIT = 64 * 1024;
const PERMISSION_BODY_LIMIT = 256 * 1024;

function readBody(req, limit, cb) {
  const chunks = [];
  let size = 0;
  let over = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > limit) { over = true; return; }
    chunks.push(c);
  });
  req.on('end', () => cb(over ? null : Buffer.concat(chunks).toString('utf8')));
  req.on('error', () => cb(null));
}

function startServer(core, cb, opts = {}) {
  const server = http.createServer((req, res) => {
    if (req.headers.origin || req.headers.host !== '127.0.0.1:'+server.address()?.port) {
      res.writeHead(403); return res.end();
    }
    res.setHeader(T.SERVER_HEADER, T.SERVER_ID);
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ app: T.SERVER_ID, state: core.global().state }));
    }
    if (req.method === 'POST' && req.url === '/state') {
      readBody(req, BODY_LIMIT, (raw) => {
        let body = null;
        try { body = JSON.parse(raw); } catch {}
        const ok = body && typeof body.session_id === 'string' && body.session_id
          && typeof body.state === 'string' && S.VALID_STATES.includes(body.state);
        if (ok) { try { core.handleEvent(body); } catch (e) { console.error('handleEvent', e); } }
        res.writeHead(ok ? 200 : 400);
        res.end();
      });
      return;
    }
    // 阻塞式权限请求:挂起 res,由 permissions 模块决定何时写回
    if (req.method === 'POST' && req.url === '/permission' && opts.permissions) {
      readBody(req, PERMISSION_BODY_LIMIT, (raw) => {
        let data = null;
        try { data = JSON.parse(raw); } catch {}
        if (!data || typeof data !== 'object') { try { res.destroy(); } catch {} return; }
        opts.permissions.add(res, {
          toolName: typeof data.tool_name === 'string' ? data.tool_name : 'Unknown',
          toolInput: data.tool_input && typeof data.tool_input === 'object' ? data.tool_input : {},
          sessionId: typeof data.session_id === 'string' ? data.session_id : 'unknown',
          cwd: typeof data.cwd === 'string' ? data.cwd : null,
        });
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  // PermissionRequest has a fixed endpoint. Never fall back or claim Spine's port file.
  const port=opts.port ?? T.BASE_PORT;
  const onError=err=>{server.removeListener('listening',onListening); cb(err,null)};
  const onListening=()=>{server.removeListener('error',onError); cb(null,{server,port})};
  server.once('error',onError);
  server.once('listening',onListening);
  server.listen(port,'127.0.0.1');
  return server;
}
module.exports={startServer};
