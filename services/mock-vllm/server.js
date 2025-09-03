const http = require('http');

const json = (res, code, obj) => {
  res.writeHead(code, {'content-type':'application/json'});
  res.end(JSON.stringify(obj));
};

const streamHeaders = {
  'content-type': 'text/event-stream',
  'cache-control': 'no-cache',
  'connection': 'keep-alive',
};

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/v1/models') {
    return json(res, 200, { object: 'list', data: [{id:'mock-llm',object:'model'}] });
  }

  if (req.method === 'POST' && req.url === '/v1/chat/completions') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      const payload = JSON.parse(body || '{}');
      const streaming = !!payload.stream;
      if (!streaming) {
        return json(res, 200, {
          id: 'cmpl-mock',
          object: 'chat.completion',
          choices: [{ index: 0, message: { role: 'assistant', content: 'Hello from mock-vllm.' }, finish_reason: 'stop' }],
          model: 'mock-llm',
        });
      }
      res.writeHead(200, streamHeaders);
      const chunks = ['Hello', ' ', 'from', ' ', 'mock-vllm.'];
      chunks.forEach((t) => {
        res.write(`data: ${JSON.stringify({ id:'cmpl-stream', object:'chat.completion.chunk', choices:[{ index:0, delta:{ content:t } }] })}\n\n`);
      });
      res.write('data: [DONE]\n\n');
      res.end();
    });
    return;
  }

  res.writeHead(404); res.end();
});

server.listen(8000, '0.0.0.0', () => {
  console.log('mock-vllm listening on :8000');
});

