import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, GraduationCap, Lock } from 'lucide-react';
import { ClosedGroupInfo } from '../types';

interface ClosedGroupsCardProps {
  kelasGroups: ClosedGroupInfo[];
  mkGroups: ClosedGroupInfo[];
  isAdmin: boolean;
  compact?: boolean;
  onOpenGroup: (group: ClosedGroupInfo) => void;
}

export function ClosedGroupsCard({
  kelasGroups,
  mkGroups,
  isAdmin,
  compact = false,
  onOpenGroup,
}: ClosedGroupsCardProps) {
  const [expanded, setExpanded] = useState(!compact);
  const total = kelasGroups.length + mkGroups.length;
  if (total === 0) return null;

  const visibleKelas = isAdmin && !expanded ? kelasGroups.slice(0, 3) : kelasGroups;
  const visibleMk = isAdmin && !expanded ? mkGroups.slice(0, 3) : mkGroups;

  return (
    <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-3.5 sm:p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Lock className="w-3.5 h-3.5 text-[#673A94] dark:text-[#CFA6F7] shrink-0" />
          <span className="text-xs font-bold text-[#454B63] dark:text-[#C7CCE0] truncate">
            {isAdmin ? 'Grup Kelas & MK (Admin)' : 'Kelas & Mata Kuliah'}
          </span>
        </div>
        {(compact || isAdmin) && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#3E4095] dark:text-[#A8ADF7] cursor-pointer shrink-0"
          >
            <span>{expanded ? 'Ringkas' : `Semua (${total})`}</span>
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        )}
      </div>

      {compact && !expanded ? (
        <div className="flex gap-2 overflow-x-auto pb-0.5 -mx-0.5 px-0.5">
          {[...kelasGroups, ...mkGroups].slice(0, 6).map((g) => (
            <button
              key={`${g.kind}:${g.id}`}
              type="button"
              onClick={() => onOpenGroup(g)}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F6F7FA] dark:bg-[#0F121D] border border-[#E4E7F0] dark:border-[#262B3D] hover:border-[#673A94]/40 text-left shrink-0 cursor-pointer"
            >
              {g.kind === 'kelas' ? (
                <GraduationCap className="w-3.5 h-3.5 text-[#673A94] dark:text-[#CFA6F7] shrink-0" />
              ) : (
                <BookOpen className="w-3.5 h-3.5 text-[#3E4095] dark:text-[#A8ADF7] shrink-0" />
              )}
              <span className="text-xs font-semibold truncate max-w-[160px] text-[#111322] dark:text-[#F1F3FA]">
                {g.title}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
          {visibleKelas.map((g) => (
            <button
              key={`kelas:${g.id}`}
              type="button"
              onClick={() => onOpenGroup(g)}
              className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-[#F6F7FA] dark:hover:bg-[#1B1F2E] text-left transition-colors cursor-pointer"
            >
              <div className="w-8 h-8 rounded-lg bg-[#673A94]/12 dark:bg-[#673A94]/28 text-[#673A94] dark:text-[#CFA6F7] flex items-center justify-center shrink-0">
                <GraduationCap className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold truncate text-[#111322] dark:text-[#F1F3FA]">
                  {g.title}
                </div>
                <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                  {g.subtitle} · Grup tertutup
                </div>
              </div>
            </button>
          ))}

          {visibleMk.map((g) => (
            <button
              key={`mk:${g.id}`}
              type="button"
              onClick={() => onOpenGroup(g)}
              className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-[#F6F7FA] dark:hover:bg-[#1B1F2E] text-left transition-colors cursor-pointer"
            >
              <div className="w-8 h-8 rounded-lg bg-[#3E4095]/12 dark:bg-[#3E4095]/28 text-[#3E4095] dark:text-[#A8ADF7] flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold truncate text-[#111322] dark:text-[#F1F3FA]">
                  {g.title}
                </div>
                <div className="text-[11px] text-[#69708A] dark:text-[#8F96B2] truncate">
                  {g.subtitle}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
