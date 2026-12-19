import { ButtonInteraction, ChatInputCommandInteraction, EmbedBuilder, GuildMember, PermissionFlagsBits, Role, TextChannel } from 'discord.js';
import { db } from '../core/database';
import { logger } from '../core/logger';
import { broadcastLiveNotification } from './liveNotifications';

/**
 * Guild-agnostic tournament check-in service.
 * Originally hardcoded to GUILD_ID '1558245529417293884' (NAADAN LEGACY ESPORTS).
 * Now accepts a config object so any guild can use it.
 */
export interface TournamentCheckinConfig {
  guildId: string;
  checkinChannelId: string; // Channel where the check-in button panel lives
  adminRoleId?: string; // Optional role that bypasses registration checks
  registeredRoleId?: string; // Role given to registered participants
  teamRolePrefix?: string; // Prefix for team roles (e.g. 'team ')
}

/**
 * In-memory cache of checked-in squads for instant lookup.
 * Keyed by normalized team name (lowercase).
 */
const checkedInSquads = new Map<string, { leaderId: string; leaderTag: string; time: Date }>();

/**
 * Ensure the tournament_checkins table exists in the guild's DB.
 */
async function ensureTable(guildId: string): Promise<void> {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS tournament_checkins (
        id SERIAL PRIMARY KEY,
        guild_id VARCHAR(32) NOT NULL,
        user_id VARCHAR(32) NOT NULL,
        user_tag VARCHAR(100),
        team_name VARCHAR(128) NOT NULL,
        checked_in_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);
  } catch (err: any) {
    logger.warn({ err: err.message }, `[TOURNAMENT] Table creation skipped or table exists for guild ${guildId}`);
  }
}

export const defaultTournamentCheckinConfig: TournamentCheckinConfig = {
  guildId: '1558245529417293884',
  checkinChannelId: '1571085804053205113',
  registeredRoleId: '1571071414448955564',
  teamRolePrefix: 'team ',
};

/**
 * Handle Squad Ready Check-In Button
 */
export async function handleSquadCheckin(
  interaction: ButtonInteraction,
  config: TournamentCheckinConfig = defaultTournamentCheckinConfig
): Promise<void> {
  if (interaction.guildId !== config.guildId) return;
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ ephemeral: true }).catch(() => {});
  }

  try {
    const member = interaction.member as GuildMember;
    if (!member) {
      await interaction.editReply({ content: '❌ Could not verify your member profile in this server.' });
      return;
    }

    const isAdmin =
      member.permissions?.has(PermissionFlagsBits.Administrator) ||
      member.permissions?.has(PermissionFlagsBits.ManageGuild) ||
      member.id === member.guild.ownerId;

    // Find team role: starts with configured prefix (default 'team ')
    const teamRole = member.roles?.cache?.find(
      (r) => r.name.toLowerCase().startsWith(config.teamRolePrefix?.toLowerCase() || 'team ') && r.id !== member.guild.id
    );

    const isLeader = member.roles?.cache?.has(config.registeredRoleId || '');

    // If regular user without any team role or leader role
    if (!teamRole && !isLeader && !isAdmin) {
      await interaction.editReply({
        content: '⚠️ **Access Denied:** Only registered squad members or squad leaders can perform match check-ins.',
      });
      return;
    }

    const teamName = teamRole
      ? teamRole.name.replace(new RegExp(`^${config.teamRolePrefix || 'team '}`, 'i'), '')
      : isLeader
      ? `${member.displayName || member.user.username}'s Squad`
      : isAdmin
      ? `Staff Squad (${member.user.username})`
      : `${member.user.username}'s Squad`;

    // Check if already checked in (in-memory cache)
    if (checkedInSquads.has(teamName.toLowerCase())) {
      const existing = checkedInSquads.get(teamName.toLowerCase())!;
      await interaction.editReply({
        content: `ℹ️ **Already Checked In:** Squad **${teamName}** was already marked READY by <@${existing.leaderId}> at <t:${Math.floor(existing.time.getTime() / 1000)}:T>.`,
      });
      return;
    }

    // Record check-in in memory
    checkedInSquads.set(teamName.toLowerCase(), {
      leaderId: member.id,
      leaderTag: member.user.tag,
      time: new Date(),
    });

    // Save to DB asynchronously in background (non-blocking)
    setImmediate(async () => {
      try {
        await ensureTable(config.guildId);
        await db.query(
          `INSERT INTO tournament_checkins (guild_id, user_id, user_tag, team_name) VALUES ($1, $2, $3, $4)`,
          [config.guildId, member.id, member.user.tag, teamName]
        );
      } catch (err: any) {
        logger.error({ err: err.message }, `[TOURNAMENT] Failed to log checkin to DB for guild ${config.guildId}`);
      }
    });

    // Reply confirmation to user
    const adminNote = isAdmin && !teamRole && !isLeader ? ' *(Admin Verified)*' : '';
    await interaction.editReply({
      content: `✅ **Check-In Confirmed!** Squad **${teamName}**${adminNote} has been officially marked **READY** on the tournament board. Good luck in the lobby!`,
    });

    // Post live check-in announcement in check-in channel
    const checkinChannel = member.guild.channels.cache.get(config.checkinChannelId) as TextChannel | undefined;
    if (checkinChannel && checkinChannel.isTextBased()) {
      const embed = new EmbedBuilder()
        .setColor('#10B981')
        .setDescription(
          `🟢 **SQUAD READY:** <@${member.id}> has confirmed check-in for **${teamName}**! 🎮\n` +
          `• Status: **Checked In** | Squad Count: **${checkedInSquads.size} Teams Ready**`
        )
        .setTimestamp();

      await checkinChannel.send({ embeds: [embed] }).catch(() => {});
    }
  } catch (error: any) {
    logger.error({ err: error.message }, `[TOURNAMENT] Error during handleSquadCheckin for guild ${config.guildId}`);
    await interaction.editReply({
      content: '❌ An error occurred while processing your check-in. Please try again.',
    }).catch(() => {});
  }
}

/**
 * Handle View Check-In Roster Button
 */
export async function handleCheckinStatus(
  interaction: ButtonInteraction,
  config: TournamentCheckinConfig = defaultTournamentCheckinConfig
): Promise<void> {
  if (interaction.guildId !== config.guildId) return;
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ ephemeral: true }).catch(() => {});
  }

  try {
    if (checkedInSquads.size === 0) {
      await interaction.editReply({
        content: '📋 **Check-In Board:** No squads have checked in for the upcoming match session yet.',
      });
      return;
    }

    const squadList = Array.from(checkedInSquads.entries())
      .map(([name, data], idx) =>
        `${idx + 1}. **${name.toUpperCase()}** (<@${data.leaderId}>) • Checked in at <t:${Math.floor(data.time.getTime() / 1000)}:T>`
      )
      .join('\n');

    const embed = new EmbedBuilder()
      .setColor('#3B82F6')
      .setTitle('📋 CURRENT CHECKED-IN SQUADS')
      .setDescription(squadList)
      .setFooter({ text: `Total Checked In: ${checkedInSquads.size} Squads` })
      .setTimestamp();

    await interaction.editReply({ embeds: [embed] });
  } catch (error: any) {
    logger.error({ err: error.message }, `[TOURNAMENT] Error during handleCheckinStatus for guild ${config.guildId}`);
    await interaction.editReply({
      content: '❌ An error occurred while fetching the check-in roster.',
    }).catch(() => {});
  }
}

/**
 * Register a squad/team for the tournament.
 * Associates a Discord user with a team name. This can be called from a slash command or button.
 */
export async function registerSquad(interaction: ChatInputCommandInteraction, config: TournamentCheckinConfig): Promise<void> {
  if (!interaction.guild) return;
  if (!interaction.member) return;

  const member = interaction.member as GuildMember;
  const userId = member.user.id;

  // Admin bypass
  const isAdmin =
    member.permissions?.has(PermissionFlagsBits.Administrator) ||
    member.permissions?.has(PermissionFlagsBits.ManageGuild) ||
    member.id === member.guild.ownerId;

  // Find existing team role
  const teamRole = member.roles?.cache?.find(
    (r) => r.name.toLowerCase().startsWith(config.teamRolePrefix?.toLowerCase() || 'team ')
  );

  if (!isAdmin && !teamRole) {
    await interaction.reply({
      content: '❌ You must have a team role (e.g. `team ` prefix) or be an administrator to register a squad.',
      ephemeral: true,
    });
    return;
  }

  // Determine team name from role or let admin specify
  let teamName: string;
  if (teamRole) {
    teamName = teamRole.name.replace(new RegExp(`^${config.teamRolePrefix || 'team '}`, 'i'), '').trim();
  } else {
    // Admin can provide a custom name via the command
    const customName = interaction.options.getString('team_name');
    if (customName) {
      teamName = customName.trim();
    } else {
      await interaction.reply({
        content: '❌ Could not determine team name. Please ensure you have a team role configured, or provide a team name as an option.',
        ephemeral: true,
      });
      return;
    }
  }

  // Register in DB
  await ensureTable(config.guildId);
  await db.query(
    `INSERT INTO tournament_checkins (guild_id, user_id, user_tag, team_name) VALUES ($1, $2, $3, $4)
     ON CONFLICT (guild_id, user_id) DO UPDATE SET team_name = EXCLUDED.team_name, user_tag = EXCLUDED.user_tag`,
    [config.guildId, userId, member.user.tag, teamName]
  );

  // Also assign the registered role if configured
  if (config.registeredRoleId) {
    try {
      const role = member.guild.roles.cache.get(config.registeredRoleId);
      if (role && !member.roles.cache.has(role.id)) {
        await member.roles.add(role, `Squad registration: ${teamName}`).catch(() => {});
      }
    } catch (err: any) {
      logger.error({ err: err.message }, `[TOURNAMENT] Failed to assign registered role`);
    }
  }

  // Add to in-memory cache
  checkedInSquads.set(teamName.toLowerCase(), {
    leaderId: userId,
    leaderTag: member.user.tag,
    time: new Date(),
  });

  await interaction.reply({
    content: `✅ **Squad Registered!** **${teamName}** is now registered under <@${userId}>. Use /nexus-check-in to mark READY for matches.`,
  });
}

/**
 * Unregister a squad (remove from DB and memory).
 */
export async function unregisterSquad(interaction: ChatInputCommandInteraction, config: TournamentCheckinConfig): Promise<void> {
  if (!interaction.guild) return;
  if (!interaction.member) return;

  const member = interaction.member as GuildMember;
  const userId = member.user.id;

  // Admin bypass
  const isAdmin =
    member.permissions?.has(PermissionFlagsBits.Administrator) ||
    member.permissions?.has(PermissionFlagsBits.ManageGuild) ||
    member.id === member.guild.ownerId;

  // Find team role
  const teamRole = member.roles?.cache?.find(
    (r) => r.name.toLowerCase().startsWith(config.teamRolePrefix?.toLowerCase() || 'team ')
  );

  if (!isAdmin && !teamRole) {
    await interaction.reply({
      content: '❌ You must have a team role (e.g. `team ` prefix) or be an administrator to unregister a squad.',
      ephemeral: true,
    });
    return;
  }

  // Determine team name
  let teamName: string;
  if (teamRole) {
    teamName = teamRole.name.replace(new RegExp(`^${config.teamRolePrefix || 'team '}`, 'i'), '').trim();
  } else {
    // Admin can specify via options
    const customName = interaction.options.getString('team_name');
    if (customName) {
      teamName = customName.trim();
    } else {
      await interaction.reply({
        content: '❌ Could not determine team name. Please have the team member use the register command, or provide a team name.',
        ephemeral: true,
      });
      return;
    }
  }

  // Remove from DB
  await db.query(
    `DELETE FROM tournament_checkins WHERE guild_id = $1 AND user_id = $2 AND team_name = $3`,
    [config.guildId, userId, teamName]
  );

  // Remove from in-memory cache
  checkedInSquads.delete(teamName.toLowerCase());

  // Remove registered role if applicable
  if (config.registeredRoleId) {
    try {
      const role = member.guild.roles.cache.get(config.registeredRoleId);
      if (role && member.roles.cache.has(role.id)) {
        await member.roles.remove(role, 'Squad unregistration').catch(() => {});
      }
    } catch (err: any) {
      logger.error({ err: err.message }, `[TOURNAMENT] Failed to remove registered role`);
    }
  }

  await interaction.reply({
    content: `✅ **Squad Unregistered!** **${teamName}** has been removed from the tournament roster.`,
  });
}

/**
 * List all registered squads for a guild.
 */
export async function listRegisteredSquads(interaction: ChatInputCommandInteraction, config: TournamentCheckinConfig): Promise<void> {
  if (!interaction.guild) return;

  // Query DB for all checkins
  const { rows } = await db.query(
    `SELECT user_id, user_tag, team_name, checked_in_at FROM tournament_checkins WHERE guild_id = $1 ORDER BY team_name`,
    [config.guildId]
  );

  if (!rows || rows.length === 0) {
    await interaction.reply({
      content: '📋 No squads are currently registered for this tournament.',
      ephemeral: true,
    });
    return;
  }

  // Build embed listing all squads
  const fields = rows.map((r: any, i: number) => ({
    name: `#${i + 1}`,
    value: `<@${r.user_id}> — **${r.team_name}**${r.checked_in_at ? `\nChecked in <t:${Math.floor(r.checked_in_at.getTime() / 1000)}:T>` : ''}`,
    inline: false,
  }));

  const totalPages = 1;
  const embed = new EmbedBuilder()
    .setColor('#e67e22')
    .setTitle(`📋 ${interaction.guild.name} Tournament Roster`)
    .setDescription(`**${rows.length} squads registered**`)
    .addFields(fields)
    .setFooter({ text: `Use /nexus-squads page:N for pagination (if many squads)` });

  await interaction.reply({ embeds: [embed] });
}

// Export a default config object for the legacy guild so existing code keeps working
export const defaultConfig: TournamentCheckinConfig = {
  guildId: '1558245529417293884',
  checkinChannelId: '1571085804053205113',
  adminRoleId: '1571071414448955564',
  registeredRoleId: '1566440573513244682',
  teamRolePrefix: 'team ',
};