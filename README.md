# HypeMC Ultimate — Çoklu Minecraft Bot Yönetim Sistemi & Modern Tactical HUD

Sıfırdan, **TypeScript (`strict: true`)**, **Node.js 22+**, **Fastify + WebSocket**, **SQLite (`better-sqlite3` WAL)**, **Mineflayer 4.39.1+**, **ViaProxy Hibrit Köprüsü** ve **React + Vite + Tailwind CSS v4** ile geliştirilmiş üretim kalitesinde çoklu Minecraft bot yönetim platformu.

---

## Öne Çıkan Özellikler

### 1. Çift Katmanlı Hibrit Sürüm Motoru & Akıllı `AUTO` Modu
- **Kapsam:** `26.4.1`, `26.4`, `26.3`, `26.2`, `26.1.x`, `1.21.x – 1.8.x` ve ViaProxy ile `1.7.x – 1.0.0` (merkezi `config/protocol-registry.json` dosyasında 105 sürüm: 73 `NATIVE` + 32 `VIAPROXY`).
- **`NATIVE` Modu:** Mineflayer `4.39.1` tarafından yerelde tam desteklenen `1.8.8 – 26.1` sürümlerinde doğrudan bağlantı.
- **`VIAPROXY` Köprü Modu:** `26.4.1` (779), `26.4` (778), `26.3` (777), `26.2` (776) ve `1.7.x – 1.0.0` için paylaşımlı yerel loopback (`127.0.0.1:<dinamik_port>`) ViaProxy havuzu.
  - **`26.4.1` (779) ile `26.4` (778) kesinlikle ayrı protokol kayıtları olarak işlenir** ve fallback sırasında asla birbirine karıştırılmaz.
  - Aynı `(sunucu, port, sürüm)` çifti için tek JVM süreci paylaşılır; boşta kaldığında ve kapanışta (`SIGINT`/`SIGTERM`) yetim (orphan) süreç bırakmadan sonlandırılır.
- **Akıllı `AUTO` Seçim Zinciri:** SRV DNS çözümlemesi (`_minecraft._tcp.<domain>`) -> Modern JSON SLP ping (1.6 öncesi Legacy fallback) -> Protokol ID eşleştirme -> Proxy aralık banner analizi (örn. `"Velocity 1.8-26.4.1"`) -> Sürücü seçimi -> Korumalı maksimum 3 denemeli fallback.

### 2. Çekirdek Bot Motoru (Sıfır-Hata & Hata İzolasyonu)
- Katı Sonlu Durum Makinesi (**FSM**):
  `DISCONNECTED -> RESOLVING -> PINGING -> BRIDGING -> CONNECTING -> LOGGING_IN -> SPAWNING -> ACTIVE -> RECONNECTING -> STOPPED / ERROR`
- **Tam İzolasyon:** Bir bottaki `PartialReadError`, `ECONNRESET`, `ETIMEDOUT`, `kicked` veya eklenti hatası diğer botları veya backend'i etkilemez.
- **Sürüm Kontrollü Eklenti Yükleme:** `pathfinder`, `auto-eat`, `collectblock`, `pvp`, `armor-manager` eklentileri güvenli yüklenir; desteklenmeyen sürümde graceful degradation uygulanır ve HUD'da uyarı rozeti gösterilir.
- **Swarm Staggering Kuyruğu:** Çoklu bot başlatılırken ayarlanabilir gecikme (`3000–5000 ms + jitter`) uygulanır.
- **Akıllı Reconnect:** Exponential backoff + jitter; `permanent` (ban, whitelist, invalid session) vs `protocol` vs `temporary` sınıflandırması.
- **Kimlik & Proxy:** `offline` ve `microsoft` (OAuth cihaz kodu akışı HUD'da gösterilir), bot bazlı `SOCKS4/SOCKS5/HTTP` proxy, kaynak paketi (resource pack) politikası, başlangıç komut makroları.
- **Otomatik Sansürleme:** `/login`, `/register`, şifreler, OAuth token'ları, Discord webhook URL'leri ve Telegram token'ları log/API yanıtlarında otomatik maskelenir.

### 3. Modüler Ultimate Özellikler
- **Anti-AFK Motoru:** Sunucunun hareket etmediği için atmasını önler. Güvenli blok/boşluk kontrolüyle yürüme (koşma dahil), zıplama, sneak, bakış, kol sallama ve küçük adım yapar; bot hareketsiz kalırsa önce hareket hamlesi seçer. Yeni doğan bot ilk hareketini birkaç saniye içinde yapar.
- **Sohbet & Komut Merkezi:** Renkli Minecraft (`§` ve JSON chat component) ayrıştırma, spam korumalı kuyruk, otomatik tekrar ve auto-responder kuralları.
- **Navigasyon:** Hedef `(X, Y, Z)`, oyuncu takip, orbit, home, lav/düşme koruması, sıkışma kurtarma (unstuck), blok toplama ve sandığa aktarım.
- **Hayatta Kalma & Savunma:** Auto-eat, auto-armor, gecikmeli otomatik yeniden doğma, düşük can güvenli çıkış/kaçış, auto-fish ve opsiyonel cooldown uyumlu mob savunması.
- **Kural & Zamanlayıcı Motoru:** Aralık veya olay bazlı (`join`, `death`, `low_health`, `private_message`, `kick`, `error`) JSON otomasyon kuralları.
- **Bildirimler:** Rate-limit korumalı Discord Webhook & Telegram entegrasyonu.

### 4. Modern Tactical Glassmorphism HUD
- Obsidyen arka plan (`#080C14`), cam paneller, `tabular-nums` monospace telemetri.
- 8 ekran: **Genel Bakış**, **Botlar (Swarm)**, **Canlı Kontrol & 2D Radar**, **Konsol & Sohbet**, **Envanter**, **Makrolar & Zamanlayıcı**, **Sürüm Motoru & ViaProxy**, **Teşhis & Loglar**.
- Üst HUD barında canlı bot sayacı, CPU/RAM, ViaProxy durumu/port, ortalama ping, toplu başlat/durdur ve kırmızı **Acil Durdurma (Kill Switch)**.

---

## Gereksinimler
- **Node.js:** `>= 22.0.0` (LTS)
- **Java (Yalnızca ViaProxy modunda):** OpenJDK / Temurin **17+** (Minecraft `26.3`, `26.4`, `26.4.1` için **Java 25** önerilir). `NATIVE` sürümler (`1.8.8 – 26.1`) Java gerektirmez.
- **ViaProxy.jar (Yalnızca ViaProxy modunda):** `npm run viaproxy:download` komutuyla veya HUD > Sürüm Motoru ekranından indirilebilir.

---

## Kurulum ve Çalıştırma

```bash
# 1. Bağımlılıkları kur
npm install

# 2. Ortam dosyasını hazırla (isteğe bağlı)
cp .env.example .env

# 3. Ortam sağlık kontrolü (Java, ViaProxy.jar, SQLite, güvenlik)
npm run doctor

# 4. (Opsiyonel) 26.2-26.4.1 ve 1.7.x köprüsü için ViaProxy indir
npm run viaproxy:download
```

### Geliştirme Modu (Backend + Vite HUD)
```bash
npm run dev
# HUD: http://127.0.0.1:5173
# API: http://127.0.0.1:3000
```

### Üretim Modu (Tek Komut)
```bash
npm run build && npm start
# Panel: http://127.0.0.1:3000
```

### Test & Tip Kontrolü
```bash
npm run typecheck
npm test
```

---

## Güvenlik Notları
- Backend varsayılan olarak yalnızca `127.0.0.1` loopback arayüzüne bağlanır.
- `.env` içinde `HOST=0.0.0.0` gibi dış ağa açık bir adres kullanırsanız sistem, **en az 8 karakterlik `PANEL_TOKEN`** tanımlanmadıkça başlamayı güvenlik gereği reddeder.
- Tüm HTTP ve WebSocket girdileri `zod` ile doğrulanır.

---

## Geleceğe Uyumluluk (`PROTOCOL_REGISTRY`)
İleride `mineflayer` yeni bir sürüm (ör. `26.2`, `26.3`, `26.4`, `26.4.1`) için yerel destek eklediğinde `config/protocol-registry.json` dosyasında ilgili sürümün `"mode"` alanını `"VIAPROXY"` yerine `"NATIVE"` olarak değiştirmeniz yeterlidir.
