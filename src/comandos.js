import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

export const comandos = [
  new SlashCommandBuilder().setName('tocar').setDescription('Toca uma música (nome ou link do YouTube, SoundCloud ou Spotify)')
    .addStringOption((o) => o.setName('busca').setDescription('Nome da música ou link').setRequired(true).setMaxLength(300)),
  new SlashCommandBuilder().setName('pular').setDescription('Pula a música atual'),
  new SlashCommandBuilder().setName('parar').setDescription('Para a música, limpa a fila e sai do canal'),
  new SlashCommandBuilder().setName('pausar').setDescription('Pausa a música'),
  new SlashCommandBuilder().setName('continuar').setDescription('Continua a música pausada'),
  new SlashCommandBuilder().setName('fila').setDescription('Mostra a fila de músicas'),
  new SlashCommandBuilder().setName('tocando').setDescription('Mostra a música que está tocando'),
  new SlashCommandBuilder().setName('volume').setDescription('Muda o volume')
    .addIntegerOption((o) => o.setName('nivel').setDescription('De 1 a 100').setMinValue(1).setMaxValue(100).setRequired(true)),
  new SlashCommandBuilder().setName('loop').setDescription('Repete a música ou a fila')
    .addStringOption((o) => o.setName('modo').setDescription('O que repetir').setRequired(true)
      .addChoices({ name: 'Desligado', value: 'off' }, { name: 'Música atual', value: 'musica' }, { name: 'Fila inteira', value: 'fila' })),
  new SlashCommandBuilder().setName('embaralhar').setDescription('Embaralha a fila'),
  new SlashCommandBuilder().setName('musica-canal').setDescription('Define o canal de texto dos comandos de música')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption((o) => o.setName('canal').setDescription('Canal dos comandos').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)),
].map((c) => c.toJSON());
