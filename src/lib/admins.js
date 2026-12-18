import { supabase } from '@/lib/supabase';

// Admin kullanıcıların id'leri (email'siz). Veritabanındaki get_admin_user_ids RPC'si.
let adminIdsRequest = null;

export function getAdminIds() {
  if (!adminIdsRequest) {
    adminIdsRequest = supabase.rpc('get_admin_user_ids').then(({ data, error }) => {
      if (error) {
        adminIdsRequest = null;
        return [];
      }
      return (data || [])
        .map((row) => (typeof row === 'string' ? row : row?.get_admin_user_ids || row?.id))
        .filter(Boolean);
    });
  }
  return adminIdsRequest;
}

// Oturumdaki kullanıcı admin mi?
export async function isCurrentUserAdmin() {
  const { data, error } = await supabase.rpc('is_current_user_admin');
  return !error && data === true;
}
