// Ponte com o yt-dlp (busca e áudio) e o ffmpeg (converte para PCM do Discord).
import { spawn } from 'node:child_process';

const YTDLP = () => process.env.YTDLP_PATH || 'yt-dlp';
const FFMPEG = () => process.env.FFMPEG_PATH || 'ffmpeg';

const basicos = () => {
  const a = ['--no-warnings', '--js-runtimes', 'node'];
  if (process.env.YT_COOKIES) a.push('--cookies', process.env.YT_COOKIES);
  return a;
};

const ultimaLinha = (t) => String(t).trim().split('\n').filter(Boolean).pop() ?? '';

// Roda o yt-dlp e devolve o JSON.
export function consultarJson(args, tempo = 60000) {
  return new Promise((resolve, reject) => {
    const p = spawn(YTDLP(), [...basicos(), '-J', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let saida = '';
    let erro = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('A busca demorou demais.')); }, tempo);
    p.stdout.on('data', (d) => { saida += d; });
    p.stderr.on('data', (d) => { erro += d; });
    p.on('error', (e) => { clearTimeout(timer); reject(new Error(`yt-dlp não encontrado: ${e.message}`)); });
    p.on('close', (codigo) => {
      clearTimeout(timer);
      if (codigo !== 0) return reject(Object.assign(new Error(ultimaLinha(erro) || `yt-dlp saiu com ${codigo}`), { detalhe: erro }));
      try { resolve(JSON.parse(saida)); } catch { reject(new Error('Resposta inesperada do yt-dlp.')); }
    });
  });
}

const FF_SAIDA = ['-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1'];

// Abre o áudio de uma faixa como PCM 48 kHz estéreo. Devolve { stream, parar, erro }.
export function abrirAudio({ url, direto }) {
  let erroYt = '';
  let erroFf = '';
  let yt = null;
  let ff;
  if (direto) {
    ff = spawn(FFMPEG(), ['-loglevel', 'error', '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-i', url, ...FF_SAIDA], { stdio: ['ignore', 'pipe', 'pipe'] });
  } else {
    yt = spawn(YTDLP(), [...basicos(), '-f', 'bestaudio/best', '--no-playlist', '--quiet', '-o', '-', url], { stdio: ['ignore', 'pipe', 'pipe'] });
    ff = spawn(FFMPEG(), ['-loglevel', 'error', '-i', 'pipe:0', ...FF_SAIDA], { stdio: ['pipe', 'pipe', 'pipe'] });
    yt.stderr.on('data', (d) => { erroYt += d; });
    yt.on('error', (e) => { erroYt += e.message; ff.stdin.end(); });
    ff.stdin.on('error', () => {}); // ffmpeg fechou antes do fim: normal ao pular
    yt.stdout.on('error', () => {});
    yt.stdout.pipe(ff.stdin);
  }
  ff.stderr.on('data', (d) => { erroFf += d; });
  ff.on('error', (e) => { erroFf += e.message; });
  ff.stdout.on('error', () => {});
  const parar = () => {
    try { yt?.kill('SIGKILL'); } catch { /* já terminou */ }
    try { ff.kill('SIGKILL'); } catch { /* já terminou */ }
  };
  return { stream: ff.stdout, parar, erro: () => ultimaLinha(erroYt) || ultimaLinha(erroFf) };
}
