#!/usr/bin/env python3
"""Email gizliliği kilidinden ÖNCE çalıştır: kilitlenecek sütunlara dokunan
istemci sorgularını listeler. Çıktı boşsa kilit kodu bozmaz.

Kullanım: python3 scripts/email-sizinti-kontrol.py <src klasörü> [<src klasörü> ...]
"""
import re, sys, pathlib

# tablo -> kilitlenecek sütunlar ('*' = tablonun tamamı)
LOCKED = {
    'profiles': {'email'},
    'books': {'user_email'},
    'comments': {'user_email'},
    'panolar': {'user_email'},
    'pano_comments': {'user_email'},
    'follows': {'user_email'},
    'pano_votes': {'user_email'},
    'chapter_votes': {'user_email'},
    'book_votes': {'user_email'},
    'event_participants': {'user_email'},
    'events': {'created_by'},
    'banned_words': {'created_by'},
    'announcement_admins': {'*'},
}
# Gömülü ilişki adları -> tablo
EMBED_ALIAS = {'profiles': 'profiles', 'co_author': 'profiles', 'profile': 'profiles', 'author': 'profiles',
               'books': 'books', 'book': 'books', 'comments': 'comments', 'panolar': 'panolar', 'pano': 'panolar',
               'pano_comments': 'pano_comments', 'follows': 'follows', 'event_participants': 'event_participants',
               'events': 'events', 'event': 'events', 'participants': 'event_participants'}
SKIP_DIRS = {'node_modules', '.next', 'dist', 'build', '.expo', 'android', 'ios', '.git'}
FROM_RE = re.compile(r"\.from\(\s*['\"]([a-z_]+)['\"]\s*\)")
SERVER_HINT = re.compile(r"SERVICE_ROLE|service_role|createSupabaseClient\(process\.env\.SUPABASE_SERVICE")

def chain_after(text, pos):
    """.from(...) sonrasındaki zincir: ilk ';' ya da bir sonraki .from( / 1500 karakter."""
    end = len(text)
    for m in (re.compile(r";\s*\n").search(text, pos), FROM_RE.search(text, pos + 5)):
        if m: end = min(end, m.start())
    return text[pos:min(end, pos + 1500)]

def first_arg(chain, method):
    out = []
    for m in re.finditer(r"\." + method + r"\(", chain):
        i, depth = m.end(), 1
        while i < len(chain) and depth:
            depth += {'(': 1, ')': -1}.get(chain[i], 0); i += 1
        out.append(chain[m.end():i - 1])
    return out

def check_select(table, arg, problems):
    cols = LOCKED.get(table, set())
    a = arg.split('{')[0] if not arg.strip().startswith('`') else arg
    s = a.strip()
    if s == '' and table in LOCKED:
        problems.append(f"{table}: boş .select() (tüm sütunlar)")
        return
    top = re.sub(r"\([^()]*\)", "", re.sub(r"\([^()]*\([^()]*\)[^()]*\)", "", s))
    if table in LOCKED and re.search(r"['\"`]\s*\*|,\s*\*", top):
        problems.append(f"{table}: select('*')")
    for c in cols:
        if c != '*' and re.search(r"\b" + c + r"\b", top):
            problems.append(f"{table}: '{c}' seçiliyor")
    for em in re.finditer(r"([a-z_]+)(?::[a-z_]+)?(?:![a-z_]+)?\s*\(([^()]*)\)", s):
        alias, inner = em.group(1), em.group(2)
        t = EMBED_ALIAS.get(alias)
        if not t or t not in LOCKED: continue
        if inner.strip() == '*' or re.search(r"(^|,)\s*\*\s*(,|$)", inner):
            problems.append(f"gömülü {alias}(*)")
        for c in LOCKED[t]:
            if c != '*' and re.search(r"\b" + c + r"\b", inner):
                problems.append(f"gömülü {alias}(... {c} ...)")

def scan(root):
    found = 0
    for p in pathlib.Path(root).rglob('*'):
        if p.suffix not in {'.js', '.jsx', '.ts', '.tsx', '.mjs'} or any(d in SKIP_DIRS for d in p.parts): continue
        text = p.read_text(encoding='utf-8', errors='ignore')
        server = bool(SERVER_HINT.search(text))
        for m in FROM_RE.finditer(text):
            table = m.group(1)
            chain = chain_after(text, m.start())
            problems = []
            if table == 'announcement_admins':
                problems.append('announcement_admins okunuyor (get_admin_user_ids / is_current_user_admin kullan)')
            else:
                for arg in first_arg(chain, 'select'):
                    check_select(table, arg, problems)
                cols = LOCKED.get(table, set())
                for meth in ('eq', 'neq', 'in', 'ilike', 'like', 'is', 'order', 'match', 'or'):
                    for arg in first_arg(chain, meth):
                        for c in cols:
                            if c != '*' and re.search(r"['\"`]" + c + r"['\"`.]|\b" + c + r"\.(eq|in|ilike|is)", arg):
                                problems.append(f"{table}: .{meth}('{c}', …) filtresi")
            # embed'li select farklı tablodan olabilir
            if table not in LOCKED:
                for arg in first_arg(chain, 'select'):
                    check_select(table, arg, problems)
            if problems:
                line = text.count('\n', 0, m.start()) + 1
                tag = ' [SUNUCU/service role]' if server else ''
                for pr in sorted(set(problems)):
                    print(f"{p}:{line}: {pr}{tag}"); found += 1
        for m in re.finditer(r"rpc\(\s*['\"]get_ban_notice", text):
            pass
    return found

total = sum(scan(r) for r in (sys.argv[1:] or ['src']))
print(f"\nToplam {total} sorun." if total else "Sorun yok.")
sys.exit(1 if total else 0)
