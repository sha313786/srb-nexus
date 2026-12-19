import { Guild, EmbedBuilder, TextChannel } from 'discord.js';
import { db } from '../core/database';
import { logger } from '../core/logger';

interface ModAuditOptions {
  guild: Guild;
  targetId: string;
  targetTag: string;
  moderatorId: string;
  moderatorTag: string;
  action: 'KICK' | 'BAN' | 'TIMEOUT' | 'PURGE';
  reason: string;
  durationSec?: number;
  caseId?: string; // Unique case identifier for appeal tracking
}

/**
 * Generate a unique case ID in format: GUILDID-YEARMONTHDAY-SEQ
 */
function generateCaseId(guildId: string): string {
  const now = new Date();
  const dateStr = `${now.getFullYear()}${
    now.getMonth() + 1 < 10 ? '0' : ''
  }${now.getMonth() + 1}${
    now.getDate() < 10 ? '0' : ''
  }${now.getDate()}`;
  const seq = Math.floor(Math.random() * 9000) + 1000; // 4-digit seq
  return `${guildId}-${dateStr}-${seq}`;
}

export async function logModAction(opts: ModAuditOptions): Promise<void> {
  const caseId = opts.caseId || generateCaseId(opts.guild.id);

  // 1. Record to moderation_logs with case_id
  try {
    await db.query(
      `INSERT INTO moderation_logs (guild_id, target_user_id, moderator_user_id, action, reason, duration_sec, case_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        opts.guild.id,
        opts.targetId,
        opts.moderatorId,
        opts.action,
        opts.reason,
        opts.durationSec || null,
        caseId,
      ]
    );
  } catch (err) {
    logger.error({ err }, 'Failed to record moderation log in DB');
  }

  // 2. Dispatch embed to logging channel
  try {
    const { rows } = await db.query(
      `SELECT COALESCE(
        (SELECT logging_channel_id FROM guild_security_config WHERE guild_id = $1),
        (SELECT log_channel_id FROM guild_settings WHERE guild_id = $1)
       ) AS logging_channel_id`,
      [opts.guild.id]
    ).catch(() => ({ rows: [] }));

    const logChannelId = rows[0]?.logging_channel_id;
    if (!logChannelId) return;

    const channel = await opts.guild.channels.fetch(logChannelId).catch(() => null);
    if (!channel || !(channel instanceof TextChannel)) return;

    // Build duration string for display
    let durationDisplay = '';
    if (opts.durationSec) {
      const minutes = Math.floor(opts.durationSec / 60);
      const hours = Math.floor(minutes / 60);
      if (hours > 0) durationDisplay = `${hours}h ${minutes % 60}m`;
      else durationDisplay = `${minutes}m`;
    }

    const embed = new EmbedBuilder()
      .setTitle(`🛡️ [MODERATION CASE #${caseId}] ${opts.action}`)
      .setColor(0x3498db)
      .addFields(
        { name: 'Target User', value: `<@${opts.targetId}> (${opts.targetTag})`, inline: true },
        { name: 'Moderator', value: `<@${opts.moderatorId}> (${opts.moderatorTag})`, inline: true },
        { name: 'Reason', value: opts.reason, inline: false }
      )
      .setTimestamp();

    if (opts.durationSec) {
      embed.addFields({ name: 'Duration', value: durationDisplay, inline: true });
    }

    // Add appeal info footer note
    embed.setFooter({
      text: `Case ID: ${caseId} • Use /nexus-appeal <case_id> to appeal.`,
    });

    await channel.send({ embeds: [embed] });
  } catch (err) {
    logger.error({ err }, 'Failed to send moderation audit embed');
  }
}

/**
 * Look up a moderation case by case_id and return its details.
 */
export async function getModCase(caseId: string) {
  const [guildId, dateStr, seq] = caseId.split('-');
  if (!guildId || !dateStr || !seq) return null;

  const { rows } = await db.query(
    `SELECT * FROM moderation_logs WHERE case_id = $1`,
    [caseId]
  );
  return rows[0] || null;
}

/**
 * List all moderation cases for a guild, optionally filtered by action or target.
 */
export async function listModCases(guildId: string, opts: { targetId?: string; action?: string } = {}) {
  let query = `SELECT case_id, action, target_user_id, moderator_user_id, reason, duration_sec, created_at FROM moderation_logs WHERE guild_id = $1`;
  const params: any[] = [guildId];

  if (opts.targetId) {
    query += ` AND target_user_id = $2`;
    params.push(opts.targetId);
  }
  if (opts.action) {
    query += ` AND action = $3`;
    params.push(opts.action);
  }
  query += ` ORDER BY created_at DESC LIMIT 50`;

  const { rows } = await db.query(query, params);
  return rows;
}
