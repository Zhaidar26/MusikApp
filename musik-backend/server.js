const express = require('express');
const cors = require('cors');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

const YTDLP_PATH = 'C:\\Users\\suhol\\AppData\\Local\\Microsoft\\WinGet\\Packages\\yt-dlp.yt-dlp_Microsoft.Winget.Source_8wekyb3d8bbwe\\yt-dlp.exe';

const DOWNLOAD_DIR = path.join(__dirname, 'downloads');
if (!fs.existsSync(DOWNLOAD_DIR)) fs.mkdirSync(DOWNLOAD_DIR);

// Endpoint lama: ambil metadata saja (judul, artis, thumbnail)
app.get('/extract', (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'URL tidak boleh kosong' });

  execFile(
    YTDLP_PATH,
    ['-f', 'bestaudio', '--dump-json', '--no-playlist', url],
    { maxBuffer: 1024 * 1024 * 10 },
    (error, stdout, stderr) => {
      if (error) {
        console.error('yt-dlp exec error:', error.message);
        console.error('yt-dlp stderr:', stderr);
        return res.status(500).json({ error: 'Gagal mengekstrak audio' });
      }
      try {
        const info = JSON.parse(stdout);
        res.json({
          title: info.title,
          artist: info.uploader || info.channel,
          thumbnail: info.thumbnail,
          streamUrl: info.url,
        });
      } catch (parseError) {
        console.error('Parse error:', parseError);
        res.status(500).json({ error: 'Gagal membaca hasil ekstraksi' });
      }
    }
  );
});

// Endpoint baru: download audio jadi file mp3, lalu kirim ke app
function runYtdlpDownload(url, outputTemplate) {
  return new Promise((resolve, reject) => {
    execFile(
      YTDLP_PATH,
      ['-x', '--audio-format', 'mp3', '--no-playlist', '-o', outputTemplate, url],
      { maxBuffer: 1024 * 1024 * 20, timeout: 180000 },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr || error.message));
        } else {
          resolve();
        }
      }
    );
  });
}

app.get('/download', async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'URL tidak boleh kosong' });

  const id = Date.now().toString();
  const outputTemplate = path.join(DOWNLOAD_DIR, `${id}.%(ext)s`);
  const filePath = path.join(DOWNLOAD_DIR, `${id}.mp3`);

  const MAX_RETRIES = 3;
  let lastError = null;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      console.log(`Percobaan download ke-${attempt} untuk ${url}`);
      await runYtdlpDownload(url, outputTemplate);

      if (fs.existsSync(filePath)) {
        return res.download(filePath, `${id}.mp3`, (sendErr) => {
          fs.unlink(filePath, () => { });
          if (sendErr) console.error('Gagal kirim file:', sendErr);
        });
      } else {
        throw new Error('File hasil download tidak ditemukan');
      }
    } catch (err) {
      lastError = err;
      console.error(`Percobaan ke-${attempt} gagal:`, err.message);

      if (attempt < MAX_RETRIES) {
        // Tunggu sebentar sebelum coba lagi (2 detik, lalu 4 detik)
        await new Promise((r) => setTimeout(r, attempt * 2000));
      }
    }
  }

  console.error('Semua percobaan gagal:', lastError?.message);
  res.status(500).json({ error: 'Gagal mengunduh audio setelah beberapa percobaan' });
});

app.listen(3000, () => console.log('Server jalan di port 3000'));