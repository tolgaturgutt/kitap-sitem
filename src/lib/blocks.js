'use client';

import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';

// Engellenen kullanıcılar ve admin tarafından içeriği gizlenen (banlı) kullanıcılar.
// Asıl kurallar veritabanında (yorum/takip/bildirim engeli); burası sadece ekranda gizler.
const BlockContext = createContext({
  ready: false,
  blockedIds: new Set(),
  hiddenIds: new Set(),
  hiddenUsernames: new Set(),
  blockedList: [],
  isBlocked: () => false,
  isHidden: () => false,
  hiddenKind: () => null,
  blockUser: async () => false,
  unblockUser: async () => false,
  refresh: async () => {},
});

export function BlockProvider({ children }) {
  const [rows, setRows] = useState([]);
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState(null);

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_hidden_users');
    if (!error) setRows(data || []);
    setReady(true);
  }, []);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) setUserId(data.session?.user?.id || null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id || null);
    });
    return () => {
      mounted = false;
      sub?.subscription?.unsubscribe();
    };
  }, []);

  // Oturum değişince (giriş / çıkış) listeyi yeniden çek
  useEffect(() => {
    let cancelled = false;
    supabase.rpc('get_hidden_users').then(({ data, error }) => {
      if (cancelled) return;
      if (!error) setRows(data || []);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const value = useMemo(() => {
    const blocked = rows.filter((r) => r.kind === 'blocked');
    const blockedIds = new Set(blocked.map((r) => r.user_id));
    const hiddenIds = new Set(rows.map((r) => r.user_id));
    const hiddenUsernames = new Set(rows.map((r) => r.username).filter(Boolean));
    const kindById = new Map();
    rows.forEach((r) => {
      if (!kindById.has(r.user_id) || r.kind === 'hidden') kindById.set(r.user_id, r.kind);
    });
    const kindByName = new Map(rows.filter((r) => r.username).map((r) => [r.username, kindById.get(r.user_id)]));

    const isHidden = (id, username) => Boolean((id && hiddenIds.has(id)) || (username && hiddenUsernames.has(username)));
    const hiddenKind = (id, username) => (id && kindById.get(id)) || (username && kindByName.get(username)) || null;

    const blockUser = async (target) => {
      if (!target?.id) return false;
      if (!userId) {
        toast.error('Engellemek için giriş yapmalısın.');
        return false;
      }
      if (target.id === userId) return false;
      const { error } = await supabase.from('user_blocks').insert({ blocker_id: userId, blocked_id: target.id });
      if (error && error.code !== '23505') {
        toast.error(error.code === '42501' ? 'Bu kullanıcı engellenemez.' : 'Engellenemedi: ' + error.message);
        return false;
      }
      toast.success(`@${target.username || 'kullanıcı'} engellendi.`);
      await refresh();
      return true;
    };

    const unblockUser = async (id, username) => {
      if (!id || !userId) return false;
      const { error } = await supabase.from('user_blocks').delete().eq('blocker_id', userId).eq('blocked_id', id);
      if (error) {
        toast.error('Engel kaldırılamadı: ' + error.message);
        return false;
      }
      toast.success(username ? `@${username} engeli kaldırıldı.` : 'Engel kaldırıldı.');
      await refresh();
      return true;
    };

    return {
      ready,
      blockedIds,
      hiddenIds,
      hiddenUsernames,
      blockedList: blocked,
      isBlocked: (id) => Boolean(id && blockedIds.has(id)),
      isHidden,
      hiddenKind,
      blockUser,
      unblockUser,
      refresh,
    };
  }, [rows, ready, userId, refresh]);

  return createElement(BlockContext.Provider, { value }, children);
}

export const useBlocks = () => useContext(BlockContext);

// Veritabanının engel/ban hatalarını kullanıcıya anlaşılır gösterir
export function friendlyModerationError(error, fallback = 'İşlem başarısız.') {
  const message = `${error?.message || ''}`;
  if (message.includes('blocked_by_owner')) return 'Bu kullanıcı seni engellediği için burada yorum yapamazsın.';
  if (message.includes('blocked_user')) return 'Bu kullanıcıyla aranızda engel olduğu için işlem yapılamaz.';
  if (message.includes('account_banned')) return 'Hesabın yasaklı olduğu için bu işlem yapılamaz.';
  return fallback;
}

// İçerik / kullanıcı şikayeti (admin panelindeki Şikayetler'e düşer)
export async function reportContent({ type, id, snapshot = '' }) {
  const { data } = await supabase.auth.getUser();
  const user = data?.user;
  if (!user) {
    toast.error('Şikayet etmek için giriş yapmalısın.');
    return false;
  }
  const reason = window.prompt('Şikayet sebebin nedir?');
  if (!reason || !reason.trim()) return false;
  const { error } = await supabase.from('reports').insert({
    reporter_id: user.id,
    target_type: type,
    target_id: id,
    reason: reason.trim(),
    content_snapshot: String(snapshot || '').slice(0, 1000),
    status: 'pending',
  });
  if (error) {
    toast.error('Şikayet gönderilemedi.');
    return false;
  }
  toast.success('Şikayetin alındı, teşekkürler.');
  return true;
}
