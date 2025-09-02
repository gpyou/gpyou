const http = require('http');

const models = {
  object: 'list',
  data: [
    { id: 'qwen2.5:14b', object: 'model', created: 1720000000, owned_by: 'mock' },
    { id: 'mistral', object: 'model', created: 1720000001, owned_by: 'mock' },
    { id: 'llama3.1:8b', object: 'model', created: 1720000002, owned_by: 'mock' },
  ],
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'GET' && (url.pathname === '/v1/models' || url.pathname === '/models')) {
    res.statusCode = 200;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(models));
    return;
  }
  res.statusCode = 404;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ error: 'not found' }));
});

const port = process.env.PORT || 3000;
server.listen(port, '0.0.0.0', () => {
  console.log(`mock-vllm listening on ${port}`);
});

