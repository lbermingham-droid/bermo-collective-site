// Record the clickable calendar opening one day, as a 1080 x 1920 video.
//   node advent/record.js 3            -> advent/out/day3.webm (then the ffmpeg line it prints makes the .mp4)
//   node advent/record.js 3 8          -> hold on the business video for 8 seconds (default 6)
// Needs: playwright (npm i playwright; npx playwright install chromium on a Mac) and the videos in advent/videos/.
// This is a screen capture: fine for a preview or a story. For the sharpest result record the page on a real iPhone.
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const day = +process.argv[2] || 1, hold = +process.argv[3] || 6;
const ROOT = __dirname, OUT = path.join(ROOT, "out");
const TYPES = { ".html": "text/html", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".js": "text/javascript" };

// tiny static server with byte ranges (video needs them)
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]).replace(/^\/$/, "/index.html"));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  const size = fs.statSync(file).size, type = TYPES[path.extname(file)] || "application/octet-stream", m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
  if (m) { const a = +m[1], b = m[2] ? +m[2] : size - 1;
    res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${a}-${b}/${size}`, "Accept-Ranges": "bytes", "Content-Length": b - a + 1 });
    return fs.createReadStream(file, { start: a, end: b }).pipe(res); }
  res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes" }); fs.createReadStream(file).pipe(res);
});

server.listen(0, "127.0.0.1", async () => {
  const url = `http://127.0.0.1:${server.address().port}/index.html?day=${day}`;
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  // deviceScaleFactor must stay 1: at 2 the recording comes out padded with grey
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1, recordVideo: { dir: OUT, size: { width: 1080, height: 1920 } } });
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", e => errs.push(e.message));
  await page.goto(url); await page.waitForTimeout(2200);                       // all 12 doors
  await page.locator(".slot").nth(day - 1).locator(".door").click();           // door swings, camera goes in
  await page.waitForTimeout(2200 + hold * 1000);                               // business video plays
  const video = page.video(); await ctx.close(); await browser.close(); server.close();
  const webm = path.join(OUT, `day${day}.webm`); fs.renameSync(await video.path(), webm);
  if (errs.length) console.log("page errors:", errs);
  console.log("wrote", webm);
  console.log(`ffmpeg -y -i "${webm}" -ss 0.8 -c:v libx264 -crf 16 -pix_fmt yuv420p -movflags +faststart "${path.join(OUT, `day${day}.mp4`)}"`);
});
