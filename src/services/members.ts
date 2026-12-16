import type { InvitableRole, Role } from '@shared/permissions';
import { request } from './api';

/** The people who can sign in. Only an admin can read or change this list. */
export interface Member {
  username: string;
  name: string;
  role: Role;
  /** Telegram chats connected to this account; 0 means they have not opened the invitation yet. */
  chats: number;
  language: 'km' | 'en';
}

/** A one-time link that opens the bot and connects whoever taps it to that account. */
export interface Invite {
  url: string;
  bot: string;
}

export interface MembersDoc {
  members: Member[];
  /** False when the Telegram bot is not set up (an invitation needs it). */
  telegram: boolean;
  added?: string;
  invite?: Invite;
}

type MemberInput = { name: string; role: InvitableRole; language?: 'km' | 'en' };

const one = (username: string) => `/members/${encodeURIComponent(username)}`;

export const fetchMembers = () => request<MembersDoc>('GET', '/members');
export const addMember = (m: MemberInput) => request<MembersDoc>('POST', '/members', m);
export const updateMember = (username: string, patch: Partial<MemberInput>) => request<MembersDoc>('PUT', one(username), patch);
export const inviteMember = (username: string) => request<MembersDoc>('POST', `${one(username)}/invite`);
export const removeMember = (username: string) => request<MembersDoc>('DELETE', one(username));
