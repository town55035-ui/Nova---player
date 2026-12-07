const express = require('express');
const axios = require('axios');
const cors = require('cors');
const { HttpsProxyAgent } = require('https-proxy-agent');

const app = express();
app.use(cors());
app.use(express.json());

// ============================================================================
// 1. PROXY SETUP (Using your Webshare credentials)
// ============================================================================
// If your Webshare dashboard shows a different Host or Port, change them here:
const PROXY_URL = 'http://fdpmsdui-rotate:08d7k8tx4ilx@p.webshare.io:80';
const proxyAgent = new HttpsProxyAgent(PROXY_URL);

// ============================================================================
// 2. HOMEPAGE & HEALTH CHECK
// ============================================================================
app.get('/', (req, res) => {
    res.json({ success: true, message: "Nova Backend is Awake and Proxy is Active!" });
});

app.get('/api/health', (req, res) => {
    res.json({ success: true, status: 'online', timestamp: new Date() });
});

// ============================================================================
// 3. FETCH SOURCES (Routing through the Proxy to bypass blocks)
// ============================================================================
app.get('/api/sources/:id', async (req, res) => {
    const { id } = req.params;
    const { type = 'movie', season = 1, episode = 1 } = req.query;
    let sources = [];

    console.log(`Searching for streams for ID: ${id} via Proxy...`);

    // --- Provider 1: VidLink ---
    try {
        const vlUrl = type === 'movie' 
            ? `https://vidlink.pro/api/b/movie/${id}` 
            : `https://vidlink.pro/api/b/tv/${id}/${season}/${episode}`;
            
        const res1 = await axios.get(vlUrl, { 
            timeout: 10000,
            httpsAgent: proxyAgent, // USE PROXY
            headers: {
                'Referer': 'https://vidlink.pro/',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
        });
        
        if (res1.data?.stream?.playlist) {
            sources.push({ provider: 'Nova Direct (VidLink)', quality: '1080p', url: res1.data.stream.playlist, type: 'direct' });
            console.log("✅ Found stream via VidLink");
        }
    } catch (e) { console.log("❌ VidLink failed or proxy blocked"); }

    // --- Provider 2: MovieBox ---
    if (sources.length === 0) {
        try {
            const mbUrl = `https://nova-api-sage.vercel.app/api/stream/${id}?se=${type === 'tv' ? season : 0}&ep=${type === 'tv' ? episode : 0}`;
            const res2 = await axios.get(mbUrl, { 
                timeout: 10000,
                httpsAgent: proxyAgent, // USE PROXY
                headers: { 
                    'Referer': 'https://moviebox.ph/', 
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' 
                }
            });
            
            const mbStreams = res2.data.streams || res2.data.sources || [];
            mbStreams.forEach(s => {
                if (s.url || s.file) {
                    sources.push({ provider: 'Nova Direct (MovieBox)', quality: s.quality || 'HD', url: s.url || s.file, type: 'direct' });
                }
            });
            if (sources.length > 0) console.log("✅ Found stream via MovieBox");
        } catch (e) { console.log("❌ MovieBox failed or proxy blocked"); }
    }

    // --- Fallback ---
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

// ============================================================================
// 4. UNIVERSAL PROXY (For video playback and downloading)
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
        
        if (filename) {
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        }

        response.data.pipe(res);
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
    console.log(`🚀 Nova Backend running on port ${PORT} with Proxy Active`);
});
