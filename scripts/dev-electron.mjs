import { spawn } from 'node:child_process';
import electron from 'electron';

const devUrl = 'http://localhost:4300';
const loopbackUrls = ['http://127.0.0.1:4300', 'http://[::1]:4300'];
const reachable = await Promise.all(loopbackUrls.map(async (url) => {
  try {
    const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(1500) });
    return response.ok ? url : null;
  } catch {
    return null;
  }
}));

const child = spawn(electron, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_DEV_URL: devUrl, ELECTRON_DEV_OVERLAY_URL: reachable.find(Boolean) ?? devUrl },
});
child.on('exit', (code) => process.exit(code ?? 0));
