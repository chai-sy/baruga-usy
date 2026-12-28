import React, { useMemo, useState } from 'react';
import {
  AtSign,
  Bell,
  BellOff,
  CalendarClock,
  CheckCheck,
  Clock3,
  Heart,
  Megaphone,
  MessageCircle,
  MessageSquareText,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import {
  ClassReminderMode,
  ClassReminderPreference,
  NotificationItem,
  NotificationType,
  UserProfile,
} from '../types';
import { formatRelativeTime, NOTIFICATION_LIFETIME_DAYS } from '../lib/constants';
import { SelectDropdown } from './ui/SelectDropdown';

interface NotificationsViewProps {
  currentUser: UserProfile;
  notifications: NotificationItem[];
  loading: boolean;
  reminderPref: ClassReminderPreference;
  onUpdateReminder: (pref: ClassReminderPreference) => void;
  onMarkRead: (notif: NotificationItem) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onDeleteNotif: (notifId: string) => Promise<void>;
  onOpenTarget: (notif: NotificationItem) => void;
}

const REMINDER_MODE_OPTIONS: { value: ClassReminderMode; label: string }[] = [
  { value: 'off', label: 'Nonaktif' },
  { value: '24h', label: '1 hari sebelumnya (24 jam)' },
  { value: '6h', label: '6 jam sebelumnya' },
  { value: '1h', label: '1 jam sebelumnya' },
  { value: '30m', label: '30 menit sebelumnya' },
  { value: 'custom_time', label: 'Waktu spesifik sehari sebelumnya' },
];

function iconForNotification(type: NotificationType) {
  switch (type) {
    case 'mention':
      return { Icon: AtSign, tone: 'bg-[#673A94]/12 text-[#673A94] dark:text-[#D5B8FF]' };
    case 'campus_broadcast':
    case 'page_broadcast':
      return { Icon: Megaphone, tone: 'bg-[#C62C90]/12 text-[#C62C90] dark:text-[#F095CE]' };
    case 'comment':
      return { Icon: MessageSquareText, tone: 'bg-[#2E7D5E]/12 text-[#2E7D5E] dark:text-[#7CD4B0]' };
    case 'reaction':
      return { Icon: Heart, tone: 'bg-[#D9386C]/12 text-[#D9386C] dark:text-[#FF8EB2]' };
    case 'class_schedule':
      return { Icon: CalendarClock, tone: 'bg-[#1D6F91]/12 text-[#1D6F91] dark:text-[#7CCBE8]' };
    case 'system':
      return { Icon: MessageCircle, tone: 'bg-[#3E4095]/12 text-[#3E4095] dark:text-[#A8ADF7]' };
    default:
      return { Icon: Bell, tone: 'bg-[#673A94]/12 text-[#673A94] dark:text-[#D5B8FF]' };
  }
}

function labelForNotification(type: NotificationType): string {
  switch (type) {
    case 'mention':
      return 'Sebutan';
    case 'campus_broadcast':
      return 'Siaran Resmi USY';
    case 'page_broadcast':
      return 'Info Laman';
    case 'comment':
      return 'Komentar';
    case 'reaction':
      return 'Reaksi';
    case 'class_schedule':
      return 'Jadwal Kelas';
    case 'system':
      return 'Sistem';
    default:
      return 'Info';
  }
}

export function NotificationsView({
  currentUser,
  notifications,
  loading,
  reminderPref,
  onUpdateReminder,
  onMarkRead,
  onMarkAllRead,
  onDeleteNotif,
  onOpenTarget,
}: NotificationsViewProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [browserPerm, setBrowserPerm] = useState<string>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const visibleNotifications = useMemo(
    () => (filter === 'unread' ? notifications.filter((n) => !n.read) : notifications),
    [notifications, filter]
  );

  const handleRequestBrowserPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setBrowserPerm(result);
    } catch {
      // ignore permission prompt error
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="text-lg sm:text-xl font-extrabold tracking-tight flex items-center gap-2">
            <Bell className="w-5 h-5 text-[#673A94] dark:text-[#CFA6F7]" />
            Pemberitahuan
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-pdti-gradient text-white">
                {unreadCount}
              </span>
            )}
          </h1>
          <p className="text-xs text-[#585E75] dark:text-[#9AA1BA]">
            Sebutan (@tag), siaran resmi, komentar, reaksi, dan jadwal mata kuliah. Tersimpan selama {NOTIFICATION_LIFETIME_DAYS} hari.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] text-xs font-semibold text-[#3E4095] dark:text-[#B8BDF9] hover:bg-[#F0F2F7] dark:hover:bg-[#1E2233] cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Tandai semua dibaca
            </button>
          )}
        </div>
      </div>

      {/* Class Reminder Settings */}
      <section className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1D6F91]/12 text-[#1D6F91] dark:text-[#7CCBE8] flex items-center justify-center shrink-0">
              <CalendarClock className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold leading-snug">
                Ingatkan saya untuk kelas mendatang
              </h2>
              <p className="text-xs text-[#585E75] dark:text-[#9AA1BA] leading-relaxed">
                {currentUser.role === 'mahasiswa'
                  ? 'Mengikuti jadwal mata kuliah Anda dan jadwal yang diterbitkan dosen sesuai prodi, angkatan, serta kelas.'
                  : 'Pengingat otomatis untuk jadwal kelas yang Anda tambahkan pada tab Akademik.'}
              </p>
            </div>
          </div>

          {browserPerm === 'default' && (
            <button
              type="button"
              onClick={handleRequestBrowserPermission}
              className="px-3 py-1.5 rounded-xl bg-[#1D6F91]/12 text-[#1D6F91] dark:text-[#7CCBE8] text-xs font-semibold hover:bg-[#1D6F91]/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Aktifkan Notifikasi Browser
            </button>
          )}
          {browserPerm === 'granted' && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#2E7D5E] dark:text-[#7CD4B0] shrink-0">
              <Bell className="w-3.5 h-3.5" />
              Notifikasi browser aktif
            </span>
          )}
          {browserPerm === 'denied' && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#69708A] dark:text-[#8F96B2] shrink-0">
              <BellOff className="w-3.5 h-3.5" />
              Izin notifikasi browser diblokir
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-[#454B63] dark:text-[#C7CCE0]">
              Waktu Pengingat
            </label>
            <SelectDropdown
              value={reminderPref.mode}
              onChange={(value) =>
                onUpdateReminder({
                  ...reminderPref,
                  mode: value as ClassReminderMode,
                })
              }
              size="sm"
              ariaLabel="Waktu Pengingat Kelas"
              buttonClassName="bg-[#FAFBFD] dark:bg-[#0F121D]"
              options={REMINDER_MODE_OPTIONS}
            />
          </div>

          {reminderPref.mode === 'custom_time' && (
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-[#454B63] dark:text-[#C7CCE0]">
                Jam Pengingat (Sehari Sebelumnya)
              </label>
              <div className="relative">
                <Clock3 className="w-3.5 h-3.5 text-[#69708A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="time"
                  value={reminderPref.specificTime || '19:00'}
                  onChange={(e) =>
                    onUpdateReminder({
                      ...reminderPref,
                      specificTime: e.target.value || '19:00',
                    })
                  }
                  className="w-full pl-9 pr-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE0EC] dark:border-[#2C3247] bg-[#FAFBFD] dark:bg-[#0F121D] focus:outline-none focus:ring-2 focus:ring-[#673A94]/40"
                />
              </div>
            </div>
          )}
        </div>

        <p className="text-[11px] text-[#69708A] dark:text-[#8F96B2]">
          {reminderPref.mode === 'off'
            ? 'Pengingat kelas sedang dimatikan.'
            : reminderPref.mode === 'custom_time'
            ? `Akan mengingatkan pukul ${reminderPref.specificTime || '19:00'} sehari sebelum kelas dimulai.`
            : `Akan mengingatkan ${REMINDER_MODE_OPTIONS.find((o) => o.value === reminderPref.mode)?.label.toLowerCase()} saat aplikasi terbuka atau izin browser aktif.`}
        </p>
      </section>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {([
          ['all', `Semua (${notifications.length})`],
          ['unread', `Belum Dibaca (${unreadCount})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              filter === key
                ? 'bg-[#3E4095] dark:bg-[#673A94] text-white'
                : 'bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] text-[#4F556D] dark:text-[#AEB4CC] hover:border-[#673A94]/40'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Notification List */}
      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-20 rounded-2xl bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] animate-pulse"
            />
          ))}
        </div>
      ) : visibleNotifications.length === 0 ? (
        <div className="bg-white dark:bg-[#151824] border border-[#E4E7F0] dark:border-[#262B3D] rounded-2xl p-8 text-center space-y-2">
          <Bell className="w-7 h-7 mx-auto text-[#9AA1BA]" />
          <div className="text-sm font-bold">
            {filter === 'unread' ? 'Tidak ada pemberitahuan baru' : 'Belum ada pemberitahuan'}
          </div>
          <p className="text-xs text-[#585E75] dark:text-[#9AA1BA] max-w-sm mx-auto leading-relaxed">
            Saat seseorang menyebut nama Anda dengan @, mengirim siaran resmi, berkomentar, atau menerbitkan jadwal mata kuliah, pemberitahuan akan muncul di sini.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {visibleNotifications.map((notif) => {
            const { Icon, tone } = iconForNotification(notif.type);
            return (
              <article
                key={notif.id}
                className={`group rounded-2xl border p-3.5 sm:p-4 transition-colors flex items-start gap-3 ${
                  notif.read
                    ? 'bg-white dark:bg-[#151824] border-[#E4E7F0] dark:border-[#262B3D]'
                    : 'bg-[#673A94]/[0.05] dark:bg-[#673A94]/[0.16] border-[#673A94]/25'
                }`}
              >
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${tone}`}>
                  <Icon className="w-4 h-4" />
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    if (!notif.read) {
                      await onMarkRead(notif);
                    }
                    onOpenTarget(notif);
                  }}
                  className="flex-1 min-w-0 text-left space-y-1 cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                    <span className="font-bold text-[#4B2770] dark:text-[#DEC5FB]">
                      {labelForNotification(notif.type)}
                    </span>
                    <span className="text-[#69708A] dark:text-[#8F96B2]">
                      &middot; {formatRelativeTime(notif.createdAt)}
                    </span>
                    {!notif.read && (
                      <span className="w-2 h-2 rounded-full bg-[#C62C90] shrink-0" aria-label="Belum dibaca" />
                    )}
                  </div>
                  <div className="text-sm font-bold text-[#111322] dark:text-[#F1F3FA] leading-snug">
                    {notif.title}
                  </div>
                  {notif.body && (
                    <p className="text-xs text-[#4F556D] dark:text-[#AEB4CC] leading-relaxed line-clamp-2">
                      {notif.body}
                    </p>
                  )}
                  <div className="inline-flex items-center gap-1 text-[11px] text-[#69708A] dark:text-[#8F96B2]">
                    <UserIcon className="w-3 h-3" />
                    <span>{notif.senderName}</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onDeleteNotif(notif.id)}
                  title="Hapus pemberitahuan"
                  aria-label="Hapus pemberitahuan"
                  className="p-1.5 rounded-lg text-[#69708A] hover:text-[#C02652] hover:bg-[#C02652]/10 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
