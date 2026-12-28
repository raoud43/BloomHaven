const { createApp } = require('./src/app');

const port = Number(process.env.PORT || 3000);
// Hosting platforms such as Render provide PORT and expect the app to bind
// on all interfaces; local runs without PORT stay on localhost.
const host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const server = createApp();

server.listen(port, host, () => {
  console.log(`BloomHaven is running at http://${host}:${port}`);
  if (process.env.NODE_ENV !== 'production' && !process.env.ADMIN_PASSWORD) {
    console.log('Demo admin: admin@bloomhaven.local / Admin123! (change ADMIN_EMAIL and ADMIN_PASSWORD before deployment)');
  }
});
