# 🎤 KaraokeTube

เว็บคาราโอเกะ YouTube ส่วนตัวสำหรับรันบน **MacBook** (มาพร้อม **Cloudflare Tunnel** ในตัว) — ให้คอมอีกเครื่องที่ต่อทีวีเปิดแค่เบราว์เซอร์ (`/tv`) โดยไม่ต้องลงโปรแกรมอะไรเพิ่ม และให้มือถือสแกน QR Code (`/remote`) เพื่อค้นหาเพลงคาราโอเกะ จัดคิว ข้ามเพลง หยุด/เล่น และ **เปลี่ยนคีย์เพลง (−6 ถึง +6 semitones)** แบบ Real-time โดยความเร็วเพลงเท่าเดิม

> Self-hosted YouTube Karaoke web server for MacBook with real-time Web Audio pitch shifting (`@soundtouchjs/audio-worklet` + `ScriptProcessorNode` fallback), mobile QR remote, smart karaoke auto-pick, pre-fetching MP4 cache, and built-in Cloudflare Tunnel.

---

## ✨ จุดเด่น
- **คอมจอทีวีไม่ต้องลงอะไรเลย:** เปิดเบราว์เซอร์เข้า `/tv` คลิก **"เริ่มเปิดจอคาราโอเกะ"** แค่ 1 ครั้ง แล้วรอรับคำสั่งจากมือถือ
- **ไม่มีโฆษณา & ไม่ติดบล็อก Embed ค่ายเพลงไทย:** ดึงสตรีมผ่าน `yt-dlp` + `ffmpeg` มาเล่นบนเว็บเราเองโดยตรง
- **เปลี่ยนคีย์แบบ Real-time:** ปรับได้ตั้งแต่ `-6` ถึง `+6` semitone (ความเร็วเท่าเดิม) และรีเซ็ตกลับเป็น `0` อัตโนมัติทุกครั้งที่ขึ้นเพลงใหม่
- **โหมด `⚡ จัดให้เลย`:** พิมพ์ชื่อเพลงบนมือถือแล้วกดปุ่มเดียว ระบบค้นหาคาราโอเกะบน YouTube คัดกรองคลิป Shorts/รวมเพลงยาว แล้วเลือกคลิปที่ใช่เปิด/ต่อคิวให้ทันที
- **Cloudflare Tunnel ในตัว:** รัน MacBook ทิ้งไว้ที่บ้านแล้วเปิด `/tv` จากคอมนอกบ้าน หรือใช้มือถือเน็ต 4G/5G สั่งเพลงได้ทันทีผ่านลิงก์ `HTTPS` (พร้อม **Room PIN 4 หลัก** ป้องกันคนนอกมากวน)
- **ไม่หลับกลางปาร์ตี้:** สคริปต์รันบน Mac ใช้ `caffeinate -i` กันเครื่อง Sleep อัตโนมัติ

---

## 🚀 วิธีใช้งานบน MacBook (2 คลิกจบ)

### ขั้นที่ 1: ติดตั้งครั้งแรก
1. แตกไฟล์ zip (หรือ `git clone`) ลงบน MacBook
2. ไปที่โฟลเดอร์ `scripts/` แล้ว **คลิกขวา → Open** ที่ไฟล์ `setup-mac.command` *(คลิกขวาครั้งแรกเพื่อข้ามแจ้งเตือน macOS Gatekeeper)*
3. สคริปต์จะติดตั้ง `node`, `yt-dlp`, `ffmpeg`, `cloudflared` ผ่าน Homebrew, รัน `npm install`, และสร้างไฟล์ `.env` พร้อมรหัสห้อง `ROOM_PIN` 4 หลักให้อัตโนมัติ

*(หากสิทธิ์ไฟล์รันหายหลังจากแตกไฟล์บน Mac ให้เปิด Terminal ในโฟลเดอร์โปรเจกต์แล้วรัน `chmod +x scripts/*.command`)*

### ขั้นที่ 2: เปิดเซิร์ฟเวอร์คาราโอเกะ
1. ดับเบิลคลิก (หรือคลิกขวา → Open) ที่ `scripts/start-karaoke.command`
2. ในหน้าต่าง Terminal จะแสดงข้อมูลครบทั้ง 3 อย่าง:
   - **Room PIN 4 หลัก**
   - **ลิงก์ในวง Wi-Fi บ้าน** (`http://192.168.x.x:3000/...`)
   - **ลิงก์ออนไลน์ Cloudflare Tunnel (`https://*.trycloudflare.com/...`)** พร้อม QR Code
3. **บนคอมอีกเครื่อง (ต่อทีวี):** เปิดลิงก์ `/tv?pin=XXXX` ใน Chrome / Edge / Safari แล้วกด **"เริ่มเปิดจอคาราโอเกะ"** 1 ครั้ง (กด `F` เพื่อขยายเต็มจอ)
4. **บนมือถือ:** สแกน QR Code จากหน้าจอทีวี (หรือจากหน้าต่าง Terminal) เพื่อเปิด `/remote` แล้วพิมพ์ชื่อเพลงร้องได้เลย!

---

## 🌐 การตั้งค่าลิงก์ถาวร (Cloudflare Named Tunnel — ตัวเลือกเสริม)

โดยค่าเริ่มต้น ระบบจะเปิด **Quick Tunnel** ฟรี (ไม่ต้องสมัครบัญชี) ซึ่งจะได้ลิงก์ใหม่ทุกครั้งที่เปิดโปรแกรม (`https://xxx.trycloudflare.com`)

หากอยากได้ **ลิงก์เดิมถาวร** เวลาเปิด MacBook ทิ้งไว้ที่บ้าน:
1. สร้าง Tunnel ใน [Cloudflare Zero Trust Dashboard](https://one.dash.cloudflare.com/) ชี้ไปยัง `http://localhost:3000`
2. แก้ไฟล์ `.env` ในโฟลเดอร์โปรเจกต์:
   ```env
   CLOUDFLARE_TUNNEL_TOKEN=ใส่_token_ของคุณ
   PUBLIC_URL=https://karaoke.yourdomain.com
   ```
3. เปิด `scripts/start-karaoke.command` ตามปกติ

---

## ⌨️ คีย์ลัดบนหน้าจอทีวี (`/tv`)
| ปุ่ม | การทำงาน |
| :--- | :--- |
| `F` | เปิด/ปิด เต็มจอ (Fullscreen) |
| `Q` | ซ่อน/แสดง QR Code มุมขวาล่าง |
| `Space` | เล่น / หยุดชั่วคราว |
| `→` | ข้ามเพลง |
| `↑` / `↓` | เพิ่ม / ลดคีย์ทีละ 1 semitone |

---

## 🛠 การแก้ปัญหาเบื้องต้น (Troubleshooting)

- **Mac แจ้งเตือนว่า "cannot be opened because it is from an unidentified developer":**
  ให้กด **Control + คลิกขวา** ที่ไฟล์ `.command` แล้วเลือก **Open** (ทำครั้งเดียว)
- **เปิดคลิปเพลงไม่ได้ / YouTube เปลี่ยนระบบ:**
  ดับเบิลคลิกไฟล์ `scripts/update-ytdlp-mac.command` เพื่ออัปเดต `yt-dlp` เป็นเวอร์ชันล่าสุด
- **เพลงขึ้นแจ้งเตือนให้ยืนยันตัวตน / จำกัดอายุ:**
  ลองตั้งค่า `YTDLP_COOKIES_FROM_BROWSER=chrome` (หรือ `safari`) ในไฟล์ `.env`
- **รันแบบไม่เปิด Tunnel (เฉพาะ Wi-Fi บ้าน):**
  ```bash
  node server/index.js --no-tunnel
  ```
- **รันชุดทดสอบอัตโนมัติ (Unit & Integration Tests):**
  ```bash
  npm test
  ```

---

## หมายเหตุ
โปรเจกต์นี้ออกแบบมาเพื่อความบันเทิงส่วนตัวภายในครอบครัว/กลุ่มเพื่อน กรุณาใช้งานอย่างเหมาะสมและเคารพสิทธิ์เจ้าของผลงานเพลง
