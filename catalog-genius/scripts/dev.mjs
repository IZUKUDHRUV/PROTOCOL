import { spawn } from 'node:child_process';

const children = [];

function start(name, cmd, args) {
  const child = spawn(cmd, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  children.push(child);
  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[${name}] exited with code ${code}`);
    }
  });
  return child;
}

start('api', 'node', ['server/index.mjs']);
start('web', 'npx', ['vite', '--host', '127.0.0.1', '--port', '5174']);

function shutdown() {
  for (const c of children) {
    if (!c.killed) c.kill();
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
