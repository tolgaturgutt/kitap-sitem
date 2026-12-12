import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

// ---------------------------------------------------------------------------
// Hız için kısa süreli okuma önbelleği (sadece tarayıcıda)
// - Aynı anda giden AYNI sorgular tek isteğe indirilir (ör. birkaç bileşenin
//   aynı anda admin listesini istemesi).
// - Bir sayfaya geri dönüldüğünde veriler 20 sn boyunca anında gelir.
// - Herhangi bir yazma işlemi (ekleme/güncelleme/silme/rpc) veya oturum
//   değişikliği önbelleği tamamen temizler; böylece eski veri görülmez.
// - Bildirimler gibi canlı olması gereken tablolar hiç önbelleğe alınmaz.
// ---------------------------------------------------------------------------
const CACHE_TTL_MS = 20 * 1000
const MAX_ENTRIES = 300
const NEVER_CACHE = ['/rest/v1/notifications', '/rest/v1/warnings', '/rest/v1/push_tokens', '/rest/v1/support_messages']

const cache = new Map() // key -> { expires, body, status, statusText, headers }
const inflight = new Map() // key -> Promise<snapshot>

export function clearSupabaseReadCache() {
  cache.clear()
  inflight.clear()
}

function headerValue(headers, name) {
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  if (Array.isArray(headers)) {
    const found = headers.find(([key]) => key.toLowerCase() === name.toLowerCase())
    return found ? found[1] : ''
  }
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase())
  return key ? headers[key] : ''
}

function toResponse(snapshot) {
  return new Response(snapshot.body, {
    status: snapshot.status,
    statusText: snapshot.statusText,
    headers: snapshot.headers,
  })
}

async function cachedFetch(input, init = {}) {
  const url = typeof input === 'string' ? input : input?.url || String(input)
  const method = (init.method || (typeof input === 'object' && input?.method) || 'GET').toUpperCase()

  // Yazma işlemleri: önbelleği boşalt ve isteği olduğu gibi gönder.
  if (method !== 'GET' && method !== 'HEAD') {
    clearSupabaseReadCache()
    return fetch(input, init)
  }

  const cacheable =
    method === 'GET' &&
    url.includes('/rest/v1/') &&
    !NEVER_CACHE.some((path) => url.includes(path))

  if (!cacheable) return fetch(input, init)

  const headers = init.headers || (typeof input === 'object' ? input.headers : undefined)
  const key = [
    url,
    headerValue(headers, 'Authorization'),
    headerValue(headers, 'Accept'),
    headerValue(headers, 'Prefer'),
    headerValue(headers, 'Range'),
  ].join('|')

  const now = Date.now()
  const hit = cache.get(key)
  if (hit && hit.expires > now) return toResponse(hit)

  if (!inflight.has(key)) {
    const request = fetch(input, init)
      .then(async (response) => {
        const snapshot = {
          expires: Date.now() + CACHE_TTL_MS,
          body: await response.text(),
          status: response.status,
          statusText: response.statusText,
          headers: Array.from(response.headers.entries()),
        }
        if (response.ok) {
          if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value)
          cache.set(key, snapshot)
        }
        return snapshot
      })
      .finally(() => inflight.delete(key))
    inflight.set(key, request)
  }

  return toResponse(await inflight.get(key))
}

const isBrowser = typeof window !== 'undefined'

export const supabase = createClient(
  supabaseUrl,
  supabaseKey,
  isBrowser ? { global: { fetch: cachedFetch } } : undefined
)

if (isBrowser) {
  // Giriş/çıkış veya oturum yenilemesinde eski kullanıcı verisi kalmasın.
  supabase.auth.onAuthStateChange((event) => {
    if (event !== 'INITIAL_SESSION' && event !== 'TOKEN_REFRESHED') clearSupabaseReadCache()
  })
}

if (isBrowser) {
  // Sayfalar "kim giriş yapmış?" sorusu için auth.getUser() çağırıyor; bu her
  // seferinde sunucuya gidip gelen bir istek demek ve sayfaların geri kalanını
  // bekletiyordu. Tarayıcıda oturum zaten yerelde saklı (gerekirse otomatik
  // yenilenir), o yüzden aynı bilgiyi beklemeden oradan veriyoruz.
  // Veritabanı güvenliği değişmez: her istek yine sunucuda RLS ile denetlenir.
  const originalGetUser = supabase.auth.getUser.bind(supabase.auth)
  supabase.auth.getUser = async (jwt) => {
    if (jwt) return originalGetUser(jwt)
    const { data, error } = await supabase.auth.getSession()
    return { data: { user: data?.session?.user ?? null }, error }
  }
}
