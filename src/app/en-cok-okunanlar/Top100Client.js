'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import Link from 'next/link';
import Username from '@/components/Username';
import BookCoverImage from '@/components/BookCoverImage';
import {
  BOOK_LIST_STATS_SELECT,
  normalizeBookStat,
} from '@/lib/bookStats';
// --- YARDIMCI: SAYI FORMATLAMA (1200 -> 1.2K) ---
function formatNumber(num) {
  if (!num) return 0;
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return num;
}

export default function Top100Page({ initial = null }) {
  // İlk 20 kitap sunucudan hazır gelir.
  const [books, setBooks] = useState(initial?.books || []);
  const [loading, setLoading] = useState(!initial);
  const [loadingMore, setLoadingMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(initial ? initial.hasMore : true);

  // Sabit ayar: Her seferinde kaç kitap gelsin?
  const LIMIT_PER_PAGE = 20; 
  // Maksimum kaç kitap listelensin?
  const MAX_BOOKS = 100;

  useEffect(() => {
    if (!initial) fetchBooks(0);
  }, []);

async function fetchBooks(currentOffset) {
    try {
      const pageEnd = Math.min(
        currentOffset + LIMIT_PER_PAGE - 1,
        MAX_BOOKS - 1
      );
      const {
        data,
        error,
        count,
      } = await supabase
        .from('book_list_stats')
        .select(BOOK_LIST_STATS_SELECT, { count: 'exact' })
        .order('total_views', { ascending: false })
        .order('id', { ascending: true })
        .range(currentOffset, pageEnd);

      if (error) throw error;

      const newBooks = (data || []).map(book => normalizeBookStat(book));

      if (!newBooks || newBooks.length === 0) {
        setHasMore(false);
        setLoading(false);
        setLoadingMore(false);
        return;
      }

      setBooks(prev => {
        if (currentOffset === 0) return newBooks;
        const existingIds = new Set(prev.map(b => b.id));
        const uniqueNewBooks = newBooks.filter(b => !existingIds.has(b.id));
        const combined = [...prev, ...uniqueNewBooks];
        if (combined.length >= MAX_BOOKS) {
          setHasMore(false);
          return combined.slice(0, MAX_BOOKS);
        }
        return combined;
      });

      const cappedTotal = Math.min(count || 0, MAX_BOOKS);
      setHasMore(currentOffset + newBooks.length < cappedTotal);

    } catch (error) {
      console.error('Hata:', error);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }
  const loadMore = () => {
    setLoadingMore(true);
    const newOffset = offset + LIMIT_PER_PAGE;
    setOffset(newOffset);
    fetchBooks(newOffset);
  };

  return (
    <div className="min-h-screen pt-6 pb-20 px-4 transition-colors">
      <div className="max-w-7xl mx-auto">
        
        {/* BAŞLIK */}
        <div className="text-center mb-12">
          <h1 className="text-4xl md:text-6xl font-black mb-4 tracking-tighter">
            <span className="text-black dark:text-white">TOP</span>
            <span className="text-red-600 ml-2">100</span>
          </h1>
          <p className="text-gray-500 dark:text-gray-400 text-sm uppercase tracking-[0.2em] font-bold">
            Platformun En Çok Okunan Eserleri
          </p>
        </div>

        {/* KİTAP LİSTESİ (GRID) */}
        {loading && books.length === 0 ? (
          <div className="flex justify-center pt-20">
            <div className="text-red-600 font-black text-xl animate-pulse">YÜKLENİYOR...</div>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-6">
            {books.map((book, index) => (
              <Link 
                key={book.id} 
                href={`/kitap/${book.id}`}
                className="group relative flex flex-col gap-3 p-3 rounded-3xl hover:bg-gray-50 dark:hover:bg-white/5 transition-all duration-300"
              >
                {/* Sıralama Rozeti */}
                <div className="absolute top-0 left-0 z-10 w-8 h-8 bg-red-600 text-white font-black text-sm flex items-center justify-center rounded-tl-2xl rounded-br-2xl shadow-lg">
                  #{index + 1}
                </div>

                {/* Kapak Resmi */}
                <div className="relative aspect-[2/3] w-full rounded-2xl overflow-hidden shadow-lg group-hover:shadow-2xl transition-all">
   {book.cover_url ? (
      <BookCoverImage
        src={book.cover_url} 
        alt={book.title}
        fill
        sizes="(max-width: 768px) 150px, 200px"
        className="object-cover group-hover:scale-110 transition-transform duration-500" 
      />
   ) : (
                      <div className="w-full h-full bg-gray-200 dark:bg-white/10 flex items-center justify-center">
                        <span className="text-4xl">📕</span>
                      </div>
                   )}
                   
                   {/* ✅ TAMAMLANDI ROZETİ */}
                   {book.is_completed && (
                      <div className="absolute top-2 right-2 bg-green-500 text-white text-[8px] font-black px-2 py-1 rounded-full shadow-lg z-10 uppercase tracking-wider">
                        FİNAL
                      </div>
                   )}

                   {/* Overlay */}
                   <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-4">
                      <p className="text-white text-[10px] font-bold uppercase tracking-widest">Hemen Oku</p>
                   </div>
                </div>

                {/* Bilgiler */}
                <div className="flex-1">
                  <h3 className="text-sm font-black text-gray-900 dark:text-white line-clamp-1 group-hover:text-red-600 transition-colors">
                    {book.title}
                  </h3>
                <div className="flex flex-col mt-1 gap-0.5 text-[8px] md:text-[10px] text-gray-500 font-bold uppercase tracking-wider">
                    <Username 
                      username={book.username} 
                      isAdmin={book.author_role === 'admin'}
                      isPremium={book.author_role === 'premium'} 
                    />
                    {book.co_author_name && (
                      <Username 
                        username={book.co_author_name} 
                        isAdmin={book.co_author_role === 'admin'}
                        isPremium={book.co_author_role === 'premium'} 
                      />
                    )}
                  </div>
                  
                  {/* ✅ İSTATİSTİKLER (Okunma, Beğeni, Yorum) */}
                  <div className="flex items-center gap-3 mt-2 text-[9px] font-bold text-gray-400">
                    <span className="flex items-center gap-1">👁️ {formatNumber(book.totalViews)}</span>
                    <span className="flex items-center gap-1">❤️ {formatNumber(book.totalVotes)}</span>
                    <span className="flex items-center gap-1">💬 {formatNumber(book.totalComments)}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}

        {/* DAHA FAZLA YÜKLE BUTONU */}
        {hasMore && !loading && (
          <div className="mt-16 text-center">
            <button 
              onClick={loadMore}
              disabled={loadingMore}
              className="px-8 py-4 bg-black dark:bg-white text-white dark:text-black rounded-full font-black text-xs uppercase tracking-[0.2em] hover:scale-105 active:scale-95 transition-all disabled:opacity-50"
            >
              {loadingMore ? 'Yükleniyor...' : 'Daha Fazla Göster'}
            </button>
          </div>
        )}

        {/* LİSTE BİTTİ UYARISI */}
        {!hasMore && books.length > 0 && (
          <div className="mt-16 text-center">
             <p className="text-gray-400 text-[10px] font-black uppercase tracking-widest opacity-50">
               — Listenin Sonu —
             </p>
          </div>
        )}

      </div>
    </div>
  );
}
