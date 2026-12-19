import { GuildMember, Message } from 'discord.js';
import { db } from '../core/database';

export async function isExempt(target: Message | GuildMember, scope: 'SPAM' | 'SCAM' | 'RAID' | 'ALL'): Promise<boolean> {
  const isMember = target instanceof GuildMember;
  const user = isMember ? target.user : target.author;
  const guild = target.guild;
  const member = isMember ? target : target.member;

  // Always exempt bot owner/management or self
  if (user.id === target.client.user?.id) return true;
  if (!isMember && target.webhookId) return true;

  if (!guild) return false;

  // Query exemptions from Supabase
  const roleIds = member?.roles.cache.map((r) => r.id) || [];

  const query = `
    SELECT entity_type, entity_id 
    FROM guild_exemptions 
    WHERE guild_id = $1 
      AND (exemption_scope = 'ALL' OR exemption_scope = $2)
  `;

  const { rows } = await db.query(query, [guild.id, scope]);

  for (const exemption of rows) {
    if (exemption.entity_type === 'USER' && exemption.entity_id === user.id) return true;
    if (!isMember && exemption.entity_type === 'CHANNEL' && exemption.entity_id === target.channel.id) return true;
    if (exemption.entity_type === 'ROLE' && roleIds.includes(exemption.entity_id)) return true;
    if (exemption.entity_type === 'BOT' && user.bot && exemption.entity_id === user.id) return true;
  }

  return false;
}