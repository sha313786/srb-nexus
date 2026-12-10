import { SlashCommandData, SlashCommandBuilder, ChatInputCommandInteraction, EmbedBuilder } from 'discord.js';
import { db } from '../../core/database';

export const workCommand = {
  data: new SlashCommandBuilder()
    .setName('nexus-work')
    .setDescription('Complete a quick job shift to earn money')
    .setDMPermission(false),

  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guild) {
      return await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
    }

    const userId = interaction.user.id;
    const guildId = interaction.guild.id;

    // Use a transaction to atomically update work reward and maintain last_work timestamp
    const result = await db.queryTransaction([
      // Fetch current economy state with row lock
      `SELECT balance, bank, xp, level, last_work FROM user_economy WHERE guild_id = $1 AND user_id = $2 FOR UPDATE`,
      [guildId, userId],

      // Upsert user economy and update last_work
      `
        INSERT INTO user_economy (guild_id, user_id, balance, xp, level, last_work)
        VALUES ($1, $2, 20, 50, 1, NOW())
        ON CONFLICT (guild_id, user_id)
        DO UPDATE SET balance = user_economy.balance + 20,
                    xp = user_economy.xp + 50,
                    last_work = NOW()
      `,
      [guildId, userId],

      // Return the updated row
      `SELECT balance, bank, xp, level FROM user_economy WHERE guild_id = $1 AND user_id = $2`,
      [guildId, userId],
    ]) as any[];

    // Pull latest state
    const embedRows = await db.query(
      `SELECT balance, bank, xp, level FROM user_economy WHERE guild_id = $1 AND user_id = $2`,
      [guildId, userId]
    );

    const row = embedRows[0] || { balance: 0, bank: 0, xp: 0, level: 1 };
    const wallet = Number(row.balance) || 0;
    const bank = Number(row.bank) || 0;
    const xp = Number(row.xp) || 0;
    const level = Number(row.level) || 1;

    const embed = new EmbedBuilder()
      .setTitle('💼 Work Shift Completed!')
      .setDescription(`You earned **🪙 ${wallet.toLocaleString()}** and **50 XP**!`)
      .addFields(
        { name: 'Wallet', value: `🪙 ${wallet.toLocaleString()}`, inline: true },
        { name: 'Bank', value: `🪙 ${bank.toLocaleString()}`, inline: true },
        { name: 'Level', value: `${level}`, inline: true },
        { name: 'XP', value: `${xp} / ${Math.floor(level * 100)}`, inline: true }
      )
      .setColor('#9b59b6')
      .setFooter({ text: 'SRB NEXUS Economy' });

    await interaction.reply({ embeds: [embed] });
  },
};