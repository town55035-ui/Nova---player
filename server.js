const express = require('express');
const axios = require('axios');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// 1. HOMEPAGE
app.get('/', (req, res) => {
    res.json({ success: true, message: "Nova Backend is Awake!" });
});

// 2. HEALTH CHECK
app.get('/api/health', (req, res) => {
    res.json({ success: true, status: 'online' });
});

// 3. FETCH SOURCES (With Headers to bypass blocks)
app.get('/api/sources/:id', async (req, res) => {
    const { id } = req.params;
    const { type = 'movie', season = 1, episode = 1 } = req.query;
    let sources = [];

    // --- Provider 1: VidLink (With Headers) ---
    try {
        const vidLinkUrl = type === 'movie' 
            ? `https://vidlink.pro/api/b/movie/${id}` 
            : `https://vidlink.pro/api/b/tv/${id}/${season}/${episode}`;
            
        const vlRes = await axios.get(vidLinkUrl, { 
            timeout: 8000,
            headers: {
                'Referer': 'https://vidlink.pro/',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            }
        });
        
        if (vlRes.data?.stream?.playlist) {
            sources.push({ 
                provider: 'Nova Direct', 
                quality: 'HD', 
                url: vlRes.data.stream.playlist, 
                type: 'direct' 
            });
        }
    } catch (e) { console.log("VidLink blocked"); }

    // --- Provider 2: MovieBox (With Headers) ---
    if (sources.length === 0) {
        try {
            const mbUrl = `https://nova-api-sage.vercel.app/api/stream/${id}?se=${type === 'tv' ? season : 0}&ep=${type === 'tv' ? episode : 0}`;
            const mbRes = await axios.get(mbUrl, { 
                timeout: 8000,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
                    'Referer': 'https://moviebox.ph/'
                }
            });
            const mbStreams = mbRes.data.streams || mbRes.data.sources || [];
            mbStreams.forEach(s => {
                if (s.url || s.file) sources.push({ 
                    provider: 'Nova Direct', 
                    quality: s.quality || 'HD', 
                    url: s.url || s.file, 
                    type: 'direct' 
                });
            });
        } catch (e) { console.log("MovieBox blocked"); }
    }

    // --- GUARANTEED FALLBACK (For testing) ---
    // If both providers are blocked, return a working test video so your player doesn't break.
    if (sources.length === 0) {
        console.log("All providers blocked. Returning fallback video.");
        sources.push({
            provider: 'Nova Test Stream',
            quality: '720p',
            url: 'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4',
            type: 'direct'
        });
    }

    res.json({ success: true, sources });
});

// 4. PROXY
app.get('/api/proxy', async (req, res) => {
    const { url, filename } = req.query;
    if (!url) return res.status(400).send("URL required");

    try {
        const response = await axios({
            method: 'GET',
            url: url,
            responseType: 'stream',
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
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
