'use client';

import { useEffect, useId, useState } from 'react';
import NextLink from 'next/link';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';

// Kırmızı alev (emoji değil)
export function StreakFlame({ className = 'h-6 w-6', dim = false }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 24 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`flame-outer-${id}`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor={dim ? '#6b7280' : '#b91c1c'} />
          <stop offset="55%" stopColor={dim ? '#9ca3af' : '#ef4444'} />
          <stop offset="100%" stopColor={dim ? '#d1d5db' : '#fb923c'} />
        </linearGradient>
        <linearGradient id={`flame-inner-${id}`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor={dim ? '#e5e7eb' : '#fde047'} />
          <stop offset="100%" stopColor={dim ? '#f3f4f6' : '#fb923c'} />
        </linearGradient>
      </defs>
      <path
        d="M12 1.5c1.2 4.3 4.6 6.6 6.9 10.2 2.6 4 2.6 9.3-.6 12.9A9.4 9.4 0 0 1 12 31a9.4 9.4 0 0 1-6.3-2.4c-3.6-3.3-4.2-8.7-1.6-12.9.8 2 2 3.4 3.7 4.1-.4-5.7 1.4-11.6 4.2-18.3Z"
        fill={`url(#flame-outer-${id})`}
      />
      <path
        d="M12.4 14.5c.8 2.6 3 4 3.8 6.6.9 3-.9 6.4-4.2 6.4s-5.2-2.9-4.4-5.8c.4 1 1 1.7 1.9 2-.2-3.3 1.2-6.2 2.9-9.2Z"
        fill={`url(#flame-inner-${id})`}
      />
    </svg>
  );
}

// Profilde herkesin gördüğü seri rozeti
export function ProfileStreakBadge({ userId, className = '' }) {
  const [streak, setStreak] = useState(null);

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    supabase.rpc('get_pano_streak', { p_user_id: userId }).then(({ data, error }) => {
      if (!cancelled && !error) setStreak(Number(data || 0));
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!streak) return null;

  return (
    <span
      title={`${streak} günlük pano serisi`}
      className={`inline-flex items-center gap-1.5 rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1 text-xs font-black text-red-600 dark:text-red-400 ${className}`}
    >
      <StreakFlame className="h-4 w-4" />
      {streak} günlük seri
    </span>
  );
}

const MILESTONES = [
  { day: 20, amount: 50 },
  { day: 50, amount: 100 },
  { day: 100, amount: 300 },
  { day: 200, amount: 700 },
];

// Ana sayfa: giriş yapan kişinin kendi serisi ve alınmayı bekleyen ödüller
export function PanoStreakCard({ user }) {
  const [status, setStatus] = useState(null);
  const [claiming, setClaiming] = useState(null);

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    supabase.rpc('get_my_pano_streak').then(({ data, error }) => {
      if (!cancelled && !error) setStatus(data);
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (!user || !status) return null;

  const streak = Number(status.streak || 0);
  const pending = Array.isArray(status.pending) ? status.pending : [];
  const nextMilestone = status.next_milestone;
  const progress = nextMilestone ? Math.min(100, Math.round((streak / nextMilestone) * 100)) : 100;

  const claim = async (reward) => {
    setClaiming(reward.id);
    const { data, error } = await supabase.rpc('claim_pano_streak_reward', { p_reward_id: reward.id });
    setClaiming(null);
    if (error) {
      toast.error(error.message?.includes('already_claimed') ? 'Bu ödülü zaten almışsın.' : 'Ödül alınamadı, tekrar dene.');
      return;
    }
    toast.success(`${data?.amount || reward.amount} LabCoin hesabına eklendi!`);
    setStatus((prev) => ({ ...prev, pending: (prev?.pending || []).filter((item) => item.id !== reward.id) }));
  };

  return (
    <section className="mb-12 md:mb-16">
      <div className="relative overflow-hidden rounded-[1.75rem] border border-red-500/20 bg-[color:var(--kl-surface)] p-5 md:p-6">
        <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-red-500/15 blur-3xl" />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-center">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-red-500/10">
              <StreakFlame className="h-10 w-10" dim={streak === 0} />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-red-600 dark:text-red-400">Pano serin</p>
              <p className="text-2xl font-black leading-tight">
                {streak} <span className="text-base font-bold text-[color:var(--kl-muted)]">gün</span>
              </p>
              <p className="mt-0.5 text-xs text-[color:var(--kl-muted)]">
                {status.today_posted
                  ? 'Bugün pano paylaştın, serin devam ediyor.'
                  : streak > 0
                    ? 'Serini korumak için bugün bir pano paylaş.'
                    : 'Her gün pano paylaş, serini başlat.'}
                {' '}
                {status.month_freeze_used ? 'Bu ayki kaçırma hakkını kullandın.' : 'Bu ay 1 gün kaçırma hakkın var.'}
              </p>
            </div>
          </div>

          <div className="flex-1 md:px-6">
            {nextMilestone ? (
              <>
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>Sıradaki ödül: {nextMilestone}. gün</span>
                  <span className="text-amber-600 dark:text-amber-400">{status.next_reward} LabCoin</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[color:var(--kl-surface-2)]">
                  <div className="h-full rounded-full bg-gradient-to-r from-red-600 to-orange-400" style={{ width: `${progress}%` }} />
                </div>
              </>
            ) : (
              <p className="text-xs font-bold">Tüm seri ödüllerine ulaştın, efsanesin!</p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {pending.map((reward) => (
              <button
                key={reward.id}
                type="button"
                onClick={() => claim(reward)}
                disabled={claiming !== null}
                className="kl-press inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-4 py-2.5 text-sm font-black text-black shadow-lg shadow-orange-500/30 disabled:opacity-60"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/labcoin.jpg" alt="" className="h-5 w-5 rounded-full object-cover" />
                {claiming === reward.id ? 'Alınıyor...' : `${reward.amount} LabCoin'i al`}
                <span className="text-[10px] font-bold opacity-70">({reward.milestone}. gün)</span>
              </button>
            ))}
            {!status.today_posted && (
              <NextLink
                href="/pano-ekle"
                className="kl-press inline-flex items-center rounded-full bg-red-600 px-4 py-2.5 text-sm font-black text-white hover:bg-red-700"
              >
                Pano paylaş
              </NextLink>
            )}
          </div>
        </div>

        <div className="relative mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MILESTONES.map((m) => {
            const reached = streak >= m.day;
            const isNext = !reached && m.day === nextMilestone;
            return (
              <div
                key={m.day}
                className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 ${
                  reached
                    ? 'border-red-500/30 bg-red-500/10'
                    : isNext
                      ? 'border-amber-400/40 bg-amber-400/5'
                      : 'border-[color:var(--kl-border)] bg-[color:var(--kl-surface-2)]'
                }`}
              >
                <span className="flex items-center gap-1.5 text-sm font-black">
                  {reached ? <StreakFlame className="h-4 w-4" /> : <span className="text-xs opacity-50">🔒</span>}
                  {m.day}. gün
                </span>
                <span className="text-xs font-black text-amber-600 dark:text-amber-400">{m.amount} LabCoin</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// Profil istatistik satırı için: alev + seri günü
export function StreakStat({ userId, labelClassName = 'text-[8px] md:text-[9px] uppercase opacity-40 tracking-widest' }) {
  const [streak, setStreak] = useState(0);

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    supabase.rpc('get_pano_streak', { p_user_id: userId }).then(({ data, error }) => {
      if (!cancelled && !error) setStreak(Number(data || 0));
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return (
    <div className="text-center" title={`${streak} günlük pano serisi`}>
      <p className="flex items-center justify-center gap-1 text-xl md:text-2xl font-black">
        <StreakFlame className="h-5 w-5 md:h-6 md:w-6" dim={streak === 0} />
        {streak}
      </p>
      <p className={labelClassName}>Seri</p>
    </div>
  );
}
