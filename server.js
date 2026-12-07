const express = require('express');
const axios = require('axios');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// ============================================================================
// 1. HEALTH CHECK (For waking up the server)
// ============================================================================
app.get('/api/health', (req, res) => {
    res.json({ success: true, status: 'online', timestamp: new Date() });
});

// ============================================================================
// 2. AD-FREE SOURCES ENDPOINT (Direct links only, NO iframes)
// ============================================================================
app.get('/api/sources/:id', async (req, res) => {
    const { id } = req.params;
    const { type = 'movie', season = 1, episode = 1 } = req.query;
    
    const sources = [];

    // --- Provider 1: MovieBox (Direct HLS/MP4) ---
    try {
        const movieboxUrl = `https://nova-api-sage.vercel.app/api/stream/${id}?se=${type === 'tv' ? season : 0}&ep=${type === 'tv' ? episode : 0}`;
        const mbRes = await axios.get(movieboxUrl, { timeout: 8000 });
        const mbStreams = mbRes.data.streams || mbRes.data.sources || [];
        
        // Extract all qualities (1080p, 720p, etc.)
        mbStreams.forEach(stream => {
            if (stream.url || stream.file) {
                sources.push({
                    provider: 'Nova (MovieBox)',
                    quality: stream.quality || 'HD',
                    url: stream.url || stream.file,
                    type: 'direct' 
                });
            }
        });
    } catch (e) { console.log("MovieBox extraction failed"); }

    // --- Provider 2: VidLink (Direct HLS) ---
    try {
        const vidLinkUrl = type === 'movie' 
            ? `https://vidlink.pro/api/b/movie/${id}` 
            : `https://vidlink.pro/api/b/tv/${id}/${season}/${episode}`;
        const vlRes = await axios.get(vidLinkUrl, { timeout: 6000 });
        
        if (vlRes.data?.stream?.playlist) {
            sources.push({
                provider: 'Nova (VidLink)',
                quality: '1080p',
                url: vlRes.data.stream.playlist,
                type: 'direct'
            });
        }
    } catch (e) { console.log("VidLink extraction failed"); }

    // Return the clean list. NO IFRAMES.
    if (sources.length > 0) {
        res.json({ success: true, sources });
    } else {
        res.status(404).json({ success: false, error: "No direct streams found." });
    }
});

// ============================================================================
// 3. UNIVERSAL MEDIA PROXY (Handles CORS, Range Requests, & Downloads)
// ============================================================================
app.get('/api/proxy', async (req, res) => {
    const { url, filename } = req.query;
    
    if (!url) {
        return res.status(400).send("URL required");
    }

    try {
        // Prepare headers to bypass MovieBox / CDN blocks
        const requestHeaders = {
            'Referer': 'https://moviebox01.com/',
            'Origin': 'https://moviebox01.com',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': '*/*',
            'Accept-Language': 'en-US,en;q=0.9',
        };

        // CRITICAL: Forward the Range header for video seeking (scrubbing)
        if (req.headers.range) {
            requestHeaders['Range'] = req.headers.range;
        }

        // Fetch the media from the source
        const response = await axios({
            method: 'GET',
            url: url,
            responseType: 'stream',
            headers: requestHeaders,
            timeout: 30000,
            validateStatus: (status) => status >= 200 && status < 400 // Handle 206 Partial Content
        });

        // CORS and Content-Type headers
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', response.headers['content-type'] || 'video/mp4');

        // Handle Partial Content (206) for video seeking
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

        // Force download if a filename is provided
        if (filename) {
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        }

        // Pipe the stream directly to the user
        response.data.pipe(res);

        // Clean up if the user closes the connection
        req.on('close', () => {
            response.data.destroy();
        });

    } catch (error) {
        console.error("Proxy Error:", error.message);
        if (!res.headersSent) {
            res.status(500).send("Proxy failed to fetch the media.");
        }
    }
});

// ============================================================================
// START SERVER
// ============================================================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Nova Strong Backend (No Ads) running on port ${PORT}`);
});
