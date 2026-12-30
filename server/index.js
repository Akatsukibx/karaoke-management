import { loadConfig } from './config.js';
import { createYoutubeSearcher } from './youtube-search.js';
import { createKaraokeServer } from './app.js';

async function main() {
  const config = loadConfig();
  const searcher = createYoutubeSearcher();
  const karaokeServer = createKaraokeServer({ config, searcher });

  await new Promise((resolve) => karaokeServer.server.listen(config.port, config.host, resolve));
  console.log(`KaraokeTube listening at http://localhost:${config.port}`);

  const shutdown = async () => {
    await karaokeServer.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
