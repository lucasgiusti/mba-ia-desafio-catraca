import { config } from './config.js';
import { closePool } from './db.js';
import { migrate } from './migrate.js';
import { seed } from './seed.js';
import { createApp } from './app.js';
import { startGatewayWorker } from './sales/gateway-worker.js';

// Tarefas de fundo iniciadas depois do listen. Cada item é uma função que inicia a tarefa e
// devolve uma função de parada (opcional). F03 registra o worker do gateway.
const backgroundTasks = [() => startGatewayWorker()];

await migrate();
await seed();

const server = createApp().listen(config.port, () => {
  console.log(`catraca ouvindo na porta ${config.port}`);
});

const stops = backgroundTasks.map((start) => start()).filter((stop) => typeof stop === 'function');

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const stop of stops) await stop();
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
