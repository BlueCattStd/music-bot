#!/usr/bin/env node
// yt-dlp de mentira para os testes.
import { spawn } from 'node:child_process';
const args = process.argv.slice(2);
const url = args.at(-1);
if (args.includes('-J')) {
  if (url.includes('pagina')) { console.error('ERROR: Unsupported URL'); process.exit(1); }
  if (url.startsWith('ytsearch1:')) {
    const q = url.slice(10);
    if (q.includes('naoexiste')) { console.log(JSON.stringify({ _type: 'playlist', entries: [] })); process.exit(0); }
    console.log(JSON.stringify({ _type: 'playlist', entries: [{ id: 'abc123', title: `Resultado ${q}`, url: 'https://www.youtube.com/watch?v=abc123', duration: 1, channel: 'Canal' }] }));
  } else if (url.includes('playlist')) {
    console.log(JSON.stringify({ _type: 'playlist', title: 'Lista', entries: [1, 2, 3].map((n) => ({ id: `v${n}`, title: `Faixa ${n}`, url: `https://www.youtube.com/watch?v=v${n}`, duration: 1 })) }));
  } else {
    console.log(JSON.stringify({ id: 'x', title: 'Um vídeo', webpage_url: url, duration: 1, uploader: 'Alguém' }));
  }
  process.exit(0);
}
if (url.includes('falha')) { console.error('ERROR: Sign in to confirm you are not a bot'); process.exit(1); }
// áudio: 1 segundo de tom, em wav, na saída padrão
const ff = spawn('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-f', 'wav', 'pipe:1'], { stdio: ['ignore', 'inherit', 'inherit'] });
ff.on('close', (c) => process.exit(c));
