import { SlashCommandData, SlashCommandBuilder, ChatInputCommandInteraction, EmbedBuilder } from 'discord.js';
import { db } from '../../core/database';

export const dailyCommand = {
  data: new SlashCommandBuilder()
    .setName('nexus-daily')
    .setDescription('Claim your 24-hour reward with streak bonus')
    .setDMPermission(false),

  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guild) {
      return await interaction.reply({ content: 'This command can only be used in a server.', ephemeral: true });
    }

    const userId = interaction.user.id;
    const guildId = interaction.guild.id;

    // Use a transaction to atomically update the daily reward and maintain streak
    const result = await db.queryTransaction([
      // Fetch current economy state with row lock
      `SELECT balance, bank, xp, level, last_daily, streak_bonus FROM user_economy WHERE guild_id = $1 AND user_id = $2 FOR UPDATE`,
      [guildId, userId],

      // Upsert: if no row exists, insert one; otherwise update last_daily and streak
      `
        INSERT INTO user_economy (guild_id, user_id, balance, xp, level, last_daily, streak_bonus)
        VALUES ($1, $2, 100, 0, 1, NOW(), 25)
        ON CONFLICT (guild_id, user_id)
        DO UPDATE SET balance = user_economy.balance + 100,
                    last_daily = NOW(),
                    streak_bonus = CASE
                      WHEN user_economy.last_daily >= NOW() - INTERVAL '24 hours' THEN user_economy.streak_bonus + 25
                      ELSE 25
                    END
      `,
      [guildId, userId],

      // Return the updated row for the embed
      `SELECT balance, bank, xp, level, streak_bonus FROM user_economy WHERE guild_id = $1 AND user_id = $2`,
      [guildId, userId],
    ]) as any[];

    // Pull the latest state for the embed
    const embedRows = await db.query(
      `SELECT balance, bank, xp, level, streak_bonus FROM user_economy WHERE guild_id = $1 AND user_id = $2`,
      [guildId, userId]
    );

    const row = embedRows[0] || { balance: 0, bank: 0, xp: 0, level: 1, streak_bonus: 25 };
    const wallet = Number(row.balance) || 0;
    const bank = Number(row.bank) || 0;
    const xp = Number(row.xp) || 0;
    const level = Number(row.level) || 1;
    const streak = Number(row.streak_bonus) || 25;

    const embed = new EmbedBuilder()
      .setTitle('🎁 Daily Reward Claimed')
      .setDescription(`You claimed your daily reward of **100 coins**!`)
      .addFields(
        { name: 'Wallet', value: `🪙 ${wallet.toLocaleString()}`, inline: true },
        { name: 'Bank', value: `🪙 ${bank.toLocaleString()}`, inline: true },
        { name: 'Level', value: `${level}`, inline: true },
        { name: 'XP', value: `${xp} / ${Math.floor(level * 100)}`, inline: true },
        { name: 'Streak', value: `${streak} day${streak !== 1 ? 's' : ''} bonus`, inline: true }
      )
      .setColor('#f1c40f')
      .setFooter({ text: 'SRB NEXUS Economy' });

    await interaction.reply({ embeds: [embed] });
  },
};