'use client';

import { use, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useRouter } from 'next/navigation';
import PanoModal from '@/components/PanoModal';
import { getAdminIds } from '@/lib/admins';
import { PANO_COLS } from '@/lib/columns';
export const dynamic = 'force-dynamic';

export default function PanoPage({ params }) {
  // ✅ params'ı unwrap et
  const resolvedParams = use(params);
  const panoId = resolvedParams.id;
  
  const [pano, setPano] = useState(null);
  const [user, setUser] = useState(null);
  const [adminIds, setAdminIds] = useState([]);
  const router = useRouter();

  useEffect(() => {
    async function loadData() {
    const [{ data: { session } }, admins, { data: panoData }] =
        await Promise.all([
          supabase.auth.getSession(),
          getAdminIds(),
          supabase
            .from('panolar')
            .select(`
              ${PANO_COLS},
              books (
                id,
                title,
                cover_url,
                is_draft
              ),
              chapters (
                id,
                is_draft
              ),
              profiles:user_id (
                id,
                username,
                avatar_url,
                role
              )
            `)
            .eq('id', panoId)
            .single(),
        ]);

      if (session?.user) setUser(session.user);
      setAdminIds(admins);

      const activeUser = session?.user;
      const canSeeDraft = activeUser && (
        activeUser.id === panoData?.user_id ||
        admins.includes(activeUser.id)
      );
      const referencesDraft = panoData && (
        (panoData.book_id && (!panoData.books || panoData.books.is_draft)) ||
        (panoData.chapter_id && (!panoData.chapters || panoData.chapters.is_draft))
      );

      if (panoData && (!referencesDraft || canSeeDraft)) {
        setPano(panoData);
      } else {
        router.push('/');
      }
    }

    loadData();
  }, [panoId, router]);

  function handleClose() {
    router.back();
  }

  if (!pano) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-black/95">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-red-600"></div>
      </div>
    );
  }

  const isAdmin = user && adminIds.includes(user.id);
  const isOwner = user && user.id === pano.user_id;

  return (
    <PanoModal
      selectedPano={pano}
      onClose={handleClose}
      user={user}
      adminIds={adminIds}
      isAdmin={isAdmin}
      isOwner={isOwner}
      onDelete={() => router.push('/')}
    />
  );
}
