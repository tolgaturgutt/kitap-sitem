@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo KitapLab eski haline donduruluyor...

copy /Y "_arayuz_yedek\tailwind.config.js" "tailwind.config.js" >nul
copy /Y "_arayuz_yedek\next.config.mjs" "next.config.mjs" >nul
copy /Y "_arayuz_yedek\src\app\globals.css" "src\app\globals.css" >nul
copy /Y "_arayuz_yedek\src\app\page.js" "src\app\page.js" >nul
copy /Y "_arayuz_yedek\src\app\kategori\page.js" "src\app\kategori\page.js" >nul
copy /Y "_arayuz_yedek\src\app\kategori\[slug]\page.js" "src\app\kategori\[slug]\page.js" >nul
copy /Y "_arayuz_yedek\src\app\kitap\[id]\page.js" "src\app\kitap\[id]\page.js" >nul
copy /Y "_arayuz_yedek\src\components\ClientRootLayout.js" "src\components\ClientRootLayout.js" >nul
copy /Y "_arayuz_yedek\src\components\Navbar.js" "src\components\Navbar.js" >nul
copy /Y "_arayuz_yedek\src\components\MobileNav.js" "src\components\MobileNav.js" >nul
copy /Y "_arayuz_yedek\src\components\NavIcon.js" "src\components\NavIcon.js" >nul
copy /Y "_arayuz_yedek\src\components\Footer.js" "src\components\Footer.js" >nul
copy /Y "_arayuz_yedek\src\components\PanoCarousel.js" "src\components\PanoCarousel.js" >nul
copy /Y "_arayuz_yedek\src\components\QuoteCarousel.js" "src\components\QuoteCarousel.js" >nul
copy /Y "_arayuz_yedek\src\app\admin\page.js" "src\app\admin\page.js" >nul
copy /Y "_arayuz_yedek\src\app\profil\page.js" "src\app\profil\page.js" >nul
copy /Y "_arayuz_yedek\src\app\yazar\[username]\page.js" "src\app\yazar\[username]\page.js" >nul
copy /Y "_arayuz_yedek\src\app\api\push\send\route.js" "src\app\api\push\send\route.js" >nul
copy /Y "_arayuz_yedek\src\app\en-cok-okunanlar\page.js" "src\app\en-cok-okunanlar\page.js" >nul
copy /Y "_arayuz_yedek\src\app\etkinlikler\[id]\page.js" "src\app\etkinlikler\[id]\page.js" >nul
copy /Y "_arayuz_yedek\src\app\etkinlikler\page.js" "src\app\etkinlikler\page.js" >nul
copy /Y "_arayuz_yedek\src\app\kitap\[id]\bolum\[bolumId]\page.js" "src\app\kitap\[id]\bolum\[bolumId]\page.js" >nul
copy /Y "_arayuz_yedek\src\app\kitaplarim\page.js" "src\app\kitaplarim\page.js" >nul
copy /Y "_arayuz_yedek\src\app\kutuphane\page.js" "src\app\kutuphane\page.js" >nul
copy /Y "_arayuz_yedek\src\app\pano-duzenle\[id]\page.js" "src\app\pano-duzenle\[id]\page.js" >nul
copy /Y "_arayuz_yedek\src\app\pano-ekle\page.js" "src\app\pano-ekle\page.js" >nul
copy /Y "_arayuz_yedek\src\app\panolar\page.js" "src\app\panolar\page.js" >nul
copy /Y "_arayuz_yedek\src\app\siralama\page.js" "src\app\siralama\page.js" >nul
copy /Y "_arayuz_yedek\src\components\BanKontrol.js" "src\components\BanKontrol.js" >nul
copy /Y "_arayuz_yedek\src\components\YorumAlani.js" "src\components\YorumAlani.js" >nul
copy /Y "_arayuz_yedek\src\lib\supabase.js" "src\lib\supabase.js" >nul
if exist "src\app\template.js" del /Q "src\app\template.js"
if exist "src\app\loading.js" del /Q "src\app\loading.js"
if exist "src\app\HomeClient.js" del /Q "src\app\HomeClient.js"
if exist "src\app\kategori\[slug]\CategoryClient.js" del /Q "src\app\kategori\[slug]\CategoryClient.js"
if exist "src\app\kitap\[id]\BookDetailClient.js" del /Q "src\app\kitap\[id]\BookDetailClient.js"
if exist "src\components\AppSidebar.js" del /Q "src\components\AppSidebar.js"
if exist "src\components\NavProgress.js" del /Q "src\components\NavProgress.js"
if exist "src\components\Shelf.js" del /Q "src\components\Shelf.js"
if exist "src\lib\navigation.js" del /Q "src\lib\navigation.js"
if exist "src\lib\bookData.js" del /Q "src\lib\bookData.js"
if exist "src\lib\categoryData.js" del /Q "src\lib\categoryData.js"
if exist "src\lib\homeData.js" del /Q "src\lib\homeData.js"
if exist "src\lib\serverData.js" del /Q "src\lib\serverData.js"
if exist "src\components\ProfileTabs.js" del /Q "src\components\ProfileTabs.js"
if exist "src\app\api\notifications\announcement\route.js" del /Q "src\app\api\notifications\announcement\route.js"
if exist "src\app\en-cok-okunanlar\Top100Client.js" del /Q "src\app\en-cok-okunanlar\Top100Client.js"
if exist "src\app\kitap\[id]\bolum\[bolumId]\ReaderClient.js" del /Q "src\app\kitap\[id]\bolum\[bolumId]\ReaderClient.js"
if exist "src\app\siralama\LeaderboardClient.js" del /Q "src\app\siralama\LeaderboardClient.js"
if exist "src\components\PageSkeleton.js" del /Q "src\components\PageSkeleton.js"
if exist "src\lib\chapterData.js" del /Q "src\lib\chapterData.js"
if exist "src\lib\leaderboardData.js" del /Q "src\lib\leaderboardData.js"

echo Tamam. Site eski haline dondu. Dev sunucusunu yeniden baslat (npm run dev).
pause
