import QRCode from 'qrcode';
import { loadConfig } from './config.js';
import { RoomStore } from './room-store.js';
import { createYoutubeSearcher } from './youtube-search.js';
import { MediaCache } from './media-cache.js';
import { TunnelManager } from './tunnel.js';
import { createKaraokeServer } from './app.js';

async function printTerminalQr(url) {
  try {
    const ascii = await QRCode.toString(url, { type: 'terminal', small: true });
    console.log(ascii);
  } catch {
    // Terminal QR is optional convenience
  }
}

async function main() {
  const config = loadConfig();
  const roomStore = new RoomStore({ roomPin: config.roomPin });
  const searcher = createYoutubeSearcher();
  const mediaCache = new MediaCache({
    cacheDir: config.cacheDir,
    maxCacheFiles: config.maxCacheFiles,
    cookiesFromBrowser: config.ytdlpCookiesFromBrowser,
  });

  const localBaseUrl = `http://${config.localIp}:${config.port}`;
  roomStore.updateUrls({
    localUrl: localBaseUrl,
    tunnelUrl: config.publicUrl || null,
    roomPin: config.roomPin,
  });

  const karaokeServer = createKaraokeServer({ config, roomStore, searcher, mediaCache });

  await new Promise((resolve) => karaokeServer.server.listen(config.port, '0.0.0.0', resolve));

  console.log('\n==================================================');
  console.log('🎤  KaraokeTube พร้อมใช้งานแล้ว!');
  console.log('==================================================');
  console.log(`🔑 Room PIN: ${config.roomPin}`);
  console.log(`📺 จอทีวี (วง Wi-Fi บ้าน):   ${localBaseUrl}/tv?pin=${config.roomPin}`);
  console.log(`📱 มือถือ (วง Wi-Fi บ้าน):  ${localBaseUrl}/remote?pin=${config.roomPin}`);
  console.log('==================================================\n');

  let tunnel = null;
  if (config.enableTunnel) {
    console.log('🌐 กำลังเปิด Cloudflare Tunnel...');
    tunnel = new TunnelManager({
      port: config.port,
      token: config.cloudflareTunnelToken,
      publicUrl: config.publicUrl,
    });

    tunnel.on('url', async (url) => {
      roomStore.updateUrls({
        localUrl: localBaseUrl,
        tunnelUrl: url,
        roomPin: config.roomPin,
      });
      console.log('\n✅ Cloudflare Tunnel พร้อมใช้งาน (เปิดนอกบ้านได้!)');
      console.log(`📺 จอทีวี (Tunnel HTTPS):   ${url}/tv?pin=${config.roomPin}`);
      console.log(`📱 มือถือ (Tunnel HTTPS):  ${url}/remote?pin=${config.roomPin}\n`);
      console.log('สแกน QR Code ด้านล่างด้วยมือถือเพื่อสั่งเพลง:');
      await printTerminalQr(`${url}/remote?pin=${config.roomPin}`);
    });

    const result = await tunnel.start();
    if (result.warning) {
      console.log(`⚠️  ${result.warning}`);
      if (!result.url) {
        console.log('สแกน QR Code (วง Wi-Fi บ้าน) ด้านล่างด้วยมือถือ:');
        await printTerminalQr(`${localBaseUrl}/remote?pin=${config.roomPin}`);
      }
    }
  } else {
    console.log('สแกน QR Code (วง Wi-Fi บ้าน) ด้านล่างด้วยมือถือ:');
    await printTerminalQr(`${localBaseUrl}/remote?pin=${config.roomPin}`);
  }

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\n🛑 กำลังปิดเซิร์ฟเวอร์ KaraokeTube...');
    tunnel?.stop();
    await mediaCache.cleanup();
    await karaokeServer.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
