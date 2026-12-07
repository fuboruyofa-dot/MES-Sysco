# Dashboard SYSCO Fuboru Indonesia

Situs statis (satu file `index.html`) untuk di-deploy ke Vercel.

## Struktur
```
dashboard-sysco/
├── index.html
├── vercel.json
├── .gitignore
└── README.md
```

## Deploy via GitHub + Vercel
1. Buat repository baru di GitHub, lalu upload isi folder ini (atau gunakan git):
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/USERNAME/NAMA-REPO.git
   git push -u origin main
   ```
2. Buka https://vercel.com/new → **Import** repository tersebut.
3. Pengaturan: **Framework Preset = Other**, kosongkan Build Command & Output Directory, Root Directory = `./`.
4. Klik **Deploy**. Setiap `git push` ke `main` akan otomatis deploy ulang.
