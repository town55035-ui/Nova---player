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

    console.log(`Searching for streams for ID: ${id}`);

    // --- SOURCE 1: Sansekai API (New Reliable Bridge) ---
    try {
        // Sansekai API expects different parameters
        let apiUrl = `https://api.sansekai.my.id/api/moviebox/detail?id=${id}`;
        const res1 = await axios.get(apiUrl, { timeout: 8000 });
        
        if (res1.data && res1.data.streams) {
            res1.data.streams.forEach(s => {
                sources.push({ provider: 'Nova Direct', quality: s.quality || 'HD', url: s.url, type: 'direct' });
            });
            console.log("✅ Found stream via Sansekai");
        }
    } catch (e) { console.log("❌ Sansekai failed"); }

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
                sources.push({ provider: 'Nova Direct', quality: '1080p', url: res2.data.stream.playlist, type: 'direct' });
                console.log("✅ Found stream via VidLink");
            }
        } catch (e) { console.log("❌ VidLink failed"); }
    }

    // --- FALLBACK ---
    if (sources.length === 0) {
        console.log("⚠️ All providers blocked. Returning test video.");
        sources.push({
            provider: 'Test Video',
            quality: '720p',
            url: 'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4',
            type: 'direct'
        });
    }

    res.json({ success: true, sources });
});

// UNIVERSAL PROXY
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
