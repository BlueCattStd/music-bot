import { Client, EmbedBuilder, GatewayIntentBits, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { comandos } from './comandos.js';
import { canalDeMusica, definirCanalDeMusica } from './config.js';
import { resolver } from './fontes.js';
import { Sessao, formatarTempo, sessoes } from './sessao.js';

if (!process.env.DISCORD_TOKEN) {
  console.error('Falta DISCORD_TOKEN no arquivo .env');
  process.exit(1);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
const privado = (content) => ({ content, flags: MessageFlags.Ephemeral });
const CONTROLES = ['pular', 'parar', 'pausar', 'continuar', 'fila', 'tocando', 'volume', 'loop', 'embaralhar'];

process.on('unhandledRejection', (e) => console.error('rejeição', e));

client.once('clientReady', async () => {
  console.log(`Conectado como ${client.user.tag}`);
  try { await client.application.commands.set(comandos); console.log('Comandos registrados.'); } catch (e) { console.error('registrar', e.message); }
});

// Confere regras comuns a todos os controles. Devolve a sessão ou responde o erro e devolve null.
async function sessaoDoControle(i) {
  const s = sessoes.get(i.guildId);
  if (!s) { await i.reply(privado('Não tem nada tocando agora. Use /tocar.')); return null; }
  if (i.member.voice?.channelId !== s.canalVozId) {
    await i.reply(privado(`Entre no canal de voz <#${s.canalVozId}> para controlar a música.`));
    return null;
  }
  return s;
}

async function tocar(i) {
  const canal = i.member.voice?.channel;
  if (!canal) return i.reply(privado('Entre em um canal de voz primeiro.'));
  const existente = sessoes.get(i.guildId);
  if (existente && existente.canalVozId !== canal.id) return i.reply(privado(`Já estou tocando em <#${existente.canalVozId}>. Entre lá ou espere acabar.`));
  const perms = canal.permissionsFor(i.guild.members.me);
  if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak]))
    return i.reply(privado('Eu não tenho permissão de Conectar e Falar nesse canal de voz.'));

  await i.deferReply();
  let r;
  try { r = await resolver(i.options.getString('busca', true)); } catch (e) {
    console.error('resolver', e.message);
    const bloqueio = /sign in|confirm you|not a bot|cookies/i.test(e.message);
    const limpo = e.message.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);
    return i.editReply(bloqueio
      ? '❌ O YouTube bloqueou o servidor do bot. O administrador precisa atualizar os cookies da conta (ou use um link do SoundCloud).'
      : `❌ ${limpo}`);
  }

  let s = existente;
  if (!s) {
    s = new Sessao({ guild: i.guild, canalVoz: canal, canalTexto: i.channel, quandoSair: (x) => sessoes.delete(x.guild.id) });
    sessoes.set(i.guildId, s);
    try { await s.aguardarPronta(); } catch (e) { return i.editReply(`❌ ${e.message}`); }
  }
  if (s.encerrada) return i.editReply('❌ A conexão caiu. Tente de novo.');
  const { adicionadas, cortadas } = s.adicionar(r.faixas, i.user.id);
  const primeira = r.faixas[0];
  const texto = r.playlist && adicionadas > 1
    ? `✅ **${adicionadas}** músicas adicionadas${r.nome ? ` de **${r.nome}**` : ''}.${cortadas ? ` (${cortadas} ficaram de fora: limite da fila)` : ''}`
    : `✅ Adicionada: **${primeira.titulo}**${s.tocando ? ` (posição ${s.fila.length})` : ''}`;
  await i.editReply(texto);
  if (!s.tocando) await s.tocarProxima();
}

function embedFila(s) {
  const e = new EmbedBuilder().setColor(0x5865f2).setTitle('📜 Fila de músicas');
  const linhas = s.fila.slice(0, 10).map((f, n) => `**${n + 1}.** ${f.titulo}${f.artista ? ` — ${f.artista}` : ''} \`${formatarTempo(f.duracao)}\``);
  e.setDescription([
    s.atual ? `▶️ **Agora:** ${s.atual.titulo}` : '',
    linhas.length ? `\n${linhas.join('\n')}` : '\nA fila está vazia.',
    s.fila.length > 10 ? `\n… e mais ${s.fila.length - 10}` : '',
  ].join('\n'));
  e.setFooter({ text: `Repetir: ${{ off: 'desligado', musica: 'música', fila: 'fila' }[s.loop]}` });
  return e;
}

async function comando(i) {
  if (i.commandName === 'musica-canal') {
    if (!i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return i.reply(privado('Só administradores podem usar esse comando.'));
    const canal = i.options.getChannel('canal', true);
    definirCanalDeMusica(i.guildId, canal.id);
    return i.reply(privado(`✅ Os comandos de música agora funcionam em <#${canal.id}>.`));
  }
  const permitido = canalDeMusica(i.guildId);
  if (permitido && i.channelId !== permitido) return i.reply(privado(`Use os comandos de música em <#${permitido}>.`));

  if (i.commandName === 'tocar') return tocar(i);
  if (!CONTROLES.includes(i.commandName)) return null;
  const s = await sessaoDoControle(i);
  if (!s) return null;

  switch (i.commandName) {
    case 'pular': s.pular(); return i.reply('⏭️ Pulei.');
    case 'parar': s.parar(); return i.reply('⏹️ Parei e saí do canal.');
    case 'pausar': return i.reply(s.pausar() ? '⏸️ Pausado.' : privado('Não consegui pausar agora.'));
    case 'continuar': return i.reply(s.continuar() ? '▶️ Continuando.' : privado('Não está pausado.'));
    case 'fila': return i.reply({ embeds: [embedFila(s)] });
    case 'tocando': return i.reply(s.atual ? { embeds: [s.embedAtual()], allowedMentions: { parse: [] } } : privado('Não tem nada tocando agora.'));
    case 'volume': s.definirVolume(i.options.getInteger('nivel', true)); return i.reply(`🔊 Volume em **${s.volume}%**.`);
    case 'loop': s.definirLoop(i.options.getString('modo', true)); return i.reply(`🔁 Repetir: **${{ off: 'desligado', musica: 'música atual', fila: 'fila inteira' }[s.loop]}**.`);
    case 'embaralhar': s.embaralhar(); return i.reply('🔀 Fila embaralhada.');
    default: return null;
  }
}

async function botao(i) {
  const s = sessoes.get(i.guildId);
  if (!s) return i.reply(privado('Essa música já acabou.'));
  if (i.member.voice?.channelId !== s.canalVozId) return i.reply(privado(`Entre no canal de voz <#${s.canalVozId}> para usar os botões.`));
  if (i.customId === 'mus:pausa') {
    if (s.pausada) s.continuar(); else s.pausar();
    return i.reply(privado(s.pausada ? '⏸️ Pausado.' : '▶️ Continuando.'));
  }
  if (i.customId === 'mus:pular') { s.pular(); return i.reply(privado('⏭️ Pulei.')); }
  if (i.customId === 'mus:parar') { s.parar(); return i.reply(privado('⏹️ Parei e saí do canal.')); }
  return null;
}

client.on('interactionCreate', async (i) => {
  try {
    if (!i.inGuild()) return;
    if (i.isChatInputCommand()) await comando(i);
    else if (i.isButton() && i.customId.startsWith('mus:')) await botao(i);
  } catch (e) {
    console.error('interação', e);
    const msg = privado('Algo deu errado. Tente de novo.');
    try { if (i.deferred || i.replied) await i.followUp(msg); else await i.reply(msg); } catch { /* interação expirada */ }
  }
});

// Sai sozinho quando ninguém fica no canal; volta a tocar se alguém entrar.
client.on('voiceStateUpdate', (antes, depois) => {
  const s = sessoes.get(antes.guild.id);
  if (!s) return;
  if (antes.id === client.user.id && !depois.channelId) { s.sair(); return; }
  const canal = antes.guild.channels.cache.get(s.canalVozId);
  if (!canal) return;
  const pessoas = canal.members.filter((m) => !m.user.bot).size;
  if (pessoas === 0) s.agendarVazio(); else s.cancelarVazio();
});

client.login(process.env.DISCORD_TOKEN);
