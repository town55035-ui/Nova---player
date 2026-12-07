import express from 'express';
import axios from 'axios';
import cors from 'cors';
import { MovieboxSession, search, getMovieStreamUrl, getEpisodeStreamUrl } from '@weroperking/invenio-scraper';
import { getVidLinkProVideo } from 'vidsrc-bypass';

const app = express();
app.use(cors());
app.use(express.json());

// ============================================================================
// 1. HEALTH CHECK
// ============================================================================
app.get('/api/health', (req, res) => {
    res.json({ success: true, status: 'online', timestamp: new Date() });
});

// ============================================================================
// 2. AD-FREE SOURCES (MovieBox SDK -> VidLink Fallback)
// ============================================================================
app.get('/api/sources/:id', async (req, res) => {
    const { id } = req.params;
    const { type = 'movie', season = 1, episode = 1 } = req.query;
    
    let sources = [];

    // --- Provider 1: MovieBox (via Invenio SDK) ---
    try {
        const session = new MovieboxSession();
        let streamUrl = null;

        if (type === 'movie') {
            // For movies, we need the detailPath. The SDK can search by TMDB ID.
            const results = await search(session, { query: id });
            if (results.results.length > 0) {
                const stream = await getMovieStreamUrl(session, { 
                    detailPath: results.results[0].raw.detailPath, 
                    quality: 'best' 
                });
                streamUrl = stream.stream?.url;
            }
        } else {
            // For TV shows
            const stream = await getEpisodeStreamUrl(session, { 
                detailPath: id, // You may need to adjust this based on how the SDK expects the ID
                season: season, 
                episode: episode, 
                quality: 'best' 
            });
            streamUrl = stream.stream?.url;
        }

        if (streamUrl) {
            sources.push({
                provider: 'Nova (MovieBox SDK)',
                quality: '1080p',
                url: streamUrl,
                type: 'direct'
            });
        }
    } catch (e) { 
        console.log("MovieBox SDK failed:", e.message); 
    }

    // --- Provider 2: VidLink (via vidsrc-bypass) ---
    if (sources.length === 0) {
        try {
            const vidLinkData = await getVidLinkProVideo({
                id: id,
                type: type === 'movie' ? 'movie' : 'tv',
                season: type === 'tv' ? season : undefined,
                episode: type === 'tv' ? episode : undefined
            });

            if (vidLinkData && vidLinkData.playlist) {
                sources.push({
                    provider: 'Nova (VidLink)',
                    quality: '1080p',
                    url: vidLinkData.playlist,
                    type: 'direct'
                });
            }
        } catch (e) { 
            console.log("VidLink fallback failed:", e.message); 
        }
    }

    // --- Return Results ---
    if (sources.length > 0) {
        res.json({ success: true, sources });
    } else {
        res.status(404).json({ 
            success: false, 
            error: "All providers are currently blocked. Please try again later." 
        });
    }
});

// ============================================================================
// 3. UNIVERSAL PROXY (Bypasses CORS & Handles Range Requests)
// ============================================================================
app.get('/api/proxy', async (req, res) => {
    const { url, filename } = req.query;
    if (!url) return res.status(400).send("URL required");

    try {
        const requestHeaders = {
            'Referer': 'https://moviebox01.com/',
            'Origin': 'https://moviebox01.com',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': '*/*',
        };

        if (req.headers.range) {
            requestHeaders['Range'] = req.headers.range;
        }

        const response = await axios({
            method: 'GET',
            url: url,
            responseType: 'stream',
            headers: requestHeaders,
            timeout: 30000,
            validateStatus: (status) => status >= 200 && status < 400
        });

        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', response.headers['content-type'] || 'video/mp4');

        if (response.status === 206) {
            res.status(206);
            res.setHeader('Content-Range', response.headers['content-range']);
            res.setHeader('Accept-Ranges', 'bytes');
            if (response.headers['content-length']) res.setHeader('Content-Length', response.headers['content-length']);
        } else {
            if (response.headers['content-length']) res.setHeader('Content-Length', response.headers['content-length']);
        }

        if (filename) {
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        }

        response.data.pipe(res);
        req.on('close', () => response.data.destroy());

    } catch (error) {
        console.error("Proxy Error:", error.message);
        if (!res.headersSent) res.status(500).send("Proxy failed.");
    }
});

// ============================================================================
// START SERVER
// ============================================================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Nova Robust Backend running on port ${PORT}`);
});
