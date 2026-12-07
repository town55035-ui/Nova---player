const express = require('express');
const axios = require('axios');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// ============================================================================
// 1. HOMEPAGE ROUTE (This fixes the "Not Found" error!)
// ============================================================================
app.get('/', (req, res) => {
    res.json({
        success: true,
        message: "Nova Backend is Awake and Working!",
        version: "1.0.0",
        endpoints: ["/api/health", "/api/sources/:id", "/api/proxy"]
    });
});

// ============================================================================
// 2. HEALTH CHECK (For UptimeRobot / waking up)
// ============================================================================
app.get('/api/health', (req, res) => {
    res.json({ success: true, status: 'online', timestamp: new Date() });
});

// ============================================================================
// 3. FETCH SOURCES (VidLink -> MovieBox)
// ============================================================================
app.get('/api/sources/:id', async (req, res) => {
    const { id } = req.params;
    const { type = 'movie', season = 1, episode = 1 } = req.query;
    let sources = [];

    // Try VidLink First (Most Stable)
    try {
        const vidLinkUrl = type === 'movie' 
            ? `https://vidlink.pro/api/b/movie/${id}` 
            : `https://vidlink.pro/api/b/tv/${id}/${season}/${episode}`;
        const vlRes = await axios.get(vidLinkUrl, { timeout: 8000 });
        
        if (vlRes.data?.stream?.playlist) {
            sources.push({ 
                provider: 'Nova Video', 
                quality: 'HD', 
                url: vlRes.data.stream.playlist, 
                type: 'direct' 
            });
        }
    } catch (e) { console.log("VidLink failed"); }

    // Fallback to MovieBox
    if (sources.length === 0) {
        try {
            const mbUrl = `https://nova-api-sage.vercel.app/api/stream/${id}?se=${type === 'tv' ? season : 0}&ep=${type === 'tv' ? episode : 0}`;
            const mbRes = await axios.get(mbUrl, { timeout: 8000 });
            const mbStreams = mbRes.data.streams || mbRes.data.sources || [];
            mbStreams.forEach(s => {
                if (s.url || s.file) sources.push({ 
                    provider: 'Nova Video', 
                    quality: s.quality || 'HD', 
                    url: s.url || s.file, 
                    type: 'direct' 
                });
            });
        } catch (e) { console.log("MovieBox failed"); }
    }

    if (sources.length > 0) {
        res.json({ success: true, sources });
    } else {
        res.status(404).json({ success: false, error: "No streams found" });
    }
});

// ============================================================================
// 4. UNIVERSAL PROXY (Bypasses CORS & Handles MP4/HLS)
// ============================================================================
app.get('/api/proxy', async (req, res) => {
    const { url, filename } = req.query;
    if (!url) return res.status(400).send("URL required");

    try {
        const response = await axios({
            method: 'GET',
            url: url,
            responseType: 'stream',
            headers: {
                'Referer': 'https://vidlink.pro/',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': '*/*',
                ...(req.headers.range && { 'Range': req.headers.range })
            },
            timeout: 30000
        });

        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', response.headers['content-type'] || 'video/mp4');
        
        if (response.status === 206) {
            res.status(206);
            res.setHeader('Content-Range', response.headers['content-range']);
            res.setHeader('Accept-Ranges', 'bytes');
            if (response.headers['content-length']) {
                res.setHeader('Content-Length', response.headers['content-length']);
            }
        } else {
            if (response.headers['content-length']) {
                res.setHeader('Content-Length', response.headers['content-length']);
            }
        }

        if (filename) {
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        }

        response.data.pipe(res);
        
        req.on('close', () => {
            response.data.destroy();
        });
    } catch (error) {
        console.error("Proxy Error:", error.message);
        if (!res.headersSent) res.status(500).send("Proxy failed");
    }
});

// ============================================================================
// START SERVER
// ============================================================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Nova Backend running on port ${PORT}`);
});
