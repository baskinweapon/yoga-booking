/**
 * Анонс нового занятия в топик анонсов (опция «Announce in the group» в форме Teacher Studio).
 * Группа смешанная — пост на английском; языки занятия — компактным тегом «🗣 EN/RU».
 */
import { bookButton, postText } from '../bot/group.js';
import { classBlock, escapeHtml, loadClassInfo } from '../bot/notify.js';
import { config } from '../config.js';
import { notFound } from '../lib/errors.js';

export function newClassPostHtml(classId: number, spots: number): string {
  const info = loadClassInfo(classId);
  if (!info) throw notFound('Class not found');
  return (
    `✨ <b>New class on the schedule</b>\n\n${classBlock(info, 'en', { compactLangs: true })}\n` +
    `🌿 ${spots} ${spots === 1 ? 'spot' : 'spots'} available\n\n` +
    `<i>${escapeHtml(config.STUDIO_NAME)}</i> · save your mat in two taps 👇`
  );
}

export async function announceNewClass(classId: number, spots: number): Promise<number> {
  return postText('announcements', newClassPostHtml(classId, spots), bookButton('Book This Class ✨', `class_${classId}`));
}
