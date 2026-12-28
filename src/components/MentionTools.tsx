import React, { useMemo } from 'react';
import {
  isExecutiveLeader,
  makeProdiMentionSlug,
  roleLabel,
  STUDY_PROGRAMS,
} from '../lib/constants';
import {
  canUseAudienceMentions,
  isAudienceMentionToken,
  makeMentionToken,
} from '../lib/notifications';
import { UserProfile } from '../types';

export interface MentionSuggestion {
  key: string;
  insert: string;
  label: string;
  hint: string;
  isBroadcast?: boolean;
}

export const MIN_MENTION_QUERY_LENGTH = 2;

export function buildMentionSuggestions(params: {
  query: string;
  currentUser: UserProfile;
  users: UserProfile[];
  allowAllTag?: boolean;
  allTagHint?: string;
}): MentionSuggestion[] {
  const { query, currentUser, users, allowAllTag, allTagHint } = params;
  const q = query.trim().toLowerCase().replace(/[._-]/g, '');
  if (q.length < MIN_MENTION_QUERY_LENGTH) return [];
  const list: MentionSuggestion[] = [];

  if (allowAllTag) {
    list.push({
      key: '__all',
      insert: 'semua',
      label: '@semua',
      hint: allTagHint || 'Beritahu semua anggota',
      isBroadcast: true,
    });
  }

  if (isExecutiveLeader(currentUser)) {
    list.push({
      key: '__usy',
      insert: 'usy',
      label: '@usy',
      hint: 'Seluruh civitas akademika USY',
      isBroadcast: true,
    });
    list.push({
      key: '__sejawat',
      insert: 'sejawat',
      label: '@sejawat',
      hint: 'Semua dosen & tendik USY',
      isBroadcast: true,
    });
  }

  if (canUseAudienceMentions(currentUser)) {
    list.push(
      {
        key: '__role_mahasiswa',
        insert: 'mahasiswa',
        label: '@mahasiswa',
        hint: 'Semua mahasiswa terverifikasi',
        isBroadcast: true,
      },
      {
        key: '__role_dosen',
        insert: 'dosen',
        label: '@dosen',
        hint: 'Semua dosen terverifikasi',
        isBroadcast: true,
      },
      {
        key: '__role_tendik',
        insert: 'tendik',
        label: '@tendik',
        hint: 'Semua tendik terverifikasi',
        isBroadcast: true,
      }
    );

    const typedYear = q.match(/(20\d{2})$/)?.[1] || '';
    const currentYear = new Date().getFullYear();

    for (const sp of STUDY_PROGRAMS) {
      const slug = makeProdiMentionSlug(sp);
      if (!slug) continue;
      list.push({
        key: `__prodi_${slug}`,
        insert: slug,
        label: `@${slug}`,
        hint: `${sp} (dosen & mhs)`,
        isBroadcast: true,
      });
      if (typedYear && q.startsWith(slug.slice(0, Math.min(slug.length, 6)))) {
        list.push({
          key: `__prodi_${slug}_${typedYear}`,
          insert: `${slug}${typedYear}`,
          label: `@${slug}${typedYear}`,
          hint: `${sp} angkatan ${typedYear}`,
          isBroadcast: true,
        });
      } else if (slug.includes(q) || sp.toLowerCase().replace(/\s+/g, '').includes(q)) {
        list.push({
          key: `__prodi_${slug}_${currentYear}`,
          insert: `${slug}${currentYear}`,
          label: `@${slug}${currentYear}`,
          hint: `${sp} angkatan ${currentYear}`,
          isBroadcast: true,
        });
      }
    }
  }

  for (const u of users) {
    if (u.uid === currentUser.uid || u.verificationStatus !== 'verified' || u.claimStatus === 'unclaimed') continue;
    const token = makeMentionToken(u.displayName);
    if (!token) continue;
    list.push({
      key: u.uid,
      insert: token,
      label: u.displayName,
      hint: roleLabel(u.role),
    });
  }

  const filtered = list.filter((item) => {
    const labelClean = item.label.toLowerCase().replace(/[._-]/g, '');
    const insertClean = item.insert.toLowerCase();
    const hintClean = item.hint.toLowerCase();
    if (item.isBroadcast) {
      const extraMatch =
        (item.key === '__usy' && 'civitasakademikausy'.includes(q)) ||
        (item.key === '__all' && 'all'.includes(q));
      return labelClean.includes(q) || insertClean.includes(q) || hintClean.includes(q) || extraMatch;
    }
    return labelClean.includes(q) || insertClean.includes(q);
  });

  return filtered.slice(0, 8);
}

export function getActiveMentionQuery(text: string): { start: number; query: string } | null {
  const match = text.match(/(?:^|\s)@([a-zA-Z0-9._-]{0,36})$/);
  if (!match) return null;
  const query = match[1] || '';
  const atIndex = text.lastIndexOf('@');
  if (atIndex < 0) return null;
  return { start: atIndex, query };
}

export function applyMentionInsert(text: string, insertToken: string): string {
  const active = getActiveMentionQuery(text);
  if (!active) return `${text}@${insertToken} `;
  return `${text.slice(0, active.start)}@${insertToken} `;
}

interface MentionPopoverProps {
  text: string;
  currentUser: UserProfile;
  users: UserProfile[];
  allowAllTag?: boolean;
  allTagHint?: string;
  onSelect: (nextText: string) => void;
  position?: 'above' | 'below';
  minChars?: number;
}

export function MentionPopover({
  text,
  currentUser,
  users,
  allowAllTag,
  allTagHint,
  onSelect,
  position = 'below',
  minChars = MIN_MENTION_QUERY_LENGTH,
}: MentionPopoverProps) {
  const active = getActiveMentionQuery(text);
  const query = active?.query ?? '';
  const meetsMinLength = Boolean(active && query.trim().length >= minChars);

  const suggestions = useMemo(() => {
    if (!meetsMinLength) return [];
    return buildMentionSuggestions({
      query,
      currentUser,
      users,
      allowAllTag,
      allTagHint,
    });
  }, [meetsMinLength, query, currentUser, users, allowAllTag, allTagHint]);

  if (!meetsMinLength || suggestions.length === 0) return null;

  return (
    <div
      className={`absolute left-0 right-0 z-40 rounded-xl border border-[#DCE0EC] dark:border-[#2E344A] bg-white dark:bg-[#171B29] shadow-lg shadow-[#111322]/12 dark:shadow-black/50 p-1 max-h-60 overflow-y-auto ${
        position === 'above' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
      }`}
    >
      {suggestions.map((item) => (
        <button
          key={item.key}
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onSelect(applyMentionInsert(text, item.insert));
          }}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left hover:bg-[#F2F3F9] dark:hover:bg-[#23283B] cursor-pointer"
        >
          <span
            className={`text-xs font-bold truncate ${
              item.isBroadcast
                ? 'text-pdti-gradient'
                : 'text-[#111322] dark:text-[#F1F3FA]'
            }`}
          >
            {item.label}
          </span>
          <span className="text-[11px] text-[#69708A] dark:text-[#8F96B2] shrink-0 truncate max-w-[180px]">
            {item.hint}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * Renders text safely with highlighted @mentions, clickable #hashtags, and external https:// URLs.
 */
export function RichTextWithMentionsAndLinks({
  text,
  users,
  onOpenProfile,
  onHashtagClick,
  inverse = false,
}: {
  text: string;
  users?: UserProfile[];
  onOpenProfile?: (uid: string, fallbackName?: string) => void;
  onHashtagClick?: (tag: string) => void;
  inverse?: boolean;
}) {
  const tokens = useMemo(() => {
    const regex = /(https?:\/\/[^\s<>()]+|@[a-zA-Z0-9._-]{2,40}|#[a-zA-Z0-9_]{2,40})/g;
    const parts: Array<{ type: 'text' | 'url' | 'mention' | 'hashtag'; value: string }> = [];
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (match.index > last) {
        parts.push({ type: 'text', value: text.slice(last, match.index) });
      }
      const val = match[0];
      if (val.startsWith('http://') || val.startsWith('https://')) {
        parts.push({ type: 'url', value: val });
      } else if (val.startsWith('#')) {
        parts.push({ type: 'hashtag', value: val });
      } else {
        parts.push({ type: 'mention', value: val });
      }
      last = regex.lastIndex;
    }
    if (last < text.length) {
      parts.push({ type: 'text', value: text.slice(last) });
    }
    return parts;
  }, [text]);

  return (
    <>
      {tokens.map((tok, idx) => {
        if (tok.type === 'url') {
          return (
            <a
              key={idx}
              href={tok.value}
              target="_blank"
              rel="noopener noreferrer"
              className={`underline underline-offset-2 break-all ${
                inverse
                  ? 'text-white decoration-white/70 hover:decoration-white'
                  : 'text-[#3E4095] dark:text-[#A8ADF7] hover:text-[#C62C90] dark:hover:text-[#F095CE]'
              }`}
            >
              {tok.value}
            </a>
          );
        }
        if (tok.type === 'hashtag') {
          const cleanTag = tok.value.slice(1).toLowerCase();
          if (onHashtagClick && !inverse) {
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onHashtagClick(cleanTag)}
                className="font-semibold text-[#3E4095] dark:text-[#9FA5FF] hover:text-[#C62C90] dark:hover:text-[#F095CE] transition-colors cursor-pointer"
              >
                {tok.value}
              </button>
            );
          }
          return (
            <span
              key={idx}
              className={`font-semibold ${
                inverse ? 'text-white/95' : 'text-[#3E4095] dark:text-[#9FA5FF]'
              }`}
            >
              {tok.value}
            </span>
          );
        }
        if (tok.type === 'mention') {
          const cleanTok = tok.value.slice(1).toLowerCase().replace(/[._-]/g, '');
          const isBroadcast = isAudienceMentionToken(cleanTok);
          const matchedUser =
            !isBroadcast && users
              ? users.find((u) => {
                  const full = makeMentionToken(u.displayName);
                  const first =
                    (u.displayName.split(',')[0] || '').trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, '') || '';
                  return full === cleanTok || (first.length >= 3 && first === cleanTok);
                })
              : undefined;

          if (matchedUser && onOpenProfile && !inverse) {
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onOpenProfile(matchedUser.uid, matchedUser.displayName)}
                className="font-semibold text-[#673A94] dark:text-[#CFA6F7] hover:text-[#C62C90] dark:hover:text-[#F095CE] transition-colors cursor-pointer"
              >
                {tok.value}
              </button>
            );
          }

          return (
            <span
              key={idx}
              className={`font-semibold ${
                inverse
                  ? 'text-white/95 underline decoration-white/40'
                  : isBroadcast
                  ? 'text-[#C62C90] dark:text-[#F095CE]'
                  : 'text-[#673A94] dark:text-[#CFA6F7]'
              }`}
            >
              {tok.value}
            </span>
          );
        }
        return <React.Fragment key={idx}>{tok.value}</React.Fragment>;
      })}
    </>
  );
}

