import { Message } from 'discord.js';
import { db } from '../core/database';
import { isExempt } from './whitelist';
import { logSecurityEvent } from './logger';
import { broadcastLiveNotification } from '../services/liveNotifications';
import { logger } from '../core/logger';

interface JoinTracker {
  timestamps: number[];
  memberIds: string[];
}

/**
 * Persistent per-guild raid configuration fetched from DB.
 */
interface RaidConfig {
  enabled: boolean;
  threshold_joins: number;
  window_seconds: number;
  action: 'KICK' | 'BAN' | 'LOCKDOWN';
  verification_required: boolean;
  emergency_protection: boolean;
}

const raidTracker = new Map<string, JoinTracker>();

/**
 * Fetch raid config for a guild, with DB fallback defaults.
 */
async function getRaidConfig(guildId: string): Promise<RaidConfig> {
  const res = await db.query(
    `SELECT anti_raid_enabled, raid_threshold_joins, raid_window_seconds, raid_action,
            verification_required, emergency_protection
     FROM guild_security_config WHERE guild_id = $1`,
    [guildId]
  ).catch(() => ({ rows: [] }));

  const row = res.rows[0] || {};
  return {
    enabled: row.anti_raid_enabled !== false,
    threshold_joins: row.raid_threshold_joins ?? 5,
    window_seconds: row.raid_window_seconds ?? 10,
    action: (row.raid_action || 'LOCKDOWN').toUpperCase() as any,
    verification_required: row.verification_required ?? false,
    emergency_protection: row.emergency_protection ?? false,
  };
}

export async function processAntiRaid(member: import('discord.js').GuildMember): Promise<boolean> {
  const guild = member.guild;
  const now = Date.now();

  try {
    const cfg = await getRaidConfig(guild.id);
    if (!cfg.enabled) return false;

    // --- Exemption Checks ---
    // Server owner, bots, and whitelisted entities are never auto-punished
    if (member.user.id === guild.ownerId) return false;
    if (member.user.bot) return false;

    const exempt = await isExempt(member, 'RAID').catch(() => false);
    if (exempt) return false;

    // --- Emergency Protection ---
    if (cfg.emergency_protection) {
      return false;
    }

    // --- Track joins in memory (sliding window) ---
    let tracker = raidTracker.get(guild.id);
    if (!tracker) {
      tracker = { timestamps: [], memberIds: [] };
      raidTracker.set(guild.id, tracker);
    }

    // Clean old joins outside the window
    const validIndices = tracker.timestamps
      .map((t, idx) => (now - t < cfg.window_seconds * 1000 ? idx : -1))
      .filter((idx) => idx !== -1);

    tracker.timestamps = validIndices.map((i) => tracker!.timestamps[i]);
    tracker.memberIds = validIndices.map((i) => tracker!.memberIds[i]);

    tracker.timestamps.push(now);
    tracker.memberIds.push(member.id);

    // --- Raid Detected if join count exceeds threshold ---
    if (tracker.timestamps.length >= cfg.threshold_joins) {
      const joins = tracker.timestamps.length;
      const window = cfg.window_seconds;
      const reason = `Anti-Raid Triggered: ${joins} joins detected in ${window}s`;

      logger.warn(
        { guildId: guild.id, joins },
        reason
      );

      // Determine action based on config
      let actionTaken = false;
      const action = cfg.action;

      // Attempt to take action on the raid member if configured and member is moderatable/kickable/banable
      if (action === 'KICK' && member.kickable) {
        await member.kick(`[SRB NEXUS ANTI-RAID] Mass join raid protection`).catch((err) =>
          logger.error({ err }, 'Failed to kick member during anti-raid')
        );
        actionTaken = true;
      } else if (action === 'BAN' && member.bannable) {
        await member.ban({ reason: `[SRB NEXUS ANTI-RAID] Mass join raid protection` }).catch((err) =>
          logger.error({ err }, 'Failed to ban member during anti-raid')
        );
        actionTaken = true;
      } else if (action === 'LOCKDOWN') {
        // Lockdown: log and alert; actual permission edits would require channel references
        logger.info({ guildId: guild.id }, `Anti-raid lockdown triggered for ${guild.name}`);
        actionTaken = true;
      }

      if (!actionTaken && member.kickable) {
        // Fallback kick if configured action not applicable
        await member.kick(`[SRB NEXUS ANTI-RAID] Mass join raid protection`).catch((err) =>
          logger.error({ err }, 'Failed to kick member during anti-raid')
        );
        actionTaken = true;
      }

      // Log Security Event - use string literal union that matches Fastify's expected type
      const logAction: 'BAN' | 'TIMEOUT' | 'DIRECT_KICK' | 'LOCKDOWN' = actionTaken
        ? (cfg.action as 'BAN' | 'TIMEOUT' | 'DIRECT_KICK' | 'LOCKDOWN')
        : 'LOCKDOWN';
      await logSecurityEvent({
        guild,
        userId: member.id,
        userTag: member.user.tag,
        action: logAction,
        eventType: 'RAID',
        reason,
        details: `${joins} users joined within ${cfg.window_seconds}s. Action: ${action}`,
      });

      // Real-time Live Alert Broadcast
      await broadcastLiveNotification(guild.client, guild.id, {
        type: 'security',
        title: '🚨 ANTI-RAID DEFENSE ACTIVATED',
        description: reason,
        severity: 'critical',
        fields: [
          { name: 'Joins Detected', value: `${joins} joins`, inline: true },
          { name: 'Time Window', value: `${cfg.window_seconds}s`, inline: true },
          { name: 'Action Enforced', value: action, inline: true },
        ],
      }).catch(() => {});

      return true;
    }
  } catch (err) {
    logger.error({ err }, 'Error in anti-raid processing pipeline');
  }

  return false;
}
