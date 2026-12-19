import { Message } from 'discord.js';
import { db } from '../core/database';
import { isExempt } from './whitelist';
import { logSecurityEvent } from './logger';
import { logger } from '../core/logger';

const SCAM_PATTERNS = [
  /free\s+nitro/i,
  /steam\s*gift/i,
  /crypto\s*airdrop/i,
  /claim\s*your\s*reward/i,
  /dlscord\.gg/i, // Typosquatting
  /discoord/i,
  /gift\s*card\s*generator/i,
];

/**
 * Configuration fetched per-guild from guild_security_config.
 */
interface ScamConfig {
  enabled: boolean;
  action: 'DELETE' | 'TIMEOUT' | 'KICK' | 'BAN';
  timeout_seconds: number;
}

async function getScamConfig(guildId: string): Promise<ScamConfig> {
  const res = await db.query(
    `SELECT anti_scam_enabled FROM guild_security_config WHERE guild_id = $1`,
    [guildId]
  ).catch(() => ({ rows: [] }));

  const row = res.rows[0] || {};
  const enabled = row.anti_scam_enabled ?? true;

  return {
    enabled,
    action: 'DELETE',
    timeout_seconds: 300,
  };
}

export async function processAntiScam(message: Message): Promise<boolean> {
  if (!message.guild || !message.member || message.author.bot) return false;

  // Exemptions first: server owner, bots, whitelisted entities are never auto-punished
  const exempt = await isExempt(message, 'SCAM').catch(() => false);
  if (exempt) return false;

  const cfg = await getScamConfig(message.guild.id);
  if (!cfg.enabled) return false;

  const content = message.content;
  const matchedPattern = SCAM_PATTERNS.find((pattern) => pattern.test(content));

  if (!matchedPattern) return false;

  const reason = `Scam/Phishing Pattern Matched (${matchedPattern.source})`;

  try {
    // 1. Delete the offending message (always safe)
    if (message.deletable) await message.delete();

    // 2. Apply configured countermeasure with hard safeguards
    const member = message.member;
    if (cfg.action === 'TIMEOUT' && member.moderatable) {
      await member.timeout(cfg.timeout_seconds * 1000, `[SRB NEXUS AUTO-SCAM] ${reason}`).catch(() => {});
    } else if (cfg.action === 'KICK' && member.kickable) {
      await member.kick(`[SRB NEXUS AUTO-SCAM] ${reason}`).catch(() => {});
    } else if (cfg.action === 'BAN' && member.bannable) {
      await member.ban({ reason: `[SRB NEXUS AUTO-SCAM] ${reason}` }).catch(() => {});
    }

    // 3. Log event
    const logAction = cfg.action === 'KICK' ? 'DIRECT_KICK' : cfg.action;
    await logSecurityEvent({
      guild: message.guild,
      userId: message.author.id,
      userTag: message.author.tag,
      action: logAction,
      eventType: 'SCAM',
      reason: 'Scam / Phishing Pattern Detected',
      details: `Message contained flagged phrase in <#${message.channel.id}>: \`${content.slice(0, 100)}\``,
    });

    return true;
  } catch (err) {
    logger.error({ err, userId: message.author.id }, 'Failed to execute auto-action for scam');
  }

  return false;
}
