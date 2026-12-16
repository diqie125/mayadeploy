# Maya Deploy

Alat terpisah (di-host di Vercel) untuk Maya Work Asisten: kirim **zip / folder** ke **repositori GitHub**
lewat API, dengan pola yang sama seperti Maya Tools (edit foto).

## Cara kerja

1. Aplikasi memuat `maya-deploy-api.js` dari Vercel.
2. Zip dibuka langsung di HP, berkas diunggah per batch ke `/api/blobs`.
3. `/api/commit` membuat **satu commit** berisi semua berkas.

Token GitHub hanya ada di Vercel (environment variable), tidak pernah di aplikasi.

## Pasang di Vercel

1. Buat repositori GitHub baru, mis. `maya-deploy`, lalu unggah isi folder ini.
2. Di vercel.com: **Add New > Project**, pilih repositori itu, **Deploy** (tanpa pengaturan build).
3. Di **Settings > Environment Variables** tambahkan:

   | Nama | Isi |
   |---|---|
   | `TOKEN_ENCRYPTION_KEY` | 64 karakter heksadesimal, lihat bagian Login GitHub |
   | `MAYA_DEPLOY_KEY` | Kata sandi acak panjang buatanmu (min. 16 karakter) |

4. **Redeploy** agar variabel terbaca.
5. Buka `https://NAMA-PROYEK.vercel.app`, isi kunci, ketuk **Tes koneksi**.

### Token GitHub

Paling mudah: *classic token* di GitHub > Settings > Developer settings > Tokens (classic), centang scope **`repo`**.
Ini bisa membuat repositori baru dan mengirim ke repositori yang ada.

*Fine-grained token* juga bisa untuk **mengirim ke repositori yang sudah ada** (izin Contents: Read and write,
Metadata: Read), tetapi umumnya tidak bisa membuat repositori baru.

## Pasang di aplikasi Maya

Pengaturan > **Maya Deploy**: isi URL Vercel dan kunci yang sama dengan `MAYA_DEPLOY_KEY`.

## Perintah di Maya Work Asisten

Lampirkan zip (ikon klip), lalu ketik, misalnya:

- `deploy ke github repo maya-site`
- `upload ke github repo namaanda/maya-site branch dev`
- `kirim ke github repo maya-site publik`
- `push ke github repo maya-site ganti semua` (isi repo disamakan dengan zip)

Bawaan: repositori **privat**, mode **gabung** (berkas di zip menimpa/menambah, berkas lain tetap).

## Batasan

- Maks. 3 MB per berkas (batas body Vercel 4,5 MB); berkas lebih besar dilewati dan dilaporkan.
- Zip berpassword dan Zip64 tidak didukung.
- Otomatis dilewati: `.git`, `node_modules`, `__MACOSX`, `.idea`, `.gradle`, `.DS_Store`, dan folder `build/` pada proyek Gradle.
- Zip berisi API key / berkas kunci **diblokir** bila repositori tujuan publik.

## Keamanan

Siapa pun yang tahu `MAYA_DEPLOY_KEY` bisa mengirim ke repositori yang bisa diakses tokenmu. Pakai kunci panjang dan acak;
untuk mencabut akses, ganti nilainya di Vercel lalu redeploy.

## Login GitHub (baru)
1. GitHub > Settings > Developer settings > OAuth Apps > New OAuth App. Centang **Enable Device Flow**.
2. Di Vercel tambahkan env `GITHUB_CLIENT_ID`, tambahkan `TOKEN_ENCRYPTION_KEY` (hasil `openssl rand -hex 32`), pertahankan `MAYA_DEPLOY_KEY`, hapus `GITHUB_TOKEN` (tidak dipakai lagi), lalu redeploy.
3. Di aplikasi: Pengaturan > Maya Deploy > Login GitHub.
