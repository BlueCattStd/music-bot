// Uma sessão por servidor: conexão de voz, fila e reprodução.
import {
  AudioPlayerStatus, NoSubscriberBehavior, StreamType, VoiceConnectionStatus,
  createAudioPlayer, createAudioResource, entersState, joinVoiceChannel,
} from '@discordjs/voice';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { abrirAudio } from './ytdlp.js';
import { completarFaixa } from './fontes.js';

const COR = 0x5865f2;
const ESPERA_VAZIO = 2 * 60 * 1000; // ninguém no canal
const ESPERA_OCIOSO = 3 * 60 * 1000; // fila acabou
const LIMITE_FILA = 300;

export const sessoes = new Map();

export const formatarTempo = (s) => {
  if (!Number.isFinite(s) || s == null) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const seg = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${seg}` : `${m}:${seg}`;
};

const nomeDaFaixa = (f) => (f.url && !f.direto ? `[${f.titulo}](${f.url})` : f.titulo);

export class Sessao {
  constructor({ guild, canalVoz, canalTexto, quandoSair, opcoes = {} }) {
    this.guild = guild;
    this.canalVozId = canalVoz.id;
    this.canalTexto = canalTexto;
    this.quandoSair = quandoSair;
    this.fila = [];
    this.atual = null;
    this.loop = 'off';
    this.volume = 50;
    this.msgAgora = null;
    this.fonte = null;
    this.inicio = 0;
    this.pulou = false;
    this.ocupado = false;
    this.encerrada = false;
    this.timerVazio = null;
    this.timerOcioso = null;

    this.player = createAudioPlayer({ behaviors: { noSubscriber: opcoes.noSubscriber ?? NoSubscriberBehavior.Pause } });
    this.player.on('error', (e) => console.error('player', e.message));
    this.player.on('stateChange', (antes, depois) => {
      if (depois.status === AudioPlayerStatus.Idle && antes.status !== AudioPlayerStatus.Idle) this.aoTerminar().catch((e) => console.error('terminar', e));
    });
    if (!opcoes.semConexao) this.conectar(canalVoz);
  }

  conectar(canalVoz) {
    this.conexao = joinVoiceChannel({
      channelId: canalVoz.id,
      guildId: canalVoz.guild.id,
      adapterCreator: canalVoz.guild.voiceAdapterCreator,
      selfDeaf: true,
    });
    this.conexao.on('error', (e) => console.error('voz', e.message));
    this.conexao.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(this.conexao, VoiceConnectionStatus.Signalling, 5000),
          entersState(this.conexao, VoiceConnectionStatus.Connecting, 5000),
        ]);
      } catch { this.sair(); }
    });
    this.conexao.subscribe(this.player);
  }

  async aguardarPronta() {
    if (!this.conexao) return;
    try { await entersState(this.conexao, VoiceConnectionStatus.Ready, 20000); } catch (e) { this.sair(); throw new Error('Não consegui entrar no canal de voz. Confira as permissões Conectar e Falar do bot.'); }
  }

  get tocando() { return this.player.state.status !== AudioPlayerStatus.Idle || this.ocupado; }
  get pausada() { return this.player.state.status === AudioPlayerStatus.Paused; }

  adicionar(faixas, pedido) {
    const livres = Math.max(0, LIMITE_FILA - this.fila.length);
    const novas = faixas.slice(0, livres).map((f) => ({ ...f, pedido }));
    this.fila.push(...novas);
    this.cancelarOcioso();
    return { adicionadas: novas.length, cortadas: faixas.length - novas.length };
  }

  proxima() {
    if (this.loop === 'musica' && this.atual && !this.pulou) return this.atual;
    if (this.atual && this.loop === 'fila') this.fila.push(this.atual);
    this.pulou = false;
    return this.fila.shift() ?? null;
  }

  async tocarProxima() {
    if (this.ocupado || this.encerrada) return;
    this.ocupado = true;
    try {
      for (;;) {
        const f = this.proxima();
        if (!f) {
          this.atual = null;
          await this.limparMensagem();
          this.agendarOcioso();
          return;
        }
        this.atual = f;
        try {
          await completarFaixa(f);
          const fonte = abrirAudio(f);
          this.fonte = fonte;
          const recurso = createAudioResource(fonte.stream, { inputType: StreamType.Raw, inlineVolume: true });
          recurso.volume.setVolume(this.volume / 100);
          this.recurso = recurso;
          this.inicio = Date.now();
          this.cancelarOcioso();
          this.player.play(recurso);
          await this.anunciar(f);
          return;
        } catch (e) {
          console.error('tocar', f.titulo, e.message);
          await this.avisar(`⚠️ Não consegui tocar **${f.titulo}**: ${e.message}`);
          this.atual = null; // não repete uma faixa com erro
        }
      }
    } finally {
      this.ocupado = false;
    }
  }

  async aoTerminar() {
    const fonte = this.fonte;
    const tocado = this.recurso?.playbackDuration ?? 0; // ms de áudio que chegaram a sair
    this.fonte = null;
    this.recurso = null;
    const falhou = fonte && tocado < 100 && !this.pulou && !this.parando;
    const erro = fonte?.erro();
    fonte?.parar();
    if (this.encerrada || this.parando) return;
    if (falhou) {
      const dica = /sign in|confirm you|bot|cookies/i.test(erro ?? '')
        ? ' O YouTube pediu confirmação: o servidor precisa dos cookies da conta (avise o administrador).' : '';
      await this.avisar(`⚠️ Não consegui tocar **${this.atual?.titulo ?? 'a música'}**${erro ? `: ${erro.slice(0, 180)}` : '.'}${dica}`);
      this.atual = null;
    }
    await this.tocarProxima();
  }

  botoes(desabilitar = false) {
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('mus:pausa').setEmoji('⏯️').setLabel('Pausar / continuar').setStyle(ButtonStyle.Secondary).setDisabled(desabilitar),
      new ButtonBuilder().setCustomId('mus:pular').setEmoji('⏭️').setLabel('Pular').setStyle(ButtonStyle.Primary).setDisabled(desabilitar),
      new ButtonBuilder().setCustomId('mus:parar').setEmoji('⏹️').setLabel('Parar').setStyle(ButtonStyle.Danger).setDisabled(desabilitar),
    );
  }

  embedAtual() {
    const f = this.atual;
    return new EmbedBuilder().setColor(COR).setTitle('🎶 Tocando agora')
      .setDescription(`**${nomeDaFaixa(f)}**${f.artista ? `\n${f.artista}` : ''}`)
      .addFields(
        { name: 'Duração', value: formatarTempo(f.duracao), inline: true },
        { name: 'Pedido por', value: f.pedido ? `<@${f.pedido}>` : '—', inline: true },
        { name: 'Na fila', value: String(this.fila.length), inline: true },
      ).setFooter({ text: `Volume ${this.volume}%${this.loop !== 'off' ? ` · Repetir: ${this.loop === 'musica' ? 'música' : 'fila'}` : ''}` });
  }

  async anunciar() {
    await this.limparMensagem();
    try {
      this.msgAgora = await this.canalTexto.send({ embeds: [this.embedAtual()], components: [this.botoes()], allowedMentions: { parse: [] } });
    } catch (e) { console.error('anunciar', e.message); }
  }

  async limparMensagem() {
    const m = this.msgAgora;
    this.msgAgora = null;
    if (m) await m.edit({ components: [] }).catch(() => {});
  }

  async avisar(texto) {
    try { await this.canalTexto.send({ content: texto, allowedMentions: { parse: [] } }); } catch { /* sem permissão */ }
  }

  atualizarMensagem() {
    if (this.msgAgora && this.atual) this.msgAgora.edit({ embeds: [this.embedAtual()] }).catch(() => {});
  }

  // Controles
  pular() { this.pulou = true; this.player.stop(true); }
  pausar() { return this.player.pause(true); }
  continuar() { return this.player.unpause(); }
  parar() { this.sair(); }
  embaralhar() {
    for (let i = this.fila.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.fila[i], this.fila[j]] = [this.fila[j], this.fila[i]];
    }
  }
  definirVolume(n) {
    this.volume = n;
    this.recurso?.volume?.setVolume(n / 100);
    this.atualizarMensagem();
  }
  definirLoop(modo) { this.loop = modo; this.atualizarMensagem(); }

  // Saída automática
  agendarVazio() {
    if (this.timerVazio || this.encerrada) return;
    this.timerVazio = setTimeout(() => { this.avisar('👋 Saí do canal porque ficou vazio.'); this.sair(); }, ESPERA_VAZIO);
  }
  cancelarVazio() { clearTimeout(this.timerVazio); this.timerVazio = null; }
  agendarOcioso() {
    if (this.timerOcioso || this.encerrada) return;
    this.timerOcioso = setTimeout(() => { this.avisar('👋 A fila acabou e eu saí do canal. Use /tocar para chamar de novo.'); this.sair(); }, ESPERA_OCIOSO);
  }
  cancelarOcioso() { clearTimeout(this.timerOcioso); this.timerOcioso = null; }

  sair() {
    if (this.encerrada) return;
    this.encerrada = true;
    this.parando = true;
    this.cancelarVazio();
    this.cancelarOcioso();
    this.fila = [];
    this.atual = null;
    try { this.player.stop(true); } catch { /* já parado */ }
    this.fonte?.parar();
    try { this.conexao?.destroy(); } catch { /* já destruída */ }
    this.limparMensagem();
    this.quandoSair?.(this);
  }
}
