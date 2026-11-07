# Doraemon Monopoly (叮噹大富翁, Gameone 1998) — Phân tích & kế hoạch viết lại bằng tiếng Anh

*Trạng thái: đã giải mã xong định dạng dữ liệu + toàn bộ text + animation + SFX + nhạc CD; luật chơi (kinh tế, di chuyển, lịch, kết tháng, mỏ, 35 sự kiện Tiên nhân, shop, cheat) đã decode từ exe bằng REA + Ghidra; prototype tiếng Anh v0.6 (đủ 42 bảo bối, AI theo bảng gốc) chạy được trên browser.*

## 1. Nguồn

Folder `Game Project/Doraemon/Doraemon Monopoly/`: `Doraemon.bin` (410 MB) + `Doraemon.cue` — ảnh đĩa CD, track 1 là data ISO9660 (209 MB), 10 track audio CD (nhạc nền). Kèm shortcut `taigame.org`.

Đĩa là bộ cài Windows (InstallShield 5): `data1.cab` 158 MB chứa `Doraemon.exe` (856 KB, MSVC, build 21-01-1999) và 53 file dữ liệu. Có cả bộ DirectX 5/6 redistributable.

## 2. Game là gì

* **《叮噹大富翁》 – "Doraemon Monopoly"**, Gameone Systems Limited (Hong Kong), (C) 1998, licensed Fujiko-Pro. Bản trong đĩa là **alpha** (title ghi "Alpha 3.0", About box ghi "Doraemon v2.4a") làm cho **智冠 Soft-World** (Đài Loan) chơi thử — string mở đầu nói rõ điều này.
* Credits: Producer Victor Dao, Lead programmer Samme Ng, programmers Pacess Ho / Pang Chi To, graphics Alex Au / Vincent Wong / Alex Leung / Kit.
* Ngôn ngữ: tiếng Trung phồn thể, văn nói Quảng Đông (唔, 啲, 嘅, 激氣…). UI debug dialog bằng tiếng Anh.
* Thể loại: board game kiểu 大富翁 (Richman) trên bản đồ isometric 2D, 640×480 256 màu, DirectDraw/DirectSound/DirectInput. Tiền tệ là **豆沙包 (dorayaki)**.
* Nhân vật chơi được (7): Doraemon, Nobita, Dorami, Shizuka, Suneo, Gian, Yellow Doraemon. 4 người chơi, mỗi người một màu (xanh dương / xanh lá / đỏ / vàng).
* 8 bản đồ (`map0000–0007`), 8 mini game (`MGame00–07`), 42 bảo bối, 51 sự kiện "Tiên nhân quyển" (仙人圈), ngân hàng, mỏ, cửa hàng bảo bối, in chứng chỉ (A4 BMP), xếp hạng S/A–E.

## 3. Cách phân tích (REA và công cụ thay thế)

* REA trên Mac lúc đầu không có provider phân tích tĩnh (chỉ dùng được `inspect_pe_resources`). Đã cài **Ghidra 12.1.2** vào `Game Project/_tools/ghidra_12.1.2_PUBLIC` (bản 12.1.3/12.1.4 không còn kèm decompiler cho macOS arm64) và thêm `GHIDRA_INSTALL_DIR` vào entry MCP của REA trong `claude_desktop_config.json` (script `_tools/setup-rea-ghidra.sh`). Sau đó `procedure_pseudo_code`, `xrefs`, `resolve_containing_procedure`… của REA chạy bình thường (lần import đầu ~1–2 phút).
* Thay thế trong phiên này: radare2 (disassembly, xrefs) + angr decompiler (patch nhỏ cho lỗi `ntdll.dll` khi gặp prologue SEH) ở container; dữ liệu game giải mã bằng Python (`tools/gameone.py`).
* Quy trình: bin/cue → ISO (bỏ header sector MODE1/2352) → pycdlib bung file → unshield bung `data1.cab` → đọc header container → decompile hàm load (`sub_408903` → `sub_48243b/sub_482629/sub_408735`) và hàm giải nén (`sub_409247`, `sub_4093e2`, `sub_409377`) → viết lại decoder.

## 4. Định dạng dữ liệu (đã xác nhận bằng decoder chạy đúng)

| Thành phần | Mô tả |
|---|---|
| **GameOne container** (hầu hết `.dat/.spr/.bg`) | `u16 version(0)` + chuỗi 64 byte "GameOne Systems Limited\nWritten by Samme NG" + `u16 count` @0x42 + `u8 compressed` @0x46 + 0x1F byte 0 + bảng `u32 offset[count+1]` @0x66 (offset tính từ đầu file). Có thể lồng nhau (strings, voice, mapElem). |
| **Nén** (flag=1) | Mỗi entry: `u32 size` + bit-stream **LZW mã 14-bit cố định, MSB-first**, mã 0–255 literal, 256+ dictionary, kết thúc 0x3FFF, không có clear code, dictionary tối đa 0x3FFE. (Chuỗi ngắn bị "nén" phình to — đúng như quan sát.) |
| **Ảnh nền** `bitmaps.dat` (174), `map*.dat` entry 1, `MGame*.BG` | PCX 8-bit RLE có palette; 24 chứng chỉ A4 là BMP 24-bit. |
| **Sprite** `Sprite1/2.dat`, `*.SPR`, `Fonts.dat`, mapElem | Type `0x8002` (header 6 byte: type, w, h) hoặc `0x8003` (10 byte: + hotspot x,y). Bảng `u16 rowOffset[h]` (tính từ cuối header), mỗi dòng: `u16 len` rồi các run `i16 n`: n<0 bỏ qua −n pixel, n>0 copy n byte. Pixel 0xFF = trong suốt. |
| **Palette** | `mapElem000X.dat` entry 5: 768 byte VGA 6-bit (×4). 8 map dùng chung palette. `mapper.idx` (128 KB) nhiều khả năng là bảng remap màu theo người chơi (chưa xác nhận). |
| **Text** `strings.dat` | 9 container con (36 / 42 / 51 / 136×6 dòng). Ký tự 2 byte `0x80xx–0x82xx` = chỉ số glyph vào `chifont.dat` (747 glyph 16×16 1bpp, không phải Big5); ASCII giữ nguyên; `\N` xuống dòng; `\Cnnn` đổi màu. Đã chép tay bảng 747 glyph (`tools/chifont_map.py`). |
| **Font hệ thống** `sysfont.dat`, `Fonts.dat` | sysfont: bảng offset + glyph; Fonts.dat: 2560 sprite 0x8002 (chữ/số HUD). |
| **Bản đồ** `map000X.dat` | 4 entry: (0) header 0x50 byte + **50×50 ô × 16 byte** (8×i16: 0, elementIndex, flags, groundTile, price, 0, specialKind, 0) + danh sách đường dẫn artwork gốc (map 0 = "Dinosaur"); (1) PCX minimap; (2) 70 int32 (vị trí xuất phát (22,23)…(23,24), vị trí công trình); (3) N bản ghi 87 int32 = vị trí 3 cửa hàng + bảng giá. Flags: `0x40` trống, `0x80` đường đi (`0x85` có vật thể), `0xC0` đất/cây (không đi). `specialKind`: 1 = lô đất mua được (giá 10–140), 5 = shop, 7/8/4/9/10/11/12/14 = ngân hàng, mỏ, rương, vòng lửa, vòng xanh… (gán tên theo artwork — **giả định**). |
| **mapElem000X.dat** | 5 container con + palette: 56 tile nền 80×60 (hình thoi 80×40, 34–37 là tile phát sáng = lô đất), 361 "building" 80×150/200/300 (4 màu × 69 tượng/bệ + decor), 111 vật thể 0x8003. |
| **Animation** `anime.dat` (646), `building.dat`, `events.dat`, `tools.DAT` (285), `MiniGame.DAT`, `MGame*.DAT` | Header (w, h, ?, ?, nFrames) + nFrames chỉ số sprite + bản ghi frame (offset, thời lượng…). Chưa decode hết cấu trúc frame. |
| **Âm thanh** | `Sfx.dat`: 107 WAV (RIFF 22050 Hz 16-bit mono) nén LZW. `voice.dat` 82 MB: 6 nhân vật × 3 container (lời thoại), chưa bung. Nhạc nền = CD audio track 2–11. |

## 5. Hệ thống game (rút từ text, resource, chuỗi trong exe)

* **Lượt & lịch:** biến `Round per day` (=1), `Round per day counter`, tháng kết thúc có "月結" trả thưởng theo số công trình; `Inflation` (1.0), `Bank Interest` (1.2), `Tool shop discount`, `Bank closed for N days`, `Bonus`, `Paid rent total`, `Total punishment fine`.
* **Đất:** mua lô cạnh đường, nâng cấp (bệ → quả cầu → tượng nhân vật chủ sở hữu), bán lại; thu tiền thuê, có "thu gấp đôi", "miễn thuê", "công trình đặc biệt" không mua được.
* **Ô đặc biệt:** 仙人圈 Tiên nhân quyển (sự kiện tốt/xấu, 51 câu), 懲罰圈 vòng phạt, 倒霉地域 vùng xui, 礦山 mỏ (có "growth value", có thể bị đóng 10 ngày), 道具店 cửa hàng (giảm 40%), ngân hàng, Tiên nhân máy (仙人機械人) cho chọn rương.
* **Trạng thái người chơi:** ngủ (zzz), bị thu nhỏ (đi nửa đường), bay (竹蜻蜓), tàng hình, bị cấm mua đất / nâng cấp / mua bảo bối / chơi mini game, đi 2 lần/ngày, trả thuê gấp đôi, xui 8 ngày…
* **42 bảo bối** (nhóm text 1) với thời hạn "即時 / 一次 / 3 ngày / 5 ngày / 8 ngày / đến khi tỉnh": Restoring Light, Robot Girl, Time Cloth, N-S Pole Badge, Cold-Spreading Paper Phone, Date Changer, Shrinking Tunnel, Voodoo Camera, Toy Soldiers, Reverse Pen, Friendship Capsule, Stone Hat, Lucky Gun, Go-Anywhere Cannon, Mini Robot Helper, Raccoon-Dog Suit, Crazy Timer, Bad-Luck Diamond, Invisibility Eye Drops, Lovable Pill, Savings Bee, Relocation Map, Snail House, Soul Guardian, Clone Potion, Amnesia Stick, Sleepiness Gun, Friendship Ring, Lucky Charm, Blind-Spot Star, Magic Cloth, Lost-and-Found Spray, Split-in-Two Knife, Situation Swap Gun, Misfortune Meter, Grudge Headband, Air Gun, Anywhere Door, Bamboo Copter, Shrink Flashlight, Invincible Cannon, Homemade Missile.
* **Mini game:** 8 bộ asset riêng (`MGame00–07`), dialog debug "Select Mini. Game"; chưa phân tích.
* **Debug/dev:** dialog `MODESEL` (windowed mode, debug mode, event selection, game selection), `HUMANINFO` (Money/Bank/Interest, Tool list, Event list, Computer AI), `JUKEBOX`, `SELECTMAP`, `SELECTEVENT`. Registry `SOFTWARE\Gameone\Doraemon`, save `save%04d.dat`, `result.dat`, `Database%04x.dat`.

## 6. Text — đã dịch toàn bộ 945 dòng

`data/strings_en.json` (chỉ EN) và `data/strings_bilingual.json` (ZH + EN, kèm id `group.index`).

| Nhóm | Số dòng | Nội dung |
|---|---|---|
| 0 system | 36 | lời mở đầu alpha, hộp thoại mua/nâng cấp, Tiên nhân máy, 5 bảo bối cơ bản, menu |
| 1 tools | 42 | mô tả bảo bối trong shop |
| 2 sage_events | 51 | câu nói của Tiên nhân (tốt 0–19, xấu 20–50) |
| 3 doraemon | 136 | bộ thoại theo tình huống (slot cố định cho mọi nhân vật) |
| 4 suneo *(suy đoán theo giọng điệu)* | 136 | |
| 5 nobita *(suy đoán)* | 136 | |
| 6 shizuka | 136 | |
| 7 dorami *(suy đoán)* | 136 | |
| 8 gian | 136 | |

Slot thoại (giống nhau ở 6 nhóm): 0 bắt đầu, 1–4 may mắn, 5–11 xui, 12–18 shop/mini game, 25 thua, 27–43 lỗi dùng bảo bối, 44–53 mua/nâng cấp/bán đất, 55–56 cuối tháng, 62–78 phản ứng bảo bối, 79–88 save/in chứng chỉ, 89–100 sự kiện tốt, 102 tỉnh dậy, 104–124 sự kiện xấu, 127–130 bị phạt, 133–135 "Got / Lost / !".

## 7. Bản viết lại tiếng Anh — prototype (`doraemon-en/`, hiện là v0.10.21)

* HTML5 canvas + JS thuần, không build; chạy bằng static server. Data-driven: map JSON, sprite PNG, strings JSON xuất bởi `tools/export_game_assets.py`.
* Có: map 0 Dinosaur render isometric từ dữ liệu gốc (tile, cây, decor, tượng theo màu), 6 nhân vật (sprite đi/quay gốc), 4 người chơi (1 người + 3 AI), xúc xắc → chọn ô cách đúng N bước, mua/nâng cấp/bán đất, tiền thuê, ngân hàng, mỏ, Tiên nhân quyển (16 sự kiện dùng đúng câu gốc), vòng phạt, rương Tiên nhân máy, shop 8 bảo bối có tác dụng thật, trạng thái ngủ/thu nhỏ/bay, kết tháng + xếp hạng, phá sản, thoại nhân vật theo slot, 107 SFX.
* Chưa có: 7 map còn lại, 34 bảo bối, mini game, voice, nhạc CD, AI biết dùng bảo bối, lưu game, Yellow Doraemon, animation theo `anime.dat`.

## 8. Luật chơi đã decode từ exe (REA + Ghidra 12.1.2, phiên 21-10)

Hàm → ý nghĩa (địa chỉ trong `Doraemon.exe`):

| Hàm | Nội dung |
|---|---|
| `FUN_00440a13` | Bước đi trên đường: mỗi ô đi qua đọc `type` (byte +0xC của ô = field6 trong map) và lô đất kề (`FUN_0047e5f9`); chưa có chủ → hộp mua (state 0xA), của mình → nâng cấp (0xB), của người khác → trả thuê (0xE); type ≠ 0/1/6 → ô đặc biệt (0x11). |
| `FUN_0044257a` | Hộp nâng cấp: `cost = ⌊base × {1, 1.5, 2.25, 3.375, 5.0625}[level]⌋`; `level ≥ 4` hoặc `money ≤ cost` → chỉ cho bán. |
| `FUN_00443628` | Bán đất: nhận `⌊base × 1.5^level / 2⌋`, lô về trống. |
| `FUN_0044f281` | Tiền thuê: `base × {0.5, 0.75, 1.125, 1.6875, 2.53125}[level]`; nếu cụm lô kề nhau cùng chủ có n ≥ 2 lô: thuê = n × Σ(thuê từng lô trong cụm). |
| `FUN_00443bb1` | Trả thuê: cờ người trả 0x8000 → trả gấp đôi (hết sau 1 lần); cờ chủ 0x4000 → thu gấp đôi; cờ 0x40000 (Reverse Pen) → đảo chiều, hết sau 1 lần; bảo bối 15 (Raccoon-Dog Suit) → tiền thuê về tay người dùng bảo bối; bảo bối 8 (Toy Soldiers) → sau khi trả, chủ đất bị ru ngủ. Tổng thuê cộng dồn vào `DAT_004cda3c`. |
| `FUN_0044fc48` | Tài sản ròng = tiền + ngân hàng + mỏ + Σ(base × 1.5^level) (lô type 0/1). |
| `FUN_0044442d` | Ô đặc biệt theo type: 7 tung lại xúc xắc (1–6, đi tiếp); 8 dịch chuyển ngẫu nhiên tới ô đường cách ≥ √20 (anim 0x44/0x45); 9 handler khác (`FUN_0043c073`, chưa đọc); 10 jackpot: nhận `Bonus` (50, +50 mỗi lần trúng, >450 reset 50); 11 phạt `(rand(75)+75) × lạm phát` vào quỹ phạt, có Savings Bee (bảo bối 20) thì miễn; 12 nhận cả quỹ phạt; 13 nhận cả quỹ tiền thuê tích lũy; 14 → state 8 nếu có cờ 0x800; 15 kích hoạt vật thể trên ô. Cờ 0x800 ("may mắn") nhân 3 jackpot/quỹ. |
| `FUN_0047f8d6` / `FUN_0047b933` | Giá ô = int16 tại +8 của bản ghi ô (field4), nhân lạm phát rồi ⌊⌋. |
| `FUN_00477271` | Khởi tạo ván: lạm phát 1.0, lãi ngân hàng 1.2, Bonus 50, giảm giá shop 100 %, quỹ 0. |
| `FUN_0048bccf` / `FUN_0048c440` | Save / load game (ghi các biến trên). |
| `FUN_00446f89` | AI chọn hướng: nhìn trước 8 ô theo hướng đang đi (this+0x13C: 0 y−1, 1 y+1, 2 x−1, 3 x+1), đếm lô trống/của mình/của đối thủ, cộng trọng số 42 bảo bối. |

Ánh xạ type ô trong map 0 (field6): 1 lô bán được; 4 mini game; 5 shop; 6 mỏ; 7 tung lại; 8 dịch chuyển; 9 hố bẫy → Unlucky Zone; 10 jackpot; 11 phạt; 12 nhận quỹ phạt; 14 Tiên nhân; 15 decor có animation (xem 8b).

### 8b. Decode thêm phiên 21-10 (chiều): di chuyển, lịch, kết tháng, mỏ, Tiên nhân, shop, cheat

Cách làm: ngoài REA từng hàm, đã chạy `analyzeHeadless` của Ghidra 12.1.2 trong container với script `re/ghidra_scripts/ExportDecomp.java` → xuất **toàn bộ 2 933 hàm** ra `re/Doraemon_decomp.c` (3 MB) + bảng xref, rồi grep/đọc bằng `re/fn.py <addr>`. Nhanh hơn nhiều so với gọi REA từng hàm.

**Kiến trúc state machine.** Mỗi người chơi là object có vtable 35 slot (`0x4b9dcc`, 7 lớp nhân vật kế thừa, override slot 0/2/6/26). Lượt chơi là bảng state `FUN_00481e7c(table, handler, stateId, parentId)` đăng ký trong `FUN_00437978` (bảng riêng cho người và AI): 0 menu đầu lượt → 2 xúc xắc → 7 đi từng ô → 9 xử lý các ô đã đi qua → 0xA mua / 0xB nâng cấp / 0xD bán / 0xE trả thuê / 0xF công trình kề đường / 0x10 ô đặc biệt / 0x11 mỏ / 0x12 shop / 0x14 mini game / 0x8 Tiên nhân / 0x15 dùng bảo bối. Handler nhận `ctx`: `+4` pha (1 vào, 2 ra, mặc định tick), `+8` kết quả (1 = chuyển sang state `+0xC`, 9 = về state cha), `+0x18` tham số.

| Chủ đề | Hàm | Kết luận |
|---|---|---|
| Xúc xắc | `FUN_0043c8eb` (state 2) | `dice = rand(max)+1`, `max = this+0x128 = 6`; khi bị thu nhỏ (status 0x400) `max = 3`. Trong lúc quay, game vẽ sẵn **mọi ô đích có thể tới** với số bước đang hiển thị (`FUN_00439744` đệ quy liệt kê đường đi). Nếu không có đường đúng N bước thì giảm N; N = 0 → quay đầu, không đi. |
| Luật đường đi | `FUN_00439744`, `FUN_00439b94` | Không bao giờ đi lùi; chỉ được rẽ khi đã đi thẳng ≥ 1 ô kể từ lần rẽ trước (`DAT_004b9330 = 1.0`). |
| Chọn hướng | `FUN_0043daf5` (state 7) | **Mỗi ô đi qua, hướng được chọn ngẫu nhiên** trong các lối ra hợp lệ (`do dir = rand(4) while !(mask & (1<<dir))`); ngõ cụt → quay đầu. Mask bàn phím/chuột/joystick (`this+0x10c`, slot 1 của controller) **chỉ được dùng khi bật cheat bit 2** (`DAT_004cae08 & 4`). AI cũng đi ngẫu nhiên; hàm "AI nhìn trước 8 ô" (`FUN_00446f89`) thật ra là chọn bảo bối để dùng. |
| Đi qua ô | state 7 | Đang đi mà ô kề đường là **shop** (type 5, cần ability 0x40, mỗi lượt 1 lần) hay **mỏ** (type 6, mỏ mở và không phải Chủ nhật) thì vào ngay. Gặp người chơi khác hoặc vật thể bảo bối 6 (Shrinking Tunnel) / 37 trên ô kế → đổi hướng. |
| Xử lý sau khi đi | `FUN_00440a13` (state 9) | Duyệt **toàn bộ danh sách ô đã đi qua** theo thứ tự: ô có type ≠ 0/1/6 → state 0x10; rồi **đúng một ô kề** (`FUN_0047e5f9`: ô không phải đường đầu tiên theo thứ tự y−1, y+1, x−1, x+1): lô đất → mua/nâng cấp/thuê; công trình (giá 0) → state 0xF: type 4 = **mini game** (cần ability 0x100), 5 shop, 6 mỏ, 15 kích hoạt vật thể. Map 0 được vẽ để mọi lô (45/45), 3 shop, 3 mỏ, 4 ô mini game đều "kề" theo luật này. |
| Type 9 | `FUN_0043c073` | Hố bẫy: dịch chuyển tới **điểm 3 của map** `(30,29)` = lối vào **Unlucky Zone** (rect 3: x 26–30, y 25–30, cột 5 ô phạt), đặt status 0x400 (thu nhỏ: xúc xắc 1–3, mất ability dùng bảo bối/thu thuê/mini game). Status 0x400 chỉ được xoá khi kết thúc di chuyển **ở ngoài** rect 3 (state 9 enter). Chuỗi Tiên nhân "Off to the Unlucky Zone" dùng cùng điểm này. |
| Type 14 | state 0x10 case 0xe | **Ô Tiên nhân** (cần ability 0x800) → state 8 → `FUN_004166fd`. Type 4 (chuông vàng) = ô mini game; 6 = mỏ (vật thể animation gắn lô); 15 = kích hoạt decor. |
| Ability/status | `FUN_0043a3c3`, `FUN_0043a8bf`, `FUN_0040b261` | Mask 0xfff: 1 dùng bảo bối, 2 được đi, 4 thu thuê, 8 mua đất, 0x10 nâng cấp, 0x20 phải trả thuê, 0x40 vào shop, 0x80 nhặt bảo bối, 0x100 mini game, 0x400 bị tấn công được, 0x800 gặp Tiên nhân; bit cao: 0x4000 thu thuê ×2, 0x8000 trả ×2, 0x10000 chặn sự kiện tốt, 0x20000 chặn sự kiện xấu (dùng 1 lần), 0x200000 bay, 0x800000 đi 2 lần/ngày. Mỗi hiệu ứng (`[10]` mask AND, `[0xb]` OR, `[6]` số ngày) gắn vào người chơi, trừ dần mỗi lượt (`FUN_0040b21a`). Thu nhỏ bỏ bit 1/4/0x100/0x400. |
| Tiên nhân | `FUN_004166fd`, factory `FUN_0040a440` | **35 lớp sự kiện** (0–13 tốt, 14–34 xấu), chọn `rand(35)` lặp tới khi "áp dụng được"; Lucky Charm (28) chỉ nhận tốt; debug dialog `SELECTEVENT`. Biến thể "tất cả mọi người" khi `rand(1000) < 501`. Bảng đầy đủ bên dưới. |
| Shop | `FUN_004a64d7`, bảng shop trong map (`m[3]`, 87 int/shop) | `giá mua = bảng[3+id] × lạm phát × %giảm / 100` (bảng = 0 → không bán); `giá bán lại = bảng[45+id] × lạm phát`. Map 0: 23 bảo bối được bán, giá 30–150; 3 shop cùng bảng. `DAT_004c85f8` = 100 %, sự kiện 13 đặt 60 % trong 10 ngày. |
| Lịch | `FUN_00474525` | Lịch thật: ngày/tháng/năm (`DAT_004cc7a4/a0/a8`, số ngày theo tháng, năm nhuận), thứ `DAT_004cc7ac`; **mỗi ngày = 1 vòng lượt** (`DAT_004c84cc` vòng/ngày, Crazy Timer = 2). Bắt đầu từ ngày hệ thống; **game dài 1–9 năm** (`DAT_004c84d8`, mặc định 1), hết hạn → người giàu nhất thắng (hoặc còn 1 người). Mỗi ngày tự lưu luân phiên 6 slot (`Database000A–000F`). |
| Đầu tháng | `FUN_00474525` → state 300 `FUN_004832a8` | `lạm phát += (rand(20)+40)/100` (tức +0.40…0.59 mỗi tháng!). Thu nhập mỗi người = Σ lô: `giá × lạm phát × {5, 7.5, 11.25, 16.875, 25.3125}[level]` + **10 × số ô đã đi trong tháng** (`this+0x120`, reset về 0). |
| Mỏ | `FUN_00438332`, state 0x11 | Gửi tiền vào mỏ (`+0x2c`); mỗi ngày lãi `+0x30 += gửi × DAT_004c84d4/365` (1.2 = 120 %/năm). Sự kiện 9 tăng rate +(1–10) %, 28 giảm, 31 đóng mỏ 10 ngày (`DAT_004cda48`); mỏ đóng cửa Chủ nhật. Tài sản ròng = tiền + gửi + lãi + Σ giá trị lô. Không có "ngân hàng" riêng trong bản alpha. |
| Ngủ | `FUN_00438bc6/dc9` | `this+0x114 = 1` → bỏ lượt; tỉnh khi hiệu ứng hết (10 ngày) hoặc sự kiện 10 / bảo bối. Có Mini Robot Helper (14) thì robot chơi thay. |
| Time Machine | sự kiện 33, `FUN_004139d0` | "Cỗ máy thời gian mất kiểm soát" = **load lại một autosave** trong 6 ngày gần nhất → cả ván quay ngược thời gian. |
| Cheat | `FUN_00404423`, bảng `DAT_004c1074` | Gõ chuỗi phím (scan code DirectInput): `GO2DINGDONG` (bit 0), `GO2MOREMONEY` (1), `GO2DOCTOR2` (2: tự chọn hướng bằng phím và phím 2–0 đặt số xúc xắc), `GO2ALLTOOLS` (3), `GO2HIDDENCHAR` (4: Yellow Doraemon). |

**35 sự kiện Tiên nhân** (id = lớp trong exe; "all" = có biến thể cho mọi người; thời hạn 10 ngày):

| id | Tốt | Nội dung (hàm apply) |
|---|---|---|
| 0 | ✓ | Tặng 1 bảo bối ngẫu nhiên trong 42 (trừ 33; 10/19/27 khi có ability 0x4000000) |
| 1 | ✓ | Đi 2 lần/ngày (status 0x800000) |
| 2 | ✓ | Thu thuê ×2 (0x4000) |
| 3 | ✓ | Tặng 1 lô trống ngẫu nhiên (thử 100 lần) |
| 4 | ✓ | Nâng 1 lô của mình lên 1 cấp |
| 5 | ✓ all | May mắn: thu thuê ×2 + miễn 1 sự kiện xấu (0x24000) |
| 6 | ✓ | Miễn trả thuê (bỏ bit 0x20) |
| 7 | ✓ | Miễn bị tấn công (bỏ 0x400) |
| 8 | ✓ all | Tặng 1000 × lạm phát |
| 9 | ✓ | Lãi mỏ + (rand(10)+1) % |
| 10 | ✓ | Đánh thức tất cả |
| 11 | ✓ | Mini game (state 0x14) |
| 12 | ✓ | 100 × lạm phát mỗi lô có công trình (level ≥ 1) |
| 13 | ✓ | Shop giảm 40 % trong 10 ngày |
| 14 | ✗ all | Không được dùng bảo bối (bỏ bit 1) |
| 15 | ✗ | Không được đi (bỏ bit 2; text nói "4 vòng", field thời hạn = 10) |
| 16 | ✗ | Không thu được thuê (bit 4) |
| 17 | ✗ | Không mua được đất (bit 8) |
| 18 | ✗ | Không nâng cấp được (0x10) |
| 19 | ✗ | Không vào shop (0x40) |
| 20 | ✗ | Không mini game (0x100) |
| 21 | ✗ | Ngủ (tỉnh khi hiệu ứng hết) |
| 22 | ✗ all | Thu nhỏ (status 0x400 + bỏ bit 1/0x40/0x100) |
| 23 | ✗ all | Xui: trả thuê ×2 + chặn sự kiện tốt (0x18000) |
| 24 | ✗ all | Trả thuê ×2 (0x8000) |
| 25 | ✗ all | Phạt 500 × lạm phát (thời hạn 11) |
| 26 | ✗ all | Mất 1 bảo bối ngẫu nhiên |
| 27 | ✗ | Động đất: phá các pháo/tên lửa (vật thể kind 2/3) của 1 người ngẫu nhiên |
| 28 | ✗ | Lãi mỏ − rand(20) % |
| 29 | ✗ | Trả 100 × lạm phát mỗi pháo (kind 3) |
| 30 | ✗ all | Đày vào Unlucky Zone |
| 31 | ✗ | Đóng mỏ 10 ngày |
| 32 | ✗ | Mỗi công trình nộp: L1 20, L2 30, L3 50, L4 70 (pháo 200, kind 2 250) × lạm phát |
| 33 | ✗ | Time Machine: load autosave cũ |
| 34 | ✗ | Chia đều tiền mặt |

Mỗi sự kiện xấu có "giá trị" 100–2000 (`[0xe]`): bảo bối 34 Misfortune Meter đổi nó thành tiền đền bù × lạm phát.


### 8c. Animation, SFX, nhạc CD (phiên 21-10, trưa)

**`anime.dat`** (646 entry, container nén LZW; parser `FUN_00401040`, vẽ `FUN_00401827`): mỗi entry = `u32 recOffset, u32 nFrames, u32, u32, u32 nSprites, u32 sprite[nSprites]`, rồi các record 7×i16 `(frame, slot, x, y, layer, dx, dy)`. `slot < 0x8000` → vẽ `sprite[slot]` tại `ô + (x + hotspotX − 40, y + hotspotY)` (hotspot trong header sprite 0x8003); `layer 1` = bóng; `dx, dy` = độ dời màn hình của nhân vật trong frame đó (16 frame đi = đúng 1 ô). `slot 0x8000|0` / `|200` = phát âm thanh `x`; `|n` khác = event (0x67/0x68 báo "xong nửa bước"); `0xffff` = hết. Bảng theo nhân vật nằm trong constructor từng lớp (`FUN_00450e29` Doraemon, `451ab6` Nobita, `452fd3` Dorami, `4520d8` Shizuka, `4529d9` Gian, `45360e` Suneo, `4514a1` Yellow Doraemon): `this+0x148` = 13 state × 4 hướng (0 y−1, 1 y+1, 2 x−1, 3 x+1) × entry id; `+0x218` = biến thể thu nhỏ (qua Shrinking Tunnel). State: 0 đi, 1 bay (Bamboo Copter), 3 đứng, 4 ngủ, 5 vui, 6 buồn, 7 hạ xuống (sau dịch chuyển), 9 bay lên (warp), 10 rơi xuống hố (`FUN_00439064(p, n)` đặt state một lần). Exporter: `tools/export_anim.py` → `data/anim.json` + `assets/anim/` (3 843 sprite).

**SFX** (`Sfx.dat`, 107 WAV; gọi qua `FUN_004aaa70(x, y, id)` / `FUN_004aabf4(id)`): 11 xác nhận (menu Move, hộp mua, mỏ), 12 menu bảo bối, 13 mở shop, 16 mini game, 47 mua đất, 52 nâng cấp, 53 bán, 54 dịch chuyển (warp/hố/bảo bối), 74 trả thuê, 75 không đủ tiền, 76/82 hộp thoại Tiên nhân, 79/80 mua/bán ở shop, 93 nhập cheat đúng, 0/21/22 màn title. Các ô jackpot/phạt dùng voice line thay vì SFX.

**Nhạc CD** (10 track audio trên đĩa; `FUN_00403f80(track, loop)` → MCI): bàn cờ = track `2 + (tháng % 2)` (đổi mỗi tháng), 2 title/setup, 4 thắng, 5 mini game, 6 thua (jingle 8 s), 7 mỏ, 8 shop, 9 kết tháng, 10 xếp hạng/chứng chỉ, 11 credits (14 s). Bóc bằng `tools/extract_cd_audio.py` (đọc sector 2352 byte theo `.cue`, ffmpeg → MP3) vào `doraemon-en/assets/music/`.

Prototype v0.4 dùng cả ba: animation gốc (đi/đứng/ngủ/vui/buồn/warp/rơi/thu nhỏ), SFX đúng id, nhạc theo ngữ cảnh (nút 🔊 để tắt).

### 8d. 42 bảo bối (phiên 21-10, chiều)

Factory `FUN_0048d830(id)` tạo 42 lớp (vtable `0x4ba624`…`0x4bb8b8`); mỗi lớp là một effect object gắn vào người chơi (`+0xec` hiệu ứng bảo bối, `+0xfc` hiệu ứng Tiên nhân) với hook riêng: slot `0x38` sửa mask ability, `0x40` khớp bit khi bị chặn (`FUN_0043a49e`), `0x44` "là vật thể loại n" (dùng cho Shrinking Tunnel 6 / Anywhere Door 37 đặt trên ô), `0x60` kích hoạt, `0x24` kết thúc, `0x4c/0x50/0x54` thông tin hiển thị ở shop, `0x68` nạp từ save. Logic từng lớp (1–5 KB mỗi lớp, 25 lớp còn lại) **chưa đọc hết**; prototype v0.5 cài 25 bảo bối này theo mô tả gốc trong `tools.DAT` (đánh dấu `[per text]` trong `game.js`), các số đã có từ exe thì dùng: Raccoon-Dog Suit chuyển tiền thuê về người dùng (`FUN_00443bb1`), Toy Soldiers ru ngủ chủ đất sau khi trả thuê, Misfortune Meter đền bù = giá trị sự kiện xấu × lạm phát (`FUN_0043a8bf`, bảo bối 0x22), Crazy Timer = 2 vòng/ngày (`DAT_004c84cc`), Shrinking Tunnel đổi biến thể sprite thu nhỏ (`this+0x124`).

Đơn giản hoá: Clone Potion / Split-in-Two Knife = thêm 2 / 1 lượt đi mỗi ngày (bản gốc tạo nhân bản đi riêng); Mini Robot Helper = khi ngủ vẫn đi và chỉ mua/nâng cấp; Grudge Headband = nạn nhân chỉ gặp sự kiện xấu; thời gian ngủ do Toy Soldiers = 2 ngày (giả định).

### 8e. AI của máy (phiên 21-10, chiều muộn)

Mỗi lớp nhân vật gọi một hàm khởi tạo bảng AI (`FUN_00446c4a` Doraemon … `FUN_00446efc` Yellow Doraemon) chép 4 bảng từ `.data` vào object: `+0x31c` 5 byte (xác suất chọn nhóm bảo bối 1/2/3 mỗi lượt), `+0x324` 7 int, `+0x3e8` **128 int trọng số `w[]`**, `+0x340` **42 int ưu tiên bảo bối** (giảm 16 khi dùng, +1 mỗi lượt). Đã xuất ra `data/ai.json`.

| Quyết định | Hàm | Luật |
|---|---|---|
| Mua đất | `FUN_0044b4e8` (state 0xA của AI) | điểm = −20 + (giá<26 ? w0 : giá<51 ? w1 : 0) + (giá>49 ? w2 : 0) + (tiền<800 ? w3 : 0); >0 mua, =0 tung đồng xu, <0 không; phải đủ tiền. |
| Nâng cấp / bán | `FUN_0044ba36` | Nếu nâng cấp được → **luôn nâng**. Chỉ khi hết cấp/không đủ tiền: bán nếu tiền < w4 hoặc tiền mỏ < w5, nhưng giữ nếu có ít hơn w6 lô. |
| Mỏ | `FUN_0044bed2` | Giữ tối thiểu w7 tiền mặt (15 000–40 000 → gần như không gửi ở đầu ván); gửi w8 % (sau ngày 15: w9 %) của tiền + mỏ. |
| Shop | `FUN_0044c33f` | Duyệt bảo bối theo ưu tiên giảm dần, ngân sách = w11 % tiền mặt, tối đa w10 món, không mua món đang có. |
| Dùng bảo bối | `FUN_00446f89` (state 0 của AI) | Mỗi lượt: chọn nhóm bảo bối theo xác suất `+0x31c` (bảng nhóm `DAT_004c6f04`: 1 tấn công, 2 dùng được mọi lúc, 3 khác); có < 10 lô thì 50 % bỏ qua. Nhìn trước 8 ô theo hướng đang đi, đếm % lô trống / của mình / của người khác; xếp hạng người chơi theo tài sản. Với từng bảo bối đang có (theo ưu tiên): điểm mặc định −10, các điều kiện riêng đặt = 10 hoặc cộng trọng số (ví dụ Robot Girl: % lô người khác ≥ w19; Date Changer: tiền < w34; Reverse Pen: % lô người khác ≥ w44 và đang phải trả thuê, +w45 nếu bị trả gấp đôi; Time Cloth: lô ngay trước mặt của người khác cấp L → w[21+L] − 10; mục tiêu chọn theo w: 1 = hai người giàu nhất, 2 = hai người nghèo nhất, 3 = ai đang mặc Raccoon-Dog Suit). Điểm > 0 → dùng ngay, ưu tiên món đó −16. Bảng luật từng bảo bối: `data/ai.json → rules` (xuất tự động từ decomp). |

Prototype v0.6 dùng đúng các bảng và luật trên (`aiLandScore`, `aiUpgrade`, `aiTools`, shop/mỏ trong `game.js`). Chưa decode: AI chọn hướng ở ngã ba (bản gốc cũng ngẫu nhiên nên không cần), AI khi gặp hộp thoại Tiên nhân (không có lựa chọn).

### Prototype v0.3 áp dụng gì, còn giả định gì

Đã áp dụng toàn bộ bảng trên: đi ngẫu nhiên có xem trước ô đích (bật cheat GO2DOCTOR2 trong màn chọn nhân vật để tự click đích), xử lý mọi ô đi qua + đúng 1 ô kề, shop/mỏ khi đi ngang, Unlucky Zone + thu nhỏ, lịch thật + lạm phát + thu nhập đầu tháng + thưởng bước đi, mỏ lãi theo ngày (đóng Chủ nhật), 35 sự kiện Tiên nhân (11/27/29 đánh dấu "không áp dụng được" vì chưa có mini game và pháo), shop theo bảng giá gốc + bán lại, Time Machine bằng snapshot 6 ngày, 17 bảo bối có tác dụng.

Còn giả định: tiền khởi đầu 1000 (màn setup chưa decode); phá sản (exe chưa đọc); thời hạn sự kiện 15 để 4 ngày theo text; 25 bảo bối cài theo mô tả (8d); mini game.

### 8f. 8 bản đồ (phiên 21-10, tối)

`tools/export_map.py N` xuất `map000N.dat` + `mapElem000N.dat` ra `assets/mapN/` + `data/mapN.json` (cùng format map0). Mỗi map có palette riêng (mapElem entry 5), bộ tile đất riêng, 276 marker đất giống nhau về chỉ số. Aux block: `aux[0]` là **số map** (không phải hướng); 4 ô xuất phát là `(aux[1],aux[2]) … (aux[10],aux[11])`; điểm 3 (Unlucky Zone) ở 17–19, rect 3 ở 44–49. Tên map là do mình đặt (bản alpha không có tên):

| # | Tên | Kích thước | tile | đất | shop | Ghi chú |
|---|-----|-----------|------|-----|------|---------|
| 0 | Dinosaur Age | 50×50 | 56 | 45 | 3 | khủng long, nham thạch |
| 1 | Snow Land | 40×40 | 40 | 49 | 3 | tuyết, người tuyết, nhiều ô FINE/JACKPOT |
| 2 | Jungle Camp | 50×50 | 104 | 45 | 2 | rừng, lều trại |
| 3 | Wild West | 60×60 | 40 | 62 | 3 | sa mạc, xương rồng |
| 4 | Nobita's Town | 50×50 | 64 | 68 | 2 | phố nhà, trường học |
| 5 | Future City | 50×50 | 32 | 43 | 4 | thành phố tương lai, 4 shop |
| 6 | Four Seasons | 80×80 | 528 | 86 | 3 | 4 góc 4 mùa, lâu đài bay giữa trời |
| 7 | Sky Castle Land | 80×80 | 528 | 99 | 3 | rừng + phố + lâu đài bay |

Game: chọn Board ở màn setup; tải tile/decor/marker theo map đã chọn (`loadMap`), tên map hiện trên lịch. Bảng giá shop (24 bảo bối) giống hệt nhau ở mọi shop của cả 8 map. Bỏ remap elem 238/239→332 (chỉ map0 cần, và thực ra cũng vẽ được). Đã auto-play thử map 3 và 6 không lỗi.

### 8g. 8 mini game (phiên 21-10, tối)

Lobby (`FUN_00418530`, `MiniGame.SPR/DAT`): ai còn sống, không ngủ, có ability 0x100 thì tham gia. Chọn game ngẫu nhiên trong 8 game, **không lặp lại cho đến khi chơi đủ 8** (bitmask `DAT_004cc59c`); bản debug có hộp thoại `SELECTGAME`. Chuỗi state: 0 title → 1 (game-specific intro) → 2 → 10 "push button" → 11 → 3 READY/GO → 4 chơi → 5 FINISH → 6 RESULT (xếp hạng theo prize+bonus) → 7 → 8 dọn → 9 thoát. Tiền thưởng = `lobby+0x38[i]` cộng thẳng vào tiền (`FUN_00445ca5`), cột `+0x48` (bonus) chỉ hiện ở bảng xếp hạng (bản remake trả cả hai — `[ASSUMPTION]`). Người thắng (prize lớn nhất) nói line 17, lúc vào nói line 16. Nhạc track 5. Đồng hồ: 30 tick = 1 nấc kim → coi 30 tick = 1 s; "Hurry Up" khi còn 300 tick.

Asset: `MGame0N.SPR` (sprite RLE + ảnh PCX có toạ độ màn hình trong header), `MGame0N.DAT` (bảng animation cùng format `anime.dat`), `MGame0N.BG` (PCX 640×336/480 kèm palette). Nhân vật trong mini game là "hình nộm" đầu tròn 4 màu (xanh/lục/đỏ/vàng theo thứ tự người chơi), không phải sprite nhân vật. Mỗi nhân vật có **skill** (bảng trong ctor mọi game): Doraemon 3, Nobita 5, Dorami 1, Shizuka 4, Gian 3, Suneo 2, Yellow 3 (nhỏ = giỏi). Hằng số thưởng là float ở `0x4b9xxx` nhân với lạm phát `DAT_004c84d0`.

| # | Game (tên tự đặt) | Luật decode | Thưởng |
|---|---|---|---|
| 0 | Dorayaki Catch | 45 s. 8 vật rơi: x = rand(544)+48, chờ rand(40)+1 tick, rơi 6 px/tick; 1/4 là chai (choáng tới hết anim). Bắt khi tâm vật trong [y+46, y+66] và trong vùng túi (phải/trái theo hướng). Đi 6 px/tick, x ∈ [6, 534]. AI chỉ xét vật trong làn 160 px của mình (`FUN_0041ea36`). | số bánh × 22 × infl |
| 1 | Flag Up, Flag Down | Trọng tài (màu xám) mỗi 40 tick lật 1 cờ (bit0 đỏ, bit1 xanh); 1/3 là **lừa** (anim chạy nhưng pose giữ nguyên, không chấm). Lật thật: giữ 20 tick rồi chấm tất cả; ai lật xong mà pose ≠ trọng tài → X, loại. Timer 450 tick ×3. AI (`FUN_00421128`) mất nhánh khi decompile → mô phỏng theo skill. | số lần đúng × 20 × infl |
| 2 | 220 m Dash | 30 s, đường 0x21b0 px. Bấm A rồi B = 1 bước: tốc độ +8 (nếu <16) hoặc +2, mỗi tick −1; lắc ngang ngẫu nhiên ±30. Camera theo người dẫn đầu (−0xe0, dời ≤ 0x20/tick). AI: 1/3 cơ hội bấm mỗi tick. | bước/4 × 6 × infl; về nhất/nhì/ba +300/200/100 × infl; bonus (thời gian còn)/10 × infl |
| 3 | Sprint to the Camera | 15 s. Bấm A/B luân phiên; mỗi 20 bước nhân vật lớn thêm 1 cỡ (11 cỡ), đèn flash mỗi bước đúng. AI bấm với xác suất 1/(skill+2). | bước/4 × 7 × infl |
| 4 | Birthday Cake Dash | Như #2 nhưng 1 nút chạy (nhấn-thả = 1 bước), nút kia nhảy (−2 tốc độ). Băng rôn "Happy Birthday" chạy ngang sau rand(6)×30+1 tick, rồi 4 món rơi theo 4 làn (2 bánh +20 bonus thời gian, 2 hộp quà → ngã trừ khi đang nhảy), lặp lại. | như #2 |
| 5 | Janken Machine | 45 s. Máy ra tay (0 búa, 1 bao, 2 kéo) — người chơi có 90 tick đổi tay (B) và ra (A); chỉ **thắng** mới tính (hoà = thua), hiện O/X 60 tick rồi ván mới. AI (`FUN_004290a1`) theo skill. | số ván thắng × 25 × infl |
| 6 | Gadget Ladder | 20 s. Mỗi người 1 cột thang, mỗi hàng 2 hộp bảo bối (icon rand(16), khác nhau); mũi tên chỉ hộp mục tiêu; chọn trái/phải đúng → trèo lên, +1; sai → nhấp nháy 20 frame. | số hộp đúng × 20 × infl |
| 7 | Trampoline to Space | 45 s. Bật khi bạt lò xo nén hết: bấm ở frame f: f<10 → +2f+10, f=10–11 → +40, f≥12 → 30−2f (lực); mỗi lần chạm lực −10 (tối thiểu 5). Bay: h += v (≤48), v −1/tick. Nút kia bắt dorayaki khi ở gần (h−120..h+32). Cao độ = h/33 "km". | (best km/4) × 10 × infl; bonus số bánh × 20 × infl |

Remake: `js/minigames.js` (lobby + 8 game, 30 tick/s, canvas 640×480, panel gốc `MiniGame.SPR#64`), asset `assets/mg/`, bảng anim `data/mg.json` (`tools/export_minigames.py`). Người chơi P1 dùng ◀ (Left/Z/A) và ▶ (Right/X/S) hoặc chạm nửa trái/phải màn hình; 3 máy chơi AI. Ô GAME trên bàn cờ và sự kiện Tiên nhân 11 gọi `miniGame()`.

Chỉnh sau khi chơi thử (v0.8.1–0.8.6): game 6 đặt mũi tên ở hàng cách 2 hàng và bảo đảm hàng kế có đúng 1 hộp trùng (exe so icon theo ring 14 ô, decompile chưa rõ hoàn toàn); game 5 kéo dài thời gian chọn 90→150 tick; game 7 bạt ở y=136, người bay y=0x150−h, dorayaki ở (k+1)·334−37 như exe; AI game 3 bấm nút ngẫu nhiên như exe; game 0 chọn clip quay người theo hướng cũ. Dữ liệu alpha có lỗi: map0 ô (15,22) ghi element 2 thay vì mảnh đầu T-rex 341 (vá trong `export_map.py`), nhiều ô "void" trong bàn không có tile (remake lấp bằng tile gần nhất).

### 8h. Setup, phá sản, perk nhân vật, đối chiếu 44 lớp bảo bối, voice (phiên 22-10)

**Setup ván**: bản alpha không có màn chọn tiền/số năm trong game; các hộp thoại Windows `MODESEL` (full screen/cửa sổ, 1 hay nhiều tay cầm, 3 checkbox debug `DAT_004cda00/004c1430/004c6f00`), `SELECTPLAYER`/`HUMANINFO` là tool debug. Tiền khởi đầu nằm cứng trong ctor nhân vật: **1000** (0x447a0000) cho mọi người, riêng **Gian 2000**. Thời hạn ván = 1 năm (bảng `DAT_004cc7a0`).

**Perk nhân vật** (bit OR vào status `+0x2f8` trong ctor, không bao giờ mất): Nobita `0x11000000` — Air Gun **luôn trúng** (`FUN_004a09cf`) và **không thể tấn công Shizuka** (`FUN_0044ed7e`, Shizuka mang `0x20000000`); Gian `0x4000000` — không mua/dùng được 3 bảo bối "tình bạn" 10 Friendship Capsule, 19 Lovable Pill, 27 Friendship Ring (`FUN_0040b809`); Suneo `0x8000000` — dùng trong `FUN_0043daf5` khi đi ngang người khác (chưa rõ tác dụng, có thể là animation); Doraemon/Dorami/Yellow không có.

**Phá sản** (`FUN_00474525` → `FUN_0043b38c` → `FUN_00453d9c`): được phép âm tiền. Mỗi ngày mới, ai âm tiền thì đếm +1 (về ≥0 thì reset về 0, có cảnh báo hiện lên); **đủ 15 ngày âm liên tiếp** → bị loại: mọi đất trả về trống (gỡ marker, phá pháo/tên lửa trên đất), xoá bảo bối, status |= 0x80000000, người còn lại nói line 59. Ván kết thúc khi không còn ai, hoặc người thật bị loại hết (trừ khi cả 4 là máy). Không có bán đất cưỡng bức.

**44 lớp bảo bối** (factory `FUN_0048d830`, Ghidra gán nhầm 26 ctor thành `CControlBar::CControlBar`; bảng ctor → `re/tool_classes.json`, in bằng `re/fnc.py`): mỗi lớp có bảng `[0x1b]` số ngày, `[0x1d]` mask ability, `[0x1e]` status OR, `[0x15]` loại. Lớp 42 = hiệu ứng "ngủ 5 ngày" (Toy Soldiers gán cho chủ đất), lớp 43 = hiệu ứng thu nhỏ 5 ngày. Khác so với bản `[per text]` cũ, đã sửa: Lucky Gun = khi bóp cò rand(1000)<251 → xui (pay ×2 + chặn sự kiện tốt), còn lại hên (collect ×2 + chặn 1 sự kiện xấu), 8 ngày; Grudge Headband = pay ×2 + chặn sự kiện tốt (0x18000) 8 ngày; Soul Guardian thêm miễn tiền thuê; Bamboo Copter còn bỏ cả trả thuê/shop/nhặt (mask 0xf07); Air Gun 30 % trúng (Nobita 100 %); Sleepiness Gun chọn 2 người: đánh thức 1, cho 1 ngủ 5 ngày; Toy Soldiers cho chủ đất ngủ 5 ngày (không tác dụng nếu đang ngủ hoặc cũng có lính); Voodoo 10 ngày. Đọc xác nhận đúng: Restoring Light (−1 cấp + gỡ pháo/tên lửa), Time Cloth (đất trống), Relocation Map (đổi cả record đất), Savings Bee/Lost-and-Found (status 0x80000 = miễn ô FINE), Date Changer (xem 8i: xác nhận = kết tháng ngay cho riêng người dùng). Clone Potion / Split Knife (`FUN_0049ad26`, `FUN_0049b7db`, `FUN_0049e1db`): chỉ tạo 3 (hoặc 1) sprite bản sao đi theo sau người chơi 5 ngày (callback `FUN_0049bf52` chỉ chép animation của người dẫn), **không có luật nào trong game hỏi effect 24/32** (`FUN_0043a604` chỉ được gọi với 3,7,8,0xb,0xe,0xf,0x11,0x12,0x14,0x19,0x1b,0x22,0x23,0x26) → thuần trang trí; remake bỏ "đi thêm lượt", vẽ bản sao đi theo. Perk Suneo `0x8000000` (`FUN_0043daf5` @36388): ai đi ngang ô Suneo đứng, hoặc Suneo đi ngang ai, thì người kia trả Suneo **20 × lạm phát** (float `0x4b9ab0`), trừ khi một trong hai đang bay.

**voice.dat** (82 MB): 6 container (nhân vật 0–5 theo `FUN_00454bf0`: Doraemon, Nobita, Dorami, Shizuka, Gian, Suneo), mỗi cái 3 nhóm: nhóm 0 = 84 clip = **thoại theo đúng chỉ số line** (`FUN_0044dcc9` gọi `FUN_004aaa70(char, 0, line)`), nhóm 1 = 64 WAV thô (giọng menu: `FUN_0043c3d0` phát 0xb–0xf theo lựa chọn Move / Use Tool / System / Map / Statistics — remake phát 11/12/15), nhóm 2 = 42 clip = **gọi tên bảo bối** theo id (`FUN_0048fd3c`). WAV PCM 16-bit mono 22 kHz, nén LZW như sprite. `tools/export_voice.py` → `assets/voice/<char>/l_NNN.ogg`, `m_NNN.ogg`, `t_NNN.ogg` (14 MB). Remake: `say()` tra line theo text → phát `l_`, `applyTool` phát `t_`; tắt chung với 🔊.

### 8i. Save/Load, dọn giả định còn lại (phiên 22-10, đêm)

**Save game** (`FUN_0048bccf` ghi, `FUN_0048c440` đọc, cửa sổ System `FUN_0048986e…`, màn Load ở title `0x4166fd` vùng 53035): 6 slot `Save000–005.dat`; slot 5 = **autosave** — `FUN_00474525` (ngày mới) gọi `FUN_0048bccf(5)` và thêm 1 bản debug `Database%04x.dat` xoay vòng 6 file (`DAT_004cda4c`). Định dạng: header 0x50 byte (`"Doraemon save data"`, version 0x102, 20 byte tên ván `DAT_004cc7a0`, ngày `DAT_004cda20`, 4 id nhân vật) + body = chuỗi block có 4 byte độ dài (block toàn cục 0x98 byte: ngày, lạm phát, `DAT_004c84cc/d0/d4/d8`, pot…; 4 block người chơi `FUN_0044fec0`; block đất `FUN_0047d9d3`), XOR từng byte với chỉ số (`b[i] ^= i`). Cửa sổ System: nút 0 Save (hỏi overwrite = line 0x55 của nhân vật, báo "Saved!" 0x51 / lỗi 0x52), 1 Load (cờ `DAT_004cda34 |= 2` → state 0xd3 nạp lại), 5 Quit (cờ 8, hỏi 0x56), thêm 2 thanh volume (mixer API). Slot trống hiện "EMPTY", sai version hiện "Incorrect save ver.". Remake v0.9.3: 5 slot + Auto trong `localStorage` (nội dung = snapshot Time Machine + map/độ dài ván/turn), nút **System** ở menu lượt (voice menu 13), Export/Import JSON, title có **Load game**; nạp giữa ván bằng cách reload trang với `sessionStorage`.

**Giả định đã dọn:** (1) Mini game: bản bảng chỉ trả `+0x38` (prize), `+0x48` (bonus) chỉ cộng ở chế độ mini game độc lập (`FUN_0045c5fc`, `DAT_004cc7b4`) → remake chỉ trả prize. (2) Date Changer: `FUN_00492dcf` fade màn rồi đặt cờ `DAT_004cda34 |= 0x10` → `FUN_00474525` nhảy thẳng sang state 300 (màn kết tháng `FUN_00475a8d`), gọi `vt+4(player)` = chỉ tính thu nhập cho người dùng (bình thường ngày 1 gọi `vt+4(0)` = tất cả) → đúng cách remake đang làm. (`DAT_004caf80` hoá ra là hướng fade palette, không phải cờ lịch.) (3) Sự kiện Tiên nhân 15 (`FUN_0040e7f5`): effect thường, mask ~2 (cấm Move), `[6]=10` ngày như mọi sự kiện — "bốn vòng" trong text chỉ là lời thoại → remake dùng 10 ngày. (4) SFX 4/5 cho jackpot/phạt là bổ sung của remake (exe chỉ phát voice line). Còn 1 giả định: AI game giơ cờ (`FUN_00421128` decompile mất nhánh).

**Tượng trên đất** (`building.dat`, 276 sprite = 4 khối màu × 57 + 48 sprite vật thể/shop/mỏ; công thức `FUN_0047f5a2(board, màu×0x39 + …)` @44263, @7163): cấp 0 = tấm nền màu (index 0), cấp 1 = 1+h, cấp 2 = 5+h (bi nhỏ), cấp 3 = 9+h (bi lớn), cấp 4 = **13 + id nhân vật×4 + h** = tượng **nhân vật của chủ đất** (thứ tự Doraemon, Nobita, Dorami, Shizuka, Suneo, Gian, Doraemon vàng), h = hướng ra đường của ô (`FUN_0047edd1`: bit trên/dưới/trái/phải; nhiều cạnh giáp đường thì chọn trục có ít ô trống hơn, lấy bit thấp nhất). Bản remake trước v0.9.5 dùng sai bước 69 và xoay tượng như animation → Shizuka hiện tượng Doraemon; đã sửa.

**Hiệu ứng bảo bối** (`Tools.dat` = `DAT_004cc810`, cùng định dạng `anime.dat`, sprite lấy từ `Sprite1.dat`): mỗi lớp bảo bối giữ id animation ở `+0x10/+0x14/+0x18` (ctor `param_1[4..6]`), khi dùng tạo object `FUN_00481116(…, Tools.dat, Sprite1, id, …)` đặt tại ô người dùng (`FUN_00480db7`); Shrinking Tunnel = 0x15 + hướng (4 biến thể, giữ frame cuối = cái ống), Anywhere Door = 0x2f + hướng (0x31 = mở cửa), Date Changer 0x39 (đồng hồ 163 frame), Raccoon-Dog Suit 0x46 (trăng + tanuki), Restoring Light 0x37… Bảng id → `tools/export_tools_anim.py` (50 entry, 1 864 sprite mới, `data/toolanim.json`). Cannon/Missile trên đất là sprite `mapElem` 266 + màu + hướng×4 / 282 + màu (@44280). **AI game giơ cờ** (`FUN_00421128`, gọi mỗi tick): bảng (phản xạ, chính xác) theo nhân vật `FUN_00420b94` = D(3,4) N(5,5) Dorami(1,1) Shizuka(4,2) Suneo(3,3) Gian(2,4) Vàng(3,4); hành động khi `rand(cửa sổ)==0` (cửa sổ = phản xạ×2+8 lúc trọng tài đứng, +6 lúc phất, +0 lúc giữ) hoặc khi roll lỗi `rand((6−chính xác)×20)==0` (×60 khi trọng tài giả) — roll lỗi thì bấm nhầm nút; mục tiêu luôn là tư thế thật của trọng tài → phán xét chỉ lúc trọng tài giữ xong (remake bỏ phán xét tức thì). Hết giả định.

**v0.9.10–0.10.0:** mỗi lượt đi chỉ xử lý một lần mỗi lô đất (12 lô ở map 0 giáp 2 ô đường — exe hỏi mua rồi hỏi nâng cấp cùng lượt; remake bỏ); hot-seat nhiều người chơi (4 hàng Human/Computer ở màn setup, mini game chia phím P1 mũi tên, P2 A/D, P3 J/L, P4 numpad 4/6). Chơi online qua mạng chưa làm (cần server/WebRTC).

**Túi bảo bối khởi đầu, nhân vật ẩn, cheat** (phiên 22-10 tối): ctor Doraemon `FUN_00450e29` và Dorami `FUN_00452fd3`: nếu checkbox debug `DAT_004cda00` tắt (chơi thường) thì rút ngẫu nhiên **22 bảo bối khác nhau** từ pool 25 món `DAT_004c6c74` = {0,1,3,4,6,9,11,12,14,16,17,19,22,25,26,27,28,30,31,32,34,36,37,38,41}; Doraemon vàng `FUN_004514a1` (char id 6) có **đủ 42 món**; Nobita/Shizuka/Jaian/Suneo bắt đầu tay không. Màn chọn nhân vật có 7 ô (`DAT_004cd58c[i]`: ô 0 Doraemon, 1 Nobita, 2 Dorami, **3 Doraemon vàng**, 4 Shizuka, 5 Suneo, 6 Jaian); mask ô bị khoá `DAT_004cd8f4` khởi tạo = 0x88 (ô 3 khoá) trừ khi 6 bộ đếm `DAT_004cd798…7ac` đều ≠ 0 và tổng chia hết cho 6 (ý đồ: chơi xong với đủ 6 nhân vật) — **bản alpha không bao giờ ghi 6 bộ đếm này**, nên thực tế chỉ mở bằng cheat. Bảng cheat `DAT_004c1074` (chuỗi scancode DirectInput, gõ trên bàn phím): `GO2DINGDONG` (bit 0: tắt tiếng ngẫu nhiên ở title), `GO2MOREMONEY` (bit 1: +1000 bánh cho người đang đi vào ngày mới, một lần), `GO2DOCTOR2` (bit 2: tự lái hướng đi), `GO2ALLTOOLS` (bit 3: +1 mỗi bảo bối, một lần), `GO2HIDDENCHAR` (bit 4: mở ô Doraemon vàng). Remake v0.10.2: túi khởi đầu đúng exe, Doraemon vàng hiện trong setup khi gõ `GO2HIDDENCHAR` hoặc đã chơi xong ván với đủ 6 nhân vật (đếm trong localStorage), các cheat gõ được ở bất kỳ màn nào.

**Dùng bảo bối lên đối phương, kiểm tra trước khi dùng, hết lượt, chỉ xử lý ô đáp (v0.10.5, phiên 24-10):** (1) Các bảo bối tấn công trong exe không chạy anim `Tools.dat` ở ô người dùng mà hiện **cutscene giữa màn hình** `FUN_00480db7(obj,10,2,0,0,0)` sau khi `FUN_0043b172(target,this,1)` chọn mục tiêu: Air Gun `FUN_004a0d6a` 0x59 trúng / 0x58 trượt, Sleepiness Gun 0x51 ngủ / 0x50 thức, Cold Phone 0x23, Situation Swap 0x21; bảo bối tự dùng có cutscene riêng: Lucky Gun 0x3e tốt / 0x3d xấu, Go-Anywhere Cannon 0x44 bắn → 0x45 nổ ở ô đến, Relocation Map 0x4b. `tools/export_tools_anim.py` thêm bảng `CENTER` (17 anim, 382 sprite mới, `data/toolanim.json` 67 entry). Remake: bảo bối có `target` phát anim **tại ô mục tiêu** (camera dời sang mục tiêu), các bảo bối khác giữ anim ở ô người dùng. (2) `FUN_004a4c9b` (Homemade Missile / Invincible Cannon) kiểm tra trước khi tiêu bảo bối: không có lô kề đường → dòng 0x2c (idx 43 "Looks like there's no building!"), lô không phải của mình → 0x2b (idx 42 "This land isn't mine!"), lô đã có nhà → 0x2a (idx 41 "There's already a building here!"); đặt xong lô thành level 1, type 2. Remake thêm `canUseTool(p,id)` chạy trước `p.tools[id]--` cho cả người và AI (từ chối thì giữ bảo bối, lượt tiếp tục). (3) Dùng bảo bối thành công thì **hết lượt** (không đi nữa) — áp dụng cho cả AI; bấm Back hoặc bị từ chối không mất lượt. (4) Mua/nâng cấp/trả tiền thuê lô đất và sự kiện ô (hố, warp, phạt, jackpot, hũ, Sage) chỉ xảy ra ở **ô đáp cuối cùng**; đi ngang qua chỉ còn shop, mỏ, tunnel phản ứng (exe ghi rõ cho shop/mỏ). Ghi chú: bản alpha xếp hàng xử lý từng ô đi qua (state 9), bản phát hành theo lời người chơi chỉ xử lý ô đáp — remake theo bản phát hành.

**State 2/8/11/12 của nhân vật (v0.10.6, phiên 25-10):** bảng 13 state × 4 hướng ở `this+0x148`. State 2 = **lơ lửng tại chỗ với Chong chóng tre**: `FUN_00438dc9` (đặt idle) chọn 2 thay vì 3 khi `FUN_0043a604(this,0x26)` (bảo bối 38 đang hiệu lực); state 1 là bay khi di chuyển. State 8 = **cử động idle** (Doraemon quay người, 41 frame): callback kết thúc anim `FUN_0044fd5d` (param_2==2), khi đang idle 3 và `rand(1000)>900` và cờ 0x20 của `+0x2fc` (bị xoá trong mini game) → phát state 8 một lần, xong quay lại idle (cờ 0x40). State 11/12 trống trong ctor; `FUN_00438bc6` (ngủ) nếu có Mini Robot Helper (bảo bối 14): đặt cờ 0x1000|0x200, thay sprite người chơi và ghi `+0x1f8..0x204` (state 11) = 0x75..0x78, `+0x208..0x214` (state 12) = 0x71..0x74 — tức robot thay người ngủ đi trên bàn cờ. Trong anime.dat: 115–118 = robot đi 4 hướng (vector di chuyển trùng entry 0–3 của Doraemon), 119/120 = robot đứng (lưng/mặt, 26 frame), 113/114 = một nhân vật khác (8 frame, chưa rõ dùng ở đâu — bảng alpha gán lệch). Remake: `idleState()` dùng state 2 khi bay, fidget 10% sau mỗi vòng idle, lượt robot (`p.robotTurn`) vẽ sprite robot 115–120 thay nhân vật, hết lượt trả về sprite ngủ. `tools/export_anim.py` xuất thêm state 2/8 + entry 0x71–0x78 (2 623 sprite). Mục "state 2/8 chưa dùng" ở phần 9 đã xong.

**Soát 8 map (v0.10.7, phiên 25-10):** ô đặc biệt lấy thẳng từ trường `kind` của map000N.dat (cùng nguồn exe đọc) — 8 map đều chỉ có kind 4–15 đã biết, mọi ô sự kiện nằm trên đường, shop/mỏ/mini game nằm kề đường, 4 điểm xuất phát và điểm vào Unlucky Zone đều trên đường, rect 3 (Unlucky Zone) bao 8–19 ô đường mỗi map. Khối aux: `aux[13..16]` = hướng mặt ban đầu của 4 người chơi (`FUN_0047f402`, map `+0x118`; remake trước để 0), `aux[26+6k..]` = 4 rect (`FUN_0047f47a`): rect 0 = hình thoi vùng chơi, rect 1 = vùng cấm (map 0–5 để trống, map 6/7 là khu giữa), rect 3 = Unlucky Zone; điểm 1 (`aux[20..22]`, `FUN_004804c4(map,1)`) chỉ dùng trong một đoạn cheat/debug (phím), điểm 3 = cửa Unlucky Zone. **Warp** (`FUN_0043b478`, state 8): rand(w)×rand(h) lặp đến khi: cách người chơi ≥ √20, trong hình thoi rect 0 (x+y, x−y), là đường, `kind == 0` (ô trơn), không có vật đặt (`FUN_0047e543`), và **không nằm trong dải cột hoặc dải hàng** của rect 1 và rect 3 — asm `0043b66d` kiểm tra x-range OR y-range chứ không phải giao của hai dải (Ghidra đọc đúng); remake sao y (`Board.warpTargets`), trước đó warp có thể rơi vào Unlucky Zone. Pháo/tên lửa: `FUN_004a43be`/`FUN_004a522a` đưa nạn nhân tới điểm 3 (cửa Unlucky Zone) — xác nhận luật remake đã đoán theo text.

**mapper.idx (v0.10.8, phiên 25-10):** không phải bảng remap màu. Lúc khởi động (`main`, sau khi nạp bitmaps.dat) exe mở `mapper.idx`; nếu không có thì tự sinh bằng `FUN_0042e1c7(palette)` rồi ghi ra đĩa 0x20000 byte (cache). Nội dung: 2 bảng 256×256 byte cho renderer 8-bit — bảng 0 `[dst<<8|src]` = màu palette (208 màu đầu) gần nhất với `pal[dst] + 0.4·(pal[src] − pal[dst])` (hằng double 0.4 ở 0x4b9db8) tức **alpha blend 40 %**; bảng 1 (offset 0x10000) = gần nhất với `pal[dst] + pal[src] − 255` (**linear burn**). Blitter `FUN_004d14a0`: sprite có `+0x18 == 0x2000` (mọi sprite nạp từ container map và anim) và byte `+0x24 ≠ 0` thì vẽ qua bảng `(+0x24 − 1)` (`FUN_004d29c5`), còn lại vẽ thường. Trong `FUN_00401827` (renderer anime.dat) cột "layer" của record được ghi thẳng vào `+0x24` → **layer thực ra là blend mode**: 1 = bóng đổ của nhân vật (40 %), bóng mây của Tiên nhân (sprite2 0x4a trong `FUN_00406d30`, cùng mây 0x48/0x49 và mây mưa 0x218–0x21a), 2 = chùm sáng của Shrink Flashlight (anim 0x108, sprite 13088–13090) và 2 sprite trong MGame02. Remake: `blendMode(l)` — layer 1 vẽ alpha 0.4 (trước 0.6), layer 2 vẽ `multiply` (với màu vàng thuần thì trùng linear burn). Doraemon vàng không dùng remap: có bộ sprite riêng.

**Map ẩn "lên trời" (v0.10.9, phiên 25-10):** Hieu nhớ "gặp ông tiên mà bị thu nhỏ thì có map ẩn lên trời". Trong exe: state 9 (`FUN_00440a13`, sau khi đi) mỗi tick kiểm tra: người chơi chưa có cờ 0x800 (`+0x2fc`), đang đứng **trong rect 1** của map (`FUN_0047f47a(map,1)` = `aux[32..37]`; chỉ map 6/7 có — map 6: (37,29)-(41,32) quanh đền thờ có ô 'deco' (39,29) + ô Sage (38,33) ngay dưới; map 7: (35,44)-(41,45)), **đang bị thu nhỏ** (`+0x124 == 1`) và **nghèo nhất** (`FUN_0044fc48` = tài sản, không ai thấp hơn) → state 0x16 `FUN_004462ba`: tìm vật thể trong rect 1 cho chạy anim tới marker 0x7b, rồi phát anim toàn màn hình `events.dat` entry 0x12 (cái chuông Doraemon phóng to che màn hình, marker 0x6f = lúc đổi cảnh), đặt người chơi ở **điểm 1** `aux[20..21]` = (10,16) hướng 3, gỡ hiệu ứng Shrink Flashlight (0x27), đặt cờ 0x800. Với cờ 0x800: `FUN_0043a3c3` trả khả năng = 2 (chỉ đi), và jackpot/hũ trả **×3** (`FUN_00413f30 & 0x800` — remake từng gọi nhầm là "lucky", thực ra chỉ chuyến lên trời mới đặt cờ này). Vùng trời = thành phần đường riêng 13 ô góc trên-trái map 80×80: (10..16,16) + (16,10..15), toàn jackpot / rent pot / fine pot xen kẽ, cảnh mây, cổng, thiên thần, mặt trời. Đến **điểm 2** `aux[23..24]` = (16,10) → state 0x17 `FUN_004466f8`: chuông lần nữa, rơi xuống ô ngẫu nhiên (cùng bộ lọc Warp) với hướng mặt chọn ngẫu nhiên trong các lối ra của ô, xoá cờ 0x800. Dãy 14 ô đường đơn lẻ (16,0)…(29,13) theo đường chéo là đường trang trí (cột sáng) không nối với gì. `events.dat` (DAT_004cca28, 19 entry cùng format anime.dat): 0–5 Tiên nhân cưỡi mây (đến/nói/đi, mũi tên đỏ), 6–10 khói/hố, 11–17 rương kho báu (bom = xấu, sao = tốt, đóng/mở), 18 chuông — remake mới dùng entry 18; Tiên nhân và rương chưa dùng. Sửa `tools/gameone.py`: bảng offset dòng u16 tràn ở sprite > 64 KB (frame 640×480) → đọc dòng tuần tự. Remake: `skyCheck/skyTrip/skyExit`, `playScreenFx`, `Board.skyEntry/skyExit/inRect`, `p.sky`.

**AI "Hard" (v0.10.10, phiên 25-10 — bổ sung của remake, không có trong exe):** màn setup thêm chọn *Normal* (AI gốc, bảng trọng số theo nhân vật) / *Hard* cho từng máy. Tính cách trong AI gốc = bảng `w[]` ~128 số mỗi nhân vật (ngưỡng mua theo giá, tiền mặt giữ lại `w[7]`, % gửi mỏ `w[8..9]`, ngân sách shop `w[10..11]`, điều kiện dùng từng bảo bối) + `b5` (xác suất chọn nhóm bảo bối tấn công/phòng thủ/kinh tế: Gian 90, Suneo 80, Shizuka 5) + trọng số ưa thích bảo bối `tools[]`. Hard giữ tính cách dưới dạng 2 hệ số (`HARD_PERSONA`: aggr, risk) rồi quyết định theo: tiền thuê kỳ vọng = lưu lượng (số ô đường kề lô / tổng ô đường) × 3.5 × số đối thủ × ngày còn lại × tiền thuê (kể cả nhân cụm với lô kề của mình); quỹ dự phòng = 120×lạm phát + 1.3×tiền thuê lớn nhất của đối thủ, nhân (1.5 − 0.9·risk); mua khi giá trị kỳ vọng vượt ngưỡng và còn quỹ; nâng cấp lô có lưu lượng cao/nằm trong cụm khi còn quỹ; đang nợ thì bán lô trống thay vì phá sản; gửi mỏ phần dư trên quỹ + giá lô trống rẻ nhất phía trước; shop mua theo nhu cầu (có nhà đối thủ phía trước → bảo bối né thuê; thua → tấn công; dẫn đầu → phòng thủ; luôn vài món kinh tế); dùng bảo bối chấm điểm theo tình huống (Time Cloth khi đứng cạnh nhà đối thủ, Situation Swap khi kém xa người giàu nhất, Reverse Pen/Invisibility khi sắp qua nhà đối thủ, Lucky Charm trước ô Tiên nhân, pháo/tên lửa cạnh lô trống của mình), Go-Anywhere/Anywhere Door nhắm ô có lô trống tốt nhất; mini game: skill tốt hơn 2 bậc, AI giơ cờ phản xạ −2/chính xác +1. Harness `test/hardsim.js` (`G.timeScale`, bỏ mini game): sau 150 s mô phỏng Hard đạt ~2–3× tài sản Normal.

**Tiên nhân, vật thể động trên map, nhập save gốc (v0.10.15, phiên 29-10):** (1) Cảnh Tiên nhân = object `FUN_00415d50` (ctor) + `FUN_004166fd` (state machine), anim trong `events.dat`: 0 bay vào (marker 0x6f/0x70/0x71 đổi hướng người chơi, cuối cảnh quay hướng 2), 1/3 đứng, 2 nói (marker 0x6f = 3 rương hiện), 4 niệm, 5 bay đi, 9 rương (chạy ngược = hạ xuống, chạy xuôi = bay lên), 10 mũi tên, 6 mở rương bom (xấu), 7 mở rương sao (tốt), 8 đóng rương; vị trí màn hình: Tiên nhân `(−40,−20)` + toạ độ riêng từng frame (`dx/dy` trong record = vị trí object, không phải delta), 3 rương `(240−40i, 160+20i)`, người chơi ở giữa màn (320,240). Text 8 → chọn (phím 4/8 di chuyển mũi tên, AI `rand(3)`) → **tốt/xấu**: cờ NOGOOD → xấu, NOBAD → tốt, còn lại `rand(1000) < 667` → **xấu** (1/3 tốt) rồi rút ngẫu nhiên sự kiện cùng loại thoả `vt+0x28(player)` (có dialog debug SELECTEVENT). Remake trước rút đều 35 sự kiện (40 % tốt) — nay đúng 1/3. (2) Map loader `FUN_004775f0`: ô có `flags&7 == 6` là **vật thể động**: `FUN_00481116(obj, mapElem[4], mapElem[3], cell.elem, …)`, ô loại 15 hoặc 6 (mỏ) đặt `FUN_00402193(obj,1)` (dừng ở frame 0) và gắn vào ô (`+0xc`) để kích hoạt sau (state 0xF case 0xf khi đi qua ô kề; mỏ khi dùng); các ô khác chạy lặp. Nội dung: **mỏ = xe goòng chở quặng chạy ra vào hang** (map 0 anim 3/4, các map khác tương tự — đĩa xanh chỉ là placeholder render tĩnh sai), map 0 anim 2 = **đầu khủng long T-rex nháy mắt** tại (15,22) (mảnh 341 "thiếu" chính là anim này; bỏ fix tĩnh + lệch 20 px), anim 0 = khúc gỗ có dơi bay ra, anim 1 = ổ đá khủng long con nở; map 1: lều người ngủ, guồng nước, cây; map 6/7: ngựa gỗ, mũi tên… `tools/export_map_anim.py` → `data/mapanimN.json` + `assets/mapN/anim/`. Lỗi decoder sprite 0x8002 (không có hotspot) cũng được sửa trong exporter này. (3) Save gốc `Save00N.dat`: header 0x50 (`'L'`, "Doraemon save data", u32 0x102, ngày {tháng, ngày, năm, thứ, dayIndex} = `DAT_004cc7a0..b0`, u32 map, 4 u32 id nhân vật), thân XOR theo chỉ số: u32 tổng + 10 block (u32 len + data) từ `FUN_00406880`: block 0 toàn cục 0x98 (ngày, ngày bắt đầu, map, vòng/ngày `DAT_004c84cc`, số ngày Crazy Timer `DAT_004cda24`, lạm phát `DAT_004c84d0`, lãi mỏ `DAT_004c84d4`, số năm `DAT_004c84d8`, cờ `DAT_004cda34`, hũ thuê `DAT_004cda3c`, hũ phạt `DAT_004cda40`, jackpot `DAT_004c85f4`, giảm giá shop % `DAT_004c85f8` + ngày `DAT_004cda44`, mỏ đóng `DAT_004cda48`, 2×4 thống kê, người đang đi, bộ đếm lượt), block 1–4 người chơi (`FUN_0044fec0`/`FUN_00450449`: +4 id, +0x10 hướng, +0x18 màu, **+0x24 tiền, +0x28 tiền gửi mỏ, +0x2c lãi**, +0x34 x/y float, +0x3c 42 bộ đếm bảo bối, +0xe4 ngủ, +0x114 khả năng, +0x118 cờ (0x400 thu nhỏ), +0x124/0x128/0x12c số hiệu ứng bảo bối (0x144 byte/cái) / sự kiện (0x110) / lô đất (0x118: x, y, ?, loại 1 nhà 2 tên lửa 3 pháo, level, hướng) từ +0x13f0), block 5 vật thể map (tunnel/door). Remake: `parseOriginalSave` + `convertOriginalSave` → Slot 5; hiệu ứng đang chạy không chuyển (chưa decode layout 0x144/0x110). Chưa có file save thật để đối chiếu — mới kiểm bằng file tự sinh đúng layout. (4) `anime.dat` 113/114 = Nobita ngã xuống hố hướng 2/3 (bảng nobita state 10) — không thiếu gì.

**Nhân vật đi bị giật (v0.10.16–v0.10.17, phiên 29/30-10) — ghi lại để rút kinh nghiệm:** Hieu báo "vẫn còn giật" 3 lần. v0.10.16 tối ưu vẽ (trượt sprite theo thời gian, cull phần tử ngoài màn, cache nền theo chunk, lọc bilinear) **không** hết giật. v0.10.17 thêm overlay đo (F2 / `?perf=1`) rồi đọc số trên máy Hieu: Chrome, dpr 2, canvas 1920×1280, zoom 1.25, **120 fps, frame avg 8,3 ms, max 10,2 ms, 0 frame > 33 ms, draw() 0,7 ms** → máy vẽ dư sức, lỗi nằm ở logic. Hai nguyên nhân thật: (1) **16 frame đi bộ trong `anime.dat` đã chứa sẵn quãng dịch chuyển đúng 1 ô** — toạ độ item mỗi frame = gốc + `move[f]` (0 → 37,−18 ở frame 15, tức 40,−20 ở frame 16 = đúng `TW/TH`), còn remake từ v0.10.16 vừa vẽ offset đó vừa trượt theo thời gian → nhân vật đi nhanh gấp đôi rồi **nhảy lùi 1 ô** ở mỗi bước; sửa: khi `anim.walking` trừ `e.move[f]` khỏi offset item. (2) `walkStep` gọi `focusOn(ô đích)` trước mỗi bước, rồi `draw()` lại kéo `cam.tx` về vị trí sprite → camera vọt lên 18 % ô rồi lùi lại mỗi 270 ms (đo bằng `test/smooth.js` ghi sprite/camera từng frame: cam −68 → −51 → −56 → −67 → −102 trong khi sprite tiến đều); sửa: bỏ `focusOn` trong bước đi, camera chỉ bám sprite, ease theo thời gian thật (`1 − 0.82^(dt/16.7)`), một đồng hồ liên tục xuyên các ô. **Bài học:** gặp "giật" thì đo frame-time trước rồi mới tối ưu vẽ; kiểm tra dữ liệu gốc có nhúng sẵn chuyển động chưa trước khi cộng chuyển động của mình; ghi vị trí sprite/camera từng frame bằng test thay vì đoán.

**v0.10.18–v0.10.21 (phiên 30-10):** (1) Bản sao của Clone Potion / Split-in-Two Knife đi phía sau cũng dừng ở lô cạnh ô của chúng để mua / nâng cấp cho chủ (luật bản phát hành theo Hieu nhớ; không trả thuê, không ăn ô sự kiện — *to be confirmed*). (2) Chân dung trong bong bóng thoại được tải sẵn và thay nguyên element (`PORTRAIT`), hết hiện mặt người nói trước. (3) Tiên nhân: chân dung `portraits/sage.png` cắt từ sprite events.dat (bản alpha không có), vẽ 1.7× (`playFx` có `scale`, phóng quanh chân sprite). (4) Rớt hố: exe `FUN_0043c073` đặt cờ 0x400 **sau** chuỗi state 10 → 7 → 6 → 3, nên nhân vật giữ nguyên kích thước tới lượt đi kế; remake: `p.anim.v` khoá bảng kích thước lúc set state. (5) Yellow Doraemon luôn chọn được (bỏ cờ hidden). (6) Hai bảo bối remake: 42 Choice Dice (tự chọn số bước lượt kế; AI chấm điểm ô đáp), 43 Return Rope (đi xong lượt kế thì kéo về ô buộc dây, kể cả sau khi rớt hố); `TOOLS[id]` mang `price/sell/text` riêng vì bảng giá map chỉ có 42 mục; icon tự vẽ `assets/tools/{icon,big}_42/43`.

## 9. Việc tiếp theo (đề xuất)

1. ~~Setup, phá sản, đối chiếu bảo bối, voice, Clone/Split, perk Suneo, voice menu~~ (xong, 8h). ~~Save/Load~~ (xong, 8i). Còn mở: đọc lại `FUN_00421128` (AI giơ cờ) bằng objdump; đọc định dạng block người chơi `FUN_0044fec0` nếu muốn nhập save thật từ bản gốc.
2. ~~Hiệu ứng bảo bối~~ (xong, 8i — Tools.dat). ~~Còn: state 2/8 của nhân vật trong anime.dat~~ (xong, v0.10.6).
3. ~~Bung `voice.dat`~~ (xong, 8h).
4. ~~Xuất 7 map còn lại~~ (xong, 8f). ~~Còn: đối chiếu từng map~~ (xong, v0.10.7 — còn chơi thật để soát hình).
5. ~~Mapper.idx~~ (xong, v0.10.8 — là 2 bảng blend 40 % / linear burn, không phải remap màu).

## 10. File đã tạo trên Mac (`Game Project/Doraemon/`)

* `_extracted/disc/` – toàn bộ file trên đĩa; `_extracted/game/` – 53 file dữ liệu + `Doraemon.exe` đã bung từ cab (thiếu `voice.dat` 82 MB vì giới hạn copy; bung lại bằng `unshield x data1.cab`).
* `doraemon-en/` – prototype + README + `docs/` (tài liệu này, strings song ngữ, glyph sheet).
* `tools/` – `gameone.py` (container + LZW + sprite), `chifont_map.py`, `decode_strings.py`, `export_game_assets.py`, `export_anim.py`, `export_map.py`, `export_minigames.py`, `mgsprites.py`, `mganim.py`, `export_voice.py`, `extract_cd_audio.py`, `strings_en_part1–3.py`, `bin2iso.py`, `isoextract.py`.
* `re/` – `Doraemon_decomp.c` (toàn bộ hàm do Ghidra decompile) + `Doraemon_decomp.c.xrefs.txt`, `fn.py` (in 1 hàm theo địa chỉ), `vt.py` (in vtable), `rd.py` (đọc hằng số trong exe), `fnc.py` (in hàm rút gọn), `tool_classes.json`, `ghidra_scripts/ExportDecomp.java` (chạy: `analyzeHeadless <proj> dora -import Doraemon.exe -scriptPath re/ghidra_scripts -postScript ExportDecomp.java <out.c> -deleteProject`).
