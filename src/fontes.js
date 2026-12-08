// Transforma o que a pessoa digitou (nome, link do YouTube/SoundCloud/Spotify, link de áudio) em faixas.
import { consultarJson } from './ytdlp.js';
import { ehSpotify, resolverSpotify } from './spotify.js';

const LIMITE_PLAYLIST = 100;
const EH_URL = /^https?:\/\/\S+$/i;
const EXT_AUDIO = /\.(mp3|ogg|oga|opus|wav|flac|m4a|aac)(\?.*)?$/i;
const SITES = /^https?:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be|soundcloud\.com|snd\.sc)\//i;

const fonteDe = (url) => (/soundcloud\.com|snd\.sc/i.test(url) ? 'soundcloud' : 'youtube');

function deEntrada(e, padrao) {
  const url = e.webpage_url || e.url || (e.id && padrao === 'youtube' ? `https://www.youtube.com/watch?v=${e.id}` : null);
  if (!url || !EH_URL.test(url)) return null;
  return {
    titulo: e.title || 'Sem título',
    artista: e.channel || e.uploader || '',
    url,
    duracao: e.duration ? Math.round(e.duration) : null,
    fonte: padrao,
  };
}

async function viaYtdlp(url) {
  const dados = await consultarJson(['--flat-playlist', '--playlist-end', String(LIMITE_PLAYLIST), url]);
  const fonte = fonteDe(url);
  if (dados._type === 'playlist' || dados.entries) {
    const faixas = (dados.entries ?? []).map((e) => deEntrada(e, fonte)).filter(Boolean);
    return { nome: dados.title, faixas, playlist: true };
  }
  const f = deEntrada(dados, fonte);
  return { nome: f?.titulo, faixas: f ? [f] : [] };
}

// Um link de vídeo com &list= toca só o vídeo; link de /playlist toca a lista toda.
function limparLinkYoutube(url) {
  try {
    const u = new URL(url);
    if (/youtube\.com$/.test(u.hostname.replace(/^(www|music|m)\./, '')) && u.pathname === '/watch' && u.searchParams.get('v')) {
      u.searchParams.delete('list'); u.searchParams.delete('index'); u.searchParams.delete('start_radio');
      return u.toString();
    }
  } catch { /* deixa como está */ }
  return url;
}

export async function resolver(entrada) {
  const texto = String(entrada).trim();
  if (!texto) throw new Error('Digite o nome da música ou um link.');

  if (ehSpotify(texto)) {
    const r = await resolverSpotify(texto);
    if (!r.faixas.length) throw new Error('Não encontrei músicas nesse link do Spotify.');
    return { ...r, playlist: r.faixas.length > 1 };
  }

  if (EH_URL.test(texto)) {
    if (SITES.test(texto)) {
      const r = await viaYtdlp(limparLinkYoutube(texto));
      if (!r.faixas.length) throw new Error('Não encontrei músicas nesse link.');
      return r;
    }
    if (EXT_AUDIO.test(texto)) {
      const nome = decodeURIComponent(new URL(texto).pathname.split('/').pop() || 'Áudio');
      return { nome, faixas: [{ titulo: nome, artista: '', url: texto, direto: true, duracao: null, fonte: 'direto' }] };
    }
    // Outro site: tenta o yt-dlp, que entende muitos sites.
    const r = await viaYtdlp(texto).catch(() => null);
    if (r?.faixas.length) return r;
    throw new Error('Não consegui abrir esse link. Use YouTube, SoundCloud, Spotify ou um link direto de áudio (.mp3, .ogg...).');
  }

  const f = await buscarNoYoutube(texto);
  return { nome: f.titulo, faixas: [f] };
}

export async function buscarNoYoutube(consulta) {
  const dados = await consultarJson(['--flat-playlist', `ytsearch1:${consulta}`]);
  const e = (dados.entries ?? []).find(Boolean);
  const f = e && deEntrada(e, 'youtube');
  if (!f) throw new Error(`Não achei nada para "${consulta.slice(0, 60)}".`);
  return f;
}

// Faixas do Spotify chegam sem link: procura no YouTube só na hora de tocar.
export async function completarFaixa(f) {
  if (f.url) return f;
  const achada = await buscarNoYoutube(`${f.artista} - ${f.titulo} audio`);
  f.url = achada.url;
  f.duracao ??= achada.duracao;
  return f;
}
