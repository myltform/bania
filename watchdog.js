
const WebSocket = require('ws');

const TARGET = process.env.TARGET_WS_URL;
const API_KEY = process.env.RENDER_API_KEY;
const SERVICE_ID = process.env.RENDER_SERVICE_ID;

const delay = ms => new Promise(r => setTimeout(r, ms));

function checkServer() {
  return new Promise(resolve => {
    const ws = new WebSocket(TARGET, {
      handshakeTimeout: 10000
    });

    let finished = false;

    const timer = setTimeout(() => finish(false), 15000);

    function finish(ok) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      ws.terminate();
      resolve(ok);
    }

    ws.on('open', () => ws.ping());
    ws.on('pong', () => finish(true));
    ws.on('error', () => finish(false));
    ws.on('close', () => finish(false));
  });
}

async function main() {
  for (let i = 1; i <= 3; i++) {
    console.log(`Checking BANIA.IO: ${i}/3`);

    if (await checkServer()) {
      console.log('BANIA.IO is online!');
      return;
    }

    if (i < 3) await delay(10000);
  }

  console.log('Server is unresponsive. Requesting Render restart...');

  const response = await fetch(
    `https://api.render.com/v1/services/${SERVICE_ID}/restart`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        Accept: 'application/json'
      }
    }
  );

  if (!response.ok) {
    throw new Error(`Render restart failed: ${response.status} ${await response.text()}`);
  }

  console.log('Render restart requested successfully!');
}

main().catch(console.error);
