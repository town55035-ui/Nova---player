const express = require('express');
const axios = require('axios');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/', (req, res) => res.json({ success: true, message: "Nova Backend is Awake!" }));
app.get('/api/health', (req, res) => res.json({ success: true, status: 'online' }));

app.get('/api/sources/:id', async (req, res) => {
    const { id } = req.params;
    const { type = 'movie', season = 1, episode = 1 } = req.query;
    let sources = [];

    console.log(`Searching for real streams for ID: ${id}`);

    // --- SOURCE 1: Movie-Scrape-Kappa (VidLink Resolver) ---
    try {
        const scrapeUrl = type === 'movie'
            ? `https://movie-scrape-kappa.vercel.app/?id=${id}`
            : `https://movie-scrape-kappa.vercel.app/?id=${id}&s=${season}&e=${episode}`;
            
        const res1 = await axios.get(scrapeUrl, { timeout: 8000 });
        // The API returns the m3u8 link directly as text
        if (res1.data && typeof res1.data === 'string' && res1.data.includes('.m3u8')) {
            sources.push({ provider: 'Nova Direct (Zenith)', quality: '1080p', url: res1.data.trim(), type: 'direct' });
            console.log("Found stream via Zenith API");
        }
    } catch (e) { console.log("Zenith API failed"); }

    // --- SOURCE 2: VidLink ---
    if (sources.length === 0) {
        try {
            const vlUrl = type === 'movie' 
                ? `https://vidlink.pro/api/b/movie/${id}` 
                : `https://vidlink.pro/api/b/tv/${id}/${season}/${episode}`;
                
            const res2 = await axios.get(vlUrl, { 
                timeout: 8000,
                headers: {
                    'Referer': 'https://vidlink.pro/',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }
            });
            if (res2.data?.stream?.playlist) {
                sources.push({ provider: 'Nova Direct (VidLink)', quality: '1080p', url: res2.data.stream.playlist, type: 'direct' });
                console.log("Found stream via VidLink");
            }
        } catch (e) { console.log("VidLink failed"); }
    }

    // --- SOURCE 3: MovieBox ---
    if (sources.length === 0) {
        try {
            const mbUrl = `https://nova-api-sage.vercel.app/api/stream/${id}?se=${type === 'tv' ? season : 0}&ep=${type === 'tv' ? episode : 0}`;
            const res3 = await axios.get(mbUrl, { 
                timeout: 8000,
                headers: { 'Referer': 'https://moviebox.ph/', 'User-Agent': 'Mozilla/5.0' }
            });
            const mbStreams = res3.data.streams || res3.data.sources || [];
            mbStreams.forEach(s => {
                if (s.url || s.file) {
                    sources.push({ provider: 'Nova Direct (MovieBox)', quality: s.quality || 'HD', url: s.url || s.file, type: 'direct' });
                }
            });
            if (sources.length > 0) console.log("Found stream via MovieBox");
        } catch (e) { console.log("MovieBox failed"); }
    }

    // --- FALLBACK (Only if all 3 sources fail) ---
    if (sources.length === 0) {
        console.log("ALL SOURCES BLOCKED. Returning test video.");
        sources.push({
            provider: 'Test Video',
            quality: '720p',
            url: 'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4',
            type: 'direct'
        });
    }

    res.json({ success: true, sources });
});

app.get('/api/proxy', async (req, res) => {
    const { url, filename } = req.query;
    if (!url) return res.status(400).send("URL required");

    try {
        const response = await axios({
            method: 'GET',
            url: url,
            responseType: 'stream',
            headers: {
                'Referer': 'https://moviebox.ph/',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': '*/*',
                ...(req.headers.range && { 'Range': req.headers.range })
            }
        });

        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', response.headers['content-type'] || 'video/mp4');
        if (response.status === 206) {
            res.status(206);
            res.setHeader('Content-Range', response.headers['content-range']);
            res.setHeader('Accept-Ranges', 'bytes');
        }
        if (filename) res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        response.data.pipe(res);
    } catch (error) {
        if (!res.headersSent) res.status(500).send("Proxy failed");
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`🚀 Nova Backend on port ${PORT}`));
