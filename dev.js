import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('\n======================================================');
console.log(' Starting BRIDGE Fullstack Platform (Sprint 1)');
console.log('======================================================\n');

// Start backend with nodemon for auto-reload
const backend = spawn(process.execPath, ['node_modules/nodemon/bin/nodemon.js', 'src/server.js'], {
  cwd: path.join(__dirname, 'backend'),
  stdio: 'inherit',
});

// Start frontend
const frontend = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
  cwd: path.join(__dirname, 'frontend'),
  stdio: 'inherit',
});

const cleanup = () => {
  console.log('\nShutting down BRIDGE services...');
  backend.kill();
  frontend.kill();
  process.exit(0);
};

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
