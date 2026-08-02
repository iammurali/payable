'use strict'

const net = require('net')

// Ask the OS for a free loopback port (bind to :0, read it back, release).
function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })
}

// Poll a TCP port until something accepts a connection (server is up).
function waitForPort(port, { host = '127.0.0.1', timeoutMs = 45000, intervalMs = 200 } = {}) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const sock = net.connect(port, host)
      sock.once('connect', () => { sock.destroy(); resolve() })
      sock.once('error', () => {
        sock.destroy()
        if (Date.now() > deadline) reject(new Error(`Timed out waiting for ${host}:${port}`))
        else setTimeout(tryOnce, intervalMs)
      })
    }
    tryOnce()
  })
}

module.exports = { getFreePort, waitForPort }
