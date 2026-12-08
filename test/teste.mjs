import assert from 'node:assert/strict';
import { NoSubscriberBehavior } from '@discordjs/voice';

process.env.YTDLP_PATH = new URL('./falso-ytdlp.mjs', import.meta.url).pathname;
const { resolver } = await import('../src/fontes.js');
const { abrirAudio } = await import('../src/ytdlp.js');
const { lerLink, resolverSpotify } = await import('../src/spotify.js');
const { Sessao, formatarTempo } = await import('../src/sessao.js');

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const ok = (nome) => console.log(`✔ ${nome}`, ++n);

// --- fontes
let r = await resolver('lofi hip hop');
assert.equal(r.faixas[0].titulo, 'Resultado lofi hip hop'); assert.equal(r.faixas[0].fonte, 'youtube'); ok('busca por nome');
await assert.rejects(resolver('naoexiste'), /Não achei nada/); ok('busca sem resultado');
r = await resolver('https://www.youtube.com/playlist?list=PL1');
assert.equal(r.faixas.length, 3); assert.equal(r.playlist, true); ok('playlist do YouTube');
r = await resolver('https://www.youtube.com/watch?v=abc&list=PL1&index=3');
assert.equal(r.faixas.length, 1); ok('vídeo com list= toca só o vídeo');
r = await resolver('https://exemplo.com/musica.mp3');
assert.equal(r.faixas[0].direto, true); ok('link direto de áudio');
await assert.rejects(resolver('https://exemplo.com/pagina'), /Não consegui abrir/); ok('link desconhecido');
assert.equal(formatarTempo(65), '1:05'); assert.equal(formatarTempo(3725), '1:02:05'); assert.equal(formatarTempo(null), '—'); ok('formatar tempo');

// --- spotify (fetch simulado)
assert.deepEqual(lerLink('https://open.spotify.com/intl-pt/track/4uLU6hMCjMI75M1A2tKUQC?si=x'), { tipo: 'track', id: '4uLU6hMCjMI75M1A2tKUQC' }); ok('link do Spotify');
await assert.rejects(resolverSpotify('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'), /não está configurado/); ok('Spotify sem chaves');
process.env.SPOTIFY_CLIENT_ID = 'id'; process.env.SPOTIFY_CLIENT_SECRET = 'seg';
const original = globalThis.fetch;
let modo = 'ok';
globalThis.fetch = async (url) => {
  const resp = (status, corpo) => ({ ok: status < 300, status, json: async () => corpo });
  if (url.includes('/api/token')) return resp(200, { access_token: 't', expires_in: 3600 });
  if (modo === 'negado') return resp(403, {});
  if (url.includes('/tracks/')) return resp(200, { name: 'Musica', artists: [{ name: 'A' }, { name: 'B' }], duration_ms: 180000 });
  if (url.includes('/albums/')) return resp(200, { name: 'Album', tracks: { items: [{ name: 'T1', artists: [{ name: 'A' }] }, { name: 'T2', artists: [{ name: 'A' }] }] } });
  if (url.includes('/playlists/')) return resp(200, { name: 'PL', items: { items: [{ item: { name: 'P1', artists: [{ name: 'X' }] } }, { item: null }, { item: { name: 'P2', artists: [] } }] } });
  return resp(404, {});
};
r = await resolverSpotify('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');
assert.equal(r.faixas[0].artista, 'A, B'); assert.equal(r.faixas[0].duracao, 180); ok('Spotify: faixa');
r = await resolverSpotify('https://open.spotify.com/album/4uLU6hMCjMI75M1A2tKUQC'); assert.equal(r.faixas.length, 2); ok('Spotify: álbum');
r = await resolverSpotify('https://open.spotify.com/playlist/4uLU6hMCjMI75M1A2tKUQC'); assert.equal(r.faixas.length, 2); ok('Spotify: playlist (ignora itens vazios)');
modo = 'negado';
await assert.rejects(resolverSpotify('https://open.spotify.com/playlist/4uLU6hMCjMI75M1A2tKUQC'), /Premium/); ok('Spotify: acesso negado');
globalThis.fetch = original;

// --- áudio
const a = abrirAudio({ url: 'https://www.youtube.com/watch?v=abc' });
let bytes = 0;
for await (const pedaco of a.stream) bytes += pedaco.length;
assert.ok(bytes > 150000 && bytes < 200000, `bytes ${bytes}`); // ~1 s de PCM 48k estéreo 16 bits = 192000
ok(`áudio convertido (${bytes} bytes)`);

// --- sessão (sem conexão de voz)
const mensagens = [];
const msgFalsa = { edit: async () => {} };
const canalTexto = { send: async (m) => { mensagens.push(m); return msgFalsa; } };
const saiu = [];
const nova = () => new Sessao({ guild: { id: 'g' }, canalVoz: { id: 'v' }, canalTexto, quandoSair: (s) => saiu.push(s), opcoes: { semConexao: true, noSubscriber: NoSubscriberBehavior.Play } });
const f = (t, extra = {}) => ({ titulo: t, artista: '', url: `https://www.youtube.com/watch?v=${t}`, duracao: 1, fonte: 'youtube', ...extra });

let s = nova();
s.adicionar([f('a'), f('b')], '123');
await s.tocarProxima();
assert.equal(s.atual.titulo, 'a'); assert.ok(s.tocando); ok('começa a tocar a primeira');
assert.ok(mensagens.at(-1).embeds[0].data.title.includes('Tocando')); ok('anuncia com embed e botões');
await espera(1500);
assert.equal(s.atual.titulo, 'b'); ok('passa para a próxima sozinha');
s.pular(); await espera(800);
assert.equal(s.atual, null); assert.ok(s.timerOcioso); ok('fila acabou: agenda sair');
s.sair(); assert.equal(saiu.length, 1); ok('sair avisa o gerenciador');

s = nova(); s.definirLoop('musica'); s.adicionar([f('x')], '1'); await s.tocarProxima();
await espera(2200); assert.equal(s.atual.titulo, 'x'); assert.equal(s.fila.length, 0); ok('loop da música repete');
s.pular(); await espera(500); assert.equal(s.atual, null); ok('pular no loop de música com fila vazia termina');
s.sair();

s = nova(); s.definirLoop('fila'); s.adicionar([f('p'), f('q')], '1'); await s.tocarProxima();
await espera(1700); assert.equal(s.atual.titulo, 'q'); assert.equal(s.fila[0].titulo, 'p'); ok('loop da fila recoloca no fim');
s.sair();

s = nova(); mensagens.length = 0;
s.adicionar([f('falha'), f('boa')], '1'); await s.tocarProxima(); await espera(700);
assert.equal(s.atual?.titulo, 'boa');
assert.ok(mensagens.some((m) => String(m.content).includes('Não consegui tocar') && String(m.content).includes('cookies'))); ok('erro do YouTube avisa, dá dica dos cookies e segue para a próxima');
s.sair();

s = nova(); s.adicionar([f('1'), f('2'), f('3'), f('4')], '1'); const antes = s.fila.map((x) => x.titulo).join('');
s.embaralhar(); assert.equal([...s.fila.map((x) => x.titulo)].sort().join(''), '1234'); ok('embaralhar mantém as músicas');
s.sair();
console.log('\nTudo certo:', n, 'verificações');
process.exit(0);
