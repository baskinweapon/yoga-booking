/**
 * Анонс нового занятия в топик анонсов (опция «Announce in the group» в форме Teacher Studio).
 * Группа смешанная — пост на английском; языки занятия — компактным тегом «🗣 EN/RU».
 * message_id запоминаем: groupSync потом обновляет пост (места, перенос, отмена).
 */
import { bookButton, postText } from '../bot/group.js';
import { notFound } from '../lib/errors.js';
import { classPostState, rememberClassPost } from './groupSync.js';

export function newClassPostHtml(classId: number, _spots?: number): string {
  const state = classPostState(classId);
  if (!state) throw notFound('Class not found');
  return state.html;
}

export async function announceNewClass(classId: number, _spots?: number): Promise<number> {
  const messageId = await postText('announcements', newClassPostHtml(classId), bookButton('Book This Class ✨', `class_${classId}`));
  rememberClassPost(classId, messageId);
  return messageId;
}
