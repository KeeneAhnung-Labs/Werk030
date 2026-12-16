// The only way out for an agent run (FNFR-105): it passes HTTPS to the hosts in ALLOWED and refuses the rest.
// Runs inside its own container, started by egress.ts. No TLS is opened: it only sees host names.
import { createServer } from 'node:http'
import { connect } from 'node:net'

const allowed = new Set((process.env.ALLOWED ?? '').split(','))

const server = createServer((req, res) => {
  console.log('refused', JSON.stringify(req.url))
  res.writeHead(403).end('Only HTTPS to allowed hosts (AGENT_ALLOWED_HOSTS).\n')
})

server.on('connect', (req, client, head) => {
  client.on('error', () => {})
  const target = req.url.toLowerCase()
  if (!allowed.has(target)) {
    console.log('refused', JSON.stringify(target))
    return client.end('HTTP/1.1 403 Forbidden\r\n\r\n')
  }
  const colon = target.lastIndexOf(':')
  const upstream = connect(Number(target.slice(colon + 1)), target.slice(0, colon), () => {
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    if (head.length) upstream.write(head)
    upstream.pipe(client).pipe(upstream)
  })
  upstream.on('error', () => client.destroy())
  client.on('close', () => upstream.destroy())
})

server.listen(3128, () => console.log('ready'))
