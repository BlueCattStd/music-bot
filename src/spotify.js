// Spotify só informa nome e artista; o áudio vem do YouTube (a faixa é procurada na hora de tocar).
const LIMITE = 100;
let token = null;
let expira = 0;

export const ehSpotify = (texto) => /^https?:\/\/open\.spotify\.com\//i.test(texto);

export function lerLink(texto) {
  const m = /open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|album|playlist)\/([A-Za-z0-9]{10,30})/i.exec(texto);
  return m && { tipo: m[1].toLowerCase(), id: m[2] };
}

async function obterToken() {
  const id = process.env.SPOTIFY_CLIENT_ID;
  const segredo = process.env.SPOTIFY_CLIENT_SECRET;
  if (!id || !segredo) throw new Error('O Spotify ainda não está configurado neste bot. Use um link do YouTube ou o nome da música.');
  if (token && Date.now() < expira - 30000) return token;
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { authorization: `Basic ${Buffer.from(`${id}:${segredo}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) throw new Error('Não consegui entrar no Spotify (confira o Client ID e o Secret).');
  const j = await r.json();
  token = j.access_token;
  expira = Date.now() + j.expires_in * 1000;
  return token;
}

async function api(caminho) {
  const r = await fetch(`https://api.spotify.com/v1${caminho}`, { headers: { authorization: `Bearer ${await obterToken()}` } });
  if (r.status === 429) throw new Error('O Spotify pediu para esperar um pouco. Tente de novo em instantes.');
  if (r.status === 401 || r.status === 403) throw Object.assign(new Error('O Spotify não liberou esse conteúdo. A conta dona do app precisa ter Spotify Premium, e playlists de outras pessoas não podem ser lidas.'), { acesso: true });
  if (r.status === 404) throw new Error('Não encontrei esse link no Spotify.');
  if (!r.ok) throw new Error(`O Spotify respondeu com erro ${r.status}.`);
  return r.json();
}

const faixa = (t, extra = {}) => t && t.name && ({
  titulo: t.name,
  artista: (t.artists ?? []).map((a) => a.name).join(', '),
  duracao: t.duration_ms ? Math.round(t.duration_ms / 1000) : null,
  fonte: 'spotify',
  ...extra,
});

// Devolve { nome, faixas }.
export async function resolverSpotify(texto) {
  const link = lerLink(texto);
  if (!link) throw new Error('Link do Spotify não reconhecido. Use link de faixa, álbum ou playlist.');
  if (link.tipo === 'track') {
    const t = await api(`/tracks/${link.id}`);
    return { nome: t.name, faixas: [faixa(t)].filter(Boolean) };
  }
  if (link.tipo === 'album') {
    const a = await api(`/albums/${link.id}`);
    const itens = a.tracks?.items ?? [];
    return { nome: a.name, faixas: itens.slice(0, LIMITE).map((t) => faixa(t)).filter(Boolean) };
  }
  const p = await api(`/playlists/${link.id}/items?limit=${LIMITE}`);
  const itens = p.items?.items ?? p.tracks?.items ?? (Array.isArray(p.items) ? p.items : []);
  if (!itens.length) throw new Error('Não consegui ler as músicas dessa playlist. O Spotify só libera playlists da conta dona do app.');
  return { nome: p.name, faixas: itens.map((x) => faixa(x.item ?? x.track)).filter(Boolean).slice(0, LIMITE) };
}
